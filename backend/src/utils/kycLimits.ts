import { supabaseAdmin } from '../supabase';

// > Konstanta Batas Limit Merchant Non-KYC
export const NON_KYC_LIMITS = {
  perTransactionMax: 500_000,
  monthlyTxMax: 5_000_000,
  monthlyPayoutMax: 500_000,
  settlementDays: 1,
  verifiedSettlementDays: 1
};

// > Cek Apakah Bank/E-Wallet Diizinkan untuk Penarikan (Khusus Bank Jago, DANA, GoPay, SeaBank)
export function isAllowedPayoutBank(bankCode?: string | null): boolean {
  const upper = String(bankCode || '').toUpperCase();
  return (
    upper.includes('DANA') ||
    upper.includes('GOPAY') ||
    upper.includes('JAGO') ||
    upper.includes('ARTOS') ||
    upper.includes('SEABANK')
  );
}

// > Alias Kompatibilitas untuk Validasi Bank Penarikan Non-KYC
export const isNonKycPayoutBankAllowed = isAllowedPayoutBank;

// > Ambil Timestamp Awal Bulan Berjalan (UTC)
export function getMonthStartIso(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0)).toISOString();
}

// > Hitung Pemakaian Omzet Live dan Penarikan Bulan Berjalan untuk Merchant
export async function getMerchantMonthlyUsage(merchantId: string): Promise<{
  monthlyTxUsed: number;
  monthlyPayoutUsed: number;
}> {
  const startOfMonth = getMonthStartIso();

  const [txRes, payoutRes] = await Promise.all([
    supabaseAdmin
      .from('transactions')
      .select('amount')
      .eq('merchant_id', merchantId)
      .eq('is_sandbox', false)
      .in('status', ['PAID', 'COMPLETED'])
      .gte('created_at', startOfMonth),
    supabaseAdmin
      .from('merchant_requests')
      .select('payload, status')
      .eq('merchant_id', merchantId)
      .eq('request_type', 'WITHDRAWAL')
      .neq('status', 'REJECTED')
      .gte('created_at', startOfMonth)
  ]);

  const monthlyTxUsed = (txRes.data || []).reduce((sum, row: any) => sum + Number(row.amount || 0), 0);
  const monthlyPayoutUsed = (payoutRes.data || []).reduce((sum, row: any) => {
    const reqAmt = Number(row.payload?.requestedAmount ?? row.payload?.amount ?? 0);
    return sum + (Number.isFinite(reqAmt) ? reqAmt : 0);
  }, 0);

  return { monthlyTxUsed, monthlyPayoutUsed };
}

// > Validasi Limit Transaksi Live Non-KYC (Per Transaksi & Omzet Bulanan)
export async function validateNonKycTransactionLimit(
  merchantId: string,
  verificationStatus: string | null | undefined,
  amount: number,
  isSandbox: boolean
): Promise<{ allowed: boolean; error?: string }> {
  if (isSandbox || verificationStatus === 'VERIFIED') {
    return { allowed: true };
  }

  if (amount > NON_KYC_LIMITS.perTransactionMax) {
    return {
      allowed: false,
      error: `Akun Non-KYC dibatasi maksimal Rp ${NON_KYC_LIMITS.perTransactionMax.toLocaleString('id-ID')} per transaksi. Verifikasi KYC untuk limit tanpa batas.`
    };
  }

  const { monthlyTxUsed } = await getMerchantMonthlyUsage(merchantId);
  if (monthlyTxUsed + amount > NON_KYC_LIMITS.monthlyTxMax) {
    const remaining = Math.max(0, NON_KYC_LIMITS.monthlyTxMax - monthlyTxUsed);
    return {
      allowed: false,
      error: `Limit omzet bulanan Non-KYC (Rp ${NON_KYC_LIMITS.monthlyTxMax.toLocaleString('id-ID')}) tercapai. Sisa kuota bulan ini: Rp ${remaining.toLocaleString('id-ID')}. Verifikasi KYC untuk membuka limit.`
    };
  }

  return { allowed: true };
}

