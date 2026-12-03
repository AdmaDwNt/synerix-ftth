import { NextRequest, NextResponse } from 'next/server';
import { dispatchStagingItems } from '@/lib/services/scraperStagingService';
import { requireApiAuth, recordStealthAuditLog } from '@/lib/auth/session';
import { canAccessResource } from '@/lib/auth/permissions';

export async function POST(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth();
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const { stagingIds, destination } = body;

    if (!Array.isArray(stagingIds) || stagingIds.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Pilih minimal satu data staging untuk dikirim' },
        { status: 400 }
      );
    }

    if (destination !== 'DISMANTLE' && destination !== 'WORK_LOG') {
      return NextResponse.json(
        { success: false, error: 'Tujuan harus DISMANTLE atau WORK_LOG' },
        { status: 400 }
      );
    }

    const requiredResource = destination === 'DISMANTLE' ? 'dismantles' : 'work_logs';
    if (!canAccessResource(auth.user, requiredResource, 'write')) {
      return NextResponse.json(
        { success: false, error: `Anda tidak memiliki izin mengirim data ke ${destination}.` },
        { status: 403 }
      );
    }

    const result = await dispatchStagingItems(stagingIds, destination, {
      id: auth.user.id,
      username: auth.user.username,
    });
    if (!result.success) {
      return NextResponse.json({ success: false, error: result.error || 'Gagal mengirim data' }, { status: 500 });
    }

    await recordStealthAuditLog({
      userId: auth.user.id,
      username: auth.user.username,
      actionType: 'DISPATCH_STAGING_ITEMS',
      category: 'DATA_ACTIVITY',
      details: { destination, count: result.dispatchedCount, stagingIdsCount: stagingIds.length },
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'unknown',
    });

    return NextResponse.json({
      success: true,
      message: `Berhasil mengirim ${result.dispatchedCount} data ke ${destination === 'DISMANTLE' ? '/dismantles' : '/pekerjaan'}`,
      dispatchedCount: result.dispatchedCount,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal mengirim data staging' },
      { status: 500 }
    );
  }
}
