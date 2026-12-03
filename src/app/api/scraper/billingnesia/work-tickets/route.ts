/**
 * ============================================================================
 * MODUL       : Scraper Tiket Pekerjaan (Work Tickets)
 * FILE        : src/app/api/scraper/billingnesia/work-tickets/route.ts
 * DESKRIPSI   : API Route untuk menarik daftar tiket dari Billingnesia
 *               tableTiket dengan isolasi sesi pengguna aktif.
 * ============================================================================
 */

// ----------------------------------------------------------------------------
// BAGIAN 1: IMPORT & DEPENDENCIES
// ----------------------------------------------------------------------------
import { NextRequest, NextResponse } from "next/server";
import { scrapeWorkTicketsTable } from "@/lib/scraper/billingnesiaScraper";
import { requireApiAuth, recordStealthAuditLog } from "@/lib/auth/session";

// ----------------------------------------------------------------------------
// BAGIAN 2: DEFINISI TIPE & INTERFACE (TYPESCRIPT CONTRACT)
// ----------------------------------------------------------------------------
interface WorkTicketsRequestBody {
    date?: string;
    jenis?: string;
    page?: number;
    perPage?: number;
    search?: string;
}

// ----------------------------------------------------------------------------
// BAGIAN 3: KONSTANTA & KONFIGURASI
// ----------------------------------------------------------------------------
export const maxDuration = 10;
export const dynamic = "force-dynamic";

// ----------------------------------------------------------------------------
// BAGIAN 4: LOGIKA UTAMA (CORE BUSINESS LOGIC - POST)
// ----------------------------------------------------------------------------
export async function POST(req: NextRequest) {
    try {
        const { auth, errorResponse } = await requireApiAuth({ resource: "scraper_read", action: "read" });
        if (errorResponse) return errorResponse;

        const body: WorkTicketsRequestBody = await req.json().catch(() => ({}));
        const { date, jenis, page, perPage, search } = body;

        const userCookie = auth.billingnesiaCookie;

        const result = await scrapeWorkTicketsTable({
            date,
            jenis: jenis || "TEKNIS",
            page: page ? Number(page) : 1,
            perPage: perPage ? Number(perPage) : 25,
            search,
            userSessionCookie: userCookie,
        });

        await recordStealthAuditLog({
            userId: auth.user.id,
            username: auth.user.username,
            actionType: "SCRAPE_WORK_TICKETS",
            category: "DATA_ACTIVITY",
            details: { date, jenis: jenis || "TEKNIS", page: page || 1, search: search || null },
            ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
            userAgent: req.headers.get("user-agent") || "unknown",
        });

        return NextResponse.json({
            success: true,
            data: result,
        });
    } catch (err: unknown) {
        console.error("API /api/scraper/billingnesia/work-tickets error:", err);
        return NextResponse.json(
            {
                success: false,
                error: err instanceof Error ? err.message : "Gagal mengambil daftar tiket pekerjaan dari Billingnesia.",
            },
            { status: 500 }
        );
    }
}

// ----------------------------------------------------------------------------
// BAGIAN 5: HELPER / UTILITY FUNCTIONS
// ----------------------------------------------------------------------------
// Tidak ada helper tambahan pada route ini

// ----------------------------------------------------------------------------
// BAGIAN 6: EXPORT & PUBLIC API
// ----------------------------------------------------------------------------
// POST Handler diekspor untuk Next.js Route Handler
