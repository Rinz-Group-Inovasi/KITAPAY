import { Router, Request, Response, NextFunction } from 'express';
import { getPaymentProvider } from '../payments';
import { PaymentRequest } from '../payments/types';
import { supabaseAdmin } from '../supabase';
import crypto from 'crypto';
import { z } from 'zod';
import { Ratelimit } from '@upstash/ratelimit';
import { redis, qstashClient } from '../upstash';
import { requireMerchantOrApiKey, requireInternalSecret, AuthenticatedRequest } from '../middleware/auth';
import { validateNonKycTransactionLimit } from '../utils/kycLimits';

const router = Router();

const ratelimit = new Ratelimit({
  redis: redis,
  limiter: Ratelimit.slidingWindow(100, "5 m"),
});

const createPaymentLimiter = async (req: Request, res: Response, next: NextFunction) => {
    const identifier = req.ip || 'anonymous';
    const { success } = await ratelimit.limit(identifier);
    if (!success) {
        return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }
    next();
};

const PaymentRequestSchema = z.object({
    merchantId: z.string().uuid("Invalid merchant ID"),
    amount: z.number().min(1000, "Minimum transaction amount is Rp 1.000"),
    customerEmail: z.string().email("Invalid email format"),
    customerWhatsapp: z.string().regex(/^(08|628)[0-9]{7,12}$/, "Invalid WhatsApp format. Must start with 08 or 628."),
    paymentMethod: z.string().min(1),
    chargeFeeToCustomer: z.boolean().optional(),
    referenceId: z.string().optional(),
    description: z.string().optional(),
    metadata: z.record(z.string(), z.any()).optional()
});

router.post('/create', createPaymentLimiter, requireMerchantOrApiKey, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    try {
        const isSandbox = req.authIsSandbox ?? (req.query.env === 'sandbox');
        const merchantId = req.authMerchantId!;

        const validation = PaymentRequestSchema.safeParse({
            ...req.body,
            merchantId
        });

        if (!validation.success) {
            return res.status(400).json({ 
                error: validation.error.issues[0].message, 
                details: validation.error.issues 
            });
        }

        const validatedBody = validation.data;
        const { amount, customerEmail, customerWhatsapp, paymentMethod } = validatedBody;

        // Express KYC: allow UNVERIFIED / PENDING_REVIEW merchants to accept payments; only block BANNED / SUSPENDED
        const { data: merchant } = await supabaseAdmin.from('merchants').select('verification_status, charge_fee_to_customer').eq('id', merchantId).single();
        if (!merchant) {
            return res.status(404).json({ error: 'Merchant tidak ditemukan.' });
        }
        if (merchant.verification_status === 'BANNED' || merchant.verification_status === 'SUSPENDED') {
            return res.status(403).json({ error: 'Akun merchant ini telah diblokir karena pelanggaran keamanan.' });
        }

        // > Validasi Limit Transaksi Live Non-KYC
        const limitCheck = await validateNonKycTransactionLimit(merchantId, merchant.verification_status, amount, isSandbox);
        if (!limitCheck.allowed) {
            return res.status(403).json({ error: limitCheck.error });
        }

        const provider = getPaymentProvider();
        const chargeFee = validatedBody.chargeFeeToCustomer !== undefined 
            ? validatedBody.chargeFeeToCustomer 
            : (merchant?.charge_fee_to_customer || false);

        const paymentRequest = { ...validatedBody, merchantId, isSandbox, chargeFeeToCustomer: chargeFee } as PaymentRequest & { isSandbox: boolean };
        const paymentRes = await provider.createPayment(paymentRequest);

        if (!paymentRes.success) {
            return res.status(500).json({ error: paymentRes.error });
        }

        return res.status(201).json(paymentRes);

    } catch (error: any) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/fee-estimate', requireMerchantOrApiKey, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    try {
        const merchantId = req.authMerchantId!;
        const rawAmount = Number(req.query.amount);

        if (!Number.isFinite(rawAmount) || rawAmount < 1000) {
            return res.status(400).json({ error: 'Minimum transaction amount is Rp 1.000' });
        }

        const amount = Math.round(rawAmount);
        const { data: merchant } = await supabaseAdmin
            .from('merchants')
            .select('verification_status, charge_fee_to_customer')
            .eq('id', merchantId)
            .single();

        if (!merchant) {
            return res.status(404).json({ error: 'Merchant tidak ditemukan.' });
        }
        if (merchant.verification_status === 'BANNED' || merchant.verification_status === 'SUSPENDED') {
            return res.status(403).json({ error: 'Akun merchant ini telah diblokir karena pelanggaran keamanan.' });
        }

        let serviceFee = 0;
        if (merchant.charge_fee_to_customer) {
            const totalAmount = amount <= 100000 ? amount + 1500 : Math.ceil(amount / 0.985);
            serviceFee = totalAmount - amount;
        }

        return res.status(200).json({
            success: true,
            amount,
            serviceFee,
            totalAmount: amount + serviceFee,
            currency: 'IDR'
        });
    } catch (error: any) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// > Cek Status Transaksi Otoritatif untuk Verifikasi Webhook Internal Bot KitaOrder
