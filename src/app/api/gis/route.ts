import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { requireApiAuth, recordStealthAuditLog } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

function chunkArray<T>(items: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < items.length; i += size) {
        chunks.push(items.slice(i, i + size));
    }
    return chunks;
}

export async function GET(req: NextRequest) {
    try {
        const { errorResponse } = await requireApiAuth({ resource: "gis", action: "read" });
        if (errorResponse) return errorResponse;

        const { searchParams } = new URL(req.url);
        const queryType = searchParams.get("type");
        const supabase = getSupabaseAdminClient();

        if (queryType === "odp-ports") {
            const nodeId = searchParams.get("nodeId");
            if (!nodeId) {
                return NextResponse.json({ success: false, error: "nodeId wajib diisi." }, { status: 400 });
            }
            const { data, error } = await supabase
                .from("odp_ports")
                .select("*")
                .eq("node_id", nodeId)
                .order("port_number", { ascending: true });

            if (error) {
                return NextResponse.json({ success: false, error: error.message }, { status: 500 });
            }
            return NextResponse.json({ success: true, data: data || [] });
        }

        const [layerRes, nodeRes, lineRes] = await Promise.all([
            supabase.from("kml_layers").select("*").order("created_at", { ascending: false }),
            supabase.from("network_nodes").select("*").order("created_at", { ascending: false }),
            supabase.from("network_lines").select("*").order("created_at", { ascending: false }),
        ]);

        if (layerRes.error) throw new Error(`Layers: ${layerRes.error.message}`);
        if (nodeRes.error) throw new Error(`Nodes: ${nodeRes.error.message}`);
        if (lineRes.error) throw new Error(`Lines: ${lineRes.error.message}`);

        return NextResponse.json({
            success: true,
            data: {
                layers: layerRes.data || [],
                nodes: nodeRes.data || [],
                lines: lineRes.data || [],
            },
        });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal memuat data GIS." },
            { status: 500 }
        );
    }
}

