import crypto from "node:crypto";
import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import { validateExternalUrl } from "@/lib/security/ssrfGuard";

const INTERMEDIATE_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 jam
const MAX_CERT_BYTES = 64 * 1024; // 64 KB per DER/PEM
const MAX_AIA_DEPTH = 3;

interface CachedIntermediates {
    pems: string[];
    expiresAt: number;
}

const aiaCache = new Map<string, CachedIntermediates>();

const INCOMPLETE_CHAIN_CODES = new Set([
    "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    "UNABLE_TO_GET_ISSUER_CERT",
    "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
]);

export function isIncompleteChainTlsError(err: unknown): boolean {
    if (!err || typeof err !== "object") return false;
    const code = (err as NodeJS.ErrnoException).code;
    return typeof code === "string" && INCOMPLETE_CHAIN_CODES.has(code);
}

/**
 * Membuat HTTPS Agent dengan rejectUnauthorized: true dan root store Node lengkap
 * ditambah opsional custom CA env & intermediate AIA yang telah di-cache.
 */
export function createStrictHttpsAgent(extraCas: string[] = []): https.Agent {
    const envCa = process.env.BILLINGNESIA_CA_CERT?.trim();
    const combinedCa: string[] = [
        ...tls.rootCertificates,
        ...(envCa ? [envCa] : []),
        ...extraCas,
    ];

    return new https.Agent({
        rejectUnauthorized: true,
        ca: combinedCa,
        keepAlive: false,
        timeout: 9000,
    });
}

export function getCachedIntermediates(hostname: string, port = 443): string[] {
    const key = `${hostname.toLowerCase()}:${port}`;
    const entry = aiaCache.get(key);
    if (!entry) return [];
    if (entry.expiresAt <= Date.now()) {
        aiaCache.delete(key);
        return [];
    }
    return entry.pems;
}

async function fetchAiaCertificate(aiaUrl: string): Promise<crypto.X509Certificate | null> {
    // Validasi anti-SSRF sebelum mengambil AIA URI
    const { url: parsed } = await validateExternalUrl(aiaUrl, { allowHttp: true });
    const client = parsed.protocol === "https:" ? https : http;

    return new Promise((resolve) => {
        const req = client.get(
            parsed.toString(),
            {
                timeout: 5000,
                ...(parsed.protocol === "https:" ? { rejectUnauthorized: true, ca: [...tls.rootCertificates] } : {}),
            },
            (res) => {
                if (!res.statusCode || res.statusCode >= 300) {
                    res.resume();
                    resolve(null);
                    return;
                }
                const chunks: Buffer[] = [];
                let total = 0;
                res.on("data", (chunk: Buffer) => {
                    total += chunk.length;
                    if (total > MAX_CERT_BYTES) {
                        req.destroy();
                        resolve(null);
                        return;
                    }
                    chunks.push(chunk);
                });
                res.on("end", () => {
                    try {
                        const buf = Buffer.concat(chunks);
                        resolve(new crypto.X509Certificate(buf));
                    } catch {
                        resolve(null);
                    }
                });
            }
        );
        req.on("timeout", () => {
            req.destroy();
            resolve(null);
        });
        req.on("error", () => resolve(null));
    });
}

function extractAiaIssuerUris(infoAccess?: string): string[] {
    if (!infoAccess) return [];
    const uris: string[] = [];
    const regex = /CA Issuers - URI:(https?:\/\/[^\s\r\n]+)/gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(infoAccess)) !== null) {
        if (match[1]) uris.push(match[1].trim());
    }
    return uris;
}

/**
 * Mengambil intermediate CA melalui AIA (Authority Information Access) untuk server
 * yang tidak mengirim full certificate chain (mis. Let's Encrypt YR2 -> Root YR -> ISRG Root X1).
 * Intermediate ini BUKAN trust anchor — verifikasi TLS tetap wajib rejectUnauthorized: true
 * terhadap tls.rootCertificates.
 */
export async function resolveAiaIntermediatesForHost(
    hostname: string,
    port = 443
): Promise<string[]> {
    const key = `${hostname.toLowerCase()}:${port}`;
    const existing = getCachedIntermediates(hostname, port);
    if (existing.length > 0) return existing;

    // Ambil hanya infoAccess publik dari sertifikat leaf tanpa mengirim data HTTP apa pun
    const initialAiaUris = await new Promise<string[]>((resolve) => {
        const socket = tls.connect(
            port,
            hostname,
            { servername: hostname, rejectUnauthorized: false, timeout: 5000 },
            () => {
                try {
                    const cert = socket.getPeerCertificate(false);
                    const rawList = cert?.infoAccess?.["CA Issuers - URI"] || [];
                    resolve(Array.isArray(rawList) ? rawList : []);
                } catch {
                    resolve([]);
                } finally {
                    socket.destroy();
                }
            }
        );
        socket.on("timeout", () => {
            socket.destroy();
            resolve([]);
        });
        socket.on("error", () => {
            socket.destroy();
            resolve([]);
        });
    });

    const pems: string[] = [];
    const visited = new Set<string>();
    let queue = [...initialAiaUris];

    for (let depth = 0; depth < MAX_AIA_DEPTH && queue.length > 0; depth++) {
        const nextQueue: string[] = [];
        for (const uri of queue) {
            if (visited.has(uri)) continue;
            visited.add(uri);
            const cert = await fetchAiaCertificate(uri).catch(() => null);
            if (!cert) continue;
            pems.push(cert.toString());
            for (const parentUri of extractAiaIssuerUris(cert.infoAccess)) {
                if (!visited.has(parentUri)) {
                    nextQueue.push(parentUri);
                }
            }
        }
        queue = nextQueue;
    }

    if (pems.length > 0) {
        aiaCache.set(key, {
            pems,
            expiresAt: Date.now() + INTERMEDIATE_CACHE_TTL_MS,
        });
    }

    return pems;
}
