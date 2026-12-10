/**
 * ============================================================================
 * MODUL       : Autentikasi Pengguna
 * FILE        : src/app/api/auth/login/route.ts
 * DESKRIPSI   : API Route untuk login per-user. Memverifikasi rate limit persisten,
 *               lockout progresif, CAPTCHA server-side, kredensial Billingnesia,
 *               TOTP 2FA (jika aktif), dan menyimpan hash sesi terenkripsi.
 * ============================================================================
 */

import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { loginToBillingnesia, BillingnesiaAuthError } from "@/lib/scraper/billingnesiaScraper";
import { encryptSecret, generateSessionToken, hashToken } from "@/lib/auth/crypto";
import {
    SESSION_COOKIE_NAME,
    SESSION_MAX_AGE_SECONDS,
    recordStealthAuditLog,
    UserRole,
} from "@/lib/auth/session";
import {
    checkLoginSecurity,
    recordLoginFailure,
    recordLoginSuccess,
    verifyUserTotp,
} from "@/lib/services/loginSecurityService";
import { verifyCaptchaChallenge } from "@/lib/security/captchaService";
import { logStealthAudit } from "@/lib/services/auditLogService";

interface LoginRequestBody {
    username?: string;
    password?: string;
    captchaChallengeId?: string;
    captchaAnswer?: string;
    twoFactorOtp?: string;
}

