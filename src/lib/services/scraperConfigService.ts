import http from "node:http";
import https from "node:https";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { validateExternalUrl } from "@/lib/security/ssrfGuard";
import {
    createStrictHttpsAgent,
    getCachedIntermediates,
    isIncompleteChainTlsError,
    resolveAiaIntermediatesForHost,
} from "@/lib/security/tlsAgent";

export interface ScraperConfig {
    id?: string;
    target_name: string;
    base_url: string;
    search_endpoint: string;
    dismantle_endpoint: string;
    detail_endpoint: string;
    ticket_detail_endpoint: string;
    timeout_ms: number;
    request_interval_ms: number;
    auth_credentials?: Record<string, unknown>;
    is_active: boolean;
    last_tested_at?: string;
    last_test_status?: "SUCCESS" | "FAILED";
    last_test_message?: string;
}

export const DEFAULT_SCRAPER_CONFIG: ScraperConfig = {
    target_name: "BILLINGNESIA",
    base_url: process.env.BILLINGNESIA_BASE_URL || "https://billing.at-in.net",
    search_endpoint: "/admin/pelanggan/tablePelanggan",
    dismantle_endpoint: "/admin/tiket/tableTiket",
    detail_endpoint: "/admin/pelanggan/detail",
    ticket_detail_endpoint: "/admin/tiket/detailtiket",
    timeout_ms: 30000,
    request_interval_ms: 500,
    is_active: true,
};

/**
 * Mengambil konfigurasi scraper aktif dari database Supabase (dengan fallback ke .env).
 */
export async function getActiveScraperConfig(targetName: string = "BILLINGNESIA"): Promise<ScraperConfig> {
    try {
        const supabase = getSupabaseAdminClient();
        const { data, error } = await supabase
            .from("scraper_configs")
            .select("*")
            .eq("target_name", targetName)
            .maybeSingle();

        if (error) {
            throw error;
        }

        if (data) {
            return {
                ...DEFAULT_SCRAPER_CONFIG,
                ...data,
                base_url: (data.base_url || DEFAULT_SCRAPER_CONFIG.base_url).replace(/\/+$/, ""),
            };
        }
    } catch (err) {
        console.warn("Gagal mengambil konfigurasi scraper dari DB, menggunakan default env:", err);
    }

    return {
        ...DEFAULT_SCRAPER_CONFIG,
        base_url: (process.env.BILLINGNESIA_BASE_URL || DEFAULT_SCRAPER_CONFIG.base_url).replace(/\/+$/, ""),
    };
}

/**
 * Menyimpan pembaruan konfigurasi scraper ke database Supabase setelah validasi SSRF.
 */
export async function updateScraperConfig(
    config: Partial<ScraperConfig>,
    updatedBy?: string
): Promise<{ success: boolean; data?: ScraperConfig; error?: string }> {
    try {
        const cleanBaseUrl = (config.base_url || DEFAULT_SCRAPER_CONFIG.base_url).replace(/\/+$/, "");

        // Validasi anti-SSRF sebelum menyimpan URL ke konfigurasi
        await validateExternalUrl(cleanBaseUrl, {
            allowHttp: process.env.ALLOW_HTTP_SCRAPER === "true",
        });

        const supabase = getSupabaseAdminClient();
        const payload: Record<string, unknown> = {
            target_name: config.target_name || "BILLINGNESIA",
            base_url: cleanBaseUrl,
            search_endpoint: config.search_endpoint || DEFAULT_SCRAPER_CONFIG.search_endpoint,
            dismantle_endpoint: config.dismantle_endpoint || DEFAULT_SCRAPER_CONFIG.dismantle_endpoint,
            detail_endpoint: config.detail_endpoint || DEFAULT_SCRAPER_CONFIG.detail_endpoint,
            ticket_detail_endpoint: config.ticket_detail_endpoint || DEFAULT_SCRAPER_CONFIG.ticket_detail_endpoint,
            timeout_ms: Math.min(Math.max(Number(config.timeout_ms) || 30000, 3000), 60000),
            request_interval_ms: Math.min(Math.max(Number(config.request_interval_ms) || 500, 100), 10000),
            is_active: config.is_active !== undefined ? config.is_active : true,
            updated_by: updatedBy || "Superadmin",
            updated_at: new Date().toISOString(),
        };

        const { data, error } = await supabase
            .from("scraper_configs")
            .upsert(payload, { onConflict: "target_name" })
            .select()
            .single();

        if (error) {
            throw error;
        }

        return { success: true, data };
    } catch (err: unknown) {
        console.error("Gagal menyimpan konfigurasi scraper ke DB:", err);
        return {
            success: false,
            error: err instanceof Error ? err.message : "Gagal menyimpan konfigurasi ke database.",
        };
    }
}

