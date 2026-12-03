import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { requireApiAuth, recordStealthAuditLog } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

function isOwner(record: { user_id?: string | null; created_by_username?: string | null }, user: { id: string; username: string }) {
    if (record.user_id && record.user_id === user.id) return true;
    if (!record.user_id && record.created_by_username === user.username) return true;
    if (record.created_by_username && record.created_by_username === user.username && !record.user_id) return true;
    return false;
}

export async function PATCH(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "work_logs", action: "write" });
        if (errorResponse) return errorResponse;

        const { id } = await context.params;
        if (!id) {
            return NextResponse.json({ success: false, error: "ID work log wajib diisi." }, { status: 400 });
        }

        const supabase = getSupabaseAdminClient();
        const { data: existing, error: fetchErr } = await supabase
            .from("work_logs")
            .select("id, user_id, created_by_username")
            .eq("id", id)
            .maybeSingle();

        if (fetchErr) {
            return NextResponse.json({ success: false, error: fetchErr.message }, { status: 500 });
        }
        if (!existing) {
            return NextResponse.json({ success: false, error: "Data pekerjaan tidak ditemukan." }, { status: 404 });
        }

        if (auth.user.role !== "superadmin" && !isOwner(existing, auth.user)) {
            return NextResponse.json(
                { success: false, error: "Anda tidak memiliki izin mengubah log pekerjaan milik pengguna lain." },
                { status: 403 }
            );
        }

        const body = await req.json();
        const updatePayload: Record<string, unknown> = {
            updated_at: new Date().toISOString(),
        };
        if (typeof body.title === "string") updatePayload.title = body.title.trim();
        if (typeof body.category === "string") updatePayload.category = body.category;
        if (typeof body.case_description === "string") updatePayload.case_description = body.case_description.trim();
        if (typeof body.resolution === "string") updatePayload.resolution = body.resolution.trim();
        if (body.optical_power_in !== undefined) updatePayload.optical_power_in = body.optical_power_in;
        if (body.optical_power_out !== undefined) updatePayload.optical_power_out = body.optical_power_out;
        if (typeof body.status === "string") updatePayload.status = body.status;
        if (body.latitude !== undefined) updatePayload.latitude = body.latitude;
        if (body.longitude !== undefined) updatePayload.longitude = body.longitude;

        const { data, error } = await supabase
            .from("work_logs")
            .update(updatePayload)
            .eq("id", id)
            .select()
            .single();

        if (error) {
            return NextResponse.json({ success: false, error: error.message }, { status: 500 });
        }

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "UPDATE_WORK_LOG",
            targetId: id,
            category: "DATA_ACTIVITY",
            details: { title: data.title, status: data.status },
            ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
            userAgent: req.headers.get("user-agent") || "unknown",
        });

        return NextResponse.json({ success: true, data });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal memperbarui log pekerjaan." },
            { status: 500 }
        );
    }
}

export async function DELETE(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "work_logs", action: "delete" });
        if (errorResponse) return errorResponse;

        const { id } = await context.params;
        if (!id) {
            return NextResponse.json({ success: false, error: "ID work log wajib diisi." }, { status: 400 });
        }

        const supabase = getSupabaseAdminClient();
        const { data: existing, error: fetchErr } = await supabase
            .from("work_logs")
            .select("id, title, user_id, created_by_username")
            .eq("id", id)
            .maybeSingle();

        if (fetchErr) {
            return NextResponse.json({ success: false, error: fetchErr.message }, { status: 500 });
        }
        if (!existing) {
            return NextResponse.json({ success: false, error: "Data pekerjaan tidak ditemukan." }, { status: 404 });
        }

        if (auth.user.role !== "superadmin" && !isOwner(existing, auth.user)) {
            return NextResponse.json(
                { success: false, error: "Anda tidak memiliki izin menghapus log pekerjaan milik pengguna lain." },
                { status: 403 }
            );
        }

        const { error: deleteErr } = await supabase.from("work_logs").delete().eq("id", id);
        if (deleteErr) {
            return NextResponse.json({ success: false, error: deleteErr.message }, { status: 500 });
        }

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "DELETE_WORK_LOG",
            targetId: id,
            category: "DATA_ACTIVITY",
            details: { title: existing.title },
            ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
            userAgent: req.headers.get("user-agent") || "unknown",
        });

        return NextResponse.json({ success: true });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal menghapus log pekerjaan." },
            { status: 500 }
        );
    }
}
