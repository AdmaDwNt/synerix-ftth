import { createClient, SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-only Supabase admin client using SUPABASE_SERVICE_ROLE_KEY.
 * NEVER import this module into Client Components ("use client").
 * Throws explicitly if SUPABASE_SERVICE_ROLE_KEY is missing (no ANON_KEY fallback).
 */
export function getSupabaseAdminClient(): SupabaseClient {
    if (typeof window !== "undefined") {
        throw new Error("SECURITY_ERROR: Supabase admin client tidak boleh diakses dari browser.");
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !url.trim()) {
        throw new Error("CONFIG_ERROR: NEXT_PUBLIC_SUPABASE_URL belum dikonfigurasi di server.");
    }

    if (!serviceRoleKey || !serviceRoleKey.trim()) {
        throw new Error(
            "CONFIG_ERROR: SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi di environment server."
        );
    }

    return createClient(url, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
    });
}
