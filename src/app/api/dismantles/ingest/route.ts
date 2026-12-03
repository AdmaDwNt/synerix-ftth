import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { getCurrentUser, recordStealthAuditLog, SynerixUser } from "@/lib/auth/session";
import { canAccessResource } from "@/lib/auth/permissions";
import { verifyIngestToken } from "@/lib/services/ingestTokenService";
import { getActiveScraperConfig } from "@/lib/services/scraperConfigService";

async function buildCorsHeaders(req: NextRequest): Promise<Record<string, string>> {
    const requestOrigin = req.headers.get("origin");
    const baseHeaders: Record<string, string> = {
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization, x-synerix-ingest-token, x-synerix-ingest-secret",
        Vary: "Origin",
    };

    if (!requestOrigin) {
        return baseHeaders;
    }

    try {
        const parsedOrigin = new URL(requestOrigin).origin;
        const allowedOrigins = new Set<string>([req.nextUrl.origin]);

        if (process.env.NEXT_PUBLIC_APP_URL) {
            try {
                allowedOrigins.add(new URL(process.env.NEXT_PUBLIC_APP_URL).origin);
            } catch {
                // Abaikan URL env tidak valid
            }
        }
        if (process.env.BILLINGNESIA_BASE_URL) {
            try {
                allowedOrigins.add(new URL(process.env.BILLINGNESIA_BASE_URL).origin);
            } catch {
                // Abaikan URL env tidak valid
            }
        }
        if (process.env.ALLOWED_INGEST_ORIGINS) {
            for (const entry of process.env.ALLOWED_INGEST_ORIGINS.split(",")) {
                const trimmed = entry.trim();
                if (!trimmed) continue;
                try {
                    allowedOrigins.add(new URL(trimmed).origin);
                } catch {
                    // Abaikan entry tidak valid
                }
            }
        }

        const scraperConfig = await getActiveScraperConfig().catch(() => null);
        if (scraperConfig?.base_url) {
            try {
                allowedOrigins.add(new URL(scraperConfig.base_url).origin);
            } catch {
                // Abaikan URL config tidak valid
            }
        }

        if (allowedOrigins.has(parsedOrigin)) {
            baseHeaders["Access-Control-Allow-Origin"] = parsedOrigin;
        }
    } catch {
        // Origin header tidak valid; tidak menambahkan Allow-Origin
    }

    return baseHeaders;
}

// Handler untuk Preflight Request CORS
export async function OPTIONS(req: NextRequest) {
    const corsHeaders = await buildCorsHeaders(req);
    return new NextResponse(null, {
        status: 204,
        headers: corsHeaders,
    });
}

// Helper untuk generate kode cluster otomatis berbasis tanggal hari ini (e.g. O-04 untuk 4 Oktober)
function generateAutoClusterTag(): string {
    const now = new Date();
    const day = String(now.getDate()).padStart(2, "0");
    const month = now.getMonth() + 1; // 1 - 12

    // Inisial bulan: J, F, M, A, MEI, JUN, JUL, AG, S, O, N, D
    const monthPrefixes: Record<number, string> = {
        1: "J",
        2: "F",
        3: "M",
        4: "A",
        5: "MEI",
        6: "JUN",
        7: "JUL",
        8: "AG",
        9: "S",
        10: "O",
        11: "N",
        12: "D",
    };

    const prefix = monthPrefixes[month] || "CL";
    return `${prefix}-${day}`;
}

function extractIngestToken(req: NextRequest): string | null {
    const headerToken = req.headers.get("x-synerix-ingest-token")?.trim();
    if (headerToken) return headerToken;

    const authHeader = req.headers.get("authorization")?.trim();
    if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
        return authHeader.slice(7).trim();
    }

    const legacyHeader = req.headers.get("x-synerix-ingest-secret")?.trim();
    if (legacyHeader) return legacyHeader;

    return null;
}

