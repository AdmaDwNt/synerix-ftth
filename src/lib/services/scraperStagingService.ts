import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { logStealthAudit } from "./auditLogService";

export interface StagingItem {
    id?: string;
    ticket_id?: string;
    customer_id: string;
    customer_name: string;
    phone_number?: string;
    address?: string;
    cluster_name?: string;
    device_type?: string;
    notes?: string;
    staging_status: "NEW" | "DUPLICATE";
    duplication_reason?: string;
    target_destination?: "DISMANTLE" | "WORK_LOG";
    is_dispatched?: boolean;
    dispatched_at?: string;
    staged_at?: string;
    raw_payload?: Record<string, unknown>;
    created_at?: string;
}

/**
 * Standard Rule-Based Parser (Regex & String Parser tanpa AI).
 */
export function parseRawBillingnesiaText(text: string): Omit<StagingItem, "id" | "staging_status">[] {
    const trimmed = (text || "").trim();
    if (!trimmed) return [];

    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const results: Omit<StagingItem, "id" | "staging_status">[] = [];

    const ticketRegex = /(?:TKT|TIKET|TICKET)[-_:\s]*([A-Z0-9]{5,20})/i;
    const phoneRegex = /(?:08\d{8,12}|628\d{8,12}|\+628\d{8,12})/;
    const custIdRegex = /(?:ID|CID|CUST)[-_:\s]*([0-9]{6,16})/i;
    const odpRegex = /ODP[-_/\s]*[A-Z0-9-]+/i;

    for (const line of lines) {
        if (/^(#|no|nomor|id tiket|pelanggan|nama)/i.test(line)) continue;

        if (line.includes("\t") || line.includes("|")) {
            const parts = line.split(/[\t|]/).map((p) => p.trim()).filter(Boolean);
            if (parts.length >= 2) {
                const tktMatch = line.match(ticketRegex);
                const phoneMatch = line.match(phoneRegex);
                const custIdMatch = line.match(custIdRegex);
                const odpMatch = line.match(odpRegex);

                const ticketId = tktMatch ? tktMatch[0].toUpperCase() : undefined;
                const custId = custIdMatch ? custIdMatch[1] : (phoneMatch ? phoneMatch[0].slice(-8) : parts[0]);
                const custName = parts.find((p) => p !== ticketId && p !== custId && isNaN(Number(p))) || parts[1] || "Pelanggan";
                const notes = parts.length > 2 ? parts[parts.length - 1] : "Penarikan Perangkat";

                results.push({
                    ticket_id: ticketId,
                    customer_id: custId,
                    customer_name: custName.replace(/^\d+[\s.-]*/, ""),
                    phone_number: phoneMatch ? phoneMatch[0] : undefined,
                    address: parts.length > 3 ? parts[2] : "Area Operasional",
                    cluster_name: odpMatch ? odpMatch[0].toUpperCase() : "AREA-OPERASIONAL",
                    device_type: "ONT + Adaptor",
                    notes,
                    raw_payload: { raw_line: line },
                });
            }
        }
    }

    if (results.length === 0) {
        const blocks = trimmed.split(/(?=(?:^\s*\d+[\.\)]|^\s*[-*•]\s*TKT|^\s*Tiket\s*:))/gim);
        for (const block of blocks) {
            const blockTrim = block.trim();
            if (blockTrim.length < 5) continue;

            const tktMatch = blockTrim.match(ticketRegex);
            const phoneMatch = blockTrim.match(phoneRegex);
            const custIdMatch = blockTrim.match(custIdRegex);
            const odpMatch = blockTrim.match(odpRegex);

            let name = "";
            const nameMatch = blockTrim.match(/(?:Nama|Pelanggan|Cust)\s*[:=-]\s*([^\n\r,;|]+)/i);
            if (nameMatch) {
                name = nameMatch[1].trim();
            } else {
                const firstLine = blockTrim.split("\n")[0].replace(/^\d+[\.\)]\s*/, "").replace(/[-*•]/g, "").trim();
                name = firstLine.split(/[-|–,]/)[0]?.trim() || "Pelanggan";
            }

            let address = "";
            const addrMatch = blockTrim.match(/(?:Alamat|Lokasi|Almt)\s*[:=-]\s*([^\n\r;|]+)/i);
            if (addrMatch) {
                address = addrMatch[1].trim();
            } else {
                const addrLine = blockTrim.split("\n").find((l) => /(?:jl|jalan|rt|rw|desa|ds\.|dusun|blok|perum)/i.test(l));
                if (addrLine) address = addrLine.trim().replace(/^(?:alamat|lokasi)\s*[:=-]\s*/i, "");
            }

            let notes = "Penarikan Perangkat / Selesai Langganan";
            const notesMatch = blockTrim.match(/(?:Ket|Keterangan|Alasan|Kendala)\s*[:=-]\s*([^\n\r]+)/i);
            if (notesMatch) notes = notesMatch[1].trim();

            const cleanPhone = phoneMatch ? phoneMatch[0].replace(/[^0-9]/g, "") : undefined;
            const cleanTicket = tktMatch ? tktMatch[0].toUpperCase() : undefined;
            const cleanCustId = custIdMatch ? custIdMatch[1] : (cleanPhone ? cleanPhone.slice(-8) : `CID-${Date.now().toString().slice(-6)}`);

            results.push({
                ticket_id: cleanTicket,
                customer_id: cleanCustId,
                customer_name: name || `Pelanggan ${cleanCustId}`,
                phone_number: cleanPhone,
                address: address || "Alamat belum ditentukan",
                cluster_name: odpMatch ? odpMatch[0].toUpperCase() : "AREA-OPERASIONAL",
                device_type: /stb/i.test(blockTrim) ? "STB" : "ONT + Adaptor",
                notes,
                raw_payload: { raw_block: blockTrim },
            });
        }
    }

    return results;
}