export async function POST(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "gis", action: "write" });
        if (errorResponse) return errorResponse;

        const body = await req.json();
        const action = body.action;
        const supabase = getSupabaseAdminClient();
        const clientIp = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1";
        const userAgent = req.headers.get("user-agent") || "unknown";

        if (action === "create_node") {
            const p = body.payload || {};
            if (!p.name || p.latitude === undefined || p.longitude === undefined) {
                return NextResponse.json({ success: false, error: "Nama dan koordinat node wajib diisi." }, { status: 400 });
            }
            const { data, error } = await supabase
                .from("network_nodes")
                .insert({
                    name: String(p.name).trim(),
                    type: String(p.type || "ODP"),
                    status: String(p.status || "ACTIVE"),
                    description: p.description ? String(p.description).trim() : null,
                    latitude: Number(p.latitude),
                    longitude: Number(p.longitude),
                    layer_id: p.layer_id || null,
                    capacity: Number(p.capacity) || (p.type === "ODC" ? 144 : p.type === "ODP" ? 8 : 0),
                    used_ports: Number(p.used_ports) || 0,
                })
                .select()
                .single();

            if (error || !data) {
                return NextResponse.json({ success: false, error: error?.message || "Gagal membuat node." }, { status: 500 });
            }

            await supabase.from("gis_audit_logs").insert({
                entity_type: "NODE",
                entity_id: data.id,
                entity_name: data.name,
                action: "CREATE",
                changes_summary: { ...p, actor: auth.user.username },
            });

            await recordStealthAuditLog({
                userId: auth.user.id,
                username: auth.user.username,
                actionType: "GIS_CREATE_NODE",
                targetId: String(data.id),
                category: "DATA_ACTIVITY",
                details: { name: data.name, type: data.type },
                ipAddress: clientIp,
                userAgent,
            });

            return NextResponse.json({ success: true, data });
        }

        if (action === "create_line") {
            const p = body.payload || {};
            if (!p.name || !Array.isArray(p.coordinates)) {
                return NextResponse.json({ success: false, error: "Nama dan koordinat jalur kabel wajib diisi." }, { status: 400 });
            }
            const newRow = {
                name: String(p.name).trim(),
                cable_type: String(p.cable_type || "DISTRIBUSI"),
                installation_type: String(p.installation_type || "AERIAL"),
                status: String(p.status || "NORMAL"),
                core_capacity: Number(p.core_capacity) || 24,
                color: String(p.color || "#10B981"),
                coordinates: p.coordinates,
                length_meters: Number(p.length_meters) || 0,
                layer_id: p.layer_id || null,
            };

            const { data, error } = await supabase
                .from("network_lines")
                .insert(newRow)
                .select()
                .single();

            if (error || !data) {
                return NextResponse.json({ success: false, error: error?.message || "Gagal membuat jalur kabel." }, { status: 500 });
            }

            await supabase.from("gis_audit_logs").insert({
                entity_type: "LINE",
                entity_id: data.id,
                entity_name: newRow.name,
                action: "CREATE",
                changes_summary: { ...newRow, actor: auth.user.username },
            });

            await recordStealthAuditLog({
                userId: auth.user.id,
                username: auth.user.username,
                actionType: "GIS_CREATE_LINE",
                targetId: String(data.id),
                category: "DATA_ACTIVITY",
                details: { name: newRow.name, length_meters: newRow.length_meters },
                ipAddress: clientIp,
                userAgent,
            });

            return NextResponse.json({ success: true, data });
        }

        if (action === "upsert_odp_port") {
            const p = body.payload || {};
            if (!p.node_id || !p.port_number) {
                return NextResponse.json({ success: false, error: "node_id dan port_number wajib diisi." }, { status: 400 });
            }

            const payload = {
                node_id: String(p.node_id),
                port_number: Number(p.port_number),
                status: String(p.status || "IDLE"),
                customer_id: p.customer_id ? String(p.customer_id).trim() : null,
                customer_name: p.customer_name ? String(p.customer_name).trim() : null,
                optical_power_dbm:
                    p.optical_power_dbm !== null && p.optical_power_dbm !== undefined && p.optical_power_dbm !== ""
                        ? Number(p.optical_power_dbm)
                        : null,
                notes: p.notes ? String(p.notes).trim() : null,
                updated_at: new Date().toISOString(),
            };

            const { data, error } = await supabase
                .from("odp_ports")
                .upsert(payload, { onConflict: "node_id,port_number" })
                .select()
                .single();

            if (error || !data) {
                return NextResponse.json({ success: false, error: error?.message || "Gagal menyimpan port ODP." }, { status: 500 });
            }

            const { count: occupiedCount } = await supabase
                .from("odp_ports")
                .select("*", { count: "exact", head: true })
                .eq("node_id", payload.node_id)
                .eq("status", "OCCUPIED");

            await supabase
                .from("network_nodes")
                .update({ used_ports: occupiedCount || 0, updated_at: new Date().toISOString() })
                .eq("id", payload.node_id);

            await recordStealthAuditLog({
                userId: auth.user.id,
                username: auth.user.username,
                actionType: "GIS_UPSERT_ODP_PORT",
                targetId: `${payload.node_id}:${payload.port_number}`,
                category: "DATA_ACTIVITY",
                details: { status: payload.status, customer_id: payload.customer_id },
                ipAddress: clientIp,
                userAgent,
            });

            return NextResponse.json({ success: true, data, used_ports: occupiedCount || 0 });
        }

        if (action === "bulk_ingest") {
            const payload = body.payload;
            if (!payload?.layerMeta?.name) {
                return NextResponse.json({ success: false, error: "Metadata layer KML wajib diisi." }, { status: 400 });
            }

            const rawNodes = (Array.isArray(payload.nodes) ? payload.nodes : []) as Record<string, unknown>[];
            const rawLines = (Array.isArray(payload.lines) ? payload.lines : []) as Record<string, unknown>[];

            const { data: layerData, error: layerError } = await supabase
                .from("kml_layers")
                .insert({
                    name: payload.layerMeta.name,
                    filename: payload.layerMeta.filename || "upload.kml",
                    file_size_bytes: Number(payload.layerMeta.fileSizeBytes) || 0,
                    total_nodes: rawNodes.length,
                    total_lines: rawLines.length,
                    color: payload.layerMeta.color || "#10B981",
                    is_visible: true,
                    description: payload.layerMeta.description || null,
                })
                .select()
                .single();

            if (layerError || !layerData) {
                return NextResponse.json(
                    { success: false, error: `Gagal menyimpan layer: ${layerError?.message || "Unknown error"}` },
                    { status: 500 }
                );
            }

            const layerId = layerData.id;
            let totalNodesInserted = 0;
            let totalLinesInserted = 0;

            for (const chunk of chunkArray(rawNodes, 100)) {
                const nodeRows = chunk.map((n: Record<string, unknown>) => ({
                    layer_id: layerId,
                    name: n.name,
                    type: n.type,
                    description: n.description || null,
                    latitude: n.latitude,
                    longitude: n.longitude,
                    capacity: n.capacity || (n.type === "ODC" ? 144 : n.type === "ODP" ? 8 : 0),
                    used_ports: 0,
                    raw_properties: n.raw_properties || {},
                }));
                const { error: nodeErr } = await supabase.from("network_nodes").insert(nodeRows);
                if (nodeErr) {
                    return NextResponse.json(
                        { success: false, error: `Gagal menyimpan node layer: ${nodeErr.message}` },
                        { status: 500 }
                    );
                }
                totalNodesInserted += nodeRows.length;
            }

            for (const chunk of chunkArray(rawLines, 50)) {
                const lineRows = chunk.map((l: Record<string, unknown>) => ({
                    layer_id: layerId,
                    name: l.name,
                    cable_type: l.cable_type,
                    core_capacity: l.core_capacity,
                    color: l.color,
                    coordinates: l.coordinates,
                    length_meters: l.length_meters,
                    raw_properties: l.raw_properties || {},
                }));
                const { error: lineErr } = await supabase.from("network_lines").insert(lineRows);
                if (lineErr) {
                    return NextResponse.json(
                        { success: false, error: `Gagal menyimpan jalur kabel layer: ${lineErr.message}` },
                        { status: 500 }
                    );
                }
                totalLinesInserted += lineRows.length;
            }

            await recordStealthAuditLog({
                userId: auth.user.id,
                username: auth.user.username,
                actionType: "GIS_BULK_INGEST_KML",
                targetId: String(layerId),
                category: "DATA_ACTIVITY",
                details: {
                    layerName: layerData.name,
                    totalNodesInserted,
                    totalLinesInserted,
                },
                ipAddress: clientIp,
                userAgent,
            });

            return NextResponse.json({
                success: true,
                layer: layerData,
                totalNodesInserted,
                totalLinesInserted,
            });
        }

        return NextResponse.json({ success: false, error: "Aksi POST GIS tidak dikenali." }, { status: 400 });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal memproses operasi GIS." },
            { status: 500 }
        );
    }
}

