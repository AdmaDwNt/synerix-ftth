import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase/server';
import { requireApiAuth, recordStealthAuditLog } from '@/lib/auth/session';

export async function GET() {
  try {
    const { errorResponse } = await requireApiAuth({ resource: 'wa_templates', action: 'read' });
    if (errorResponse) return errorResponse;

    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
      .from('wa_templates')
      .select('*')
      .order('created_at', { ascending: true });

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ success: true, data: data || [] });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal memuat template WhatsApp' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth({ resource: 'wa_templates', action: 'write' });
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const content = typeof body.content === 'string' ? body.content : '';
    if (!title || !content) {
      return NextResponse.json({ success: false, error: 'Judul dan isi template wajib diisi' }, { status: 400 });
    }

    const supabase = getSupabaseAdminClient();
    const newTemplate = {
      title,
      category: typeof body.category === 'string' && body.category.trim() ? body.category.trim() : 'UMUM',
      content,
      tags: Array.isArray(body.tags) ? body.tags : [],
      created_by: auth.user.username,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('wa_templates')
      .insert([newTemplate])
      .select()
      .single();

    if (error || !data) {
      return NextResponse.json(
        { success: false, error: error?.message || 'Gagal menyimpan template WhatsApp' },
        { status: 500 }
      );
    }

    await recordStealthAuditLog({
      userId: auth.user.id,
      username: auth.user.username,
      actionType: 'CREATE_WA_TEMPLATE',
      targetId: String(data.id),
      category: 'DATA_ACTIVITY',
      details: { title, category: newTemplate.category },
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'unknown',
    });

    return NextResponse.json({ success: true, data });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal membuat template WhatsApp' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth({ resource: 'wa_templates', action: 'write' });
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const { id, title, category, content, tags } = body;
    if (!id || typeof id !== 'string') {
      return NextResponse.json({ success: false, error: 'ID template wajib diisi' }, { status: 400 });
    }

    const supabase = getSupabaseAdminClient();
    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (typeof title === 'string') payload.title = title;
    if (typeof category === 'string') payload.category = category;
    if (typeof content === 'string') payload.content = content;
    if (Array.isArray(tags)) payload.tags = tags;

    const { data, error } = await supabase
      .from('wa_templates')
      .update(payload)
      .eq('id', id)
      .select()
      .maybeSingle();

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ success: false, error: 'Template tidak ditemukan' }, { status: 404 });
    }

    await recordStealthAuditLog({
      userId: auth.user.id,
      username: auth.user.username,
      actionType: 'UPDATE_WA_TEMPLATE',
      targetId: id,
      category: 'DATA_ACTIVITY',
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'unknown',
    });

    return NextResponse.json({ success: true, data });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal memperbarui template WhatsApp' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth({ resource: 'wa_templates', action: 'delete' });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ success: false, error: 'ID wajib diisi' }, { status: 400 });

    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
      .from('wa_templates')
      .delete()
      .eq('id', id)
      .select();

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
    if (!data || data.length === 0) {
      return NextResponse.json({ success: false, error: 'Template tidak ditemukan' }, { status: 404 });
    }

    await recordStealthAuditLog({
      userId: auth.user.id,
      username: auth.user.username,
      actionType: 'DELETE_WA_TEMPLATE',
      targetId: id,
      category: 'DATA_ACTIVITY',
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'unknown',
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal menghapus template WhatsApp' },
      { status: 500 }
    );
  }
}