/**
 * Pengecekan Duplikasi terhadap Database (dismantle_tasks & work_logs) lalu menyimpan ke scraper_staging.
 * Tidak mengembalikan fake success jika DB gagal.
 */
export async function checkDuplicationAndStage(
    items: Omit<StagingItem, "id" | "staging_status">[]
): Promise<StagingItem[]> {
    if (items.length === 0) return [];

    const supabase = getSupabaseAdminClient();
    const customerIds = items.map((i) => i.customer_id).filter(Boolean);
    const ticketIds = items.map((i) => i.ticket_id).filter(Boolean) as string[];

    const existingDismantleCustIds = new Set<string>();
    const existingDismantleTicketIds = new Set<string>();

    if (customerIds.length > 0) {
        const { data, error } = await supabase
            .from("dismantle_tasks")
            .select("customer_id, ticket_id")
            .in("customer_id", customerIds);
        if (error) throw new Error(`Gagal memeriksa duplikasi pelanggan: ${error.message}`);
        data?.forEach((r) => {
            if (r.customer_id) existingDismantleCustIds.add(String(r.customer_id).trim());
            if (r.ticket_id) existingDismantleTicketIds.add(String(r.ticket_id).trim().toUpperCase());
        });
    }

    if (ticketIds.length > 0) {
        const { data, error } = await supabase
            .from("dismantle_tasks")
            .select("customer_id, ticket_id")
            .in("ticket_id", ticketIds);
        if (error) throw new Error(`Gagal memeriksa duplikasi tiket: ${error.message}`);
        data?.forEach((r) => {
            if (r.customer_id) existingDismantleCustIds.add(String(r.customer_id).trim());
            if (r.ticket_id) existingDismantleTicketIds.add(String(r.ticket_id).trim().toUpperCase());
        });
    }

    const nowIso = new Date().toISOString();
    const stagedPayloads = items.map((item) => {
        const isDupeCust = existingDismantleCustIds.has(String(item.customer_id).trim());
        const isDupeTkt = item.ticket_id
            ? existingDismantleTicketIds.has(String(item.ticket_id).trim().toUpperCase())
            : false;
        const isDuplicate = isDupeCust || isDupeTkt;

        return {
            ...item,
            staging_status: isDuplicate ? ("DUPLICATE" as const) : ("NEW" as const),
            duplication_reason: isDupeTkt
                ? "Nomor tiket sudah ada di dismantle_tasks"
                : isDupeCust
                ? "ID Pelanggan sudah ada di dismantle_tasks"
                : undefined,
            is_dispatched: false,
            staged_at: nowIso,
        };
    });

    const { data, error } = await supabase.from("scraper_staging").insert(stagedPayloads).select();
    if (error || !data) {
        throw new Error(`Gagal menyimpan data staging ke database: ${error?.message || "Unknown error"}`);
    }

    return data as StagingItem[];
}

/**
 * Mengirimkan data terpilih dari Staging ke Tujuan (DISMANTLE atau WORK_LOG) dengan error check nyata.
 */
