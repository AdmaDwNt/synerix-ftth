import { SupabaseClient } from "@supabase/supabase-js";
import { DismantleTask } from "@/lib/types/dismantle";

/**
 * Service Sinkronisasi Otomatis Antara Tugas Dismantle dan Daftar Pekerjaan (Work Logs)
 * Aturan Bisnis:
 * - Jika status masih "QUEUE": TIDAK dimasukkan ke work_logs.
 * - Jika status "IN_PROGRESS" atau "COMPLETED":
 *   Otomatis disinkronkan ke `work_logs` dengan relasi ID eksplisit (`related_dismantle_id`)
 *   dan `user_id` pemilik tugas yang sah (bukan text matching `.ilike`).
 */
export async function syncDismantleToWorkLogs(
    task: DismantleTask,
    supabase: SupabaseClient,
    actor: { id: string; username: string }
): Promise<{ synced: boolean; action?: "created" | "updated" | "skipped"; error?: string }> {
    try {
        if (task.status === "QUEUE") {
            return { synced: false, action: "skipped" };
        }

        const logTitle = `[DISMANTLE] ${task.customer_name} (${task.customer_id})`;
        const details: string[] = [
            `Penarikan ONT/STB dari pelanggan churn.`,
            `Alamat: ${task.address}`,
            `Cluster: ${task.cluster_name}`,
            task.parent_odp_name ? `Parent ODP: ${task.parent_odp_name}` : "",
            task.phone_number ? `WhatsApp/HP: ${task.phone_number}` : "",
            `Tipe Perangkat: ${task.device_type}`,
            task.serial_number ? `Serial Number: ${task.serial_number}` : "",
            task.mac_address ? `MAC: ${task.mac_address}` : "",
            task.ticket_id ? `Nomor Tiket: ${task.ticket_id}` : "",
            task.unpaid_amount && task.unpaid_amount > 0
                ? `Total Tunggakan: Rp ${task.unpaid_amount.toLocaleString("id-ID")}`
                : "",
        ].filter(Boolean);

        const caseDescription = details.join("\n");
        let resolution = "";
        let workLogStatus: "IN_PROGRESS" | "DONE" = "IN_PROGRESS";

        if (task.status === "COMPLETED") {
            workLogStatus = "DONE";
            resolution = `Perangkat ${task.device_type}${task.serial_number ? ` (SN: ${task.serial_number})` : ""} berhasil dicabut dan diamankan${task.technician_name ? ` oleh teknisi ${task.technician_name}` : ""}.${task.completed_at ? ` Waktu: ${new Date(task.completed_at).toLocaleString("id-ID")}` : ""}`;
        } else {
            workLogStatus = "IN_PROGRESS";
            resolution = `Teknisi${task.technician_name ? ` ${task.technician_name}` : ""} sedang dalam perjalanan atau proses penarikan di lokasi.`;
        }

        // Cari log eksisting secara akurat via related_dismantle_id
        const { data: existingLog, error: searchErr } = await supabase
            .from("work_logs")
            .select("id, user_id")
            .eq("related_dismantle_id", task.id)
            .maybeSingle();

        if (searchErr) {
            return { synced: false, error: searchErr.message };
        }

        if (existingLog) {
            const { error: updateErr } = await supabase
                .from("work_logs")
                .update({
                    status: workLogStatus,
                    resolution,
                    case_description: caseDescription,
                    latitude: task.latitude,
                    longitude: task.longitude,
                    ...(!existingLog.user_id ? { user_id: actor.id, created_by_username: actor.username } : {}),
                    updated_at: new Date().toISOString(),
                })
                .eq("id", existingLog.id);

            if (updateErr) {
                return { synced: false, error: updateErr.message };
            }
            return { synced: true, action: "updated" };
        }

        const newLogPayload = {
            id: crypto.randomUUID(),
            title: logTitle,
            category: "DISMANTLE",
            case_description: caseDescription,
            resolution,
            optical_power_in: null,
            optical_power_out: null,
            status: workLogStatus,
            latitude: task.latitude,
            longitude: task.longitude,
            user_id: actor.id,
            created_by_username: actor.username,
            related_dismantle_id: task.id,
            related_ticket_id: task.ticket_id || null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        };

        const { error: insertErr } = await supabase.from("work_logs").insert([newLogPayload]);
        if (insertErr) {
            return { synced: false, error: insertErr.message };
        }

        return { synced: true, action: "created" };
    } catch (err: unknown) {
        return {
            synced: false,
            error: err instanceof Error ? err.message : String(err),
        };
    }
}
