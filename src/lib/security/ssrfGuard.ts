import dns from "node:dns/promises";
import net from "node:net";
import { URL } from "node:url";

export interface ValidatedExternalUrl {
    url: URL;
    hostname: string;
}

/**
 * Mengecek apakah sebuah alamat IPv4 atau IPv6 termasuk jaringan privat, loopback, atau metadata.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
    const clean = ip.replace(/^\[|\]$/g, "").toLowerCase();

    if (clean === "::1" || clean === "::" || clean.startsWith("fe80:") || clean.startsWith("fc") || clean.startsWith("fd")) {
        return true;
    }

    // Normalize IPv4-mapped IPv6 forms (::ffff:127.0.0.1 or 0:0:0:0:0:ffff:7f00:1)
    let ipv4 = clean;
    if (clean.startsWith("::ffff:")) {
        ipv4 = clean.slice(7);
    } else if (/^(?:0+:){5}ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(clean)) {
        const hexParts = clean.split(":").slice(-2);
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
    }

    if (net.isIPv4(ipv4)) {
        const parts = ipv4.split(".").map((n) => parseInt(n, 10));
        const [a, b] = parts;

        if (a === 0) return true; // 0.0.0.0/8
        if (a === 10) return true; // 10.0.0.0/8
        if (a === 127) return true; // 127.0.0.0/8 loopback
        if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
        if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
        if (a === 192 && b === 168) return true; // 192.168.0.0/16
        if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
        if (a >= 224) return true; // Multicast & reserved
    }

    return false;
}

/**
 * Memvalidasi URL eksternal untuk mencegah SSRF (Server-Side Request Forgery).
 * - Hanya mengizinkan HTTPS (atau HTTP bila eksplisit diizinkan dev env, tetap menolak private IP).
 * - Memblokir localhost, IP literal privat, dan hasil resolusi DNS yang mengarah ke IP internal.
 */
export async function validateExternalUrl(
    rawUrl: string,
    options: { allowedHosts?: string[]; allowHttp?: boolean } = {}
): Promise<ValidatedExternalUrl> {
    let parsed: URL;
    try {
        parsed = new URL((rawUrl || "").trim());
    } catch {
        throw new Error("Format URL tidak valid.");
    }

    const allowHttp = options.allowHttp ?? false;
    if (parsed.protocol !== "https:" && !(allowHttp && parsed.protocol === "http:")) {
        throw new Error("Hanya protokol HTTPS yang diizinkan untuk koneksi eksternal.");
    }

    if (parsed.username || parsed.password) {
        throw new Error("URL tidak boleh mengandung kredensial tersemat.");
    }

    const hostname = parsed.hostname.toLowerCase();
    if (
        !hostname ||
        hostname === "localhost" ||
        hostname.endsWith(".localhost") ||
        hostname.endsWith(".local") ||
        hostname.endsWith(".internal")
    ) {
        throw new Error("Hostname internal atau localhost tidak diizinkan (SSRF Protection).");
    }

    if (options.allowedHosts && options.allowedHosts.length > 0) {
        const normalizedAllowed = options.allowedHosts.map((h) => h.toLowerCase());
        if (!normalizedAllowed.includes(hostname)) {
            throw new Error(`Host "${hostname}" tidak termasuk dalam daftar host eksternal yang diizinkan.`);
        }
    }

    // Jika hostname sudah berupa IP literal
    if (net.isIP(hostname)) {
        if (isPrivateOrReservedIp(hostname)) {
            throw new Error("Alamat IP privat/lokal diblokir oleh kebijakan SSRF.");
        }
        return { url: parsed, hostname };
    }

    // Resolusi DNS untuk memastikan domain publik tidak mengarah ke IP internal (DNS rebinding guard)
    try {
        const addresses = await dns.lookup(hostname, { all: true });
        if (!addresses || addresses.length === 0) {
            throw new Error(`Hostname "${hostname}" tidak dapat di-resolve.`);
        }
        for (const addr of addresses) {
            if (isPrivateOrReservedIp(addr.address)) {
                throw new Error("Target domain mengarah ke alamat IP internal/privat yang diblokir.");
            }
        }
    } catch (err) {
        if (err instanceof Error && err.message.includes("diblokir")) {
            throw err;
        }
        throw new Error(`Gagal memverifikasi DNS untuk host "${hostname}".`);
    }

    return { url: parsed, hostname };
}
