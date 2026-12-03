import { NextRequest, NextResponse } from 'next/server';
import {
  parseRawBillingnesiaText,
  checkDuplicationAndStage,
  getStagingItems,
  deleteStagingItem,
} from '@/lib/services/scraperStagingService';
import { requireApiAuth, recordStealthAuditLog } from '@/lib/auth/session';
import { canAccessResource } from '@/lib/auth/permissions';

export async function GET(req: NextRequest) {
  try {
    const { errorResponse } = await requireApiAuth({ resource: 'scraper_read', action: 'read' });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const rawFilter = searchParams.get('status') || 'ALL';
    const filter =
      rawFilter === 'BARU' || rawFilter === 'DUPLIKAT' || rawFilter === 'DISPATCHED'
        ? rawFilter
        : 'ALL';
    const items = await getStagingItems(filter);
    return NextResponse.json({ success: true, data: items });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal memuat staging items' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth({ resource: 'scraper_read', action: 'read' });
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const rawText = body.rawText;
    if (!rawText || typeof rawText !== 'string') {
      return NextResponse.json(
        { success: false, error: 'Teks Billingnesia mentah wajib diisi' },
        { status: 400 }
      );
    }

    // 100% Rule-based parsing (no AI)
    const parsed = parseRawBillingnesiaText(rawText);
    if (parsed.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Tidak ditemukan pola data tiket/pelanggan valid pada teks.' },
        { status: 422 }
      );
    }

    const staged = await checkDuplicationAndStage(parsed);

    await recordStealthAuditLog({
      userId: auth.user.id,
      username: auth.user.username,
      actionType: 'STAGE_SCRAPER_ITEMS',
      category: 'DATA_ACTIVITY',
      details: { count: staged.length },
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'unknown',
    });

    return NextResponse.json({
      success: true,
      message: `Berhasil memproses ${staged.length} data ke antrean staging.`,
      data: staged,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal memproses data staging' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth();
    if (errorResponse) return errorResponse;

    const hasWrite =
      canAccessResource(auth.user, 'dismantles', 'write') ||
      canAccessResource(auth.user, 'work_logs', 'write');
    if (!hasWrite) {
      return NextResponse.json(
        { success: false, error: 'Anda tidak memiliki izin menghapus antrean staging.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ success: false, error: 'ID wajib diisi' }, { status: 400 });
    }
    await deleteStagingItem(id);

    await recordStealthAuditLog({
      userId: auth.user.id,
      username: auth.user.username,
      actionType: 'DELETE_STAGING_ITEM',
      targetId: id,
      category: 'DATA_ACTIVITY',
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'unknown',
    });

    return NextResponse.json({ success: true, message: 'Item berhasil dihapus' });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal menghapus staging item' },
      { status: 500 }
    );
  }
}