/**
 * Uji konektivitas ke Domain/Base URL Billingnesia dengan proteksi SSRF & TLS ketat.
 */
export async function testBillingnesiaConnection(baseUrl?: string): Promise<{
    reachable: boolean;
    latency_ms: number;
    status_code?: number;
    message: string;
}> {
    const rawTarget = (baseUrl || (await getActiveScraperConfig()).base_url).replace(/\/+$/, "");
    const startTime = Date.now();

    try {
        // Validasi anti-SSRF ketat (protokol HTTPS, blokir localhost & private IP)
        const { url: validatedUrl } = await validateExternalUrl(rawTarget, {
            allowHttp: process.env.ALLOW_HTTP_SCRAPER === "true",
        });

        const testEndpoint = `${validatedUrl.origin}/login`;
        const isHttps = validatedUrl.protocol === "https:";
        const port = validatedUrl.port ? Number(validatedUrl.port) : isHttps ? 443 : 80;
        const cachedCas = isHttps ? getCachedIntermediates(validatedUrl.hostname, port) : [];

        const probeConnection = (extraCas: string[]) =>
            new Promise<number>((resolve, reject) => {
                const client = isHttps ? https : http;
                const req = client.request(
                    testEndpoint,
                    {
                        method: "GET",
                        timeout: 10000,
                        agent: isHttps ? createStrictHttpsAgent(extraCas) : undefined,
                        headers: {
                            "User-Agent": "SynerixConnectionChecker/2.0",
                            Accept: "text/html,application/xhtml+xml",
                        },
                    },
                    (res) => {
                        // Tolak redirect ke host berbeda
                        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                            const redir = new URL(res.headers.location, testEndpoint);
                            if (redir.hostname.toLowerCase() !== validatedUrl.hostname.toLowerCase()) {
                                res.destroy();
                                reject(new Error("Redirect ke host berbeda diblokir demi keamanan."));
                                return;
                            }
                        }

                        // Batasi pembacaan body hanya sampai 256KB saat test koneksi
                        let received = 0;
                        res.on("data", (chunk: Buffer) => {
                            received += chunk.length;
                            if (received > 256 * 1024) {
                                res.destroy();
                            }
                        });
                        res.on("end", () => resolve(res.statusCode || 200));
                        res.on("close", () => resolve(res.statusCode || 200));
                    }
                );
                req.on("timeout", () => {
                    req.destroy();
                    reject(new Error("Koneksi timeout (>10 detik)."));
                });
                req.on("error", (err) => reject(err));
                req.end();
            });

        let statusCode: number;
        try {
            statusCode = await probeConnection(cachedCas);
        } catch (err) {
            if (isHttps && isIncompleteChainTlsError(err)) {
                const extraCas = await resolveAiaIntermediatesForHost(validatedUrl.hostname, port);
                if (extraCas.length > 0) {
                    statusCode = await probeConnection(extraCas);
                } else {
                    throw err;
                }
            } else {
                throw err;
            }
        }

        const latency = Date.now() - startTime;
        const reachable = statusCode < 500;
        const message = reachable
            ? `Koneksi berhasil! Server merespons dalam ${latency}ms (HTTP ${statusCode}).`
            : `Server merespons dengan kesalahan HTTP ${statusCode}.`;

        const supabase = getSupabaseAdminClient();
        await supabase
            .from("scraper_configs")
            .update({
                last_tested_at: new Date().toISOString(),
                last_test_status: reachable ? "SUCCESS" : "FAILED",
                last_test_message: message,
            })
            .eq("target_name", "BILLINGNESIA");

        return {
            reachable,
            latency_ms: latency,
            status_code: statusCode,
            message,
        };
    } catch (err: unknown) {
        const latency = Date.now() - startTime;
        const message = err instanceof Error ? err.message : "Jaringan tidak tersedia.";

        return {
            reachable: false,
            latency_ms: latency,
            message: `Uji koneksi gagal: ${message}`,
        };
    }
}
