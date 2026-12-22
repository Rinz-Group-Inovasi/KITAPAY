import crypto from 'crypto';
import { Router } from 'express';
import { supabaseAdmin } from '../supabase';

const router = Router();

function verifyRinzFinanceKey(rawProvided: unknown): boolean {
  const expected = String(process.env.RINZ_FINANCE_API_KEY || '').trim();
  if (!expected) return false;
  const provided = String(rawProvided || '').trim();
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

router.get('/summary', async (req, res) => {
  try {
    if (!verifyRinzFinanceKey(req.headers['x-rinz-finance-key'])) {
      return res.status(401).json({ error: 'Unauthorized Rinz Finance API key.' });
    }

    const [{ data: txs, error: txErr }, { data: wds, error: wdErr }, { data: merchants, error: mErr }] =
      await Promise.all([
        supabaseAdmin
          .from('transactions')
          .select('merchant_id, amount, base_fee, total_deduction, net_amount, status, is_sandbox, created_at')
          .eq('is_sandbox', false)
          .in('status', ['PAID', 'COMPLETED']),
        supabaseAdmin
          .from('merchant_requests')
          .select('merchant_id, status, payload, created_at')
          .eq('request_type', 'WITHDRAWAL')
          .eq('status', 'APPROVED'),
        supabaseAdmin
          .from('merchants')
          .select('id, verification_status'),
      ]);

    if (txErr) throw txErr;
    if (wdErr) throw wdErr;
    if (mErr) throw mErr;

    const bannedIds = new Set(
      (merchants || [])
        .filter((m: any) => m.verification_status === 'BANNED' || m.verification_status === 'SUSPENDED')
        .map((m: any) => m.id)
    );

    const toWibDate = (iso: string) =>
      new Date(new Date(iso).getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
    const nowWib = new Date(Date.now() + 7 * 3600 * 1000);
    const todayStr = nowWib.toISOString().slice(0, 10);
    const thisMonthStr = todayStr.slice(0, 7);
    const thisYearStr = todayStr.slice(0, 4);

    const emptyBucket = () => ({
      tx_count: 0,
      gross_revenue_idr: 0,
      net_profit_idr: 0,
      rinz_share_idr: 0,
    });

    const buckets = {
      all_time: emptyBucket(),
      this_year: emptyBucket(),
      this_month: emptyBucket(),
      today: emptyBucket(),
    };

    const addTx = (b: ReturnType<typeof emptyBucket>, gross: number, kpProfit: number) => {
      b.tx_count += 1;
      b.gross_revenue_idr += gross;
      b.net_profit_idr += kpProfit;
      b.rinz_share_idr += kpProfit;
    };

    for (const t of txs || []) {
      if (bannedIds.has(t.merchant_id)) continue;
      const wibDay = toWibDate(t.created_at);
      const wibMonth = wibDay.slice(0, 7);
      const wibYear = wibDay.slice(0, 4);
      const gross = Number(t.amount || 0);
      const net = Number(t.net_amount || 0);
      const ded = Number(t.total_deduction || Math.max(0, gross - net));
      const dokuFee =
        wibDay >= '2026-11-01'
          ? gross > 100000
            ? Math.round(gross * 0.007)
            : Math.min(555, ded)
          : Number(t.base_fee || 0);
      const kpProfit = Math.max(0, ded - dokuFee);

      addTx(buckets.all_time, gross, kpProfit);
      if (wibYear === thisYearStr) addTx(buckets.this_year, gross, kpProfit);
      if (wibMonth === thisMonthStr) addTx(buckets.this_month, gross, kpProfit);
      if (wibDay === todayStr) addTx(buckets.today, gross, kpProfit);
    }

    for (const w of wds || []) {
      if (bannedIds.has(w.merchant_id)) continue;
      const fee = Number(w.payload?.fee || 0);
      if (fee <= 0) continue;
      const wibDay = toWibDate(w.created_at);
      const wibMonth = wibDay.slice(0, 7);
      const wibYear = wibDay.slice(0, 4);

      buckets.all_time.net_profit_idr += fee;
      buckets.all_time.rinz_share_idr += fee;
      if (wibYear === thisYearStr) {
        buckets.this_year.net_profit_idr += fee;
        buckets.this_year.rinz_share_idr += fee;
      }
      if (wibMonth === thisMonthStr) {
        buckets.this_month.net_profit_idr += fee;
        buckets.this_month.rinz_share_idr += fee;
      }
      if (wibDay === todayStr) {
        buckets.today.net_profit_idr += fee;
        buckets.today.rinz_share_idr += fee;
      }
    }

    return res.status(200).json({
      ticker: 'KITAPAY',
      name: 'KitaPay',
      ownership_pct: 100,
      profit_source: 'Pendapatan Layanan KitaPay (QRIS & Withdrawal Fee)',
      currency: 'IDR',
      ...buckets,
      updated_at: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('KitaPay Rinz finance summary error:', err?.message || err);
    return res.status(500).json({ error: 'Gagal memuat ringkasan keuangan KitaPay.' });
  }
});

export default router;
