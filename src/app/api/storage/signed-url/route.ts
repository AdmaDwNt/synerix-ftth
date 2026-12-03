import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { requireApiAuth } from "@/lib/auth/session";
import { canAccessResource, ResourceKey } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

const BUCKET_NAME = "ticket-activities";
const ALLOWED_PREFIXES = ["dismantles/", "core-guide/", "tickets/", "evidence/"];
const SAFE_PATH_REGEX = /^[a-z0-9\-_/]+\.(jpg|jpeg|png|webp)$/i;

export async function GET(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth();
        if (errorResponse) return errorResponse;

        const { searchParams } = new URL(req.url);
        const rawPath = (searchParams.get("path") || "").trim();
        const shouldRedirect = searchParams.get("redirect") === "1";

        if (!rawPath || rawPath.includes("..") || rawPath.startsWith("/") || !SAFE_PATH_REGEX.test(rawPath)) {
            return NextResponse.json({ success: false, error: "Path file tidak valid." }, { status: 400 });
        }

        const matchedPrefix = ALLOWED_PREFIXES.find((prefix) => rawPath.startsWith(prefix));
        if (!matchedPrefix) {
            return NextResponse.json({ success: false, error: "Folder path tidak diizinkan." }, { status: 403 });
        }

        let requiredResource: ResourceKey = "dismantles";
        if (matchedPrefix === "core-guide/") {
            requiredResource = "core_guide";
        } else if (matchedPrefix === "tickets/") {
            requiredResource = "work_logs";
        }

        if (!canAccessResource(auth.user, requiredResource, "read")) {
            return NextResponse.json(
                { success: false, error: "Anda tidak memiliki izin melihat lampiran ini." },
                { status: 403 }
            );
        }

        // Untuk file work_logs/tickets privat, pastikan pemilik atau Superadmin
        if (requiredResource === "work_logs" && auth.user.role !== "superadmin") {
            const pathSegments = rawPath.split("/");
            const ownerSegment = pathSegments[1];
            if (ownerSegment !== auth.user.id) {
                return NextResponse.json(
                    { success: false, error: "Lampiran bersifat privat." },
                    { status: 403 }
                );
            }
        }

        const supabase = getSupabaseAdminClient();
        const { data, error } = await supabase.storage
            .from(BUCKET_NAME)
            .createSignedUrl(rawPath, 120);

        if (error || !data?.signedUrl) {
            return NextResponse.json(
                { success: false, error: error?.message || "Gagal membuat signed URL." },
                { status: 404 }
            );
        }

        if (shouldRedirect) {
            return NextResponse.redirect(data.signedUrl, {
                status: 302,
                headers: {
                    "Cache-Control": "private, no-store, max-age=0",
                },
            });
        }

        return NextResponse.json(
            { success: true, signedUrl: data.signedUrl, expiresInSeconds: 120 },
            { headers: { "Cache-Control": "private, no-store, max-age=0" } }
        );
    } catch (err: unknown) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal mengakses file." },
            { status: 500 }
        );
    }
}
