import { NextRequest, NextResponse } from 'next/server';
import { testBillingnesiaConnection } from '@/lib/services/scraperConfigService';
import { requireApiAuth } from '@/lib/auth/session';

export async function POST(req: NextRequest) {
  try {
    const { errorResponse } = await requireApiAuth({ role: 'superadmin' });
    if (errorResponse) return errorResponse;

    const body = await req.json().catch(() => ({}));
    const result = await testBillingnesiaConnection(typeof body?.baseUrl === 'string' ? body.baseUrl : undefined);
    return NextResponse.json({ success: result.reachable, ...result });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        success: false,
        reachable: false,
        error: error instanceof Error ? error.message : 'Koneksi gagal',
      },
      { status: 500 }
    );
  }
}
