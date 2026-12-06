import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/client';
import { createClientServer } from '@/lib/supabase/server';

export async function GET(request: Request) {
  const supabase = await createClientServer();
  const { data: { user } } = await supabase.auth.getUser();
  
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const admin = getSupabaseAdmin();
  const { data, error } = await admin.from('merchants').select('*').eq('id', user.id).single();
  
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const supabase = await createClientServer();
  const { data: { user } } = await supabase.auth.getUser();
  
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await request.json();
  const cleanName = String(body?.businessName || '').trim();
  if (!cleanName) {
    return NextResponse.json({ error: 'Nama usaha wajib diisi' }, { status: 400 });
  }
  const admin = getSupabaseAdmin();

  // > Buat Baris Merchant Jika Belum Ada, atau Perbarui Nama Toko yang Sudah Ada
  const { data: existing } = await admin.from('merchants').select('id').eq('id', user.id).maybeSingle();
  const { error } = existing
    ? await admin.from('merchants').update({ business_name: cleanName }).eq('id', user.id)
    : await admin.from('merchants').insert({
        id: user.id,
        email: user.email || `merchant-${user.id.slice(0, 8)}@kitapay.id`,
        business_name: cleanName,
      });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true, businessName: cleanName });
}
