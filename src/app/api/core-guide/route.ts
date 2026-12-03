import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { requireApiAuth, recordStealthAuditLog } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
    try {
        const { errorResponse } = await requireApiAuth({ resource: "core_guide", action: "read" });
        if (errorResponse) return errorResponse;

        const { searchParams } = new URL(req.url);
        const boxId = searchParams.get("boxId")?.trim();
        const supabase = getSupabaseAdminClient();

        if (boxId) {
            const [boxRes, spliceRes] = await Promise.all([
                supabase.from("joint_boxes").select("*").eq("id", boxId).maybeSingle(),
                supabase
                    .from("joint_box_splices")
                    .select("*")
                    .eq("joint_box_id", boxId)
                    .order("tray_number", { ascending: true })
                    .order("in_core_global", { ascending: true }),
            ]);

            if (boxRes.error) {
                return NextResponse.json({ success: false, error: boxRes.error.message }, { status: 500 });
            }
            if (spliceRes.error) {
                return NextResponse.json({ success: false, error: spliceRes.error.message }, { status: 500 });
            }

            return NextResponse.json({
                success: true,
                data: {
                    jointBox: boxRes.data || null,
                    splices: spliceRes.data || [],
                },
            });
        }

        const { data, error } = await supabase
            .from("joint_boxes")
            .select("*")
            .order("created_at", { ascending: false });

        if (error) {
            return NextResponse.json({ success: false, error: error.message }, { status: 500 });
        }

        return NextResponse.json({ success: true, data: data || [] });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal memuat data Core Guide." },
            { status: 500 }
        );
    }
}

export async function POST(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "core_guide", action: "write" });
        if (errorResponse) return errorResponse;

        const body = await req.json();
        const entity = body.entity || "joint_box";
        const p = body.payload || body;
        const supabase = getSupabaseAdminClient();

        if (entity === "splice") {
            const { data, error } = await supabase
                .from("joint_box_splices")
                .insert([p])
                .select()
                .single();

            if (error || !data) {
                return NextResponse.json(
                    { success: false, error: error?.message || "Gagal menyimpan sambungan core." },
                    { status: 500 }
                );
            }

            await recordStealthAuditLog({
                userId: auth.user.id,
                username: auth.user.username,
                actionType: "CREATE_CORE_SPLICE",
                targetId: String(data.id),
                category: "DATA_ACTIVITY",
                details: { joint_box_id: data.joint_box_id, tray_number: data.tray_number },
                ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
                userAgent: req.headers.get("user-agent") || "unknown",
            });

            return NextResponse.json({ success: true, data });
        }

        const newBox = {
            ...(typeof p.id === "string" && p.id.trim() ? { id: p.id.trim() } : {}),
            name: String(p.name || "JB-BARU").trim(),
            closure_type: String(p.closure_type || "DOME_CLOSURE"),
            cluster_area: String(p.cluster_area || "Umum").trim(),
            pole_number: p.pole_number ? String(p.pole_number).trim() : null,
            latitude: Number(p.latitude) || -7.8182,
            longitude: Number(p.longitude) || 111.9954,
            capacity_cores: Number(p.capacity_cores) || 24,
            tray_count: Number(p.tray_count) || 2,
            notes: p.notes ? String(p.notes).trim() : null,
            created_at: new Date().toISOString(),
        };

        const { data, error } = await supabase.from("joint_boxes").insert([newBox]).select().single();
        if (error || !data) {
            return NextResponse.json(
                { success: false, error: error?.message || "Gagal menambah Joint Box." },
                { status: 500 }
            );
        }

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "CREATE_JOINT_BOX",
            targetId: String(data.id),
            category: "DATA_ACTIVITY",
            details: { name: data.name, cluster_area: data.cluster_area },
            ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
            userAgent: req.headers.get("user-agent") || "unknown",
        });

        return NextResponse.json({ success: true, data });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal menyimpan data Core Guide." },
            { status: 500 }
        );
    }
}

export async function PATCH(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "core_guide", action: "write" });
        if (errorResponse) return errorResponse;

        const body = await req.json();
        const entity = body.entity || "joint_box";
        const id = body.id;
        const p = body.payload || {};

        if (!id || typeof id !== "string") {
            return NextResponse.json({ success: false, error: "ID wajib diisi." }, { status: 400 });
        }

        const supabase = getSupabaseAdminClient();

        if (entity === "splice") {
            const { data, error } = await supabase
                .from("joint_box_splices")
                .update({ ...p, updated_at: new Date().toISOString() })
                .eq("id", id)
                .select()
                .maybeSingle();
            if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
            if (!data) return NextResponse.json({ success: false, error: "Splice tidak ditemukan." }, { status: 404 });
            return NextResponse.json({ success: true, data });
        }

        const { data, error } = await supabase
            .from("joint_boxes")
            .update({ ...p, updated_at: new Date().toISOString() })
            .eq("id", id)
            .select()
            .maybeSingle();

        if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
        if (!data) return NextResponse.json({ success: false, error: "Joint Box tidak ditemukan." }, { status: 404 });

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "UPDATE_JOINT_BOX",
            targetId: id,
            category: "DATA_ACTIVITY",
            details: { name: data.name },
            ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
            userAgent: req.headers.get("user-agent") || "unknown",
        });

        return NextResponse.json({ success: true, data });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal memperbarui Core Guide." },
            { status: 500 }
        );
    }
}

export async function DELETE(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "core_guide", action: "delete" });
        if (errorResponse) return errorResponse;

        const { searchParams } = new URL(req.url);
        const entity = searchParams.get("entity") || "joint_box";
        const id = searchParams.get("id");
        if (!id) {
            return NextResponse.json({ success: false, error: "ID wajib diisi." }, { status: 400 });
        }

        const supabase = getSupabaseAdminClient();
        const table = entity === "splice" ? "joint_box_splices" : "joint_boxes";
        const { error } = await supabase.from(table).delete().eq("id", id);
        if (error) {
            return NextResponse.json({ success: false, error: error.message }, { status: 500 });
        }

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: entity === "splice" ? "DELETE_CORE_SPLICE" : "DELETE_JOINT_BOX",
            targetId: id,
            category: "DATA_ACTIVITY",
            ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
            userAgent: req.headers.get("user-agent") || "unknown",
        });

        return NextResponse.json({ success: true });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal menghapus data Core Guide." },
            { status: 500 }
        );
    }
}
