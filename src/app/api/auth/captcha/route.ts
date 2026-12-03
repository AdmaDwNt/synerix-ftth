import { NextRequest, NextResponse } from "next/server";
import { createCaptchaChallenge } from "@/lib/security/captchaService";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
    try {
        const ipAddress =
            req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
            req.headers.get("x-real-ip") ||
            "127.0.0.1";

        const challenge = await createCaptchaChallenge(ipAddress);
        return NextResponse.json({
            success: true,
            ...challenge,
        });
    } catch (err: unknown) {
        console.error("Gagal membuat CAPTCHA challenge:", err);
        return NextResponse.json(
            {
                success: false,
                error: err instanceof Error ? err.message : "Gagal memuat tantangan CAPTCHA.",
            },
            { status: 500 }
        );
    }
}
