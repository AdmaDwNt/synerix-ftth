import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { scrubSensitiveDetails } from "@/lib/auth/session";

export type AuditCategory = "DATA_ACTIVITY" | "AUTH_SESSION" | "BOT_INTRUSION";
export type RiskLevel = "INFO" | "WARNING" | "CRITICAL";

export interface StealthAuditLogEntry {
    id?: string;
    user_id?: string | null;
    username: string;
    action_type: string;
    target_id?: string;
    category?: AuditCategory;
    risk_level?: RiskLevel;
    flagged_bot?: boolean;
    details?: Record<string, unknown>;
    ip_address?: string;
    user_agent?: string;
    created_at?: string;
    strict?: boolean;
}

/**
 * Mencatat log aktivitas audit stealth secara aman dengan scrubbing field rahasia.
 */
export async function logStealthAudit(entry: StealthAuditLogEntry): Promise<void> {
    try {
        const supabase = getSupabaseAdminClient();
        const payload = {
            user_id: entry.user_id || null,
            username: entry.username || "ANONYMOUS",
            action_type: entry.action_type,
            target_id: entry.target_id || null,
            category: entry.category || "DATA_ACTIVITY",
            risk_level: entry.risk_level || "INFO",
            flagged_bot: Boolean(entry.flagged_bot),
            details: scrubSensitiveDetails(entry.details || {}),
            ip_address: entry.ip_address || "127.0.0.1",
            user_agent: entry.user_agent || "unknown",
            created_at: new Date().toISOString(),
        };

        const { error } = await supabase.from("user_activity_audit_logs").insert([payload]);
        if (error) {
            console.error("Gagal menulis audit log ke database:", error.message);
            if (entry.strict) {
                throw new Error(`Audit log gagal disimpan: ${error.message}`);
            }
        }
    } catch (err) {
        console.error("Error menulis audit log ke database:", err);
        if (entry.strict) {
            throw err;
        }
    }
}

/**
 * Memblokir Alamat IP mencurigakan (Khusus Superadmin / Sistem).
 */
export async function blockIpAddress(
    ipAddress: string,
    reason: string,
    blockedBy: string = "SUPERADMIN",
    riskLevel: RiskLevel = "CRITICAL"
): Promise<{ success: boolean; error?: string }> {
    try {
        const supabase = getSupabaseAdminClient();
        const { error } = await supabase.from("blocked_ips").upsert(
            {
                ip_address: ipAddress.trim(),
                reason: reason.trim(),
                risk_level: riskLevel,
                blocked_by: blockedBy,
                created_at: new Date().toISOString(),
            },
            { onConflict: "ip_address" }
        );

        if (error) throw error;

        await logStealthAudit({
            username: blockedBy,
            action_type: "BLOCK_IP",
            target_id: ipAddress,
            category: "BOT_INTRUSION",
            risk_level: "CRITICAL",
            details: { reason, ipAddress },
            ip_address: ipAddress,
            strict: true,
        });

        return { success: true };
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Gagal memblokir IP.";
        return { success: false, error: msg };
    }
}

/**
 * Membuka blokir Alamat IP.
 */
export async function unblockIpAddress(
    ipAddress: string,
    unblockedBy: string = "SUPERADMIN"
): Promise<{ success: boolean; error?: string }> {
    try {
        const supabase = getSupabaseAdminClient();
        const { error } = await supabase
            .from("blocked_ips")
            .delete()
            .eq("ip_address", ipAddress.trim());
        if (error) throw error;

        await logStealthAudit({
            username: unblockedBy,
            action_type: "UNBLOCK_IP",
            target_id: ipAddress,
            category: "BOT_INTRUSION",
            risk_level: "INFO",
            details: { ipAddress },
            strict: true,
        });

        return { success: true };
    } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Gagal membuka blokir IP.";
        return { success: false, error: msg };
    }
}

export async function logSecurityAudit(options: {
    category: AuditCategory;
    action: string;
    severity?: RiskLevel;
    ipAddress?: string;
    details?: Record<string, unknown>;
    username?: string;
    userId?: string | null;
    targetId?: string;
    flaggedBot?: boolean;
    strict?: boolean;
}): Promise<void> {
    await logStealthAudit({
        user_id: options.userId || null,
        category: options.category,
        action_type: options.action,
        risk_level: options.severity || "INFO",
        ip_address: options.ipAddress || "127.0.0.1",
        details: options.details || {},
        username: options.username || "SYSTEM",
        target_id: options.targetId,
        flagged_bot: options.flaggedBot,
        strict: options.strict,
    });
}

export async function getAuditLogs(options?: {
    category?: AuditCategory | "ALL";
    limit?: number;
    offset?: number;
}) {
    const supabase = getSupabaseAdminClient();
    let query = supabase
        .from("user_activity_audit_logs")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false });

    if (options?.category && options.category !== "ALL") {
        query = query.eq("category", options.category);
    }

    const limit = Math.min(options?.limit || 50, 200);
    const offset = options?.offset || 0;
    query = query.range(offset, offset + limit - 1);

    const { data, count, error } = await query;
    if (error) {
        throw new Error(`Gagal membaca audit logs: ${error.message}`);
    }
    return { logs: data || [], total: count || 0 };
}

export async function getBlockedIps() {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
        .from("blocked_ips")
        .select("*")
        .order("created_at", { ascending: false });
    if (error) {
        throw new Error(`Gagal membaca daftar IP terblokir: ${error.message}`);
    }
    return data || [];
}
