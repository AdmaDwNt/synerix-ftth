import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { requireApiAuth, recordStealthAuditLog } from "@/lib/auth/session";
import { syncDismantleToWorkLogs } from "@/lib/services/dismantleWorkLogSync";
import { DismantleTask } from "@/lib/types/dismantle";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
    try {
        const { errorResponse } = await requireApiAuth({ resource: "dismantles", action: "read" });
        if (errorResponse) return errorResponse;

        const { searchParams } = new URL(req.url);
        const customerId = searchParams.get("customerId")?.trim();
        const limitParam = searchParams.get("limit");

        const supabase = getSupabaseAdminClient();
        let query = supabase
            .from("dismantle_tasks")
            .select("*")
            .order("created_at", { ascending: false });

        if (customerId) {
            query = query.eq("customer_id", customerId);
        }
        if (limitParam) {
            const parsedLimit = Math.min(Math.max(Number(limitParam) || 50, 1), 200);
            query = query.limit(parsedLimit);
        }

        const { data, error } = await query;
        if (error) {
            return NextResponse.json({ success: false, error: error.message }, { status: 500 });
        }

        return NextResponse.json({ success: true, data: data || [] });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal memuat tugas dismantle." },
            { status: 500 }
        );
    }
}

export async function POST(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "dismantles", action: "write" });
        if (errorResponse) return errorResponse;

        const body = await req.json();
        const isBatch = Array.isArray(body.items);
        const rowsInput = isBatch ? (body.items as Record<string, unknown>[]) : [body as Record<string, unknown>];

        if (rowsInput.length === 0) {
            return NextResponse.json({ success: false, error: "Minimal satu data dismantle wajib disertakan." }, { status: 400 });
        }

        const nowIso = new Date().toISOString();
        const sanitizedRows = rowsInput.map((item) => ({
            ...(typeof item.id === "string" && item.id.trim() ? { id: item.id.trim() } : {}),
            customer_id: String(item.customer_id || "").trim(),
            customer_name: String(item.customer_name || "").trim(),
            phone_number: item.phone_number ? String(item.phone_number).trim() : null,
            address: String(item.address || "").trim(),
            cluster_name: String(item.cluster_name || "Umum").trim(),
            parent_odp_name: item.parent_odp_name ? String(item.parent_odp_name).trim() : null,
            device_type: String(item.device_type || "ONT ZTE F609").trim(),
            latitude: Number(item.latitude) || -7.8231,
            longitude: Number(item.longitude) || 111.9174,
            status: String(item.status || "QUEUE"),
            ticket_id: item.ticket_id ? String(item.ticket_id).trim() : null,
            unpaid_amount: Number(item.unpaid_amount) || 0,
            billing_url: item.billing_url ? String(item.billing_url).trim() : null,
            accessories: Array.isArray(item.accessories) ? item.accessories : ["ADAPTOR", "PATCHCORD"],
            handover_status: Boolean(item.handover_status),
            created_at: typeof item.created_at === "string" && item.created_at ? item.created_at : nowIso,
            updated_at: nowIso,
        }));

        for (const row of sanitizedRows) {
            if (!row.customer_name || !row.address) {
                return NextResponse.json(
                    { success: false, error: "Nama pelanggan dan alamat wajib diisi untuk setiap baris dismantle." },
                    { status: 400 }
                );
            }
        }

        const supabase = getSupabaseAdminClient();
        const { data, error } = await supabase
            .from("dismantle_tasks")
            .insert(sanitizedRows)
            .select();

        if (error || !data) {
            return NextResponse.json(
                { success: false, error: error?.message || "Gagal menyimpan data dismantle." },
                { status: 500 }
            );
        }

        // Sinkronkan ke work_logs dengan identitas aktor yang sah jika bukan batch import tanpa tiket
        const shouldSync = body.syncWorkLogs !== false;
        if (shouldSync) {
            for (const task of data) {
                await syncDismantleToWorkLogs(task as DismantleTask, supabase, {
                    id: auth.user.id,
                    username: auth.user.username,
                });
            }
        }

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: isBatch ? "BULK_CREATE_DISMANTLE" : "CREATE_DISMANTLE",
            targetId: data.length === 1 ? String(data[0].id) : undefined,
            category: "DATA_ACTIVITY",
            details: { count: data.length, firstCustomer: data[0]?.customer_name },
            ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
            userAgent: req.headers.get("user-agent") || "unknown",
        });

        return NextResponse.json({
            success: true,
            data: isBatch ? data : data[0],
        });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal membuat tugas dismantle." },
            { status: 500 }
        );
    }
}
