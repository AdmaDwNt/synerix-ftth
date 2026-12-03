import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { requireApiAuth, recordStealthAuditLog } from "@/lib/auth/session";
import { syncDismantleToWorkLogs } from "@/lib/services/dismantleWorkLogSync";
import { DismantleTask } from "@/lib/types/dismantle";

export const dynamic = "force-dynamic";

export async function GET(
    _request: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { errorResponse } = await requireApiAuth({ resource: "dismantles", action: "read" });
        if (errorResponse) return errorResponse;

        const { id } = await context.params;
        if (!id) {
            return NextResponse.json({ success: false, error: "Task ID is required" }, { status: 400 });
        }

        const supabase = getSupabaseAdminClient();
        const { data, error } = await supabase
            .from("dismantle_tasks")
            .select("*")
            .eq("id", id)
            .maybeSingle();

        if (error) {
            return NextResponse.json({ success: false, error: error.message }, { status: 500 });
        }
        if (!data) {
            return NextResponse.json({ success: false, error: "Tugas dismantle tidak ditemukan." }, { status: 404 });
        }

        return NextResponse.json({ success: true, data });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : String(err) },
            { status: 500 }
        );
    }
}

export async function PATCH(
    request: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "dismantles", action: "write" });
        if (errorResponse) return errorResponse;

        const { id } = await context.params;
        if (!id) {
            return NextResponse.json({ success: false, error: "Task ID is required" }, { status: 400 });
        }

        const body = await request.json();
        const allowedFields = [
            "customer_id",
            "customer_name",
            "phone_number",
            "address",
            "cluster_name",
            "parent_odp_name",
            "device_type",
            "latitude",
            "longitude",
            "status",
            "serial_number",
            "mac_address",
            "accessories",
            "failure_reason",
            "technician_name",
            "evidence_photo_url",
            "completed_at",
            "handover_status",
            "handover_at",
            "handover_by",
        ] as const;

        const updatePayload: Record<string, unknown> = {
            updated_at: new Date().toISOString(),
        };

        for (const field of allowedFields) {
            if (body[field] !== undefined) {
                updatePayload[field] = body[field];
            }
        }

        const supabase = getSupabaseAdminClient();
        const { data, error } = await supabase
            .from("dismantle_tasks")
            .update(updatePayload)
            .eq("id", id)
            .select()
            .maybeSingle();

        if (error) {
            return NextResponse.json({ success: false, error: error.message }, { status: 500 });
        }
        if (!data) {
            return NextResponse.json({ success: false, error: "Data dismantle tidak ditemukan." }, { status: 404 });
        }

        if (body.syncWorkLogs !== false) {
            await syncDismantleToWorkLogs(data as DismantleTask, supabase, {
                id: auth.user.id,
                username: auth.user.username,
            });
        }

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "UPDATE_DISMANTLE",
            targetId: id,
            category: "DATA_ACTIVITY",
            details: { status: data.status, handover_status: data.handover_status },
            ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
            userAgent: request.headers.get("user-agent") || "unknown",
        });

        return NextResponse.json({ success: true, data });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : String(err) },
            { status: 500 }
        );
    }
}

export async function DELETE(
    request: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "dismantles", action: "delete" });
        if (errorResponse) return errorResponse;

        const { id } = await context.params;

        if (!id) {
            return NextResponse.json(
                { success: false, error: "Task ID is required" },
                { status: 400 }
            );
        }

        const supabase = getSupabaseAdminClient();

        const { data, error } = await supabase
            .from("dismantle_tasks")
            .delete()
            .eq("id", id)
            .select();

        if (error) {
            return NextResponse.json(
                { success: false, error: error.message },
                { status: 500 }
            );
        }

        if (!data || data.length === 0) {
            return NextResponse.json(
                { success: false, error: "Data dismantle tidak ditemukan." },
                { status: 404 }
            );
        }

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "DELETE_DISMANTLE",
            targetId: id,
            category: "DATA_ACTIVITY",
            details: { ticket_id: data[0]?.ticket_id, customer_name: data[0]?.customer_name },
            ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
            userAgent: request.headers.get("user-agent") || "unknown",
        });

        return NextResponse.json({ success: true, deleted: data });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : String(err) },
            { status: 500 }
        );
    }
}