router.get('/internal/status/:reference', requireInternalSecret, async (req: Request, res: Response): Promise<any> => {
    try {
        const reference = String(req.params.reference || '').trim();
        if (!reference || reference.length > 120) {
            return res.status(400).json({ error: 'Referensi transaksi tidak valid' });
        }

        const isUuid = z.string().uuid().safeParse(reference).success;
        let query = supabaseAdmin
            .from('transactions')
            .select('id, external_id, merchant_id, status, amount, is_sandbox');
        query = isUuid ? query.eq('id', reference) : query.eq('external_id', reference);

        const { data: tx, error } = await query.maybeSingle();
        if (error) throw error;
        if (!tx) {
            return res.status(404).json({ found: false });
        }

        return res.status(200).json({
            found: true,
            id: tx.id,
            externalId: tx.external_id,
            merchantId: tx.merchant_id,
            status: tx.status,
            amount: tx.amount,
            isSandbox: Boolean(tx.is_sandbox)
        });
    } catch {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.get('/:id', async (req: Request, res: Response): Promise<any> => {
    try {
        const { id } = req.params;
        const { data: transaction, error } = await supabaseAdmin
            .from('transactions')
            .select(`
                *,
                merchants ( business_name )
            `)
            .eq('id', id)
            .single();

        if (error || !transaction) {
            return res.status(404).json({ error: 'Transaction not found' });
        }

        return res.json(transaction);
    } catch (error) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

router.post('/:id/simulate', async (req: Request, res: Response): Promise<any> => {
    try {
        const { id } = req.params;

        // Internal Auth Check: Only allow if there's a valid JWT from Supabase
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Unauthorized. Only logged-in users can simulate.' });
        }
        const token = authHeader.split(' ')[1];
        const { data: userAuth, error: authError } = await supabaseAdmin.auth.getUser(token);
        if (authError || !userAuth.user) {
            return res.status(401).json({ error: 'Unauthorized. Invalid token.' });
        }

        // Strict guard: only SANDBOX transactions owned by the user (or Sandbox Merchant) may be simulated
        const { data: txCheck, error: txCheckErr } = await supabaseAdmin
            .from('transactions')
            .select('id, merchant_id, is_sandbox')
            .eq('id', id)
            .single();

        if (txCheckErr || !txCheck) {
            return res.status(404).json({ error: 'Transaction not found.' });
        }
        if (!txCheck.is_sandbox) {
            return res.status(403).json({ error: 'Simulasi pembayaran hanya diizinkan untuk transaksi Sandbox.' });
        }
        if (txCheck.merchant_id !== userAuth.user.id && txCheck.merchant_id !== '88888888-8888-8888-8888-888888888888') {
            return res.status(403).json({ error: 'Anda tidak memiliki akses untuk mensimulasikan transaksi ini.' });
        }

        // Use RPC for ACID transaction
        const { data: rpcResult, error: rpcError } = await supabaseAdmin.rpc('simulate_payment_transaction', {
            p_transaction_id: id
        });

        if (rpcError) {
            console.error('RPC Error:', rpcError);
            return res.status(500).json({ error: 'Internal Server Error' });
        }

        const result = rpcResult as any;
        if (!result.success) {
            return res.status(400).json({ error: result.error });
        }

        const transaction = result.transaction;
        const targetUrl = result.target_webhook_url;

        let responseStatus = 200;
        let responseBody = 'OK (Simulated Local)';
        const payload = { 
            transactionId: transaction.id, 
            externalId: transaction.external_id, 
            status: 'PAID', 
            amount: transaction.amount,
            is_sandbox: transaction.is_sandbox
        };

        if (targetUrl) {
            try {
                const resQStash = await qstashClient.publishJSON({
                    url: targetUrl,
                    body: payload,
                    retries: 5 // Retry up to 5 times for resilience
                });
                responseStatus = 202; // 202 Accepted (Queued)
                responseBody = `Queued in QStash. MessageID: ${resQStash.messageId}`;
            } catch (err: any) {
                responseStatus = 500;
                responseBody = `QStash Error: ${err.message}`;
            }
        }

        // Create webhook log entry
        await supabaseAdmin
            .from('webhook_logs')
            .insert({
                merchant_id: transaction.merchant_id,
                event_type: 'PAYMENT_COMPLETED',
                payload,
                response_status: responseStatus,
                response_body: responseBody
            });

        return res.json({ success: true, message: 'Payment simulated successfully' });
    } catch (error) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

export default router;
