import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase/server';
import { requireApiAuth, recordStealthAuditLog } from '@/lib/auth/session';

export async function GET() {
  try {
    const { auth, errorResponse } = await requireApiAuth({ resource: 'notion_notes', action: 'read' });
    if (errorResponse) return errorResponse;

    const supabase = getSupabaseAdminClient();
    let query = supabase
      .from('notion_notes')
      .select('*')
      .order('is_pinned', { ascending: false })
      .order('updated_at', { ascending: false });

    // Private secara default; hanya tampilkan milik sendiri atau yang ditandai is_shared (kecuali Superadmin)
    if (auth.user.role !== 'superadmin') {
      query = query.or(`user_id.eq.${auth.user.id},is_shared.eq.true`);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ success: true, data: data || [] });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal memuat catatan NOC' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth({ resource: 'notion_notes', action: 'write' });
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const supabase = getSupabaseAdminClient();

    const newNote = {
      title: typeof body.title === 'string' && body.title.trim() ? body.title.trim() : 'Catatan Baru',
      content_blocks: Array.isArray(body.content_blocks)
        ? body.content_blocks
        : [{ id: `b_${Date.now()}`, type: 'paragraph', content: '' }],
      tags: Array.isArray(body.tags) ? body.tags : [],
      is_pinned: Boolean(body.is_pinned),
      is_shared: Boolean(body.is_shared),
      user_id: auth.user.id,
      author: auth.user.full_name || auth.user.username,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase.from('notion_notes').insert([newNote]).select().single();
    if (error || !data) {
      return NextResponse.json(
        { success: false, error: error?.message || 'Gagal menyimpan catatan baru.' },
        { status: 500 }
      );
    }

    await recordStealthAuditLog({
      userId: auth.user.id,
      username: auth.user.username,
      actionType: 'CREATE_NOTION_NOTE',
      targetId: String(data.id),
      category: 'DATA_ACTIVITY',
      details: { title: newNote.title, is_shared: newNote.is_shared },
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'unknown',
    });

    return NextResponse.json({ success: true, data });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal membuat catatan' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth({ resource: 'notion_notes', action: 'write' });
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const { id, title, content_blocks, tags, is_pinned, is_shared } = body;
    if (!id || typeof id !== 'string') {
      return NextResponse.json({ success: false, error: 'ID catatan wajib diisi' }, { status: 400 });
    }

    const supabase = getSupabaseAdminClient();
    const { data: existing, error: fetchErr } = await supabase
      .from('notion_notes')
      .select('id, user_id')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr) {
      return NextResponse.json({ success: false, error: fetchErr.message }, { status: 500 });
    }
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Catatan tidak ditemukan.' }, { status: 404 });
    }

    if (auth.user.role !== 'superadmin' && existing.user_id !== auth.user.id) {
      return NextResponse.json(
        { success: false, error: 'Anda hanya dapat mengubah catatan milik Anda sendiri.' },
        { status: 403 }
      );
    }

    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (typeof title === 'string') payload.title = title;
    if (Array.isArray(content_blocks)) payload.content_blocks = content_blocks;
    if (Array.isArray(tags)) payload.tags = tags;
    if (typeof is_pinned === 'boolean') payload.is_pinned = is_pinned;
    if (typeof is_shared === 'boolean') payload.is_shared = is_shared;

    const { data, error } = await supabase
      .from('notion_notes')
      .update(payload)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, data });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal memperbarui catatan' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth({ resource: 'notion_notes', action: 'delete' });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ success: false, error: 'ID wajib diisi' }, { status: 400 });

    const supabase = getSupabaseAdminClient();
    const { data: existing, error: fetchErr } = await supabase
      .from('notion_notes')
      .select('id, user_id')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr) {
      return NextResponse.json({ success: false, error: fetchErr.message }, { status: 500 });
    }
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Catatan tidak ditemukan.' }, { status: 404 });
    }

    if (auth.user.role !== 'superadmin' && existing.user_id !== auth.user.id) {
      return NextResponse.json(
        { success: false, error: 'Anda tidak memiliki izin menghapus catatan milik pengguna lain.' },
        { status: 403 }
      );
    }

    const { error: deleteErr } = await supabase.from('notion_notes').delete().eq('id', id);
    if (deleteErr) {
      return NextResponse.json({ success: false, error: deleteErr.message }, { status: 500 });
    }

    await recordStealthAuditLog({
      userId: auth.user.id,
      username: auth.user.username,
      actionType: 'DELETE_NOTION_NOTE',
      targetId: id,
      category: 'DATA_ACTIVITY',
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'unknown',
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal menghapus catatan' },
      { status: 500 }
    );
  }
}