export async function POST(req: NextRequest) {
    try {
        const body: LoginRequestBody = await req.json();
        const rawUsername = (body.username || "").trim();
        const rawPassword = (body.password || "").trim();
        const ipAddress =
            req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
            req.headers.get("x-real-ip") ||
            "127.0.0.1";
        const userAgent = req.headers.get("user-agent") || "unknown";

        // 1. Pemeriksaan Keamanan Berlapis (IP Blocked, Persistent Rate Limit 429, Progressive Lockout 423)
        const securityStatus = await checkLoginSecurity(rawUsername, ipAddress);

        if (securityStatus.isBlockedIp) {
            await logStealthAudit({
                username: rawUsername || "UNKNOWN",
                action_type: "BLOCKED_IP_ATTEMPT",
                category: "BOT_INTRUSION",
                risk_level: "CRITICAL",
                details: { ipAddress, userAgent, reason: securityStatus.errorMessage },
                ip_address: ipAddress,
                user_agent: userAgent,
                strict: true,
            });
            return NextResponse.json(
                { success: false, error: securityStatus.errorMessage },
                { status: 403 }
            );
        }

        if (securityStatus.isRateLimited) {
            await logStealthAudit({
                username: rawUsername || "UNKNOWN",
                action_type: "RATE_LIMIT_EXCEEDED_429",
                category: "BOT_INTRUSION",
                risk_level: "WARNING",
                flagged_bot: true,
                details: { ipAddress, userAgent, retryAfterSeconds: securityStatus.remainingLockoutSeconds },
                ip_address: ipAddress,
                user_agent: userAgent,
            });
            return NextResponse.json(
                {
                    success: false,
                    error: securityStatus.errorMessage || "Terlalu banyak percobaan login. Batas maksimal 5x per menit.",
                    rateLimited: true,
                    remainingSeconds: securityStatus.remainingLockoutSeconds || 60,
                },
                { status: 429 }
            );
        }

        if (securityStatus.isLockedOut) {
            return NextResponse.json(
                {
                    success: false,
                    error: securityStatus.errorMessage,
                    lockedOut: true,
                    remainingSeconds: securityStatus.remainingLockoutSeconds,
                    requiresCaptcha: true,
                },
                { status: 423 }
            );
        }

        if (!rawUsername || !rawPassword) {
            return NextResponse.json(
                { success: false, error: "Username dan password wajib diisi." },
                { status: 400 }
            );
        }

        const normalizedUsername = rawUsername.toLowerCase();

        // 2. Verifikasi CAPTCHA Server-Side (wajib sejak percobaan ke-3)
        if (securityStatus.requiresCaptcha) {
            if (!body.captchaChallengeId) {
                return NextResponse.json(
                    {
                        success: false,
                        error: "Verifikasi keamanan CAPTCHA diperlukan sebelum melanjutkan.",
                        requiresCaptcha: true,
                    },
                    { status: 400 }
                );
            }

            const captchaResult = await verifyCaptchaChallenge(
                body.captchaChallengeId,
                body.captchaAnswer || ""
            );
            if (!captchaResult.valid) {
                const failureInfo = await recordLoginFailure(normalizedUsername, ipAddress);
                return NextResponse.json(
                    {
                        success: false,
                        error: captchaResult.reason || "Verifikasi CAPTCHA tidak cocok.",
                        requiresCaptcha: true,
                        failedCount: failureInfo.failedCount,
                    },
                    { status: 400 }
                );
            }
        }

        // 3. Verifikasi kredensial langsung ke Billingnesia
        let sessionCookie: string;
        let responseBody = "";

        try {
            const loginResult = await loginToBillingnesia(rawUsername, rawPassword);
            sessionCookie = loginResult.sessionCookie;
            responseBody = loginResult.body;
        } catch (authErr) {
            if (!(authErr instanceof BillingnesiaAuthError)) {
                const msg = authErr instanceof Error ? authErr.message : "Koneksi ke Billingnesia gagal.";
                await logStealthAudit({
                    username: normalizedUsername,
                    action_type: "LOGIN_UPSTREAM_ERROR",
                    category: "AUTH_SESSION",
                    risk_level: "WARNING",
                    details: { error: msg, ipAddress },
                    ip_address: ipAddress,
                    user_agent: userAgent,
                });
                return NextResponse.json(
                    {
                        success: false,
                        error: `Gagal terhubung ke server autentikasi Billingnesia: ${msg}`,
                    },
                    { status: 502 }
                );
            }

            const failureInfo = await recordLoginFailure(normalizedUsername, ipAddress);

            await logStealthAudit({
                username: normalizedUsername,
                action_type: "LOGIN_FAILED",
                category: "AUTH_SESSION",
                risk_level: failureInfo.failedCount >= 3 ? "WARNING" : "INFO",
                details: {
                    failed_count: failureInfo.failedCount,
                    lockout_minutes: failureInfo.lockoutMinutes,
                    ipAddress,
                    userAgent,
                },
                ip_address: ipAddress,
                user_agent: userAgent,
            });

            // Anti Account Enumeration: pesan seragam
            return NextResponse.json(
                {
                    success: false,
                    error: "Username atau password salah.",
                    failedCount: failureInfo.failedCount,
                    lockoutMinutes: failureInfo.lockoutMinutes,
                    lockedOut: failureInfo.lockoutMinutes > 0,
                    remainingSeconds: failureInfo.lockoutMinutes * 60,
                    requiresCaptcha: failureInfo.failedCount >= 2,
                },
                { status: 401 }
            );
        }

        const supabase = getSupabaseAdminClient();

        // 4. Cari user lokal di database Synerix
        const { data: existingUser, error: findErr } = await supabase
            .from("synerix_users")
            .select("*")
            .eq("username", normalizedUsername)
            .maybeSingle();

        if (findErr) {
            throw new Error(`Gagal memeriksa akun di database: ${findErr.message}`);
        }

        let userRecord = existingUser;

        if (userRecord) {
            if (!userRecord.is_active) {
                return NextResponse.json(
                    {
                        success: false,
                        error: "Akun Anda dinonaktifkan oleh Administrator. Silakan hubungi Superadmin.",
                    },
                    { status: 403 }
                );
            }

            // 5. Verifikasi 2FA TOTP Authenticator (hanya jika akun sudah menautkan TOTP)
            if (userRecord.totp_enabled && userRecord.totp_secret_encrypted) {
                const otpInput = (body.twoFactorOtp || "").trim();
                if (!otpInput) {
                    return NextResponse.json(
                        {
                            success: false,
                            error: "Akun ini dilindungi 2FA. Masukkan 6-digit kode Authenticator Anda.",
                            requires2faChallenge: true,
                        },
                        { status: 401 }
                    );
                }

                const isTotpValid = verifyUserTotp(userRecord.totp_secret_encrypted, otpInput);
                if (!isTotpValid) {
                    const failureInfo = await recordLoginFailure(normalizedUsername, ipAddress);
                    await logStealthAudit({
                        user_id: userRecord.id,
                        username: userRecord.username,
                        action_type: "LOGIN_2FA_FAILED",
                        category: "AUTH_SESSION",
                        risk_level: "WARNING",
                        details: { failed_count: failureInfo.failedCount, ipAddress },
                        ip_address: ipAddress,
                        user_agent: userAgent,
                    });
                    return NextResponse.json(
                        {
                            success: false,
                            error: "Kode 2FA Authenticator tidak valid.",
                            requires2faChallenge: true,
                            failedCount: failureInfo.failedCount,
                            requiresCaptcha: failureInfo.failedCount >= 2,
                        },
                        { status: 401 }
                    );
                }
            }

            // Perbarui waktu login terakhir (tidak menyimpan password Billingnesia plaintext/reversible)
            const { data: updatedUser, error: updateErr } = await supabase
                .from("synerix_users")
                .update({
                    last_login_at: new Date().toISOString(),
                    updated_at: new Date().toISOString(),
                })
                .eq("id", userRecord.id)
                .select()
                .single();

            if (!updateErr && updatedUser) {
                userRecord = updatedUser;
            }
        } else {
            // Pengguna baru selalu didaftarkan dengan role paling aman ("technician"),
            // TIDAK ada auto-promote menjadi superadmin berdasarkan urutan login atau env username.
            const assignedRole: UserRole = "technician";
            const detectedName = extractFullNameFromBillingHtml(responseBody, rawUsername);

            const { data: newUser, error: insertErr } = await supabase
                .from("synerix_users")
                .insert({
                    username: normalizedUsername,
                    encrypted_billing_password: null,
                    full_name: detectedName,
                    role: assignedRole,
                    is_active: true,
                    allowed_routes: ["/work-logs", "/dismantles", "/mapping", "/core-guide", "/shifts"],
                    last_login_at: new Date().toISOString(),
                })
                .select()
                .single();

            if (insertErr || !newUser) {
                console.error("Gagal mendaftarkan user baru:", insertErr);
                return NextResponse.json(
                    { success: false, error: "Gagal menyimpan akun ke database lokal." },
                    { status: 500 }
                );
            }

            userRecord = newUser;
        }

        // Login & MFA berhasil -> reset failure counter
        await recordLoginSuccess(normalizedUsername, ipAddress);

        // 6. Buat sesi baru dengan token_hash (SHA-256) dan cookie Billingnesia terenkripsi
        const sessionToken = generateSessionToken(32);
        const tokenHash = hashToken(sessionToken);
        const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000).toISOString();
        const encryptedBillingCookie = encryptSecret(sessionCookie);

        const { error: sessionInsertErr } = await supabase.from("user_sessions").insert({
            user_id: userRecord.id,
            token_hash: tokenHash,
            billingnesia_cookie_encrypted: encryptedBillingCookie,
            expires_at: expiresAt,
            cookie_expires_at: expiresAt,
            created_at: new Date().toISOString(),
            last_active_at: new Date().toISOString(),
        });

        if (sessionInsertErr) {
            console.error("Gagal menyimpan sesi login:", sessionInsertErr);
            return NextResponse.json(
                { success: false, error: "Gagal menginisialisasi sesi login." },
                { status: 500 }
            );
        }

        // 7. Catat Stealth Audit Log
        await recordStealthAuditLog({
            userId: userRecord.id,
            username: userRecord.username,
            actionType: "LOGIN",
            category: "AUTH_SESSION",
            riskLevel: "INFO",
            details: {
                role: userRecord.role,
                login_method: "billingnesia_direct",
                totp_used: Boolean(userRecord.totp_enabled),
            },
            ipAddress,
            userAgent,
            strict: true,
        });

        // 8. Return HTTP-Only Cookie
        const response = NextResponse.json({
            success: true,
            user: {
                id: userRecord.id,
                username: userRecord.username,
                full_name: userRecord.full_name,
                role: userRecord.role,
                allowed_routes: userRecord.allowed_routes || [],
            },
        });

        response.cookies.set({
            name: SESSION_COOKIE_NAME,
            value: sessionToken,
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/",
            maxAge: SESSION_MAX_AGE_SECONDS,
        });

        return response;
    } catch (err) {
        console.error("Fatal error pada API Login:", err);
        return NextResponse.json(
            { success: false, error: "Terjadi kesalahan internal pada server saat proses login." },
            { status: 500 }
        );
    }
}

function extractFullNameFromBillingHtml(html: string, fallbackUsername: string): string {
    if (!html) return formatFallbackName(fallbackUsername);

    const profileMatch =
        html.match(/<span[^>]*class="[^"]*(?:user-name|profile-name|font-semibold)[^"]*"[^>]*>([^<]+)<\/span>/i) ||
        html.match(/<div[^>]*class="[^"]*user-info[^"]*"[^>]*>[\s\S]*?<h[4-6][^>]*>([^<]+)<\/h[4-6]>/i);

    if (profileMatch && profileMatch[1]) {
        const cleaned = profileMatch[1].trim();
        if (cleaned.length > 2 && cleaned.length < 50 && !/billingnesia|dashboard|admin/i.test(cleaned)) {
            return cleaned;
        }
    }

    return formatFallbackName(fallbackUsername);
}

function formatFallbackName(username: string): string {
    return username
        .split(/[._-]/)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
        .join(" ");
}
