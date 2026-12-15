import { Router } from 'express';
import { supabaseAdmin } from '../supabase';
import { KycEngine } from '../services/KycEngine';
import { sendWhatsAppNotification } from '../services/whatsappNotifier';
import { requireAdmin, requireMerchantAuth } from '../middleware/auth';
import { isAllowedPayoutBank } from '../utils/kycLimits';
import { decryptRequestPayload, encryptKycPayload } from '../utils/kycCrypto';

const router = Router();

// Submit a new request (KYC or PROFILE_EDIT)
router.post('/submit', requireMerchantAuth, async (req, res) => {
    try {
        const { merchantId, requestType, payload } = req.body;

        if (!merchantId || !requestType || !payload) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        // Validate requestType
        if (!['KYC', 'PROFILE_EDIT', 'BANK_ACCOUNT_ADD'].includes(requestType)) {
            return res.status(400).json({ error: 'Invalid requestType' });
        }

        // Auto-create merchant if missing (for demo purposes)
        const { data: existingMerchant } = await supabaseAdmin
            .from('merchants')
            .select('id')
            .eq('id', merchantId)
            .single();

        if (!existingMerchant) {
            await supabaseAdmin.from('merchants').insert({
                id: merchantId,
                email: req.body.email || 'merchant@kitapay.com',
                business_name: req.body.businessName || 'Merchant Baru',
                verification_status: 'UNVERIFIED',
                available_balance: 0
            });
        }

        let status = 'PENDING';
        let notes = '';
        
        // > Validasi Bank/E-Wallet yang Didukung & Cegah Duplikasi BANK_ACCOUNT_ADD
        if (requestType === 'BANK_ACCOUNT_ADD') {
            if (!isAllowedPayoutBank(payload?.bankName)) {
                return res.status(400).json({ error: 'Rekening tujuan hanya mendukung Bank Jago, SeaBank, GoPay, atau DANA.' });
            }
            const { data: existingRequests } = await supabaseAdmin
                .from('merchant_requests')
                .select('id, payload')
                .eq('merchant_id', merchantId)
                .eq('request_type', 'BANK_ACCOUNT_ADD')
                .eq('status', 'PENDING');
                
            if (existingRequests && existingRequests.length > 0) {
                const duplicate = existingRequests.find(r => r.payload?.accountNumber === payload.accountNumber);
                if (duplicate) {
                    return res.status(400).json({ error: 'Rekening ini sedang dalam proses pengajuan.' });
                }
            }
        }

        if (requestType === 'KYC') {
            const ktpDoc = payload.documents?.find((d: any) => d.type === 'ktp');
            if (ktpDoc && payload.data?.nik && payload.data?.fullName) {
                const result = await KycEngine.verifyKTP(ktpDoc.url, payload.data.nik, payload.data.fullName);
                if (result.success) {
                    status = 'APPROVED';
                    notes = 'Auto-verified by OCR Engine';
                    
                    // Update merchant immediately
                    await supabaseAdmin
                        .from('merchants')
                        .update({ verification_status: 'VERIFIED' })
                        .eq('id', merchantId);
                } else {
                    notes = `OCR Mismatch: ${result.reason}`;
                    
                    // Update merchant to PENDING_REVIEW
                    await supabaseAdmin
                        .from('merchants')
                        .update({ verification_status: 'PENDING_REVIEW' })
                        .eq('id', merchantId);
                }
            }
        }

        // > Enkripsi NIK dan Data Pribadi KYC Sebelum Disimpan ke Database
        const storedPayload = requestType === 'KYC' ? encryptKycPayload(payload) : payload;

        // Insert into merchant_requests
        const { data, error } = await supabaseAdmin
            .from('merchant_requests')
            .insert({
                merchant_id: merchantId,
                request_type: requestType,
                payload: storedPayload,
                status: status,
                notes: notes
            })
            .select()
            .single();

        if (error) {
            console.error('Error inserting request:', error);
            return res.status(500).json({ error: 'Failed to submit request' });
        }

        if (requestType === 'KYC') {
            // Fire-and-forget WA notification to Admin so bot downtime never blocks KYC submission
            (async () => {
                try {
                    const adminWa = process.env.ADMIN_WA_NUMBER;
                    if (!adminWa) return;

                    const { data: merchantInfo } = await supabaseAdmin
                        .from('merchants')
                        .select('business_name, email')
                        .eq('id', merchantId)
                        .maybeSingle();

                    const kycData = payload?.data || {};
                    const businessName = merchantInfo?.business_name || req.body.businessName || kycData.businessName || 'Merchant Baru';
                    const ownerName = kycData.fullName || kycData.ownerName || '-';
                    const email = merchantInfo?.email || req.body.email || '-';
                    const phone = kycData.phone || kycData.whatsapp || req.body.phone || '-';
                    const businessCategory = kycData.businessCategory || kycData.category || '-';
                    const timestamp = new Date().toLocaleString('id-ID', {
                        timeZone: 'Asia/Jakarta',
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                    });

                    const waText =
                        `🚨 *PENGAJUAN KYC BARU — KITAPAY*\n\n` +
                        `• *Merchant:* ${businessName}\n` +
                        `• *Pemilik:* ${ownerName}\n` +
                        `• *Email/WA:* ${email} / ${phone}\n` +
                        `• *Kategori:* ${businessCategory}\n` +
                        `• *Waktu Submit:* ${timestamp} WIB\n\n` +
                        `Segera tinjau dan verifikasi di panel Admin:\n` +
                        `https://kitapay.rinzgroup.web.id/admin/kyc`;

                    await sendWhatsAppNotification(adminWa, waText);
                } catch (notifyErr) {
                    console.warn('[KYC Notify] Async WA error:', notifyErr);
                }
            })();
        }

        res.status(200).json({ success: true, request: data ? { ...data, payload } : data, autoVerified: status === 'APPROVED' });

    } catch (err: any) {
        console.error('Submit request error:', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Get latest request and merchant status
router.get('/latest/:merchantId', requireMerchantAuth, async (req, res) => {
    try {
        const { merchantId } = req.params;
        const { requestType } = req.query;

        // Fetch merchant status
        const { data: merchant } = await supabaseAdmin
            .from('merchants')
            .select('verification_status')
            .eq('id', merchantId)
            .single();

        let query = supabaseAdmin
            .from('merchant_requests')
            .select('*')
            .eq('merchant_id', merchantId)
            .neq('status', 'SOFT_DELETED')
            .order('created_at', { ascending: false })
            .limit(1);

        if (requestType) {
            query = query.eq('request_type', requestType);
        }

        const { data, error } = await query.single();

        res.status(200).json({ 
            data: error ? null : decryptRequestPayload(data),
            merchantStatus: merchant ? merchant.verification_status : 'UNVERIFIED'
        });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Get all requests for a merchant
router.get('/all/:merchantId', requireMerchantAuth, async (req, res) => {
    try {
        const { merchantId } = req.params;
        const { requestType } = req.query;

        let query = supabaseAdmin
            .from('merchant_requests')
            .select('*')
            .eq('merchant_id', merchantId)
            .neq('status', 'SOFT_DELETED')
            .order('created_at', { ascending: false });

        if (requestType) {
            query = query.eq('request_type', requestType);
        }

        const { data, error } = await query;

        res.status(200).json({ 
            requests: error ? [] : (data || []).map(decryptRequestPayload)
        });
    } catch (err) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Delete a request
router.delete('/:id', requireMerchantAuth, async (req, res) => {
    try {
        const { id } = req.params;
        const { merchantId } = req.query;
        
        if (!merchantId) {
            return res.status(400).json({ error: 'merchantId is required' });
        }
        
        const { error } = await supabaseAdmin
            .from('merchant_requests')
            .delete()
            .eq('id', id)
            .eq('merchant_id', merchantId);
            
        if (error) {
            console.error('Delete error:', error);
            return res.status(500).json({ error: 'Failed to delete request' });
        }
        
        res.status(200).json({ success: true });
    } catch (err) {
        console.error('Delete request error:', err);
        res.status(500).json({ error: 'Internal server error' });
    }
});


// Simulate approval (for dev testing only, requires Admin auth)
router.post('/simulate-approve', requireAdmin, async (req, res) => {
    if (process.env.NODE_ENV === 'production') {
        return res.status(404).json({ error: 'Not found' });
    }
    try {
        const { merchantId, requestType } = req.body;
        if (!merchantId || !requestType) return res.status(400).json({ error: 'Missing fields' });

        const { data: request } = await supabaseAdmin
            .from('merchant_requests')
            .select('*')
            .eq('merchant_id', merchantId)
            .eq('request_type', requestType)
            .eq('status', 'PENDING')
            .order('created_at', { ascending: false })
            .limit(1)
            .single();
            
        if (!request) return res.status(404).json({ error: 'No pending request found' });

        await supabaseAdmin
            .from('merchant_requests')
            .update({ status: 'APPROVED', updated_at: new Date().toISOString() })
            .eq('id', request.id);

        if (requestType === 'PROFILE_EDIT') {
            const payload = request.payload;
            const updateData: any = { business_name: payload.businessName };
            
            if (payload.businessTypeChangedToPerseroan) {
                updateData.verification_status = 'UNVERIFIED';
            }

            await supabaseAdmin
                .from('merchants')
                .update(updateData)
                .eq('id', merchantId);
        }

        res.json({ success: true });
    } catch (err: any) {
        res.status(500).json({ error: err.message });
    }
});

export default router;
