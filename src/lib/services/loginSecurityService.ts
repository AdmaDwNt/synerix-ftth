import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { decryptSecret, verifyTotpCode } from "@/lib/auth/crypto";

const RATE_LIMIT_PER_MINUTE = 5;
const RATE_LIMIT_WINDOW_SECONDS = 60;

/**
 * Durasi Progressive Lockout (dalam menit):
 * Gagal 1 & 2: 0 min
 * Gagal 3: 1 min
 * Gagal 4: 2 min
 * Gagal 5: 3 min
 * Gagal 6: 4 min
 * Gagal 7+: 5 min (maksimal)
 */
export function getLockoutDurationMinutes(failedCount: number): number {
    if (failedCount <= 2) return 0;
    if (failedCount === 3) return 1;
    if (failedCount === 4) return 2;
    if (failedCount === 5) return 3;
    if (failedCount === 6) return 4;
    return 5;
}

export interface SecurityCheckResult {
    allowed: boolean;
    isBlockedIp?: boolean;
    isRateLimited?: boolean; // HTTP 429
    isLockedOut?: boolean; // HTTP 423
    remainingLockoutSeconds?: number;
    requiresCaptcha: boolean;
    failedCount: number;
    errorMessage?: string;
}

/**
 * Persistent Rate Limiter berbasis PostgreSQL (aman untuk deployment multi-instance / serverless).
 */
async function checkPersistentRateLimit(ipAddress: string): Promise<{ allowed: boolean; resetAfterSeconds: number }> {
    const supabase = getSupabaseAdminClient();
    const bucketKey = `login_ip:${ipAddress}`;

    const { data, error } = await supabase.rpc("fn_check_rate_limit", {
        p_bucket_key: bucketKey,
        p_limit: RATE_LIMIT_PER_MINUTE,
        p_window_seconds: RATE_LIMIT_WINDOW_SECONDS,
    });

    if (!error && Array.isArray(data) && data.length > 0) {
        return {
            allowed: Boolean(data[0].allowed),
            resetAfterSeconds: Number(data[0].reset_after_seconds || RATE_LIMIT_WINDOW_SECONDS),
        };
    }

    // Fallback ke query tabel rate_limit_buckets langsung bila RPC belum dideploy
    const { data: existing, error: selectErr } = await supabase
        .from("rate_limit_buckets")
        .select("*")
        .eq("bucket_key", bucketKey)
        .maybeSingle();

    if (selectErr) {
        throw new Error(`Gagal memeriksa rate limit persisten: ${selectErr.message}`);
    }

    const nowMs = Date.now();
    const windowMs = RATE_LIMIT_WINDOW_SECONDS * 1000;

    if (!existing || new Date(existing.window_start).getTime() + windowMs <= nowMs) {
        await supabase.from("rate_limit_buckets").upsert({
            bucket_key: bucketKey,
            request_count: 1,
            window_start: new Date(nowMs).toISOString(),
            updated_at: new Date(nowMs).toISOString(),
        });
        return { allowed: true, resetAfterSeconds: RATE_LIMIT_WINDOW_SECONDS };
    }

    const nextCount = (existing.request_count || 0) + 1;
    await supabase
        .from("rate_limit_buckets")
        .update({ request_count: nextCount, updated_at: new Date(nowMs).toISOString() })
        .eq("bucket_key", bucketKey);

    const remainingSec = Math.max(
        1,
        Math.ceil((new Date(existing.window_start).getTime() + windowMs - nowMs) / 1000)
    );

    return {
        allowed: nextCount <= RATE_LIMIT_PER_MINUTE,
        resetAfterSeconds: remainingSec,
    };
}

/**
 * Memeriksa status keamanan request login (Blocked IP, Persistent Rate Limit, Lockout, CAPTCHA).
 * Catatan: 2FA TOTP tidak menggantikan CAPTCHA; TOTP diverifikasi terpisah sesuai status akun.
 */
