import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase/server';
import { requireApiAuth, recordStealthAuditLog } from '@/lib/auth/session';

export async function GET(req: NextRequest) {
  try {
    const { errorResponse } = await requireApiAuth({ resource: 'ticket_history', action: 'read' });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const staff = searchParams.get('staff')?.trim();
    const shift = searchParams.get('shift')?.trim();
    const startDate = searchParams.get('startDate')?.trim();
    const endDate = searchParams.get('endDate')?.trim();

    const supabase = getSupabaseAdminClient();
    let query = supabase
      .from('shift_ticket_reports')
      .select('*')
      .order('report_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (staff && staff !== 'ALL') {
      query = query.ilike('staff_name', `%${staff}%`);
    }
    if (shift && shift !== 'ALL') {
      query = query.eq('shift', shift);
    }
    if (startDate) {
      query = query.gte('report_date', startDate);
    }
    if (endDate) {
      query = query.lte('report_date', endDate);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ success: true, data: data || [] });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal memuat riwayat tiket shift' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth({ resource: 'ticket_history', action: 'write' });
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const staffName = typeof body.staff_name === 'string' ? body.staff_name.trim() : '';
    const shift = typeof body.shift === 'string' ? body.shift.trim() : '';
    if (!staffName || !shift) {
      return NextResponse.json({ success: false, error: 'Nama staff dan shift wajib diisi' }, { status: 400 });
    }

    const supabase = getSupabaseAdminClient();
    const newReport = {
      user_id: auth.user.id,
      staff_name: staffName,
      shift,
      report_date: body.report_date || new Date().toISOString().slice(0, 10),
      report_time:
        body.report_time ||
        `${new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB`,
      tickets_received: Math.max(0, Number(body.tickets_received) || 0),
      tickets_handled: Math.max(0, Number(body.tickets_handled) || 0),
      notes: typeof body.notes === 'string' ? body.notes.trim() : '',
      created_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('shift_ticket_reports')
      .insert([newReport])
      .select()
      .single();

    if (error || !data) {
      return NextResponse.json(
        { success: false, error: error?.message || 'Gagal menyimpan laporan tiket shift' },
        { status: 500 }
      );
    }

    await recordStealthAuditLog({
      userId: auth.user.id,
      username: auth.user.username,
      actionType: 'CREATE_SHIFT_TICKET_REPORT',
      targetId: String(data.id),
      category: 'DATA_ACTIVITY',
      details: { staff_name: staffName, shift, report_date: newReport.report_date },
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'unknown',
    });

    return NextResponse.json({ success: true, data });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal menyimpan laporan tiket shift' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { auth, errorResponse } = await requireApiAuth({ resource: 'ticket_history', action: 'delete' });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ success: false, error: 'ID wajib diisi' }, { status: 400 });

    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
      .from('shift_ticket_reports')
      .delete()
      .eq('id', id)
      .select();

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
    if (!data || data.length === 0) {
      return NextResponse.json({ success: false, error: 'Laporan tidak ditemukan' }, { status: 404 });
    }

    await recordStealthAuditLog({
      userId: auth.user.id,
      username: auth.user.username,
      actionType: 'DELETE_SHIFT_TICKET_REPORT',
      targetId: id,
      category: 'DATA_ACTIVITY',
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'unknown',
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Gagal menghapus laporan tiket shift' },
      { status: 500 }
    );
  }
}
