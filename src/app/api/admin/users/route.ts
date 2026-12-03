/**
 * ============================================================================
 * MODUL       : Manajemen Pengguna (Superadmin API)
 * FILE        : src/app/api/admin/users/route.ts
 * DESKRIPSI   : API Route khusus Superadmin untuk CRUD pengguna dengan proteksi
 *               last-Superadmin, sanitasi audit log, dan pencabutan sesi aktif.
 * ============================================================================
 */

import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
    requireApiAuth,
    recordStealthAuditLog,
    revokeUserSessions,
    scrubSensitiveDetails,
    UserRole,
} from "@/lib/auth/session";
import { hashToken } from "@/lib/auth/crypto";

interface CreateUserPayload {
    username: string;
    password?: string;
    full_name: string;
    role?: UserRole;
    allowed_routes?: string[];
}

interface UpdateUserPayload {
    id: string;
    full_name?: string;
    role?: UserRole;
    is_active?: boolean;
    allowed_routes?: string[];
    new_password?: string;
    reset_totp?: boolean;
}

export const dynamic = "force-dynamic";

export async function GET() {
    try {
        const { auth, errorResponse } = await requireApiAuth({ role: "superadmin" });
        if (errorResponse) return errorResponse;

        const supabase = getSupabaseAdminClient();
        const { data: users, error } = await supabase
            .from("synerix_users")
            .select("id, username, full_name, role, is_active, allowed_routes, totp_enabled, last_login_at, created_at, updated_at")
            .order("created_at", { ascending: false });

        if (error) {
            return NextResponse.json({ success: false, error: error.message }, { status: 500 });
        }

        return NextResponse.json({
            success: true,
            users: users || [],
            currentUserRole: auth.user.role,
        });
    } catch (err) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal memuat data pengguna." },
            { status: 500 }
        );
    }
}

export async function POST(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ role: "superadmin" });
        if (errorResponse) return errorResponse;

        const body: CreateUserPayload = await req.json();
        const rawUsername = (body.username || "").trim();
        const rawFullName = (body.full_name || "").trim();
        const assignedRole: UserRole = body.role || "technician";
        const allowedRoutes = body.allowed_routes || [
            "/work-logs",
            "/dismantles",
            "/mapping",
            "/core-guide",
            "/shifts",
        ];

        if (!rawUsername || !rawFullName) {
            return NextResponse.json(
                { success: false, error: "Username dan nama lengkap wajib diisi." },
                { status: 400 }
            );
        }

        if (!["superadmin", "technician", "viewer"].includes(assignedRole)) {
            return NextResponse.json({ success: false, error: "Role tidak valid." }, { status: 400 });
        }

        const normalizedUsername = rawUsername.toLowerCase();
        const supabase = getSupabaseAdminClient();

        const { data: existing } = await supabase
            .from("synerix_users")
            .select("id")
            .eq("username", normalizedUsername)
            .maybeSingle();

        if (existing) {
            return NextResponse.json(
                { success: false, error: `Username "${normalizedUsername}" sudah terdaftar.` },
                { status: 409 }
            );
        }

        // Tidak menyimpan password Billingnesia plaintext/reversible; autentikasi tetap via Billingnesia saat login
        const { data: newUser, error: insertErr } = await supabase
            .from("synerix_users")
            .insert({
                username: normalizedUsername,
                encrypted_billing_password: body.password ? hashToken(body.password) : null,
                full_name: rawFullName,
                role: assignedRole,
                is_active: true,
                allowed_routes: allowedRoutes,
            })
            .select("id, username, full_name, role, is_active, allowed_routes, totp_enabled, created_at")
            .single();

        if (insertErr || !newUser) {
            return NextResponse.json(
                { success: false, error: insertErr?.message || "Gagal menyimpan pengguna baru." },
                { status: 500 }
            );
        }

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "ADD_USER",
            targetId: newUser.id,
            category: "AUTH_SESSION",
            riskLevel: "INFO",
            details: { created_username: newUser.username, role: newUser.role, allowed_routes: allowedRoutes },
            strict: true,
        });

        return NextResponse.json({
            success: true,
            user: newUser,
            message: "Pengguna baru berhasil ditambahkan.",
        });
    } catch (err) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal menambahkan pengguna." },
            { status: 500 }
        );
    }
}

