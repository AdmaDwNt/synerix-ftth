import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { generateSessionToken, hashToken } from "@/lib/auth/crypto";
import type { SynerixUser } from "@/lib/auth/session";

export const INGEST_SCOPE = "dismantle:ingest";

export interface IssuedIngestToken {
    id: string;
    token: string; // Hanya dikembalikan SEKALI saat pembuatan
    token_prefix: string;
    label: string;
    scopes: string[];
    created_at: string;
}

export interface IngestTokenMetadata {
    id: string;
    user_id: string;
    token_prefix: string;
    label: string;
    scopes: string[];
    is_active: boolean;
    revoked_at?: string | null;
    last_used_at?: string | null;
    created_at: string;
}

/**
 * Membuat Token Ingest Per-User baru (hanya hash yang disimpan di DB).
 * Token plaintext hanya dikembalikan sekali untuk disalin ke bookmarklet.
 */
export async function issueUserIngestToken(params: {
    targetUserId: string;
    createdByUserId: string;
    label?: string;
    revokeExisting?: boolean;
}): Promise<IssuedIngestToken> {
    const supabase = getSupabaseAdminClient();

    if (params.revokeExisting) {
        await supabase
            .from("user_ingest_tokens")
            .update({ is_active: false, revoked_at: new Date().toISOString() })
            .eq("user_id", params.targetUserId)
            .eq("is_active", true);
    }

    const rawToken = `sxi_${generateSessionToken(24)}`;
    const tokenHash = hashToken(rawToken);
    const tokenPrefix = rawToken.slice(0, 10);

    const { data, error } = await supabase
        .from("user_ingest_tokens")
        .insert({
            user_id: params.targetUserId,
            token_hash: tokenHash,
            token_prefix: tokenPrefix,
            label: (params.label || "Bookmarklet HP").trim(),
            scopes: [INGEST_SCOPE],
            is_active: true,
            created_by: params.createdByUserId,
        })
        .select("id, token_prefix, label, scopes, created_at")
        .single();

    if (error || !data) {
        throw new Error(`Gagal membuat token ingest: ${error?.message || "Database error"}`);
    }

    return {
        id: data.id,
        token: rawToken,
        token_prefix: data.token_prefix,
        label: data.label,
        scopes: data.scopes,
        created_at: data.created_at,
    };
}

/**
 * Mencabut token ingest tertentu.
 */
export async function revokeIngestToken(tokenId: string): Promise<void> {
    const supabase = getSupabaseAdminClient();
    const { error } = await supabase
        .from("user_ingest_tokens")
        .update({ is_active: false, revoked_at: new Date().toISOString() })
        .eq("id", tokenId);

    if (error) {
        throw new Error(`Gagal mencabut token ingest: ${error.message}`);
    }
}

/**
 * Memverifikasi token ingest dari request bookmarklet dan memastikan izin scope `dismantle:ingest`
 * serta status aktif user pemiliknya.
 */
export async function verifyIngestToken(rawToken: string): Promise<{
    valid: boolean;
    tokenId?: string;
    user?: SynerixUser;
    error?: string;
}> {
    const cleanToken = (rawToken || "").trim();
    if (!cleanToken.startsWith("sxi_") || cleanToken.length < 20) {
        return { valid: false, error: "Format token ingest tidak valid." };
    }

    const tokenHash = hashToken(cleanToken);
    const supabase = getSupabaseAdminClient();

    const { data, error } = await supabase
        .from("user_ingest_tokens")
        .select("*, synerix_users(*)")
        .eq("token_hash", tokenHash)
        .maybeSingle();

    if (error || !data) {
        return { valid: false, error: "Token ingest tidak dikenali." };
    }

    if (!data.is_active || data.revoked_at) {
        return { valid: false, error: "Token ingest telah dicabut." };
    }

    const scopes: string[] = Array.isArray(data.scopes) ? data.scopes : [];
    if (!scopes.includes(INGEST_SCOPE)) {
        return { valid: false, error: "Token tidak memiliki izin dismantle:ingest." };
    }

    const rawUser = data.synerix_users;
    if (!rawUser || !rawUser.is_active) {
        return { valid: false, error: "Akun pemilik token tidak aktif." };
    }

    // Perbarui last_used_at
    await supabase
        .from("user_ingest_tokens")
        .update({ last_used_at: new Date().toISOString() })
        .eq("id", data.id);

    const user: SynerixUser = {
        id: rawUser.id,
        username: rawUser.username,
        full_name: rawUser.full_name,
        role: rawUser.role,
        is_active: rawUser.is_active,
        allowed_routes: rawUser.allowed_routes || [],
        last_login_at: rawUser.last_login_at,
        created_at: rawUser.created_at,
        updated_at: rawUser.updated_at,
    };

    return {
        valid: true,
        tokenId: data.id,
        user,
    };
}
