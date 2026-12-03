import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { requireApiAuth, recordStealthAuditLog } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
    try {
        const { errorResponse } = await requireApiAuth({ resource: "shifts", action: "read" });
        if (errorResponse) return errorResponse;

        const { searchParams } = new URL(req.url);
        const monthYear = searchParams.get("monthYear")?.trim();
        const supabase = getSupabaseAdminClient();

        let rosterQuery = supabase.from("shift_rosters").select("*");
        if (monthYear) {
            rosterQuery = rosterQuery.eq("month_year", monthYear);
        }

        const [rostersRes, leavesRes] = await Promise.all([
            rosterQuery,
            supabase.from("shift_leave_requests").select("*").order("created_at", { ascending: false }),
        ]);

        if (rostersRes.error) {
            return NextResponse.json({ success: false, error: rostersRes.error.message }, { status: 500 });
        }
        if (leavesRes.error) {
            return NextResponse.json({ success: false, error: leavesRes.error.message }, { status: 500 });
        }

        return NextResponse.json({
            success: true,
            data: {
                rosters: rostersRes.data || [],
                leaves: leavesRes.data || [],
            },
        });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal memuat data shift & cuti." },
            { status: 500 }
        );
    }
}

export async function POST(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "shifts", action: "write" });
        if (errorResponse) return errorResponse;

        const body = await req.json();
        const entity = body.entity;
        const supabase = getSupabaseAdminClient();
        const clientIp = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
        const userAgent = req.headers.get("user-agent") || "unknown";

        if (entity === "roster_upsert") {
            const rows = Array.isArray(body.rows) ? body.rows : body.row ? [body.row] : [];
            if (rows.length === 0) {
                return NextResponse.json({ success: false, error: "Data jadwal shift wajib diisi." }, { status: 400 });
            }

            const { data, error } = await supabase
                .from("shift_rosters")
                .upsert(rows, { onConflict: "month_year,group_name,employee_name" })
                .select();

            if (error) {
                return NextResponse.json({ success: false, error: error.message }, { status: 500 });
            }

            await recordStealthAuditLog({
                userId: auth.user.id,
                username: auth.user.username,
                actionType: "UPSERT_SHIFT_ROSTER",
                category: "DATA_ACTIVITY",
                details: { count: rows.length, month_year: rows[0]?.month_year },
                ipAddress: clientIp,
                userAgent,
            });

            return NextResponse.json({ success: true, data: data || rows });
        }

        if (entity === "leave_create") {
            const p = body.payload || {};
            if (!p.employee_name || !p.start_date || !p.end_date || !p.reason) {
                return NextResponse.json(
                    { success: false, error: "Nama personel, tanggal mulai/selesai, dan alasan wajib diisi." },
                    { status: 400 }
                );
            }

            const payload = {
                ...(typeof p.id === "string" && p.id.trim() ? { id: p.id.trim() } : {}),
                request_type: String(p.request_type || "CUTI"),
                employee_name: String(p.employee_name).trim().toUpperCase(),
                group_name: String(p.group_name || "NAMA TEKNISI"),
                start_date: String(p.start_date),
                end_date: String(p.end_date),
                reason: String(p.reason).trim(),
                status: "PENDING",
            };

            const { data, error } = await supabase
                .from("shift_leave_requests")
                .insert(payload)
                .select()
                .single();

            if (error || !data) {
                return NextResponse.json(
                    { success: false, error: error?.message || "Gagal menyimpan pengajuan cuti." },
                    { status: 500 }
                );
            }

            await recordStealthAuditLog({
                userId: auth.user.id,
                username: auth.user.username,
                actionType: "CREATE_LEAVE_REQUEST",
                targetId: String(data.id),
                category: "DATA_ACTIVITY",
                details: { employee_name: payload.employee_name, request_type: payload.request_type },
                ipAddress: clientIp,
                userAgent,
            });

            return NextResponse.json({ success: true, data });
        }

        return NextResponse.json({ success: false, error: "Entity POST shifts tidak dikenali." }, { status: 400 });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal menyimpan data shift." },
            { status: 500 }
        );
    }
}

