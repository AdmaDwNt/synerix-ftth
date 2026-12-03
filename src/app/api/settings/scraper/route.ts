import { NextRequest, NextResponse } from 'next/server';
import { getActiveScraperConfig, updateScraperConfig } from '@/lib/services/scraperConfigService';
import { requireApiAuth, recordStealthAuditLog } from '@/lib/auth/session';

export async function GET() {
  try {
    const { errorResponse } = await requireApiAuth({ role: 'superadmin' });
    if (errorResponse) return errorResponse;

    const config = await getActiveScraperConfig();
    return NextResponse.json({ success: true, data: config });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal memuat konfigurasi scraper' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth({ role: 'superadmin' });
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const updated = await updateScraperConfig(body, auth.user.username);
    if (!updated.success) {
      const status = updated.error?.toLowerCase().includes('url') || updated.error?.toLowerCase().includes('host') ? 400 : 500;
      return NextResponse.json({ success: false, error: updated.error || 'Gagal memperbarui konfigurasi' }, { status });
    }

    const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';
    await recordStealthAuditLog({
      userId: auth.user.id,
      username: auth.user.username,
      category: 'DATA_ACTIVITY',
      actionType: 'UPDATE_SCRAPER_CONFIG',
      riskLevel: 'WARNING',
      ipAddress: clientIp,
      userAgent: req.headers.get('user-agent') || 'unknown',
      details: {
        baseUrl: updated.data?.base_url,
        timeoutMs: updated.data?.timeout_ms,
      },
    });

    return NextResponse.json({ success: true, data: updated.data });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal memperbarui konfigurasi scraper' },
      { status: 500 }
    );
  }
}
