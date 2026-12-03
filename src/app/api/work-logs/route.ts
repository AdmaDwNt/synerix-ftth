import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { requireApiAuth, recordStealthAuditLog } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "work_logs", action: "read" });
        if (errorResponse) return errorResponse;

        const { searchParams } = new URL(req.url);
        const memberFilter = (searchParams.get("member") || "ALL").trim();

        const supabase = getSupabaseAdminClient();
        let query = supabase
            .from("work_logs")
            .select("*")
            .order("created_at", { ascending: false });

        // Isolasi data work_logs: non-superadmin hanya bisa membaca log miliknya sendiri
        if (auth.user.role !== "superadmin") {
            query = query.or(
                `user_id.eq.${auth.user.id},created_by_username.eq.${auth.user.username}`
            );
        } else if (memberFilter === "ME") {
            query = query.or(
                `user_id.eq.${auth.user.id},created_by_username.eq.${auth.user.username}`
            );
        } else if (memberFilter !== "ALL") {
            query = query.eq("created_by_username", memberFilter);
        }

        const { data, error } = await query;
        if (error) {
            return NextResponse.json({ success: false, error: error.message }, { status: 500 });
        }

        return NextResponse.json({ success: true, data: data || [] });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal memuat log pekerjaan." },
            { status: 500 }
        );
    }
}

export async function POST(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "work_logs", action: "write" });
        if (errorResponse) return errorResponse;

        const body = await req.json();
        const title = typeof body.title === "string" ? body.title.trim() : "";
        const caseDescription = typeof body.case_description === "string" ? body.case_description : "";

        if (!title) {
            return NextResponse.json({ success: false, error: "Judul pekerjaan wajib diisi." }, { status: 400 });
        }

        // Kepemilikan dipaksa ke user aktif (kecuali Superadmin melakukan undo log user tertentu)
        const ownerUserId =
            auth.user.role === "superadmin" && typeof body.user_id === "string" && body.user_id
                ? body.user_id
                : auth.user.id;
        const ownerUsername =
            auth.user.role === "superadmin" &&
            typeof body.created_by_username === "string" &&
            body.created_by_username
                ? body.created_by_username
                : auth.user.username;

        const payload = {
            ...(typeof body.id === "string" && body.id.trim() ? { id: body.id.trim() } : {}),
            title,
            category: typeof body.category === "string" && body.category.trim() ? body.category.trim() : "MAINTENANCE_RETAIL",
            case_description: caseDescription,
            resolution: typeof body.resolution === "string" ? body.resolution : "",
            optical_power_in:
                typeof body.optical_power_in === "number" ? body.optical_power_in : null,
            optical_power_out:
                typeof body.optical_power_out === "number" ? body.optical_power_out : null,
            status: typeof body.status === "string" && body.status.trim() ? body.status.trim() : "DONE",
            latitude: typeof body.latitude === "number" ? body.latitude : null,
            longitude: typeof body.longitude === "number" ? body.longitude : null,
            user_id: ownerUserId,
            created_by_username: ownerUsername,
            related_dismantle_id:
                typeof body.related_dismantle_id === "string" ? body.related_dismantle_id : null,
            related_ticket_id:
                typeof body.related_ticket_id === "string" ? body.related_ticket_id : null,
            created_at:
                typeof body.created_at === "string" && body.created_at
                    ? body.created_at
                    : new Date().toISOString(),
            updated_at: new Date().toISOString(),
        };

        const supabase = getSupabaseAdminClient();
        const { data, error } = await supabase
            .from("work_logs")
            .insert([payload])
            .select()
            .single();

        if (error || !data) {
            return NextResponse.json(
                { success: false, error: error?.message || "Gagal menyimpan log pekerjaan." },
                { status: 500 }
            );
        }

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "CREATE_WORK_LOG",
            targetId: String(data.id),
            category: "DATA_ACTIVITY",
            details: { title: data.title, category: data.category },
            ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
            userAgent: req.headers.get("user-agent") || "unknown",
        });

        return NextResponse.json({ success: true, data });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal menyimpan log pekerjaan." },
            { status: 500 }
        );
    }
}
