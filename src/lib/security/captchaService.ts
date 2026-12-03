import crypto from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { hashToken, safeConstantTimeCompare } from "@/lib/auth/crypto";

const CAPTCHA_TTL_MINUTES = 5;
const CAPTCHA_MAX_ATTEMPTS = 3;

export interface CaptchaChallengeResponse {
    challengeId: string;
    question: string;
    expiresInSeconds: number;
}

/**
 * Membuat tantangan CAPTCHA server-side dan menyimpan hash jawabannya di DB.
 * Jawaban TIDAK PERNAH dikirim ke client.
 */
export async function createCaptchaChallenge(ipAddress: string): Promise<CaptchaChallengeResponse> {
    const numA = crypto.randomInt(2, 19);
    const numB = crypto.randomInt(2, 19);
    const operators = ["+", "+"] as const;
    const op = operators[crypto.randomInt(0, operators.length)];
    const answer = op === "+" ? numA + numB : numA - numB;

    const challengeId = crypto.randomUUID();
    const answerHash = hashToken(`${challengeId}:${String(answer)}`);
    const expiresAt = new Date(Date.now() + CAPTCHA_TTL_MINUTES * 60 * 1000).toISOString();

    const supabase = getSupabaseAdminClient();
    const { error } = await supabase.from("auth_challenges").insert({
        id: challengeId,
        challenge_type: "CAPTCHA",
        ip_address: ipAddress,
        answer_hash: answerHash,
        attempts: 0,
        max_attempts: CAPTCHA_MAX_ATTEMPTS,
        expires_at: expiresAt,
    });

    if (error) {
        throw new Error(`Gagal membuat tantangan CAPTCHA server: ${error.message}`);
    }

    return {
        challengeId,
        question: `${numA} ${op} ${numB} = ?`,
        expiresInSeconds: CAPTCHA_TTL_MINUTES * 60,
    };
}

/**
 * Memverifikasi jawaban CAPTCHA di server terhadap record DB (single-use, TTL, max attempts).
 */
export async function verifyCaptchaChallenge(
    challengeId: string,
    userAnswer: string
): Promise<{ valid: boolean; reason?: string }> {
    const cleanId = (challengeId || "").trim();
    const cleanAnswer = (userAnswer || "").trim();

    if (!cleanId || !cleanAnswer || !/^-?\d+$/.test(cleanAnswer)) {
        return { valid: false, reason: "Format CAPTCHA tidak valid." };
    }

    const supabase = getSupabaseAdminClient();
    const { data: challenge, error } = await supabase
        .from("auth_challenges")
        .select("*")
        .eq("id", cleanId)
        .eq("challenge_type", "CAPTCHA")
        .maybeSingle();

    if (error || !challenge) {
        return { valid: false, reason: "Tantangan CAPTCHA tidak ditemukan." };
    }

    if (challenge.used_at) {
        return { valid: false, reason: "CAPTCHA sudah digunakan. Silakan muat ulang CAPTCHA." };
    }

    if (new Date(challenge.expires_at).getTime() <= Date.now()) {
        return { valid: false, reason: "CAPTCHA telah kedaluwarsa. Silakan muat ulang." };
    }

    if (challenge.attempts >= challenge.max_attempts) {
        return { valid: false, reason: "Batas percobaan CAPTCHA terlampaui. Muat ulang CAPTCHA baru." };
    }

    const expectedHash = hashToken(`${cleanId}:${cleanAnswer}`);
    const isMatch = safeConstantTimeCompare(expectedHash, challenge.answer_hash);

    if (!isMatch) {
        await supabase
            .from("auth_challenges")
            .update({ attempts: (challenge.attempts || 0) + 1 })
            .eq("id", cleanId);
        return { valid: false, reason: "Jawaban verifikasi CAPTCHA salah." };
    }

    // Tandai single-use agar tidak dapat dipakai ulang (replay attack prevention)
    await supabase
        .from("auth_challenges")
        .update({ used_at: new Date().toISOString() })
        .eq("id", cleanId);

    return { valid: true };
}