export async function PATCH(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "gis", action: "write" });
        if (errorResponse) return errorResponse;

        const body = await req.json();
        const action = body.action;
        const id = body.id;
        const p = body.payload || {};

        if (!id || typeof id !== "string") {
            return NextResponse.json({ success: false, error: "ID wajib diisi." }, { status: 400 });
        }

        const supabase = getSupabaseAdminClient();

        if (action === "update_node") {
            const updatedData = {
                name: p.name,
                type: p.type,
                status: p.status,
                capacity: Number(p.capacity) || 0,
                used_ports: Number(p.used_ports) || 0,
                pole_number: p.pole_number || null,
                address: p.address || null,
                notes: p.notes || null,
                description: p.description || null,
                latitude: Number(p.latitude),
                longitude: Number(p.longitude),
                layer_id: p.layer_id || null,
                updated_at: new Date().toISOString(),
            };
            const { data, error } = await supabase
                .from("network_nodes")
                .update(updatedData)
                .eq("id", id)
                .select()
                .maybeSingle();
            if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
            if (!data) return NextResponse.json({ success: false, error: "Node tidak ditemukan." }, { status: 404 });

            await supabase.from("gis_audit_logs").insert({
                entity_type: "NODE",
                entity_id: id,
                entity_name: data.name,
                action: "UPDATE",
                changes_summary: { ...updatedData, actor: auth.user.username },
            });

            return NextResponse.json({ success: true, data });
        }

        if (action === "update_line") {
            const updatedData = {
                name: p.name,
                cable_type: p.cable_type,
                installation_type: p.installation_type,
                status: p.status,
                core_capacity: Number(p.core_capacity) || 24,
                color: p.color,
                layer_id: p.layer_id || null,
                updated_at: new Date().toISOString(),
            };
            const { data, error } = await supabase
                .from("network_lines")
                .update(updatedData)
                .eq("id", id)
                .select()
                .maybeSingle();
            if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
            if (!data) return NextResponse.json({ success: false, error: "Jalur kabel tidak ditemukan." }, { status: 404 });

            await supabase.from("gis_audit_logs").insert({
                entity_type: "LINE",
                entity_id: id,
                entity_name: data.name,
                action: "UPDATE",
                changes_summary: { ...updatedData, actor: auth.user.username },
            });

            return NextResponse.json({ success: true, data });
        }

        if (action === "toggle_layer") {
            const { data, error } = await supabase
                .from("kml_layers")
                .update({ is_visible: Boolean(p.is_visible), updated_at: new Date().toISOString() })
                .eq("id", id)
                .select()
                .maybeSingle();
            if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
            if (!data) return NextResponse.json({ success: false, error: "Layer tidak ditemukan." }, { status: 404 });
            return NextResponse.json({ success: true, data });
        }

        return NextResponse.json({ success: false, error: "Aksi PATCH GIS tidak dikenali." }, { status: 400 });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal memperbarui data GIS." },
            { status: 500 }
        );
    }
}