export async function PATCH(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ role: "superadmin" });
        if (errorResponse) return errorResponse;

        const body: UpdateUserPayload = await req.json();
        if (!body.id) {
            return NextResponse.json({ success: false, error: "ID pengguna wajib disertakan." }, { status: 400 });
        }

        const supabase = getSupabaseAdminClient();
        const { data: targetUser, error: fetchErr } = await supabase
            .from("synerix_users")
            .select("id, username, role, is_active")
            .eq("id", body.id)
            .maybeSingle();

        if (fetchErr || !targetUser) {
            return NextResponse.json({ success: false, error: "Pengguna tidak ditemukan." }, { status: 404 });
        }

        if (body.id === auth.user.id && body.is_active === false) {
            return NextResponse.json(
                { success: false, error: "Anda tidak dapat menonaktifkan akun Anda sendiri." },
                { status: 400 }
            );
        }

        // Proteksi Superadmin terakhir agar sistem tidak kehilangan seluruh admin
        const isDemotingSuperadmin =
            targetUser.role === "superadmin" &&
            ((body.role !== undefined && body.role !== "superadmin") || body.is_active === false);

        if (isDemotingSuperadmin) {
            const { count: activeAdmins } = await supabase
                .from("synerix_users")
                .select("*", { count: "exact", head: true })
                .eq("role", "superadmin")
                .eq("is_active", true);

            if ((activeAdmins || 0) <= 1) {
                return NextResponse.json(
                    {
                        success: false,
                        error: "Tidak dapat menurunkan role atau menonaktifkan Superadmin terakhir yang aktif.",
                    },
                    { status: 400 }
                );
            }
        }

        const updates: Record<string, unknown> = {
            updated_at: new Date().toISOString(),
        };

        if (body.full_name !== undefined) updates.full_name = body.full_name.trim();
        if (body.role !== undefined) updates.role = body.role;
        if (body.is_active !== undefined) updates.is_active = body.is_active;
        if (body.allowed_routes !== undefined) updates.allowed_routes = body.allowed_routes;
        if (body.reset_totp) {
            updates.totp_enabled = false;
            updates.totp_secret_encrypted = null;
        }

        const { data: updatedUser, error: updateErr } = await supabase
            .from("synerix_users")
            .update(updates)
            .eq("id", body.id)
            .select("id, username, full_name, role, is_active, allowed_routes, totp_enabled, updated_at")
            .single();

        if (updateErr) {
            return NextResponse.json({ success: false, error: updateErr.message }, { status: 500 });
        }

        // Cabut semua sesi aktif jika user dinonaktifkan atau rolenya diubah
        if (body.is_active === false || (body.role !== undefined && body.role !== targetUser.role)) {
            await revokeUserSessions(body.id, "admin_user_update");
        }

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "UPDATE_USER",
            targetId: body.id,
            category: "AUTH_SESSION",
            riskLevel: body.role || body.is_active === false ? "WARNING" : "INFO",
            details: scrubSensitiveDetails({
                target_username: targetUser.username,
                changed_fields: Object.keys(updates).filter((k) => k !== "updated_at"),
                role: body.role,
                is_active: body.is_active,
                reset_totp: body.reset_totp,
            }),
            strict: true,
        });

        return NextResponse.json({
            success: true,
            user: updatedUser,
            message: "Data pengguna berhasil diperbarui.",
        });
    } catch (err) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal memperbarui pengguna." },
            { status: 500 }
        );
    }
}

export async function DELETE(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ role: "superadmin" });
        if (errorResponse) return errorResponse;

        const { searchParams } = new URL(req.url);
        const userId = searchParams.get("id");

        if (!userId) {
            return NextResponse.json(
                { success: false, error: "Parameter ID pengguna wajib disertakan." },
                { status: 400 }
            );
        }

        if (userId === auth.user.id) {
            return NextResponse.json(
                { success: false, error: "Anda tidak dapat menghapus akun Anda sendiri." },
                { status: 400 }
            );
        }

        const supabase = getSupabaseAdminClient();
        const { data: targetUser } = await supabase
            .from("synerix_users")
            .select("id, username, role, is_active")
            .eq("id", userId)
            .maybeSingle();

        if (!targetUser) {
            return NextResponse.json({ success: false, error: "Pengguna tidak ditemukan." }, { status: 404 });
        }

        if (targetUser.role === "superadmin" && targetUser.is_active) {
            const { count: activeAdmins } = await supabase
                .from("synerix_users")
                .select("*", { count: "exact", head: true })
                .eq("role", "superadmin")
                .eq("is_active", true);

            if ((activeAdmins || 0) <= 1) {
                return NextResponse.json(
                    { success: false, error: "Tidak dapat menghapus Superadmin terakhir." },
                    { status: 400 }
                );
            }
        }

        await revokeUserSessions(userId, "user_deleted");
        const { error: deleteErr } = await supabase.from("synerix_users").delete().eq("id", userId);

        if (deleteErr) {
            return NextResponse.json({ success: false, error: deleteErr.message }, { status: 500 });
        }

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "DELETE_USER",
            targetId: userId,
            category: "AUTH_SESSION",
            riskLevel: "WARNING",
            details: { deleted_username: targetUser.username, deleted_role: targetUser.role },
            strict: true,
        });

        return NextResponse.json({
            success: true,
            message: "Pengguna berhasil dihapus.",
        });
    } catch (err) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal menghapus pengguna." },
            { status: 500 }
        );
    }
}
