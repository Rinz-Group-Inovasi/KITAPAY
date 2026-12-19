import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { supabaseAdmin } from '../supabase';
import { validateSafeWebhookUrl } from '../utils/urlValidator';
import { requireMerchantAuth, AuthenticatedRequest } from '../middleware/auth';
import { NON_KYC_LIMITS, getMerchantMonthlyUsage } from '../utils/kycLimits';
import { settleMerchantTransactions } from '../utils/settlement';
import { logSecurityEvent } from '../utils/securityAudit';

const router = Router();

// > Wajib Autentikasi Merchant & Scoping merchantId untuk Seluruh Route /api/merchant
router.use(requireMerchantAuth);

// > Verifikasi Sesi JWT Merchant untuk Layanan Internal (KitaOrder Bot)
router.get('/verify-session', (req: AuthenticatedRequest, res: Response) => {
    return res.status(200).json({
        valid: true,
        merchantId: req.authMerchantId
    });
});

router.get('/dashboard/:merchantId', async (req, res) => {
    try {
        const { merchantId } = req.params;
        const { liveUserId, env } = req.query;
        const isSandbox = env === 'sandbox';

        // Fetch real KYC status based on real user ID
        let kycStatus = 'UNVERIFIED';
        if (liveUserId) {
            const { data: userMerchant } = await supabaseAdmin
                .from('merchants')
                .select('verification_status')
                .eq('id', liveUserId as string)
                .single();
            if (userMerchant && userMerchant.verification_status) {
                kycStatus = userMerchant.verification_status;
            }
        }

        // > Settlement H+1 Pukul 12.00 WIB Setiap Hari (Termasuk Weekend & Di Luar Jam Operasional)
        const now = new Date();
        await settleMerchantTransactions(merchantId, isSandbox, now);

        // --- LAZY EXPIRATION ---
        const nowIso = now.toISOString();
        const { data: expiredTxs } = await supabaseAdmin
            .from('transactions')
            .select('id')
            .eq('merchant_id', merchantId)
            .eq('is_sandbox', isSandbox)
            .eq('status', 'PENDING')
            .lt('expires_at', nowIso);
            
        if (expiredTxs && expiredTxs.length > 0) {
            const expiredIds = expiredTxs.map(tx => tx.id);
            await supabaseAdmin.from('transactions').update({ status: 'EXPIRED' }).in('id', expiredIds);
        }
        // --- END LAZY EXPIRATION ---

        // Fetch active merchant balances
        const { data: merchant } = await supabaseAdmin
            .from('merchants')
            .select('available_balance, pending_balance, sandbox_balance, sandbox_pending_balance, charge_fee_to_customer')
            .eq('id', merchantId)
            .single();
            
        const balance = isSandbox ? (merchant?.sandbox_balance || 0) : (merchant?.available_balance || 0);
        const pendingBalance = isSandbox ? (merchant?.sandbox_pending_balance || 0) : (merchant?.pending_balance || 0);

        // Fetch transactions (Recent)
        const { data: txs } = await supabaseAdmin
            .from('transactions')
            .select('*')
            .eq('merchant_id', merchantId)
            .eq('is_sandbox', isSandbox)
            .neq('status', 'SOFT_DELETED')
            .order('created_at', { ascending: false })
            .limit(5);
        
        // Fetch total uang masuk
        const { data: allTxs } = await supabaseAdmin
            .from('transactions')
            .select('amount, status')
            .eq('merchant_id', merchantId)
            .eq('is_sandbox', isSandbox);
            
        const paidTxs = allTxs ? allTxs.filter(t => t.status === 'PAID') : [];
        const uangMasuk = paidTxs.reduce((sum, t) => sum + t.amount, 0);
        const transactionCount = paidTxs.length;

        // Fetch total uang keluar
        const { data: pyts } = await supabaseAdmin
            .from('payouts')
            .select('amount')
            .eq('merchant_id', merchantId)
            .eq('is_sandbox', isSandbox)
            .eq('status', 'COMPLETED');
        const uangKeluar = pyts ? pyts.reduce((sum, p) => sum + p.amount, 0) : 0;

        // > Hitung Pemakaian Limit Bulanan untuk Merchant Non-KYC
        const monthlyUsage = kycStatus !== 'VERIFIED'
            ? await getMerchantMonthlyUsage(merchantId)
            : null;

        return res.status(200).json({
            balance,
            pendingBalance,
            transactionCount,
            uangMasuk,
            uangKeluar,
            transactions: (txs || []).slice(0, 5),
            kycStatus,
            chargeFeeToCustomer: merchant?.charge_fee_to_customer || false,
            nonKycLimits: monthlyUsage ? {
                monthlyTxUsed: monthlyUsage.monthlyTxUsed,
                monthlyTxLimit: NON_KYC_LIMITS.monthlyTxMax,
                perTxLimit: NON_KYC_LIMITS.perTransactionMax,
                monthlyPayoutUsed: monthlyUsage.monthlyPayoutUsed,
                monthlyPayoutLimit: NON_KYC_LIMITS.monthlyPayoutMax,
                settlementDays: NON_KYC_LIMITS.settlementDays
            } : null
        });
    } catch (error) {
        console.error('Dashboard Error:', error);
        return res.status(500).json({ error: 'Failed to fetch dashboard data' });
    }
});

