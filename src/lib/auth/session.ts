/**
 * ============================================================================
 * MODUL       : Autentikasi & Manajemen Sesi Pengguna
 * FILE        : src/lib/auth/session.ts
 * DESKRIPSI   : Validasi sesi HTTP-Only berbasis token hash di DB, expiration,
 *               revocation, RBAC helper untuk API routes, dan stealth audit log.
 * ============================================================================
 */

import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { decryptSecret, hashToken } from "@/lib/auth/crypto";
import { canAccessResource, hasRoutePermission, ActionType, ResourceKey } from "@/lib/auth/permissions";

export type UserRole = "superadmin" | "technician" | "viewer";

export interface SynerixUser {
    id: string;
    username: string;
    full_name: string;
    role: UserRole;
    is_active: boolean;
    allowed_routes: string[];
    totp_enabled?: boolean;
    last_login_at?: string;
    created_at?: string;
    updated_at?: string;
}

export interface AuthSessionResult {
    sessionId: string;
    user: SynerixUser;
    billingnesiaCookie?: string;
    gudangCookie?: string;
}

export const SESSION_COOKIE_NAME = "synerix_session";
export const SESSION_MAX_AGE_SECONDS = 24 * 60 * 60; // 24 Jam (sinkron dengan expires_at DB)

const SENSITIVE_KEY_PATTERN = /(password|secret|token|cookie|otp|totp|authorization|api_?key)/i;

export function scrubSensitiveDetails(input: Record<string, unknown> = {}): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
        if (SENSITIVE_KEY_PATTERN.test(key)) {
            out[key] = "[REDACTED]";
        } else if (value && typeof value === "object" && !Array.isArray(value)) {
            out[key] = scrubSensitiveDetails(value as Record<string, unknown>);
        } else {
            out[key] = value;
        }
    }
    return out;
}

/**
 * Mengambil informasi user yang sedang login beserta cookie sesi scraper terenkripsi.
 * Wajib memvalidasi: token_hash match, revoked_at IS NULL, expires_at > NOW(), dan is_active === true.
 */
export async function getCurrentUser(explicitToken?: string): Promise<AuthSessionResult | null> {
    try {
        let rawToken = explicitToken;

        if (!rawToken) {
            const cookieStore = await cookies();
            rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
        }

        if (!rawToken || rawToken.trim().length < 16) {
            return null;
        }

        const tokenHash = hashToken(rawToken.trim());
        const supabase = getSupabaseAdminClient();

        const { data: sessionData, error: sessionErr } = await supabase
            .from("user_sessions")
            .select("*, synerix_users(*)")
            .eq("token_hash", tokenHash)
            .maybeSingle();

        if (sessionErr || !sessionData) {
            return null;
        }

        // Cek pencabutan & masa berlaku sesi
        if (sessionData.revoked_at) {
            return null;
        }

        const expiresAt = sessionData.expires_at || sessionData.cookie_expires_at;
        if (!expiresAt || new Date(expiresAt).getTime() <= Date.now()) {
            return null;
        }

        const rawUser = sessionData.synerix_users;
        if (!rawUser || !rawUser.is_active) {
            return null;
        }

        const user: SynerixUser = {
            id: rawUser.id,
            username: rawUser.username,
            full_name: rawUser.full_name,
            role: rawUser.role as UserRole,
            is_active: rawUser.is_active,
            allowed_routes: rawUser.allowed_routes || [],
            totp_enabled: Boolean(rawUser.totp_enabled),
            last_login_at: rawUser.last_login_at,
            created_at: rawUser.created_at,
            updated_at: rawUser.updated_at,
        };

        // Perbarui last_active_at di background tanpa memblokir
        Promise.resolve(
            supabase
                .from("user_sessions")
                .update({ last_active_at: new Date().toISOString() })
                .eq("id", sessionData.id)
        ).catch(() => {});

        const decryptedBillingCookie = sessionData.billingnesia_cookie_encrypted
            ? decryptSecret(sessionData.billingnesia_cookie_encrypted)
            : undefined;

        return {
            sessionId: sessionData.id,
            user,
            billingnesiaCookie: decryptedBillingCookie || undefined,
            gudangCookie: sessionData.gudang_cookie || undefined,
        };
    } catch (err) {
        console.error("Error pada getCurrentUser:", err instanceof Error ? err.message : err);
        return null;
    }
}

/**
 * Memastikan user telah login dan memiliki role yang diizinkan.
 */