export async function checkLoginSecurity(
    identifier: string,
    ipAddress: string
): Promise<SecurityCheckResult> {
    const cleanId = (identifier || "").trim().toLowerCase();
    const cleanIp = (ipAddress || "").trim() || "127.0.0.1";
    const nowMs = Date.now();
    const supabase = getSupabaseAdminClient();

    // 1. Cek apakah IP masuk daftar blokir
    const { data: blockedRow, error: blockErr } = await supabase
        .from("blocked_ips")
        .select("ip_address, reason")
        .eq("ip_address", cleanIp)
        .maybeSingle();

    if (blockErr) {
        throw new Error(`Gagal memeriksa status firewall IP: ${blockErr.message}`);
    }

    if (blockedRow) {
        return {
            allowed: false,
            isBlockedIp: true,
            requiresCaptcha: true,
            failedCount: 99,
            errorMessage: "Akses dari alamat IP ini diblokir oleh administrator keamanan.",
        };
    }

    // 2. Cek Rate Limit Persisten (5 percobaan/menit per IP)
    const rate = await checkPersistentRateLimit(cleanIp);
    if (!rate.allowed) {
        return {
            allowed: false,
            isRateLimited: true,
            remainingLockoutSeconds: rate.resetAfterSeconds,
            requiresCaptcha: true,
            failedCount: 0,
            errorMessage: `Terlalu banyak percobaan login. Silakan tunggu ${rate.resetAfterSeconds} detik.`,
        };
    }

    // 3. Cek Progressive Lockout dari tabel login_attempts
    const { data: dbAttempt, error: attemptErr } = await supabase
        .from("login_attempts")
        .select("*")
        .eq("identifier", cleanId)
        .eq("ip_address", cleanIp)
        .maybeSingle();

    if (attemptErr) {
        throw new Error(`Gagal memeriksa riwayat percobaan login: ${attemptErr.message}`);
    }

    const failedCount = dbAttempt?.failed_count || 0;
    const lockedUntilMs = dbAttempt?.locked_until ? new Date(dbAttempt.locked_until).getTime() : 0;

    if (lockedUntilMs > nowMs) {
        const remainingSeconds = Math.ceil((lockedUntilMs - nowMs) / 1000);
        return {
            allowed: false,
            isLockedOut: true,
            remainingLockoutSeconds: remainingSeconds,
            requiresCaptcha: true,
            failedCount,
            errorMessage: `Akun terkunci sementara karena kegagalan berulang. Silakan tunggu ${remainingSeconds} detik.`,
        };
    }

    // Mulai percobaan ke-3 (setelah 2x gagal) wajib Server-Side CAPTCHA
    const requiresCaptcha = failedCount >= 2;

    return {
        allowed: true,
        requiresCaptcha,
        failedCount,
    };
}

/**
 * Mencatat kegagalan login ke DB & menghitung progressive lockout.
 */
export async function recordLoginFailure(
    identifier: string,
    ipAddress: string
): Promise<{ failedCount: number; lockoutMinutes: number; lockedUntil?: string }> {
    const cleanId = (identifier || "").trim().toLowerCase();
    const cleanIp = (ipAddress || "").trim() || "127.0.0.1";
    const supabase = getSupabaseAdminClient();

    const { data: existing } = await supabase
        .from("login_attempts")
        .select("id, failed_count")
        .eq("identifier", cleanId)
        .eq("ip_address", cleanIp)
        .maybeSingle();

    const nextCount = (existing?.failed_count || 0) + 1;
    const lockoutMinutes = getLockoutDurationMinutes(nextCount);
    const now = new Date();
    const lockedUntilStr =
        lockoutMinutes > 0 ? new Date(now.getTime() + lockoutMinutes * 60 * 1000).toISOString() : null;

    if (existing?.id) {
        await supabase
            .from("login_attempts")
            .update({
                failed_count: nextCount,
                locked_until: lockedUntilStr,
                requires_captcha: nextCount >= 2,
                last_attempt_at: now.toISOString(),
            })
            .eq("id", existing.id);
    } else {
        await supabase.from("login_attempts").insert({
            identifier: cleanId,
            ip_address: cleanIp,
            failed_count: nextCount,
            locked_until: lockedUntilStr,
            requires_captcha: nextCount >= 2,
            requires_2fa: false,
            last_attempt_at: now.toISOString(),
        });
    }

    return {
        failedCount: nextCount,
        lockoutMinutes,
        lockedUntil: lockedUntilStr || undefined,
    };
}

export async function recordLoginSuccess(identifier: string, ipAddress: string): Promise<void> {
    const cleanId = (identifier || "").trim().toLowerCase();
    const cleanIp = (ipAddress || "").trim() || "127.0.0.1";
    const supabase = getSupabaseAdminClient();

    await supabase
        .from("login_attempts")
        .delete()
        .eq("identifier", cleanId)
        .eq("ip_address", cleanIp);
}

/**
 * Verifikasi 2FA TOTP Authenticator (RFC 6238) milik pengguna yang sudah menautkan 2FA.
 * Tidak ada hardcoded master OTP.
 */
export function verifyUserTotp(encryptedTotpSecret: string | null | undefined, userCode: string): boolean {
    if (!encryptedTotpSecret) return false;
    const secret = decryptSecret(encryptedTotpSecret);
    if (!secret) return false;
    return verifyTotpCode(secret, userCode);
}
