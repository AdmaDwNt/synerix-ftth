import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth/session";
import { blockIpAddress, unblockIpAddress } from "@/lib/services/auditLogService";

export async function POST(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ role: "superadmin" });
        if (errorResponse) return errorResponse;

        const body = await req.json();
        const ipAddress = (body.ipAddress || "").trim();
        const action = body.action;
        const reason = (body.reason || "").trim();

        if (!ipAddress) {
            return NextResponse.json({ success: false, error: "Alamat IP wajib diisi." }, { status: 400 });
        }

        if (action === "UNBLOCK") {
            const result = await unblockIpAddress(ipAddress, auth.user.username);
            if (!result.success) {
                return NextResponse.json({ success: false, error: result.error }, { status: 500 });
            }
            return NextResponse.json(result);
        }

        const result = await blockIpAddress(
            ipAddress,
            reason || `Manual block by ${auth.user.username}`,
            auth.user.username
        );
        if (!result.success) {
            return NextResponse.json({ success: false, error: result.error }, { status: 500 });
        }
        return NextResponse.json(result);
    } catch (err) {
        return NextResponse.json(
            { success: false, error: err instanceof Error ? err.message : "Gagal mengubah status blokir IP." },
            { status: 500 }
        );
    }
}
