import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { requireApiAuth, recordStealthAuditLog } from "@/lib/auth/session";
import { canAccessResource, ResourceKey } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const BUCKET_NAME = "ticket-activities";

const ALLOWED_MIME_EXT: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
};

const ALLOWED_FOLDERS = new Set(["dismantles", "core-guide", "tickets", "evidence"]);

function detectImageSignature(bytes: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
    if (bytes.length < 12) return null;
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return "image/jpeg";
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
    ) {
        return "image/png";
    }
    // WEBP: RIFF....WEBP
    if (
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
    ) {
        return "image/webp";
    }
    return null;
}

export async function POST(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth();
        if (errorResponse) return errorResponse;

        const formData = await req.formData();
        const fileEntry = formData.get("file");
        const rawFolder = String(formData.get("folder") || "evidence").trim().toLowerCase();
        const rawResource = String(formData.get("resource") || "").trim();

        const targetResource: ResourceKey =
            rawResource === "core_guide" || rawResource === "work_logs" || rawResource === "dismantles"
                ? rawResource
                : rawFolder === "core-guide"
                ? "core_guide"
                : "dismantles";

        if (!canAccessResource(auth.user, targetResource, "write")) {
            return NextResponse.json(
                { success: false, error: "Anda tidak memiliki izin mengunggah bukti ke modul ini." },
                { status: 403 }
            );
        }

        if (!(fileEntry instanceof File)) {
            return NextResponse.json(
                { success: false, error: "File gambar wajib disertakan." },
                { status: 400 }
            );
        }

        if (fileEntry.size === 0 || fileEntry.size > MAX_UPLOAD_BYTES) {
            return NextResponse.json(
                { success: false, error: "Ukuran file harus antara 1 byte hingga maksimal 5 MB." },
                { status: 400 }
            );
        }

        const declaredExt = ALLOWED_MIME_EXT[fileEntry.type.toLowerCase()];
        if (!declaredExt) {
            return NextResponse.json(
                { success: false, error: "Format file ditolak. Hanya JPG, PNG, atau WEBP yang diizinkan." },
                { status: 400 }
            );
        }

        const arrayBuffer = await fileEntry.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const detectedMime = detectImageSignature(buffer);
        if (!detectedMime) {
            return NextResponse.json(
                { success: false, error: "Isi file bukan gambar JPG/PNG/WEBP yang valid." },
                { status: 400 }
            );
        }

        const folder = ALLOWED_FOLDERS.has(rawFolder) ? rawFolder : "evidence";
        const ext = ALLOWED_MIME_EXT[detectedMime];
        const storagePath = `${folder}/${auth.user.id}/${crypto.randomUUID()}.${ext}`;

        const supabase = getSupabaseAdminClient();
        const { error: uploadErr } = await supabase.storage
            .from(BUCKET_NAME)
            .upload(storagePath, buffer, {
                contentType: detectedMime,
                upsert: false,
            });

        if (uploadErr) {
            return NextResponse.json(
                { success: false, error: `Gagal mengunggah gambar: ${uploadErr.message}` },
                { status: 500 }
            );
        }

        const { data: signedData } = await supabase.storage
            .from(BUCKET_NAME)
            .createSignedUrl(storagePath, 3600);

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "UPLOAD_EVIDENCE_IMAGE",
            targetId: storagePath,
            category: "DATA_ACTIVITY",
            details: { folder, mime: detectedMime, sizeBytes: fileEntry.size },
            ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
            userAgent: req.headers.get("user-agent") || "unknown",
        });

        const proxyUrl = `/api/storage/signed-url?path=${encodeURIComponent(storagePath)}&redirect=1`;

        return NextResponse.json({
            success: true,
            path: storagePath,
            proxyUrl,
            signedUrl: signedData?.signedUrl || null,
        });
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal mengunggah file." },
            { status: 500 }
        );
    }
}