export async function PATCH(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "shifts", action: "write" });
        if (errorResponse) return errorResponse;

        const body = await req.json();
        const { entity, id, status } = body;

        if (entity === "leave_status") {
            if (auth.user.role !== "superadmin") {
                return NextResponse.json(
                    { success: false, error: "Hanya Superadmin yang dapat menyetujui atau menolak pengajuan cuti." },
                    { status: 403 }
                );
            }
            if (!id || (status !== "APPROVED" && status !== "REJECTED" && status !== "PENDING")) {
                return NextResponse.json({ success: false, error: "ID dan status cuti tidak valid." }, { status: 400 });
            }

            const supabase = getSupabaseAdminClient();
            const { data, error } = await supabase
                .from("shift_leave_requests")
                .update({ status, updated_at: new Date().toISOString() })
                .eq("id", id)
                .select()
                .maybeSingle();

            if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
            if (!data) return NextResponse.json({ success: false, error: "Pengajuan cuti tidak ditemukan." }, { status: 404 });

            await recordStealthAuditLog({
                userId: auth.user.id,
                username: auth.user.username,
                actionType: "UPDATE_LEAVE_STATUS",
                targetId: String(id),
                category: "DATA_ACTIVITY",
                details: { status, employee_name: data.employee_name },
                ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
                userAgent: req.headers.get("user-agent") || "unknown",
            });

            return NextResponse.json({ success: true, data });
        }

        return NextResponse.json({ success: false, error: "Entity PATCH shifts tidak dikenali." }, { status: 400 });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal memperbarui status cuti." },
            { status: 500 }
        );
    }
}

export async function DELETE(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "shifts", action: "delete" });
        if (errorResponse) return errorResponse;

        const { searchParams } = new URL(req.url);
        const entity = searchParams.get("entity");
        const id = searchParams.get("id");
        const supabase = getSupabaseAdminClient();

        if (entity === "roster") {
            let deletedCount = 0;
            if (id) {
                const { data, error } = await supabase.from("shift_rosters").delete().eq("id", id).select();
                if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
                deletedCount = data?.length || 0;
            }
            if (deletedCount === 0) {
                const monthYear = searchParams.get("monthYear");
                const groupName = searchParams.get("groupName");
                const employeeName = searchParams.get("employeeName");
                if (monthYear && groupName && employeeName) {
                    const { error } = await supabase
                        .from("shift_rosters")
                        .delete()
                        .match({
                            month_year: monthYear,
                            group_name: groupName,
                            employee_name: employeeName,
                        });
                    if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
                }
            }

            await recordStealthAuditLog({
                userId: auth.user.id,
                username: auth.user.username,
                actionType: "DELETE_SHIFT_ROSTER",
                targetId: id || undefined,
                category: "DATA_ACTIVITY",
                ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
                userAgent: req.headers.get("user-agent") || "unknown",
            });
            return NextResponse.json({ success: true });
        }

        if (entity === "leave") {
            if (!id) return NextResponse.json({ success: false, error: "ID wajib diisi." }, { status: 400 });
            const { error } = await supabase.from("shift_leave_requests").delete().eq("id", id);
            if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

            await recordStealthAuditLog({
                userId: auth.user.id,
                username: auth.user.username,
                actionType: "DELETE_LEAVE_REQUEST",
                targetId: id,
                category: "DATA_ACTIVITY",
                ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
                userAgent: req.headers.get("user-agent") || "unknown",
            });
            return NextResponse.json({ success: true });
        }

        return NextResponse.json({ success: false, error: "Entity DELETE shifts tidak dikenali." }, { status: 400 });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal menghapus data shift." },
            { status: 500 }
        );
    }
}