export async function DELETE(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "gis", action: "delete" });
        if (errorResponse) return errorResponse;

        const { searchParams } = new URL(req.url);
        const entity = searchParams.get("entity");
        const id = searchParams.get("id");
        const supabase = getSupabaseAdminClient();

        if (entity === "nodes") {
            const body = await req.json();
            const ids = Array.isArray(body.ids) ? (body.ids as string[]) : [];
            if (ids.length === 0) {
                return NextResponse.json({ success: false, error: "Daftar ID node wajib diisi." }, { status: 400 });
            }
            const { error } = await supabase.from("network_nodes").delete().in("id", ids);
            if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

            await recordStealthAuditLog({
                userId: auth.user.id,
                username: auth.user.username,
                actionType: "GIS_BATCH_DELETE_NODES",
                category: "DATA_ACTIVITY",
                details: { count: ids.length },
                ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
                userAgent: req.headers.get("user-agent") || "unknown",
            });
            return NextResponse.json({ success: true });
        }

        if (!id) {
            return NextResponse.json({ success: false, error: "Parameter id wajib diisi." }, { status: 400 });
        }

        if (entity === "node") {
            const { data: deleted, error } = await supabase.from("network_nodes").delete().eq("id", id).select();
            if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
            await supabase.from("gis_audit_logs").insert({
                entity_type: "NODE",
                entity_id: id,
                entity_name: deleted?.[0]?.name || id,
                action: "DELETE",
                changes_summary: { actor: auth.user.username },
            });
            return NextResponse.json({ success: true });
        }

        if (entity === "line") {
            const { data: deleted, error } = await supabase.from("network_lines").delete().eq("id", id).select();
            if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
            await supabase.from("gis_audit_logs").insert({
                entity_type: "LINE",
                entity_id: id,
                entity_name: deleted?.[0]?.name || id,
                action: "DELETE",
                changes_summary: { actor: auth.user.username },
            });
            return NextResponse.json({ success: true });
        }

        if (entity === "layer") {
            const { error } = await supabase.from("kml_layers").delete().eq("id", id);
            if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
            await recordStealthAuditLog({
                userId: auth.user.id,
                username: auth.user.username,
                actionType: "GIS_DELETE_LAYER",
                targetId: id,
                category: "DATA_ACTIVITY",
                ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
                userAgent: req.headers.get("user-agent") || "unknown",
            });
            return NextResponse.json({ success: true });
        }

        return NextResponse.json({ success: false, error: "Entity GIS tidak dikenali." }, { status: 400 });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal menghapus data GIS." },
            { status: 500 }
        );
    }
}
