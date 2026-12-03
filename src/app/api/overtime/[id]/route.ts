import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { requireApiAuth, recordStealthAuditLog } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function PATCH(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "overtime", action: "manage" });
        if (errorResponse) return errorResponse;

        if (auth.user.role !== "superadmin") {
            return NextResponse.json(
                { success: false, error: "Hanya Superadmin yang dapat menyetujui atau menolak lembur." },
                { status: 403 }
            );
        }

        const { id } = await context.params;
        if (!id) {
            return NextResponse.json({ success: false, error: "ID lembur wajib diisi." }, { status: 400 });
        }

        const body = await req.json();
        const status = body.status;
        if (status !== "APPROVED" && status !== "REJECTED" && status !== "PENDING") {
            return NextResponse.json({ success: false, error: "Status lembur tidak valid." }, { status: 400 });
        }

        const supabase = getSupabaseAdminClient();
        const { data, error } = await supabase
            .from("overtime_logs")
            .update({
                status,
                reviewed_by: auth.user.id,
                reviewed_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
            })
            .eq("id", id)
            .select()
            .maybeSingle();

        if (error) {
            return NextResponse.json({ success: false, error: error.message }, { status: 500 });
        }
        if (!data) {
            return NextResponse.json({ success: false, error: "Data lembur tidak ditemukan." }, { status: 404 });
        }

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "REVIEW_OVERTIME_LOG",
            targetId: id,
            category: "DATA_ACTIVITY",
            details: { status, owner: data.created_by_username },
            ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
            userAgent: req.headers.get("user-agent") || "unknown",
        });

        return NextResponse.json({ success: true, data });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal memperbarui status lembur." },
            { status: 500 }
        );
    }
}

export async function DELETE(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "overtime", action: "delete" });
        if (errorResponse) return errorResponse;

        const { id } = await context.params;
        if (!id) {
            return NextResponse.json({ success: false, error: "ID lembur wajib diisi." }, { status: 400 });
        }

        const supabase = getSupabaseAdminClient();
        const { data: existing, error: fetchErr } = await supabase
            .from("overtime_logs")
            .select("id, user_id, created_by_username, status")
            .eq("id", id)
            .maybeSingle();

        if (fetchErr) {
            return NextResponse.json({ success: false, error: fetchErr.message }, { status: 500 });
        }
        if (!existing) {
            return NextResponse.json({ success: false, error: "Data lembur tidak ditemukan." }, { status: 404 });
        }

        const isOwner = existing.user_id === auth.user.id || existing.created_by_username === auth.user.username;
        if (auth.user.role !== "superadmin" && (!isOwner || existing.status !== "PENDING")) {
            return NextResponse.json(
                { success: false, error: "Anda hanya dapat menghapus pengajuan lembur milik sendiri yang masih PENDING." },
                { status: 403 }
            );
        }

        const { error: deleteErr } = await supabase.from("overtime_logs").delete().eq("id", id);
        if (deleteErr) {
            return NextResponse.json({ success: false, error: deleteErr.message }, { status: 500 });
        }

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "DELETE_OVERTIME_LOG",
            targetId: id,
            category: "DATA_ACTIVITY",
            ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
            userAgent: req.headers.get("user-agent") || "unknown",
        });

        return NextResponse.json({ success: true });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal menghapus pengajuan lembur." },
            { status: 500 }
        );
    }
}
