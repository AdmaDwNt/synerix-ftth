import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase/server';
import { requireApiAuth, recordStealthAuditLog } from '@/lib/auth/session';

export async function GET() {
  try {
    const { errorResponse } = await requireApiAuth({ resource: 'noc_sheets', action: 'read' });
    if (errorResponse) return errorResponse;

    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
      .from('noc_sheets')
      .select('*')
      .order('created_at', { ascending: true });

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ success: true, data: data || [] });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal memuat sheet NOC' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth({ resource: 'noc_sheets', action: 'write' });
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const supabase = getSupabaseAdminClient();

    const newSheet = {
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'Sheet Baru',
      columns: Array.isArray(body.columns) ? body.columns : ['Kolom 1', 'Kolom 2', 'Kolom 3'],
      rows: Array.isArray(body.rows) ? body.rows : [],
      created_by: auth.user.username,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase.from('noc_sheets').insert([newSheet]).select().single();
    if (error || !data) {
      return NextResponse.json(
        { success: false, error: error?.message || 'Gagal membuat sheet NOC baru.' },
        { status: 500 }
      );
    }

    await recordStealthAuditLog({
      userId: auth.user.id,
      username: auth.user.username,
      actionType: 'CREATE_NOC_SHEET',
      targetId: String(data.id),
      category: 'DATA_ACTIVITY',
      details: { name: newSheet.name },
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'unknown',
    });

    return NextResponse.json({ success: true, data });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal menyimpan sheet NOC' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth({ resource: 'noc_sheets', action: 'write' });
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const { id, name, columns, rows } = body;
    if (!id || typeof id !== 'string') {
      return NextResponse.json({ success: false, error: 'ID sheet wajib diisi' }, { status: 400 });
    }

    const supabase = getSupabaseAdminClient();
    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (typeof name === 'string') payload.name = name;
    if (Array.isArray(columns)) payload.columns = columns;
    if (Array.isArray(rows)) payload.rows = rows;

    const { data, error } = await supabase
      .from('noc_sheets')
      .update(payload)
      .eq('id', id)
      .select()
      .maybeSingle();

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ success: false, error: 'Sheet tidak ditemukan.' }, { status: 404 });
    }

    await recordStealthAuditLog({
      userId: auth.user.id,
      username: auth.user.username,
      actionType: 'UPDATE_NOC_SHEET',
      targetId: id,
      category: 'DATA_ACTIVITY',
      details: { name: data.name, rowCount: Array.isArray(data.rows) ? data.rows.length : 0 },
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'unknown',
    });

    return NextResponse.json({ success: true, data });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal memperbarui sheet NOC' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth({ resource: 'noc_sheets', action: 'delete' });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ success: false, error: 'ID wajib diisi' }, { status: 400 });

    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.from('noc_sheets').delete().eq('id', id).select();
    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
    if (!data || data.length === 0) {
      return NextResponse.json({ success: false, error: 'Sheet tidak ditemukan.' }, { status: 404 });
    }

    await recordStealthAuditLog({
      userId: auth.user.id,
      username: auth.user.username,
      actionType: 'DELETE_NOC_SHEET',
      targetId: id,
      category: 'DATA_ACTIVITY',
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'unknown',
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal menghapus sheet NOC' },
      { status: 500 }
    );
  }
}
