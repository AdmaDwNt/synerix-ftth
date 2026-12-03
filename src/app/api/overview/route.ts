import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { requireApiAuth } from "@/lib/auth/session";
import { canAccessResource } from "@/lib/auth/permissions";

export const dynamic = "force-dynamic";

export async function GET() {
    try {
        const { auth, errorResponse } = await requireApiAuth();
        if (errorResponse) return errorResponse;

        const supabase = getSupabaseAdminClient();

        // 1. Work Logs (Private per teknisi, semua untuk Superadmin)
        let workLogCount = 0;
        if (canAccessResource(auth.user, "work_logs", "read")) {
            let workQuery = supabase.from("work_logs").select("*", { count: "exact", head: true });
            if (auth.user.role !== "superadmin") {
                workQuery = workQuery.or(
                    `user_id.eq.${auth.user.id},created_by_username.eq.${auth.user.username}`
                );
            }
            const { count, error } = await workQuery;
            if (error) throw error;
            workLogCount = count || 0;
        }

        // 2. Dismantle Queue (Shared jika berizin)
        let dismantleQueueCount = 0;
        if (canAccessResource(auth.user, "dismantles", "read")) {
            const { count, error } = await supabase
                .from("dismantle_tasks")
                .select("*", { count: "exact", head: true })
                .eq("status", "QUEUE");
            if (error) throw error;
            dismantleQueueCount = count || 0;
        }

        // 3. Joint Boxes (Shared jika berizin)
        let jointBoxCount = 0;
        if (canAccessResource(auth.user, "core_guide", "read")) {
            const { count, error } = await supabase
                .from("joint_boxes")
                .select("*", { count: "exact", head: true });
            if (error) throw error;
            jointBoxCount = count || 0;
        }

        return NextResponse.json({
            success: true,
            data: {
                workLogCount,
                dismantleQueueCount,
                jointBoxCount,
            },
        });
    } catch (err: unknown) {
        return NextResponse.json(
            {
                success: false,
                error: err instanceof Error ? err.message : "Gagal memuat statistik overview.",
            },
            { status: 500 }
        );
    }
}
