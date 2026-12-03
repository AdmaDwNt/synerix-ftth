import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { requireApiAuth } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
    try {
        const { errorResponse } = await requireApiAuth({ role: "superadmin" });
        if (errorResponse) return errorResponse;

        const { searchParams } = new URL(req.url);
        const usernameFilter = searchParams.get("username")?.trim();
        const actionFilter = searchParams.get("action")?.trim();
        const categoryFilter = searchParams.get("category")?.trim();
        const limit = Math.min(Number(searchParams.get("limit")) || 50, 200);

        const supabase = getSupabaseAdminClient();

        let query = supabase
            .from("user_activity_audit_logs")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(limit);

        if (usernameFilter && usernameFilter !== "ALL") {
            query = query.eq("username", usernameFilter);
        }
        if (actionFilter && actionFilter !== "ALL") {
            query = query.eq("action_type", actionFilter);
        }
        if (categoryFilter && categoryFilter !== "ALL") {
            query = query.eq("category", categoryFilter);
        }

        const [logsRes, usersRes, blockedRes] = await Promise.all([
            query,
            supabase.from("synerix_users").select("username, full_name, role").order("username", { ascending: true }),
            supabase.from("blocked_ips").select("*").order("created_at", { ascending: false }),
        ]);

        if (logsRes.error) {
            return NextResponse.json({ success: false, error: logsRes.error.message }, { status: 500 });
        }
        if (blockedRes.error) {
            return NextResponse.json({ success: false, error: blockedRes.error.message }, { status: 500 });
        }

        return NextResponse.json({
            success: true,
            logs: logsRes.data || [],
            users: usersRes.data || [],
            blockedIps: blockedRes.data || [],
        });
    } catch (err) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal memuat audit logs." },
            { status: 500 }
        );
    }
}
