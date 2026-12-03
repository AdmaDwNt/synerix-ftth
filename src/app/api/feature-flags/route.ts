import { NextRequest, NextResponse } from 'next/server';
import { getAllFeatureFlags, updateFeatureFlag } from '@/lib/services/featureFlagsService';
import { requireApiAuth, recordStealthAuditLog } from '@/lib/auth/session';

export async function GET() {
  try {
    const { errorResponse } = await requireApiAuth();
    if (errorResponse) return errorResponse;

    const flags = await getAllFeatureFlags();
    return NextResponse.json({ success: true, data: flags });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal memuat feature flags' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth({ role: 'superadmin' });
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const { key, isEnabled } = body;

    if (!key || typeof key !== 'string' || typeof isEnabled !== 'boolean') {
      return NextResponse.json(
        { success: false, error: 'Key dan isEnabled wajib diisi' },
        { status: 400 }
      );
    }

    const updated = await updateFeatureFlag(key.trim(), isEnabled, auth.user.username);

    const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';
    await recordStealthAuditLog({
      userId: auth.user.id,
      username: auth.user.username,
      category: 'DATA_ACTIVITY',
      actionType: 'UPDATE_FEATURE_FLAG',
      targetId: key.trim(),
      riskLevel: 'INFO',
      ipAddress: clientIp,
      userAgent: req.headers.get('user-agent') || 'unknown',
      details: { key: key.trim(), isEnabled },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengubah feature flag';
    const status = message.includes('bukan modul Beta') || message.includes('tidak ditemukan') ? 400 : 500;
    return NextResponse.json({ success: false, error: message }, { status });
  }
}
