/**
 * ============================================================================
 * MODUL       : Autentikasi & Keamanan (Kriptografi & TOTP)
 * FILE        : src/lib/auth/crypto.ts
 * DESKRIPSI   : Helper kriptografi untuk enkripsi AES-256-GCM, session token hash,
 *               dan verifikasi TOTP Authenticator (RFC 6238) berbasis server secret.
 * ============================================================================
 */

import crypto from "node:crypto";

export interface EncryptedPayload {
    iv: string;
    tag: string;
    data: string;
}

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // 96-bit IV standar untuk GCM
const MIN_SECRET_LENGTH = 32;

/**
 * Mendapatkan derived 32-byte key untuk AES-256 dari AUTH_SECRET_KEY server-side.
 * TIDAK BOLEH fallback ke NEXT_PUBLIC_SUPABASE_ANON_KEY atau hardcoded string.
 */
function getEncryptionKey(): Buffer {
    if (typeof window !== "undefined") {
        throw new Error("SECURITY_ERROR: Kriptografi server tidak boleh dijalankan di browser.");
    }

    const rawKey = process.env.AUTH_SECRET_KEY?.trim();
    if (!rawKey) {
        throw new Error("CONFIG_ERROR: AUTH_SECRET_KEY belum dikonfigurasi di environment server.");
    }

    if (rawKey.length < MIN_SECRET_LENGTH) {
        throw new Error(
            `CONFIG_ERROR: AUTH_SECRET_KEY terlalu pendek (minimal ${MIN_SECRET_LENGTH} karakter).`
        );
    }

    return crypto.createHash("sha256").update(rawKey).digest();
}

/**
 * Mengenkripsi string (misal: cookie Billingnesia atau TOTP secret) menggunakan AES-256-GCM.
 */
export function encryptSecret(plainText: string): string {
    if (!plainText) return "";

    const key = getEncryptionKey();
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

    let encrypted = cipher.update(plainText, "utf8", "hex");
    encrypted += cipher.final("hex");

    const authTag = cipher.getAuthTag();
    return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted}`;
}

/**
 * Mendekripsi string hasil enkripsi AES-256-GCM.
 */
export function decryptSecret(cipherPayload: string): string {
    if (!cipherPayload) return "";

    try {
        const parts = cipherPayload.split(":");
        if (parts.length !== 3) {
            return "";
        }

        const [ivHex, tagHex, encryptedHex] = parts;
        const key = getEncryptionKey();
        const iv = Buffer.from(ivHex, "hex");
        const tag = Buffer.from(tagHex, "hex");

        const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
        decipher.setAuthTag(tag);

        let decrypted = decipher.update(encryptedHex, "hex", "utf8");
        decrypted += decipher.final("utf8");

        return decrypted;
    } catch (err) {
        console.error("Gagal mendekripsi secret payload:", err instanceof Error ? err.message : err);
        return "";
    }
}

// Alias kompatibilitas untuk fungsi lama
export const encryptPassword = encryptSecret;
export const decryptPassword = decryptSecret;

/**
 * Menghasilkan token acak kriptografis (default 32 bytes = 64 hex chars).
 */
export function generateSessionToken(bytes = 32): string {
    return crypto.randomBytes(bytes).toString("hex");
}

/**
 * Menghasilkan hash SHA-256 satu arah untuk lookup & penyimpanan aman token.
 */
export function hashToken(token: string): string {
    return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Perbandingan constant-time untuk mencegah timing attack.
 */
export function safeConstantTimeCompare(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) {
        crypto.timingSafeEqual(bufA, bufA);
        return false;
    }
    return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Membuat HMAC signature dengan AUTH_SECRET_KEY.
 */
export function signServerPayload(payload: string): string {
    const key = getEncryptionKey();
    return crypto.createHmac("sha256", key).update(payload).digest("hex");
}

// ============================================================================
// TOTP AUTHENTICATOR (RFC 6238) TANPA HARDCODED MASTER OTP
// ============================================================================
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateTotpSecret(byteLength = 20): string {
    const buffer = crypto.randomBytes(byteLength);
    let bits = 0;
    let value = 0;
    let output = "";

    for (const byte of buffer) {
        value = (value << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }

    if (bits > 0) {
        output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }

    return output;
}

function decodeBase32(secret: string): Buffer {
    const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
    let bits = 0;
    let value = 0;
    const bytes: number[] = [];

    for (const char of clean) {
        const idx = BASE32_ALPHABET.indexOf(char);
        if (idx === -1) continue;
        value = (value << 5) | idx;
        bits += 5;
        if (bits >= 8) {
            bytes.push((value >>> (bits - 8)) & 255);
            bits -= 8;
        }
    }

    return Buffer.from(bytes);
}

function computeHotp(key: Buffer, counter: number): string {
    const counterBuf = Buffer.alloc(8);
    counterBuf.writeBigUInt64BE(BigInt(counter));
    const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const code =
        ((hmac[offset] & 0x7f) << 24) |
        ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) |
        (hmac[offset + 3] & 0xff);
    return String(code % 1_000_000).padStart(6, "0");
}

/**
 * Memverifikasi kode 6-digit TOTP (Google Authenticator / Authy) dengan toleransi +-1 step (30 detik).
 */
export function verifyTotpCode(base32Secret: string, inputCode: string, window = 1): boolean {
    const cleanCode = (inputCode || "").replace(/\s+/g, "");
    if (!/^\d{6}$/.test(cleanCode) || !base32Secret) {
        return false;
    }

    const key = decodeBase32(base32Secret);
    if (key.length === 0) return false;

    const currentCounter = Math.floor(Date.now() / 1000 / 30);
    for (let offset = -window; offset <= window; offset++) {
        const candidate = computeHotp(key, currentCounter + offset);
        if (safeConstantTimeCompare(cleanCode, candidate)) {
            return true;
        }
    }

    return false;
}

export function buildTotpUri(username: string, base32Secret: string, issuer = "SYNERIX FTTH"): string {
    const label = encodeURIComponent(`${issuer}:${username}`);
    const params = new URLSearchParams({
        secret: base32Secret,
        issuer,
        algorithm: "SHA1",
        digits: "6",
        period: "30",
    });
    return `otpauth://totp/${label}?${params.toString()}`;
}
