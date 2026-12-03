import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { requireApiAuth, recordStealthAuditLog } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

const OVERTIME_RATE_PER_HOUR = 30000;

export async function GET(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "overtime", action: "read" });
        if (errorResponse) return errorResponse;

        const { searchParams } = new URL(req.url);
        const memberFilter = (searchParams.get("member") || "ALL").trim();

        const supabase = getSupabaseAdminClient();
        let query = supabase
            .from("overtime_logs")
            .select("*")
            .order("overtime_date", { ascending: false })
            .order("created_at", { ascending: false });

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
            { success: false, error: err instanceof Error ? err.message : "Gagal memuat data lembur." },
            { status: 500 }
        );
    }
}

export async function POST(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "overtime", action: "write" });
        if (errorResponse) return errorResponse;

        const body = await req.json();
        const overtimeDate = typeof body.overtime_date === "string" ? body.overtime_date.trim() : "";
        const workDescription = typeof body.work_description === "string" ? body.work_description.trim() : "";
        const totalHours = Number(body.total_hours);

        if (!overtimeDate || !workDescription) {
            return NextResponse.json(
                { success: false, error: "Tanggal dan uraian pekerjaan lembur wajib diisi." },
                { status: 400 }
            );
        }

        if (!Number.isFinite(totalHours) || totalHours <= 0 || totalHours > 24) {
            return NextResponse.json(
                { success: false, error: "Total jam lembur harus antara 0.5 hingga 24 jam." },
                { status: 400 }
            );
        }

        const payload = {
            user_id: auth.user.id,
            created_by_username: auth.user.username,
            ticket_number:
                typeof body.ticket_number === "string" && body.ticket_number.trim()
                    ? body.ticket_number.trim()
                    : "LAINNYA",
            overtime_date: overtimeDate,
            start_time:
                typeof body.start_time === "string" && body.start_time.trim()
                    ? body.start_time.trim()
                    : "18:00 WIB",
            end_time:
                typeof body.end_time === "string" && body.end_time.trim()
                    ? body.end_time.trim()
                    : "21:00 WIB",
            total_hours: totalHours,
            work_description: workDescription,
            incentive_estimate: Math.round(totalHours * OVERTIME_RATE_PER_HOUR),
            status: "PENDING",
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        };

        const supabase = getSupabaseAdminClient();
        const { data, error } = await supabase
            .from("overtime_logs")
            .insert([payload])
            .select()
            .single();

        if (error || !data) {
            return NextResponse.json(
                { success: false, error: error?.message || "Gagal menyimpan pengajuan lembur." },
                { status: 500 }
            );
        }

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "CREATE_OVERTIME_LOG",
            targetId: String(data.id),
            category: "DATA_ACTIVITY",
            details: { overtime_date: overtimeDate, total_hours: totalHours, ticket_number: payload.ticket_number },
            ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
            userAgent: req.headers.get("user-agent") || "unknown",
        });

        return NextResponse.json({ success: true, data });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal menyimpan pengajuan lembur." },
            { status: 500 }
        );
    }
}