export async function dispatchStagingItems(
    stagingIds: string[],
    destination: "DISMANTLE" | "WORK_LOG",
    actor: { id: string; username: string }
): Promise<{ success: boolean; dispatchedCount: number; error?: string }> {
    if (stagingIds.length === 0) return { success: true, dispatchedCount: 0 };

    const supabase = getSupabaseAdminClient();
    const { data: stagedItems, error: fetchErr } = await supabase
        .from("scraper_staging")
        .select("*")
        .in("id", stagingIds);

    if (fetchErr) {
        return { success: false, dispatchedCount: 0, error: `Gagal membaca staging: ${fetchErr.message}` };
    }

    if (!stagedItems || stagedItems.length === 0) {
        return { success: false, dispatchedCount: 0, error: "Data staging tidak ditemukan." };
    }

    let dispatchedCount = 0;
    const dispatchedIds: string[] = [];

    if (destination === "DISMANTLE") {
        for (const item of stagedItems) {
            const ticketId = item.ticket_id || `TKT${Date.now().toString().slice(-8)}`;
            const baseFields = {
                ticket_id: ticketId,
                customer_id: item.customer_id,
                customer_name: item.customer_name,
                phone_number: item.phone_number || null,
                address: item.address || "Area Pelanggan",
                cluster_name: item.cluster_name || "AREA-OPERASIONAL",
                device_type: item.device_type || "ONT + Adaptor",
                failure_reason: item.notes || null,
                updated_at: new Date().toISOString(),
            };

            let existingId: string | undefined;
            const { data: byTicket } = await supabase
                .from("dismantle_tasks")
                .select("id")
                .eq("ticket_id", ticketId)
                .limit(1)
                .maybeSingle();

            if (byTicket?.id) {
                existingId = byTicket.id;
            } else {
                const { data: byCust } = await supabase
                    .from("dismantle_tasks")
                    .select("id")
                    .eq("customer_id", item.customer_id)
                    .limit(1)
                    .maybeSingle();
                existingId = byCust?.id;
            }

            if (existingId) {
                // Jangan menimpa status progres teknisi yang sudah berjalan saat update
                const { error: updErr } = await supabase
                    .from("dismantle_tasks")
                    .update(baseFields)
                    .eq("id", existingId);
                if (updErr) {
                    return { success: false, dispatchedCount, error: `Gagal update dismantle: ${updErr.message}` };
                }
            } else {
                const { error: insErr } = await supabase.from("dismantle_tasks").insert([
                    {
                        ...baseFields,
                        latitude: -7.4243,
                        longitude: 109.2301,
                        status: "QUEUE",
                    },
                ]);
                if (insErr) {
                    return { success: false, dispatchedCount, error: `Gagal insert dismantle: ${insErr.message}` };
                }
            }

            dispatchedCount++;
            dispatchedIds.push(item.id);
        }
    } else if (destination === "WORK_LOG") {
        for (const item of stagedItems) {
            const { error: wlErr } = await supabase.from("work_logs").insert([
                {
                    id: crypto.randomUUID(),
                    title: item.customer_name,
                    category: "DISMANTLE",
                    case_description: item.notes || `Penarikan perangkat pelanggan ID ${item.customer_id}`,
                    resolution: "",
                    status: "PENDING",
                    user_id: actor.id,
                    created_by_username: actor.username,
                    related_ticket_id: item.ticket_id || null,
                    created_at: new Date().toISOString(),
                },
            ]);
            if (wlErr) {
                return { success: false, dispatchedCount, error: `Gagal insert work log: ${wlErr.message}` };
            }
            dispatchedCount++;
            dispatchedIds.push(item.id);
        }
    }

    const { error: markErr } = await supabase
        .from("scraper_staging")
        .update({
            is_dispatched: true,
            dispatched_at: new Date().toISOString(),
            target_destination: destination,
        })
        .in("id", dispatchedIds);

    if (markErr) {
        return { success: false, dispatchedCount, error: `Data terkirim tetapi gagal menandai staging: ${markErr.message}` };
    }

    await logStealthAudit({
        user_id: actor.id,
        username: actor.username,
        action_type: "DISPATCH_STAGING",
        target_id: destination,
        category: "DATA_ACTIVITY",
        risk_level: "INFO",
        details: {
            destination,
            stagingIds: dispatchedIds,
            count: dispatchedCount,
        },
        strict: true,
    });

    return { success: true, dispatchedCount };
}

export async function getStagingItems(statusFilter: "ALL" | "BARU" | "DUPLIKAT" | "NEW" | "DUPLICATE" | "DISPATCHED" = "ALL") {
    const supabase = getSupabaseAdminClient();
    let query = supabase
        .from("scraper_staging")
        .select("*")
        .order("created_at", { ascending: false });

    if (statusFilter === "DISPATCHED") {
        query = query.eq("is_dispatched", true);
    } else {
        query = query.eq("is_dispatched", false);
        if (statusFilter === "BARU" || statusFilter === "NEW") {
            query = query.eq("staging_status", "NEW");
        } else if (statusFilter === "DUPLIKAT" || statusFilter === "DUPLICATE") {
            query = query.eq("staging_status", "DUPLICATE");
        }
    }

    const { data, error } = await query;
    if (error) {
        throw new Error(`Gagal memuat staging items dari database: ${error.message}`);
    }

    return (data || []).map((row) => ({
        id: row.id,
        ticket_no: row.ticket_id,
        customer_id: row.customer_id,
        customer_name: row.customer_name,
        address: row.address,
        phone: row.phone_number,
        status: row.staging_status || "NEW",
        staged_at: row.staged_at || row.created_at,
        duplication_status: row.staging_status === "DUPLICATE" ? ("DUPLIKAT" as const) : ("BARU" as const),
        duplication_reason: row.duplication_reason || undefined,
    }));
}

export async function deleteStagingItem(id: string) {
    const supabase = getSupabaseAdminClient();
    const { error } = await supabase.from("scraper_staging").delete().eq("id", id);
    if (error) {
        throw new Error(`Gagal menghapus item staging: ${error.message}`);
    }
    return { success: true };
}