router.put('/settings/:merchantId', async (req, res) => {
    try {
        const { merchantId } = req.params;
        const { chargeFeeToCustomer } = req.body;
        const { error } = await supabaseAdmin
            .from('merchants')
            .update({ charge_fee_to_customer: Boolean(chargeFeeToCustomer) })
            .eq('id', merchantId);

        if (error) throw error;
        res.status(200).json({ success: true });
    } catch (error) {
        console.error('Settings Update Error:', error);
        res.status(500).json({ error: 'Failed to update settings' });
    }
});

router.get('/webhook-settings/:merchantId', async (req, res) => {
    try {
        const { merchantId } = req.params;
        const { data: merchant } = await supabaseAdmin
            .from('merchants')
            .select('webhook_url, sandbox_webhook_url')
            .eq('id', merchantId)
            .single();
        res.json({ 
            webhookUrl: merchant?.webhook_url || '', 
            sandboxWebhookUrl: merchant?.sandbox_webhook_url || '' 
        });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

router.put('/webhook-settings/:merchantId', async (req, res) => {
    try {
        const { merchantId } = req.params;
        const { webhookUrl, sandboxWebhookUrl } = req.body;

        if (webhookUrl) {
            const check = await validateSafeWebhookUrl(webhookUrl);
            if (!check.valid) {
                return res.status(400).json({ error: check.reason });
            }
        }
        if (sandboxWebhookUrl) {
            const checkSandbox = await validateSafeWebhookUrl(sandboxWebhookUrl);
            if (!checkSandbox.valid) {
                return res.status(400).json({ error: checkSandbox.reason });
            }
        }

        const { error } = await supabaseAdmin
            .from('merchants')
            .update({ 
                webhook_url: webhookUrl,
                sandbox_webhook_url: sandboxWebhookUrl
            })
            .eq('id', merchantId);
        if (error) throw error;
        logSecurityEvent({
            req,
            severity: 'HIGH',
            category: 'WEBHOOK_CHANGE',
            event: 'WEBHOOK_URL_UPDATED',
            actorType: 'MERCHANT',
            actorId: merchantId,
            statusCode: 200,
            details: { webhookUrl: webhookUrl || null, sandboxWebhookUrl: sandboxWebhookUrl || null }
        });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

router.get('/api-keys/:merchantId', async (req, res) => {
    try {
        const { merchantId } = req.params;
        const { data: merchant } = await supabaseAdmin
            .from('merchants')
            .select('live_secret_key, sandbox_secret_key, verification_status')
            .eq('id', merchantId)
            .single();
            
        res.json({
            liveSecretKey: merchant?.live_secret_key ? 'sk_live_************************' : null,
            sandboxSecretKey: merchant?.sandbox_secret_key ? 'sk_test_************************' : null,
            kycStatus: merchant?.verification_status || 'UNVERIFIED'
        });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

router.post('/api-keys/:merchantId/generate', async (req, res) => {
    try {
        const { merchantId } = req.params;
        const { type } = req.body; // 'live' | 'sandbox'
        
        if (type !== 'live' && type !== 'sandbox') {
            return res.status(400).json({ error: 'Invalid key type' });
        }

        // > Wajib Terverifikasi KYC untuk Membuat/Mereset API Key
        const { data: merchant } = await supabaseAdmin
            .from('merchants')
            .select('verification_status')
            .eq('id', merchantId)
            .single();

        if (merchant?.verification_status !== 'VERIFIED') {
            return res.status(403).json({
                error: 'API Key hanya dapat dibuat dan digunakan setelah verifikasi KYC selesai.'
            });
        }
        
        const prefix = type === 'live' ? 'sk_live_' : 'sk_test_';
        const randomStr = crypto.randomBytes(24).toString('base64').replace(/[^a-zA-Z0-9]/g, '');
        const rawKey = prefix + randomStr;
        
        // Hash key before storing in DB (SHA-256)
        const hashedKey = crypto.createHash('sha256').update(rawKey).digest('hex');
        
        const updateField = type === 'live' ? 'live_secret_key' : 'sandbox_secret_key';
        
        const { error } = await supabaseAdmin
            .from('merchants')
            .update({ [updateField]: hashedKey })
            .eq('id', merchantId);
            
        if (error) throw error;

        logSecurityEvent({
            req,
            severity: 'HIGH',
            category: 'API_KEY_EVENT',
            event: 'API_KEY_ROTATED',
            actorType: 'MERCHANT',
            actorId: merchantId,
            statusCode: 200,
            details: { keyType: type }
        });

        // Only return rawKey once
        res.json({ success: true, key: rawKey });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

router.get('/invoices/:merchantId', async (req, res) => {
    try {
        const { merchantId } = req.params;
        const { env } = req.query;
        const isSandbox = env === 'sandbox';

        // --- LAZY EXPIRATION ---
        const nowIso = new Date().toISOString();
        const { data: expiredTxs } = await supabaseAdmin
            .from('transactions')
            .select('id')
            .eq('merchant_id', merchantId)
            .eq('is_sandbox', isSandbox)
            .eq('status', 'PENDING')
            .lt('expires_at', nowIso);
            
        if (expiredTxs && expiredTxs.length > 0) {
            const expiredIds = expiredTxs.map(tx => tx.id);
            await supabaseAdmin.from('transactions').update({ status: 'EXPIRED' }).in('id', expiredIds);
        }
        // --- END LAZY EXPIRATION ---

        const limit = parseInt(req.query.limit as string) || 50;
        const offset = parseInt(req.query.offset as string) || 0;

        const { data: invoices, error } = await supabaseAdmin
            .from('transactions')
            .select('*')
            .eq('merchant_id', merchantId)
            .eq('is_sandbox', isSandbox)
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);

        const { data: merchant } = await supabaseAdmin
            .from('merchants')
            .select('charge_fee_to_customer')
            .eq('id', merchantId)
            .single();

        if (error) throw error;
        res.json({ invoices, chargeFeeToCustomer: merchant?.charge_fee_to_customer || false });
    } catch (err) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/transactions/:merchantId', async (req: Request, res: Response): Promise<any> => {
    try {
        const { merchantId } = req.params;
        const env = req.query.env as string;
        const isSandbox = env === 'sandbox';

        const limit = parseInt(req.query.limit as string) || 50;
        const offset = parseInt(req.query.offset as string) || 0;

        const { data: transactions, error } = await supabaseAdmin
            .from('transactions')
            .select('*')
            .eq('merchant_id', merchantId)
            .eq('is_sandbox', isSandbox)
            .neq('status', 'SOFT_DELETED')
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);

        if (error) {
            console.error('Transactions fetch error:', error);
            return res.status(500).json({ error: 'Failed to fetch transactions' });
        }

        return res.json({ transactions: transactions || [] });
    } catch (error: any) {
        console.error('Transactions route error:', error);
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// > Ambil Ringkasan Notifikasi Merchant dari Transaksi, Settlement, Pengajuan, & Webhook
router.get('/notifications/:merchantId', async (req: Request, res: Response): Promise<any> => {
    try {
        const merchantId = String(req.params.merchantId);
        const { liveUserId, env } = req.query;
        const isSandbox = env === 'sandbox';

        const realMerchantId = String(liveUserId || merchantId);

        const [txRes, reqRes, webhookRes, merchantRes] = await Promise.all([
            supabaseAdmin
                .from('transactions')
                .select('id, external_id, amount, net_amount, status, settled, metadata, created_at')
                .eq('merchant_id', merchantId)
                .eq('is_sandbox', isSandbox)
                .in('status', ['PAID', 'COMPLETED'])
                .order('created_at', { ascending: false })
                .limit(12),
            supabaseAdmin
                .from('merchant_requests')
                .select('id, request_type, status, notes, payload, created_at, updated_at')
                .eq('merchant_id', realMerchantId)
                .in('request_type', ['WITHDRAWAL', 'KYC', 'BANK_ACCOUNT_ADD'])
                .order('created_at', { ascending: false })
                .limit(12),
            supabaseAdmin
                .from('webhook_logs')
                .select('id, event_type, status_code, created_at')
                .eq('merchant_id', merchantId)
                .eq('is_sandbox', isSandbox)
                .gte('status_code', 400)
                .order('created_at', { ascending: false })
                .limit(5),
            supabaseAdmin
                .from('merchants')
                .select('verification_status')
                .eq('id', realMerchantId)
                .maybeSingle()
        ]);

        const notifications: Array<{
            id: string;
            category: 'payment' | 'settlement' | 'payout' | 'account' | 'warning';
            title: string;
            message: string;
            href: string;
            createdAt: string;
        }> = [];

        for (const tx of txRes.data || []) {
            const amt = Number(tx.amount || 0).toLocaleString('id-ID');
            const src =
                tx.metadata?.source === 'payment_link'
                    ? 'KitaLink'
                    : tx.metadata?.source === 'kitaorder'
                    ? 'KitaOrder'
                    : 'Invoice / API';

            notifications.push({
                id: `tx-${tx.id}`,
                category: 'payment',
                title: `Pembayaran Masuk Rp ${amt}`,
                message: `Transaksi ${tx.external_id || ''} via ${src} telah lunas.`,
                href: '/dashboard/transactions',
                createdAt: tx.created_at
            });

            if (tx.settled) {
                const netAmt = Number(tx.net_amount || tx.amount || 0).toLocaleString('id-ID');
                notifications.push({
                    id: `settle-${tx.id}`,
                    category: 'settlement',
                    title: `Dana Cair Rp ${netAmt}`,
                    message: `Saldo transaksi ${tx.external_id || ''} sudah masuk ke saldo aktif.`,
                    href: '/dashboard/withdraw',
                    createdAt: tx.created_at
                });
            }
        }

        for (const reqRow of reqRes.data || []) {
            const ts = reqRow.updated_at || reqRow.created_at;
            if (reqRow.request_type === 'WITHDRAWAL') {
                const amt = Number(reqRow.payload?.amount || reqRow.payload?.requestedAmount || 0).toLocaleString('id-ID');
                const bank = reqRow.payload?.bankCode || 'Rekening';
                if (reqRow.status === 'APPROVED') {
                    notifications.push({
                        id: `req-${reqRow.id}-APPROVED`,
                        category: 'payout',
                        title: `Penarikan Rp ${amt} Disetujui`,
                        message: `Dana telah dikirim ke ${bank}.`,
                        href: '/dashboard/withdraw',
                        createdAt: ts
                    });
                } else if (reqRow.status === 'REJECTED') {
                    notifications.push({
                        id: `req-${reqRow.id}-REJECTED`,
                        category: 'warning',
                        title: `Penarikan Rp ${amt} Ditolak`,
                        message: reqRow.notes || 'Silakan periksa detail rekening tujuan Anda.',
                        href: '/dashboard/withdraw',
                        createdAt: ts
                    });
                }
            } else if (reqRow.request_type === 'KYC') {
                if (reqRow.status === 'APPROVED') {
                    notifications.push({
                        id: `req-${reqRow.id}-APPROVED`,
                        category: 'account',
                        title: 'Verifikasi KYC Disetujui',
                        message: 'Akun Anda kini berstatus Verified dengan batas transaksi penuh.',
                        href: '/dashboard/kyc',
                        createdAt: ts
                    });
                } else if (reqRow.status === 'REJECTED') {
                    notifications.push({
                        id: `req-${reqRow.id}-REJECTED`,
                        category: 'warning',
                        title: 'Verifikasi KYC Ditolak',
                        message: reqRow.notes || 'Periksa dokumen KYC dan ajukan ulang.',
                        href: '/dashboard/kyc',
                        createdAt: ts
                    });
                }
            } else if (reqRow.request_type === 'BANK_ACCOUNT_ADD') {
                const bankName = reqRow.payload?.bankName || 'Rekening';
                if (reqRow.status === 'APPROVED') {
                    notifications.push({
                        id: `req-${reqRow.id}-APPROVED`,
                        category: 'account',
                        title: `Rekening ${bankName} Aktif`,
                        message: 'Rekening tujuan penarikan Anda sudah disetujui.',
                        href: '/dashboard/bank-accounts',
                        createdAt: ts
                    });
                } else if (reqRow.status === 'REJECTED') {
                    notifications.push({
                        id: `req-${reqRow.id}-REJECTED`,
                        category: 'warning',
                        title: `Pengajuan ${bankName} Ditolak`,
                        message: reqRow.notes || 'Periksa kembali nomor dan nama rekening.',
                        href: '/dashboard/bank-accounts',
                        createdAt: ts
                    });
                }
            }
        }

        for (const wh of webhookRes.data || []) {
            notifications.push({
                id: `wh-${wh.id}`,
                category: 'warning',
                title: `Webhook Gagal (${wh.status_code})`,
                message: `Pengiriman event ${wh.event_type || 'payment'} ke server Anda gagal.`,
                href: '/dashboard/webhooks',
                createdAt: wh.created_at
            });
        }

        // Peringatan kuota Non-KYC >= 80% di Mode Live
        if (!isSandbox && merchantRes.data?.verification_status !== 'VERIFIED') {
            const { monthlyTxUsed, monthlyPayoutUsed } = await getMerchantMonthlyUsage(realMerchantId);
            const now = new Date();
            const monthKey = `${now.getUTCFullYear()}-${now.getUTCMonth() + 1}`;

            if (monthlyTxUsed >= NON_KYC_LIMITS.monthlyTxMax * 0.8) {
                notifications.push({
                    id: `limit-tx-${monthKey}`,
                    category: 'warning',
                    title: 'Kuota Omzet Non-KYC Hampir Penuh',
                    message: `Terpakai Rp ${monthlyTxUsed.toLocaleString('id-ID')} dari Rp ${NON_KYC_LIMITS.monthlyTxMax.toLocaleString('id-ID')}. Lengkapi KYC untuk buka limit.`,
                    href: '/dashboard/kyc',
                    createdAt: now.toISOString()
                });
            }
            if (monthlyPayoutUsed >= NON_KYC_LIMITS.monthlyPayoutMax * 0.8) {
                notifications.push({
                    id: `limit-payout-${monthKey}`,
                    category: 'warning',
                    title: 'Kuota Penarikan Non-KYC Hampir Penuh',
                    message: `Terpakai Rp ${monthlyPayoutUsed.toLocaleString('id-ID')} dari Rp ${NON_KYC_LIMITS.monthlyPayoutMax.toLocaleString('id-ID')}. Lengkapi KYC untuk buka limit.`,
                    href: '/dashboard/kyc',
                    createdAt: now.toISOString()
                });
            }
        }

        notifications.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

        return res.json({ notifications: notifications.slice(0, 25) });
    } catch (error) {
        console.error('Notifications fetch error:', error);
        return res.status(500).json({ error: 'Failed to fetch notifications' });
    }
});

export default router;