export async function POST(req: NextRequest) {
    const corsHeaders = await buildCorsHeaders(req);

    try {
        // 1. Autentikasi: Token Ingest Per-User (Bookmarklet) atau Sesi Login Aktif
        let actorUser: SynerixUser | null = null;
        let authMethod: "ingest_token" | "session" = "ingest_token";

        const rawIngestToken = extractIngestToken(req);
        if (rawIngestToken) {
            const verification = await verifyIngestToken(rawIngestToken);
            if (!verification.valid || !verification.user) {
                return NextResponse.json(
                    { success: false, error: verification.error || "Token ingest tidak valid." },
                    { status: 401, headers: corsHeaders }
                );
            }
            actorUser = verification.user;
            authMethod = "ingest_token";
        } else {
            const session = await getCurrentUser();
            if (!session) {
                return NextResponse.json(
                    {
                        success: false,
                        error: "Autentikasi wajib: sertakan x-synerix-ingest-token yang valid atau sesi login aktif.",
                    },
                    { status: 401, headers: corsHeaders }
                );
            }
            actorUser = session.user;
            authMethod = "session";
        }

        if (!canAccessResource(actorUser, "dismantles", "write")) {
            return NextResponse.json(
                { success: false, error: "Akun tidak memiliki izin untuk menambah/mengubah data dismantle." },
                { status: 403, headers: corsHeaders }
            );
        }

        // 2. Parse JSON Payload
        const body = await req.json();
        const {
            ticket_id,
            customer_id,
            customer_name,
            phone_number,
            address,
            latitude,
            longitude,
            unpaid_amount,
            billing_url,
            device_type,
            cluster_name,
            notes,
        } = body;

        // Validasi minimal: Wajib memiliki nomor tiket atau ID pelanggan
        if (!ticket_id && !customer_id) {
            return NextResponse.json(
                { success: false, error: "ticket_id atau customer_id wajib disertakan" },
                { status: 400, headers: corsHeaders }
            );
        }

        const supabase = getSupabaseAdminClient();

        // 3. Normalisasi Nilai Default
        const cleanTicketId = ticket_id ? String(ticket_id).trim().toUpperCase() : null;
        const cleanCustomerId = customer_id ? String(customer_id).trim() : cleanTicketId || "UNKNOWN-CID";
        const cleanCustomerName = customer_name ? String(customer_name).trim() : "Pelanggan " + cleanCustomerId;
        const cleanAddress = address ? String(address).trim() : "Alamat belum tercatat di Billingnesia";
        const cleanCluster =
            typeof cluster_name === "string" && cluster_name.trim() !== ""
                ? cluster_name.trim()
                : generateAutoClusterTag();
        const cleanUnpaid = typeof unpaid_amount === "number" ? unpaid_amount : Number(unpaid_amount) || 0;

        // Koordinat default (Area Operasional Banyumas / Purwokerto) jika GPS belum disetel
        const parsedLat = typeof latitude === "number" ? latitude : parseFloat(latitude);
        const parsedLng = typeof longitude === "number" ? longitude : parseFloat(longitude);
        const finalLat = !isNaN(parsedLat) && parsedLat !== 0 ? parsedLat : -7.4243;
        const finalLng = !isNaN(parsedLng) && parsedLng !== 0 ? parsedLng : 109.2301;

        // 4. Cek apakah tiket sudah pernah ada di database (Idempotent UPSERT)
        let existingTask = null;
        if (cleanTicketId) {
            const { data } = await supabase
                .from("dismantle_tasks")
                .select("id, status, ticket_id, cluster_name")
                .eq("ticket_id", cleanTicketId)
                .maybeSingle();

            existingTask = data;
        }

        const clientIp = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
        const userAgent = req.headers.get("user-agent") || "unknown";

        if (existingTask) {
            // Update data yang ada tanpa menimpa progres status pengerjaan teknisi
            const updatePayload: Record<string, unknown> = {
                customer_name: cleanCustomerName,
                address: cleanAddress,
                unpaid_amount: cleanUnpaid,
                billing_url: billing_url || undefined,
                updated_at: new Date().toISOString(),
            };

            if (phone_number) updatePayload.phone_number = phone_number;
            if (finalLat !== -7.4243) updatePayload.latitude = finalLat;
            if (finalLng !== 109.2301) updatePayload.longitude = finalLng;

            const { data: updated, error: updateError } = await supabase
                .from("dismantle_tasks")
                .update(updatePayload)
                .eq("id", existingTask.id)
                .select()
                .single();

            if (updateError) {
                return NextResponse.json(
                    { success: false, error: updateError.message },
                    { status: 500, headers: corsHeaders }
                );
            }

            await recordStealthAuditLog({
                userId: actorUser.id,
                username: actorUser.username,
                actionType: "INGEST_DISMANTLE_UPSERT",
                targetId: String(updated.id),
                category: "DATA_ACTIVITY",
                details: { ticket_id: updated.ticket_id, customer_id: cleanCustomerId, authMethod },
                ipAddress: clientIp,
                userAgent,
            });

            return NextResponse.json(
                {
                    success: true,
                    message: "Data dismantle berhasil diperbarui (UPSERT)",
                    data: {
                        id: updated.id,
                        ticket_id: updated.ticket_id,
                        customer_name: updated.customer_name,
                        cluster_name: updated.cluster_name,
                        unpaid_amount: updated.unpaid_amount,
                        status: updated.status,
                    },
                },
                { status: 200, headers: corsHeaders }
            );
        }

        // 5. Jika data baru, lakukan INSERT
        const insertPayload = {
            ticket_id: cleanTicketId,
            customer_id: cleanCustomerId,
            customer_name: cleanCustomerName,
            phone_number: phone_number || null,
            address: cleanAddress,
            cluster_name: cleanCluster,
            latitude: finalLat,
            longitude: finalLng,
            status: "QUEUE",
            device_type: device_type || "ONT ZTE F609",
            accessories: ["ADAPTOR", "PATCHCORD"],
            unpaid_amount: cleanUnpaid,
            billing_url: billing_url || null,
            auto_ingested: true,
            failure_reason: notes || null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        };

        const { data: inserted, error: insertError } = await supabase
            .from("dismantle_tasks")
            .insert([insertPayload])
            .select()
            .single();

        if (insertError) {
            return NextResponse.json(
                { success: false, error: insertError.message },
                { status: 500, headers: corsHeaders }
            );
        }

        await recordStealthAuditLog({
            userId: actorUser.id,
            username: actorUser.username,
            actionType: "INGEST_DISMANTLE_CREATE",
            targetId: String(inserted.id),
            category: "DATA_ACTIVITY",
            details: { ticket_id: inserted.ticket_id, customer_id: cleanCustomerId, authMethod },
            ipAddress: clientIp,
            userAgent,
        });

        return NextResponse.json(
            {
                success: true,
                message: "Tugas dismantle baru berhasil ditambahkan",
                data: {
                    id: inserted.id,
                    ticket_id: inserted.ticket_id,
                    customer_name: inserted.customer_name,
                    cluster_name: inserted.cluster_name,
                    unpaid_amount: inserted.unpaid_amount,
                    status: inserted.status,
                },
            },
            { status: 200, headers: corsHeaders }
        );
    } catch (err: unknown) {
        const errorMessage = err instanceof Error ? err.message : "Terjadi kesalahan internal server";
        return NextResponse.json(
            { success: false, error: errorMessage },
            { status: 500, headers: corsHeaders }
        );
    }
}
