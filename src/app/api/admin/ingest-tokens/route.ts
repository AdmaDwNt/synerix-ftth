import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { requireApiAuth, recordStealthAuditLog } from "@/lib/auth/session";
import { issueUserIngestToken, revokeIngestToken } from "@/lib/services/ingestTokenService";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
    const { auth, errorResponse } = await requireApiAuth();
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const targetUserId = searchParams.get("userId");
    const supabase = getSupabaseAdminClient();

    // Teknisi hanya boleh melihat metadata token miliknya sendiri
    if (auth.user.role !== "superadmin") {
        const { data, error } = await supabase
            .from("user_ingest_tokens")
            .select("id, user_id, token_prefix, label, scopes, is_active, revoked_at, last_used_at, created_at")
            .eq("user_id", auth.user.id)
            .order("created_at", { ascending: false });

        if (error) {
            return NextResponse.json({ success: false, error: error.message }, { status: 500 });
        }
        return NextResponse.json({ success: true, tokens: data || [] });
    }

    let query = supabase
        .from("user_ingest_tokens")
        .select("id, user_id, token_prefix, label, scopes, is_active, revoked_at, last_used_at, created_at, synerix_users(username, full_name)")
        .order("created_at", { ascending: false });

    if (targetUserId) {
        query = query.eq("user_id", targetUserId);
    }

    const { data, error } = await query;
    if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, tokens: data || [] });
}

export async function POST(req: NextRequest) {
    const { auth, errorResponse } = await requireApiAuth({ role: "superadmin" });
    if (errorResponse) return errorResponse;

    try {
        const body = await req.json();
        const targetUserId = (body.userId || auth.user.id).trim();
        const label = (body.label || "Bookmarklet HP").trim();

        const issued = await issueUserIngestToken({
            targetUserId,
            createdByUserId: auth.user.id,
            label,
            revokeExisting: body.revokeExisting !== false,
        });

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "ISSUE_INGEST_TOKEN",
            targetId: targetUserId,
            category: "AUTH_SESSION",
            riskLevel: "INFO",
            details: { token_id: issued.id, token_prefix: issued.token_prefix, label },
            strict: true,
        });

        return NextResponse.json({ success: true, issued });
    } catch (err) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal menerbitkan token ingest." },
            { status: 500 }
        );
    }
}

export async function DELETE(req: NextRequest) {
    const { auth, errorResponse } = await requireApiAuth({ role: "superadmin" });
    if (errorResponse) return errorResponse;

    try {
        const { searchParams } = new URL(req.url);
        const tokenId = searchParams.get("id");
        if (!tokenId) {
            return NextResponse.json({ success: false, error: "Parameter id token wajib diisi." }, { status: 400 });
        }

        await revokeIngestToken(tokenId);

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "REVOKE_INGEST_TOKEN",
            targetId: tokenId,
            category: "AUTH_SESSION",
            riskLevel: "WARNING",
            strict: true,
        });

        return NextResponse.json({ success: true, message: "Token ingest berhasil dicabut." });
    } catch (err) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal mencabut token ingest." },
            { status: 500 }
        );
    }
}
