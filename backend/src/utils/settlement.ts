import { supabaseAdmin } from '../supabase';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// > Hitung Batas Waktu Transaksi untuk Settlement Live H+1 Pukul 12.00 WIB (Setiap Hari Termasuk Weekend)
export function getLiveSettlementCutoff(now: Date = new Date()): Date {
  const wibDate = new Date(now.getTime() + WIB_OFFSET_MS);
  const wibYear = wibDate.getUTCFullYear();
  const wibMonth = wibDate.getUTCMonth();
  const wibDay = wibDate.getUTCDate();

  // 00:00 WIB & 12:00 WIB hari ini dalam UTC
  const todayStartWibInUtcMs = Date.UTC(wibYear, wibMonth, wibDay, 0, 0, 0, 0) - WIB_OFFSET_MS;
  const todayNoonWibInUtcMs = todayStartWibInUtcMs + 12 * 60 * 60 * 1000;
  // Jika sudah melewati 12.00 WIB (> 12:00:00 WIB) hari ini, transaksi sebelum 00.00 WIB hari ini (H+1) siap cair.
  // Jika masih <= 12.00 WIB hari ini, baru transaksi sebelum 00.00 WIB kemarin yang sudah melewati 12.00 WIB kemarin.
  const daysBack = now.getTime() > todayNoonWibInUtcMs ? 0 : 1;

  return new Date(todayStartWibInUtcMs - daysBack * DAY_MS);
}

// > Pindahkan Saldo Tertunda ke Saldo Aktif untuk Satu Merchant (Atomik Anti-Double-Settle)
export async function settleMerchantTransactions(
  merchantId: string,
  isSandbox: boolean,
  now: Date = new Date()
): Promise<number> {
  let query = supabaseAdmin
    .from('transactions')
    .select('id')
    .eq('merchant_id', merchantId)
    .eq('is_sandbox', isSandbox)
    .in('status', ['PAID', 'COMPLETED'])
    .eq('settled', false);

  if (isSandbox) {
    const sandboxThreshold = new Date(now.getTime() - 60 * 1000);
    query = query.lte('created_at', sandboxThreshold.toISOString());
  } else {
    const liveCutoff = getLiveSettlementCutoff(now);
    query = query.lt('created_at', liveCutoff.toISOString());
  }

  const { data: candidates } = await query;
  if (!candidates || candidates.length === 0) return 0;

  const candidateIds = candidates.map((tx) => tx.id);

  // Kunci atomik dengan filter settled=false agar tidak terjadi double-settlement
  const { data: settledRows } = await supabaseAdmin
    .from('transactions')
    .update({ settled: true })
    .in('id', candidateIds)
    .eq('settled', false)
    .select('id, net_amount');

  if (!settledRows || settledRows.length === 0) return 0;

  const totalToSettle = settledRows.reduce((sum, tx) => sum + Number(tx.net_amount || 0), 0);
  if (totalToSettle <= 0) return 0;

  const { data: currentMerchant } = await supabaseAdmin
    .from('merchants')
    .select('available_balance, pending_balance, sandbox_balance, sandbox_pending_balance')
    .eq('id', merchantId)
    .single();

  if (!currentMerchant) return 0;

  if (isSandbox) {
    await supabaseAdmin
      .from('merchants')
      .update({
        sandbox_balance: (currentMerchant.sandbox_balance || 0) + totalToSettle,
        sandbox_pending_balance: Math.max(0, (currentMerchant.sandbox_pending_balance || 0) - totalToSettle)
      })
      .eq('id', merchantId);
  } else {
    await supabaseAdmin
      .from('merchants')
      .update({
        available_balance: (currentMerchant.available_balance || 0) + totalToSettle,
        pending_balance: Math.max(0, (currentMerchant.pending_balance || 0) - totalToSettle)
      })
      .eq('id', merchantId);
  }

  return totalToSettle;
}

// > Jalankan Settlement Live H+1 Global untuk Semua Merchant yang Memenuhi Syarat
export async function runGlobalLiveSettlement(now: Date = new Date()): Promise<void> {
  const liveCutoff = getLiveSettlementCutoff(now);
  const { data: rows } = await supabaseAdmin
    .from('transactions')
    .select('merchant_id')
    .eq('is_sandbox', false)
    .in('status', ['PAID', 'COMPLETED'])
    .eq('settled', false)
    .lt('created_at', liveCutoff.toISOString());

  if (!rows || rows.length === 0) return;

  const merchantIds = Array.from(new Set(rows.map((r) => r.merchant_id).filter(Boolean)));
  for (const merchantId of merchantIds) {
    await settleMerchantTransactions(merchantId, false, now);
  }
}

