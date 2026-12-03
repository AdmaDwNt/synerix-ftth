/**
 * ============================================================================
 * MODUL       : Autentikasi Pengguna
 * FILE        : src/app/api/auth/logout/route.ts
 * DESKRIPSI   : API Route untuk mencabut sesi pengguna di database Supabase
 *               berdasarkan token_hash dan membersihkan HTTP-Only cookie.
 * ============================================================================
 */

import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { hashToken } from "@/lib/auth/crypto";
import { SESSION_COOKIE_NAME, recordStealthAuditLog, getCurrentUser } from "@/lib/auth/session";

export async function POST(req: NextRequest) {
    try {
        const sessionToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
        const auth = await getCurrentUser();

        if (sessionToken) {
            const supabase = getSupabaseAdminClient();
            const tokenHash = hashToken(sessionToken.trim());

            if (auth?.user) {
                const ipAddress =
                    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
                    req.headers.get("x-real-ip") ||
                    "127.0.0.1";
                const userAgent = req.headers.get("user-agent") || "unknown";

                await recordStealthAuditLog({
                    userId: auth.user.id,
                    username: auth.user.username,
                    actionType: "LOGOUT",
                    category: "AUTH_SESSION",
                    riskLevel: "INFO",
                    details: { reason: "user_initiated" },
                    ipAddress,
                    userAgent,
                });
            }

            // Revoke sesi berdasarkan token_hash
            await supabase
                .from("user_sessions")
                .update({
                    revoked_at: new Date().toISOString(),
                    revoked_reason: "user_logout",
                })
                .eq("token_hash", tokenHash);
        }

        const response = NextResponse.json({
            success: true,
            message: "Berhasil keluar dari sistem.",
        });

        response.cookies.set({
            name: SESSION_COOKIE_NAME,
            value: "",
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/",
            maxAge: 0,
        });

        return response;
    } catch (err) {
        console.error("Error pada route logout:", err);
        return NextResponse.json(
            { success: false, error: "Terjadi kesalahan saat logout." },
            { status: 500 }
        );
    }
}
