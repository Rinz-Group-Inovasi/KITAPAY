import { Router, Request, Response } from 'express';
import { KitaPayProvider } from '../payments/KitaPayProvider';
import { PayoutRequest } from '../payments/types';
import { supabaseAdmin } from '../supabase';
import { requireMerchantOrApiKey, AuthenticatedRequest } from '../middleware/auth';
import { NON_KYC_LIMITS, isAllowedPayoutBank, getMerchantMonthlyUsage } from '../utils/kycLimits';
import { logSecurityEvent } from '../utils/securityAudit';

const router = Router();

router.post('/request', requireMerchantOrApiKey, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    try {
        let body: Partial<PayoutRequest> & { isSandbox?: boolean } = req.body;
        const { amount, payoutType, bankCode, accountNumber, accountName } = body;
        const merchantId = req.authMerchantId!;
        const isSandbox = req.authIsSandbox ?? (req.query.env === 'sandbox');

        if (!merchantId || !amount || !payoutType || !bankCode || !accountNumber || !accountName) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        if (amount < 10000) {
            return res.status(400).json({ error: 'Minimal penarikan adalah Rp 10.000' });
        }

        // Time Validation (WIB = UTC+7)
        const now = new Date();
        const wibDate = new Date(now.getTime() + (7 * 60 * 60 * 1000));
        const currentWibHour = wibDate.getUTCHours();
        const currentWibDay = wibDate.getUTCDay(); // 0=Sun, 1=Mon, ..., 5=Fri, 6=Sat

        // Saturday (6) and Sunday (0) are closed for settlement
        if (currentWibDay === 0 || currentWibDay === 6) {
            return res.status(400).json({ error: 'Settlement / penarikan dana hanya dapat dilakukan pada hari kerja (Senin - Jumat).' });
        }

        if (currentWibHour < 9 || currentWibHour >= 20) {
            return res.status(400).json({ error: 'Penarikan hanya dapat dilakukan antara pukul 09.00 hingga 20.00 WIB.' });
        }

        // > Hanya Mendukung Penarikan Instan (Penarikan Terjadwal Dinonaktifkan)
        if (payoutType !== 'INSTANT_PAID') {
            return res.status(400).json({ error: 'Penarikan terjadwal sudah tidak tersedia. Silakan gunakan penarikan instan.' });
        }

        // > Validasi Rekening Tujuan (Hanya Bank Jago, DANA, GoPay, dan SeaBank untuk Seluruh Merchant)
        if (!isAllowedPayoutBank(bankCode)) {
            return res.status(403).json({
                error: 'Penarikan saat ini hanya mendukung tujuan Bank Jago, DANA, GoPay, atau SeaBank.'
            });
        }

        // > Validasi Status Merchant & Limit Penarikan Bulanan Non-KYC (Maks Rp 500rb/bln)
        const { data: merchant } = await supabaseAdmin.from('merchants').select('verification_status, available_balance, sandbox_balance').eq('id', merchantId).single();
        if (!merchant) {
            return res.status(404).json({ error: 'Merchant not found' });
        }
        if (merchant.verification_status === 'BANNED' || merchant.verification_status === 'SUSPENDED') {
            return res.status(403).json({ error: 'Akun merchant ini sedang ditangguhkan.' });
        }
        if (!isSandbox && merchant.verification_status !== 'VERIFIED') {
            const { monthlyPayoutUsed } = await getMerchantMonthlyUsage(merchantId);
            if (monthlyPayoutUsed + amount > NON_KYC_LIMITS.monthlyPayoutMax) {
                const remaining = Math.max(0, NON_KYC_LIMITS.monthlyPayoutMax - monthlyPayoutUsed);
                return res.status(403).json({
                    error: `Limit penarikan bulanan Non-KYC (Rp ${NON_KYC_LIMITS.monthlyPayoutMax.toLocaleString('id-ID')}) tercapai. Sisa kuota: Rp ${remaining.toLocaleString('id-ID')}. Verifikasi KYC untuk penarikan tanpa batas.`
                });
            }
        }


        // > Penarikan Instan Gratis untuk Seluruh Merchant
        const fee = 0;
        const usedFreeQuota = false;

        // 1. Deduct balance atomically (optimistic concurrency lock against TOCTOU)
        const totalDeduction = amount; // Fee is deducted from the nominal amount on frontend side
        const payoutReceived = amount - fee;
        const balanceCol = isSandbox ? 'sandbox_balance' : 'available_balance';
        const currentBalance = Number((isSandbox ? merchant.sandbox_balance : merchant.available_balance) || 0);

        if (currentBalance < totalDeduction) {
            return res.status(400).json({ error: 'Saldo tidak mencukupi untuk penarikan ini.' });
        }

        const { data: deductedRows, error: deductError } = await supabaseAdmin
            .from('merchants')
            .update({ [balanceCol]: currentBalance - totalDeduction })
            .eq('id', merchantId)
            .eq(balanceCol, currentBalance)
            .gte(balanceCol, totalDeduction)
            .select('id');

        if (deductError || !deductedRows || deductedRows.length === 0) {
            return res.status(409).json({ error: 'Saldo berubah atau tidak mencukupi. Silakan coba lagi.' });
        }

        // 2. Create merchant_request for WITHDRAWAL
        const payload = {
            amount: payoutReceived, // The amount they will receive in bank
            requestedAmount: amount, // The original deduction from balance
            fee,
            totalDeduction: amount,
            payoutType,
            bankCode,
            accountNumber,
            accountName
        };

        const { data: request, error: reqError } = await supabaseAdmin
            .from('merchant_requests')
            .insert({
                merchant_id: merchantId,
                request_type: 'WITHDRAWAL',
                payload: payload,
                status: 'PENDING'
            })
            .select()
            .single();

        if (reqError) {
            // Rollback balance if failed
            await supabaseAdmin.from('merchants').update({ available_balance: merchant.available_balance }).eq('id', merchantId);
            return res.status(500).json({ error: 'Gagal membuat pengajuan penarikan' });
        }

        // Also create a PENDING entry in payouts table for history tracking
        await supabaseAdmin
            .from('payouts')
            .insert({
                id: request.id, // match ID so we can update it later
                merchant_id: merchantId,
                amount: payoutReceived, // the actual transferred amount
                bank_code: bankCode,
                account_number: accountNumber,
                account_name: accountName,
                payout_type: payoutType,
                status: 'PENDING'
            });

        logSecurityEvent({
            req,
            severity: amount >= 1000000 ? 'HIGH' : 'INFO',
            category: 'PAYOUT_EVENT',
            event: 'PAYOUT_REQUESTED',
            actorType: 'MERCHANT',
            actorId: merchantId,
            statusCode: 201,
            details: { requestId: request.id, amount: payoutReceived, bankCode, accountNumber, accountName, isSandbox }
        });

        return res.status(201).json({ success: true, request });
    } catch (error: any) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

export default router;
