import { getSupabaseAdminClient } from "@/lib/supabase/server";

export interface FeatureFlagItem {
    id?: string;
    key: string;
    label: string;
    category: "LAYANAN" | "OPERASIONAL" | "SECURITY";
    is_enabled: boolean;
    is_beta: boolean;
    description?: string;
    updated_by?: string;
    updated_at?: string;
}

export async function getAllFeatureFlags(): Promise<FeatureFlagItem[]> {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
        .from("feature_flags")
        .select("*")
        .order("category", { ascending: true })
        .order("key", { ascending: true });

    if (error) {
        throw new Error(`Gagal membaca feature flags dari database: ${error.message}`);
    }

    return (data || []).map((row) => ({
        id: row.id,
        key: row.key,
        label: row.label,
        category: row.category,
        is_enabled: Boolean(row.is_enabled),
        is_beta: row.is_beta !== undefined ? Boolean(row.is_beta) : true,
        description: row.description || "",
        updated_by: row.updated_by,
        updated_at: row.updated_at,
    }));
}

export async function updateFeatureFlag(
    key: string,
    isEnabled: boolean,
    updatedBy?: string
): Promise<FeatureFlagItem> {
    const supabase = getSupabaseAdminClient();
    const { data: existing, error: findErr } = await supabase
        .from("feature_flags")
        .select("*")
        .eq("key", key)
        .maybeSingle();

    if (findErr) {
        throw new Error(`Gagal memeriksa feature flag: ${findErr.message}`);
    }

    if (!existing) {
        throw new Error(`Feature flag "${key}" tidak ditemukan di database.`);
    }

    if (existing.is_beta === false) {
        throw new Error("Fitur permanen tidak dapat dinonaktifkan melalui beta toggle.");
    }

    const { data, error } = await supabase
        .from("feature_flags")
        .update({
            is_enabled: isEnabled,
            updated_by: updatedBy || "Superadmin",
            updated_at: new Date().toISOString(),
        })
        .eq("key", key)
        .select()
        .single();

    if (error || !data) {
        throw new Error(`Gagal memperbarui feature flag: ${error?.message || "Unknown error"}`);
    }

    return data as FeatureFlagItem;
}