export async function requireAuth(requiredRole?: UserRole): Promise<AuthSessionResult> {
    const auth = await getCurrentUser();

    if (!auth) {
        throw new Error("UNAUTHORIZED: Sesi login tidak ditemukan, dicabut, atau telah kedaluwarsa.");
    }

    if (requiredRole === "superadmin" && auth.user.role !== "superadmin") {
        throw new Error("FORBIDDEN: Anda tidak memiliki akses ke fitur ini (Hanya Superadmin).");
    }

    if (requiredRole === "technician" && auth.user.role === "viewer") {
        throw new Error("FORBIDDEN: Akun Viewer hanya memiliki izin baca.");
    }

    return auth;
}

/**
 * Helper standar untuk API Routes agar validasi session, role, dan resource permission konsisten.
 */
export async function requireApiAuth(options?: {
    role?: UserRole;
    resource?: ResourceKey;
    action?: ActionType;
}): Promise<{ auth: AuthSessionResult; errorResponse?: never } | { auth?: never; errorResponse: NextResponse }> {
    const auth = await getCurrentUser();

    if (!auth) {
        return {
            errorResponse: NextResponse.json(
                { success: false, error: "Sesi tidak valid atau telah kedaluwarsa. Silakan login kembali." },
                { status: 401 }
            ),
        };
    }

    if (options?.role === "superadmin" && auth.user.role !== "superadmin") {
        return {
            errorResponse: NextResponse.json(
                { success: false, error: "Akses ditolak: hanya Superadmin yang diizinkan." },
                { status: 403 }
            ),
        };
    }

    if (options?.role === "technician" && auth.user.role === "viewer") {
        return {
            errorResponse: NextResponse.json(
                { success: false, error: "Akses ditolak: akun Viewer hanya memiliki akses baca." },
                { status: 403 }
            ),
        };
    }

    if (options?.resource && !canAccessResource(auth.user, options.resource, options.action || "read")) {
        return {
            errorResponse: NextResponse.json(
                { success: false, error: "Akses ditolak: Anda tidak memiliki izin untuk resource ini." },
                { status: 403 }
            ),
        };
    }

    return { auth };
}

/**
 * Mencabut seluruh sesi aktif milik user tertentu (dipanggil saat user dinonaktifkan,
 * role berubah, atau dicabut manual oleh Superadmin).
 */
export async function revokeUserSessions(userId: string, reason: string): Promise<void> {
    const supabase = getSupabaseAdminClient();
    const { error } = await supabase
        .from("user_sessions")
        .update({
            revoked_at: new Date().toISOString(),
            revoked_reason: reason,
        })
        .eq("user_id", userId)
        .is("revoked_at", null);

    if (error) {
        throw new Error(`Gagal mencabut sesi pengguna: ${error.message}`);
    }
}

export function isRouteAllowed(user: SynerixUser, pathname: string): boolean {
    return hasRoutePermission(user, pathname);
}

/**
 * Stealth Audit Trail dengan sanitasi field sensitif dan pelaporan error eksplisit.
 */
export async function recordStealthAuditLog(params: {
    userId?: string | null;
    username: string;
    actionType: string;
    targetId?: string;
    category?: "DATA_ACTIVITY" | "AUTH_SESSION" | "BOT_INTRUSION";
    riskLevel?: "INFO" | "WARNING" | "CRITICAL";
    details?: Record<string, unknown>;
    ipAddress?: string;
    userAgent?: string;
    strict?: boolean;
}): Promise<void> {
    try {
        const supabase = getSupabaseAdminClient();
        const sanitizedDetails = scrubSensitiveDetails(params.details || {});

        const { error } = await supabase.from("user_activity_audit_logs").insert({
            user_id: params.userId || null,
            username: params.username,
            action_type: params.actionType,
            target_id: params.targetId || null,
            category: params.category || "DATA_ACTIVITY",
            risk_level: params.riskLevel || "INFO",
            details: sanitizedDetails,
            ip_address: params.ipAddress || null,
            user_agent: params.userAgent || null,
        });

        if (error) {
            console.error("Gagal menyimpan stealth audit log:", error.message);
            if (params.strict) {
                throw new Error(`Audit log gagal disimpan: ${error.message}`);
            }
        }
    } catch (err) {
        console.error("Fatal error mencatat stealth audit log:", err);
        if (params.strict) {
            throw err;
        }
    }
}
