import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { supabaseAdmin } from '../supabase';
import { generateKitaPayEmail } from '../utils/emailTemplate';
import { hashAdminPassword, verifyAdminPassword, signAdminToken, requireAdmin, requireInternalSecret } from '../middleware/auth';
import { decryptKycPayload, decryptRequestPayload } from '../utils/kycCrypto';
import { logSecurityEvent, notifyCriticalAlert } from '../utils/securityAudit';
import { evaluateDefenseSignal, listActiveBans, unbanIp } from '../utils/activeDefense';

const router = Router();

// > Rate Limit Ketat untuk Endpoint Autentikasi Admin (Maks 5 Percobaan / 15 Menit per IP)
const adminAuthLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Terlalu banyak percobaan login admin. Coba lagi dalam 15 menit.' }
});

// > Validasi URL Bukti Transfer (Wajib HTTPS dari Cloudinary Milik KitaPay atau Supabase Storage Resmi)
function isValidTransferProofUrl(rawUrl: unknown): boolean {
    if (typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.length > 2048) return false;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:') return false;

        const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
        if (parsed.hostname === 'res.cloudinary.com') {
            if (cloudName && !parsed.pathname.startsWith(`/${cloudName}/`)) {
                return false;
            }
            return /^\/[^/]+\/(image|raw|auto)\/upload\/.+/.test(parsed.pathname);
        }

        const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
        if (supabaseUrl) {
            const sbHost = new URL(supabaseUrl).hostname;
            if (parsed.hostname === sbHost && parsed.pathname.startsWith('/storage/v1/object/')) {
                return true;
            }
        }

        return false;
    } catch {
        return false;
    }
}

// > Validasi URL Redirect Impersonate (Hanya Izinkan Domain Resmi KitaPay / Localhost Dev)
function isAllowedImpersonateRedirect(rawUrl: unknown): boolean {
    if (typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!trimmed) return false;
    try {
        const parsed = new URL(trimmed);
        const host = parsed.hostname.toLowerCase();
        if (parsed.protocol === 'https:' && (host === 'kitapay.rinzgroup.web.id' || host.endsWith('.kitapay.rinzgroup.web.id'))) {
            return true;
        }
        if (process.env.NODE_ENV !== 'production' && parsed.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1')) {
            return true;
        }
        return false;
    } catch {
        return false;
    }
}

// 1. Admin System Status (Check if claimed)
router.get('/status', async (req, res) => {
    try {
        const { count, error } = await supabaseAdmin
            .from('admin_users')
            .select('*', { count: 'exact', head: true });
            
        if (error) throw error;
        
        return res.status(200).json({ isClaimed: count !== null && count > 0 });
    } catch (err: any) {
        console.error('Status check error:', err);
        return res.status(500).json({ error: 'Internal server error' });
    }
});

// 1.1 Claim Admin Account (Dinonaktifkan Permanen — Akun Admin Resmi Sudah Terdaftar)
router.post('/claim', adminAuthLimiter, async (_req, res) => {
    return res.status(403).json({ error: 'Pendaftaran admin dinonaktifkan. Gunakan akun Google Admin resmi.' });
});

// 1.2 Admin Login Password (Dinonaktifkan Permanen — Wajib Google OAuth via /google-login)
router.post('/login', adminAuthLimiter, async (_req, res) => {
    return res.status(403).json({ error: 'Login password admin dinonaktifkan. Silakan masuk menggunakan Google Admin.' });
});

// 1.3 Admin Login via Google OAuth (verifies Supabase JWT server-side)
router.post('/google-login', adminAuthLimiter, async (req, res) => {
    try {
        const { accessToken } = req.body || {};
        if (!accessToken) {
            return res.status(400).json({ error: 'Access token wajib diisi' });
        }

        const { data: userData, error: authError } = await supabaseAdmin.auth.getUser(accessToken);
        const verifiedEmail = userData?.user?.email?.toLowerCase();
        if (authError || !verifiedEmail) {
            return res.status(401).json({ error: 'Sesi Google tidak valid atau kedaluwarsa' });
        }

        const { data: adminRow, error: adminErr } = await supabaseAdmin
            .from('admin_users')
            .select('id, email')
            .ilike('email', verifiedEmail)
            .maybeSingle();

        if (adminErr || !adminRow) {
            logSecurityEvent({
                req,
                severity: 'HIGH',
                category: 'AUTH_FAILURE',
                event: 'ADMIN_GOOGLE_LOGIN_DENIED',
                actorType: 'ANONYMOUS',
                actorId: verifiedEmail,
                statusCode: 403
            });
            return res.status(403).json({
                error: `Email ${verifiedEmail} tidak terdaftar sebagai Admin KitaPay.`
            });
        }

        const admin = { id: adminRow.id, email: adminRow.email, role: 'SUPER_ADMIN' };
        logSecurityEvent({
            req,
            severity: 'INFO',
            category: 'ADMIN_ACTION',
            event: 'ADMIN_GOOGLE_LOGIN_SUCCESS',
            actorType: 'ADMIN',
            actorId: admin.email,
            statusCode: 200
        });
        return res.status(200).json({
            success: true,
            admin,
            token: signAdminToken(admin)
        });
    } catch (err: any) {
        console.error('Admin Google login error:', err);
        return res.status(500).json({ error: 'Internal server error' });
    }
});

// > Skema Validasi Ingest Log Keamanan dari Layanan Internal (Bot KitaOrder)
const internalSecurityLogSchema = z.object({
    severity: z.enum(['INFO', 'WARN', 'HIGH', 'CRITICAL']),
    category: z.string().trim().min(1).max(64),
    event: z.string().trim().min(1).max(120),
    actorType: z.enum(['ANONYMOUS', 'MERCHANT', 'ADMIN', 'API_KEY', 'WEBHOOK']).optional().default('ANONYMOUS'),
    actorId: z.string().trim().max(160).nullable().optional(),
    ipAddress: z.string().trim().max(80).nullable().optional(),
    userAgent: z.string().trim().max(250).nullable().optional(),
    method: z.string().trim().max(16).nullable().optional(),
    path: z.string().trim().max(300).nullable().optional(),
    statusCode: z.number().int().min(100).max(599).nullable().optional(),
    details: z.record(z.string(), z.unknown()).optional().default({})
});

// > Endpoint Internal Ingest Log Audit Keamanan dari Server Bot KitaOrder
router.post('/security-logs/ingest', requireInternalSecret, async (req, res) => {
    try {
        const parsed = internalSecurityLogSchema.safeParse(req.body || {});
        if (!parsed.success) {
            return res.status(400).json({ error: 'Payload log keamanan tidak valid' });
        }
        const d = parsed.data;
        const { error } = await supabaseAdmin.from('security_audit_logs').insert({
            severity: d.severity,
            category: d.category,
            event: d.event,
            actor_type: d.actorType,
            actor_id: d.actorId ?? null,
            ip_address: d.ipAddress ?? null,
            user_agent: d.userAgent ?? null,
            method: d.method ?? null,
            path: d.path ?? null,
            status_code: d.statusCode ?? null,
            details: d.details || {}
        });
        if (error && error.code !== '42P01') throw error;

        // > Sinkron Active Defense & Kirim Alert WhatsApp untuk Event CRITICAL dari Bot KitaOrder
        if (d.ipAddress) {
            evaluateDefenseSignal({
                ip: d.ipAddress,
                path: d.path || '/api/bot/',
                statusCode: d.statusCode || 401,
                event: d.event,
                source: 'kitaorder-bot'
            });
        }
        if (d.severity === 'CRITICAL') {
            void notifyCriticalAlert({
                severity: d.severity,
                category: d.category,
                event: d.event,
                actor_type: d.actorType,
                actor_id: d.actorId ?? null,
                ip_address: d.ipAddress || 'unknown',
                method: d.method ?? null,
                path: d.path ?? null
            });
        }
        return res.status(201).json({ success: true });
    } catch (err: any) {
        console.error('Ingest security log error:', err?.message || err);
        return res.status(500).json({ error: 'Gagal menyimpan log keamanan' });
    }
});

// > Wajib Autentikasi Admin untuk Seluruh Endpoint Operasional Admin di Bawah Ini
router.use(requireAdmin);

// 2. Fetch Pending Requests
router.get('/requests', async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin
            .from('merchant_requests')
            .select(`
                *,
                merchants (
                    business_name,
                    email
                )
            `)
            .in('request_type', ['KYC', 'PROFILE_EDIT', 'BANK_ACCOUNT_ADD', 'WITHDRAWAL'])
            .eq('status', 'PENDING')
            .order('created_at', { ascending: true });

        if (error) {
            return res.status(500).json({ error: 'Failed to fetch requests' });
        }
        return res.status(200).json({ requests: (data || []).map(decryptRequestPayload) });
    } catch (err: any) {
        console.error('Fetch requests error:', err);
        return res.status(500).json({ error: 'Internal server error' });
    }
});

// 2.2 Fetch Processed Requests (History)
router.get('/requests/history', async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin
            .from('merchant_requests')
            .select(`
                *,
                merchants (
                    business_name,
                    email
                )
            `)
            .in('request_type', ['KYC', 'PROFILE_EDIT', 'BANK_ACCOUNT_ADD', 'WITHDRAWAL'])
            .neq('status', 'PENDING')
            .neq('status', 'SOFT_DELETED')
            .order('updated_at', { ascending: false });

        if (error) {
            return res.status(500).json({ error: 'Failed to fetch request history' });
        }
        return res.status(200).json({ requests: (data || []).map(decryptRequestPayload) });
    } catch (err: any) {
        console.error('Fetch request history error:', err);
        return res.status(500).json({ error: 'Internal server error' });
    }
});

// 2b. Fetch Withdrawal History for Super Admin
router.get('/withdrawals/history', async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin
            .from('merchant_requests')
            .select(`
                *,
                merchants (
                    business_name,
                    email
                )
            `)
            .eq('request_type', 'WITHDRAWAL')
            .neq('status', 'SOFT_DELETED')
            .order('updated_at', { ascending: false });

        if (error) {
            return res.status(500).json({ error: 'Failed to fetch history' });
        }
        return res.status(200).json({ history: data });
    } catch (err: any) {
        console.error('Fetch history error:', err);
        return res.status(500).json({ error: 'Internal server error' });
    }
});

// 2.5 Fetch All Merchants with KYC details
router.get('/merchants', async (req, res) => {
    try {
        const { data: merchants, error: mError } = await supabaseAdmin
            .from('merchants')
            .select('*')
            .order('created_at', { ascending: false });

        if (mError) {
            return res.status(500).json({ error: 'Failed to fetch merchants' });
        }

        const { data: requests, error: rError } = await supabaseAdmin
            .from('merchant_requests')
            .select('merchant_id, payload')
            .eq('request_type', 'KYC')
            .eq('status', 'APPROVED');

        if (rError) {
            return res.status(500).json({ error: 'Failed to fetch KYC requests' });
        }

        // Map latest KYC data to merchant
        const merchantsWithKyc = merchants.map(m => {
            // Find all KYC requests for this merchant
            const merchantKycs = requests.filter(r => r.merchant_id === m.id);
            // Assuming the last one in the array is the most recent, or we just take the first matched one
            const latestKyc = merchantKycs.length > 0 ? merchantKycs[merchantKycs.length - 1] : null;
            return {
                ...m,
                kyc_data: latestKyc ? decryptKycPayload(latestKyc.payload)?.data : null
            };
        });

        return res.status(200).json({ merchants: merchantsWithKyc });
    } catch (err: any) {
        console.error('Fetch merchants error:', err);
        return res.status(500).json({ error: 'Internal server error' });
    }
});

// 2.6 Impersonate Merchant
router.post('/merchants/:id/impersonate', async (req, res) => {
    try {
        const { id } = req.params;
        const { redirectTo } = req.body || {};
        
        // 1. Get the merchant's email
        const { data: merchant, error: mError } = await supabaseAdmin
            .from('merchants')
            .select('email')
            .eq('id', id)
            .single();

        if (mError || !merchant) {
            return res.status(404).json({ error: 'Merchant not found' });
        }

        if (redirectTo !== undefined && !isAllowedImpersonateRedirect(redirectTo)) {
            return res.status(400).json({ error: 'URL redirect impersonate tidak diizinkan.' });
        }

        // 2. Generate magic link using Supabase Admin
        const { data, error } = await supabaseAdmin.auth.admin.generateLink({
            type: 'magiclink',
            email: merchant.email,
            options: redirectTo ? { redirectTo: String(redirectTo).trim() } : undefined,
        });

        if (error) {
            console.error('Generate link error:', error);
            return res.status(500).json({ error: 'Failed to generate impersonation link' });
        }

        // 3. Return the action_link to the frontend
        logSecurityEvent({
            req,
            severity: 'CRITICAL',
            category: 'ADMIN_ACTION',
            event: 'ADMIN_IMPERSONATE_MERCHANT',
            statusCode: 200,
            details: { targetMerchantId: id, targetEmail: merchant.email, redirectTo: redirectTo || null }
        });
        return res.status(200).json({ link: data.properties.action_link });
    } catch (err: any) {
        console.error('Impersonate error:', err);
        return res.status(500).json({ error: 'Internal server error' });
    }
});

// 3. Approve Request
router.post('/requests/:id/approve', async (req, res) => {
    try {
        const { id } = req.params;
        const { bukti_transfer } = req.body;
        
        const { data: request, error: reqError } = await supabaseAdmin
            .from('merchant_requests')
            .select('*, merchants(email, business_name)')
            .eq('id', id)
            .single();
            
        if (reqError || !request) {
            return res.status(404).json({ error: 'Request not found' });
        }
        
        if (request.status !== 'PENDING') {
            return res.status(400).json({ error: 'Request is not pending' });
        }

        // Apply changes based on request type
        if (request.request_type === 'KYC') {
            await supabaseAdmin
                .from('merchants')
                .update({ verification_status: 'VERIFIED' })
                .eq('id', request.merchant_id);
                
            // Send email notification
            const { Resend } = await import('resend');
            const resendApiKey = process.env.RESEND_API_KEY;
            if (resendApiKey && resendApiKey !== 're_dummy_key_12345') {
                const resend = new Resend(resendApiKey);
                const merchantEmail = request.merchants?.email;
                if (merchantEmail) {
                    await resend.emails.send({
                        from: 'Admin Kitapay <noreply@rinzgroup.web.id>',
                        to: merchantEmail,
                        subject: 'Verifikasi KYC Kitapay - BERHASIL',
                        html: generateKitaPayEmail(
                            `Halo ${request.merchants?.business_name?.toUpperCase() || 'MERCHANT'},`,
                            `<p>Selamat! Pengajuan verifikasi KYC Anda telah <strong>Disetujui</strong>.</p>
                             <p>Fitur Live Mode Anda kini telah aktif. Anda sudah dapat memproses transaksi melalui sistem kami dengan aman.</p>
                             <p>Silakan kembali ke dashboard untuk memulai.</p>`
                        )
                    }).catch(e => console.error(e));
                }
            } else {
                console.log(`[Simulated Email] To: ${request.merchants?.email} | Subject: KYC Approved`);
            }
        } else if (request.request_type === 'PROFILE_EDIT') {
            const payload = request.payload;
            const updateData: any = { business_name: payload.businessName };
            
            if (payload.businessTypeChangedToPerseroan) {
                updateData.verification_status = 'UNVERIFIED';
            }

            await supabaseAdmin
                .from('merchants')
                .update(updateData)
                .eq('id', request.merchant_id);
                
            // Send email notification
            const { Resend } = await import('resend');
            const resendApiKey = process.env.RESEND_API_KEY;
            if (resendApiKey && resendApiKey !== 're_dummy_key_12345') {
                const resend = new Resend(resendApiKey);
                const merchantEmail = request.merchants?.email;
                if (merchantEmail) {
                    await resend.emails.send({
                        from: 'Admin Kitapay <noreply@rinzgroup.web.id>',
                        to: merchantEmail,
                        subject: 'Pembaruan Profil Kitapay - BERHASIL',
                        html: generateKitaPayEmail(
                            `Halo ${(payload.businessName || 'MERCHANT').toUpperCase()},`,
                            `<p>Pengajuan pembaruan profil bisnis Anda telah berhasil <strong>Disetujui</strong>.</p>
                             <p>Informasi profil Anda kini sudah diperbarui di dalam sistem kami.</p>`
                        )
                    }).catch(e => console.error(e));
                }
            } else {
                console.log(`[Simulated Email] To: ${request.merchants?.email} | Subject: Profile Edit Approved`);
            }
        } else if (request.request_type === 'WITHDRAWAL') {
            if (!bukti_transfer || !isValidTransferProofUrl(bukti_transfer)) {
                logSecurityEvent({
                    req,
                    severity: 'CRITICAL',
                    category: 'SUSPICIOUS_REQUEST',
                    event: 'INVALID_TRANSFER_PROOF_URL',
                    statusCode: 400,
                    details: { requestId: id, merchantId: request.merchant_id, providedUrl: String(bukti_transfer || '') }
                });
                return res.status(400).json({ error: 'URL bukti transfer tidak valid. Wajib unggah melalui sistem upload resmi KitaPay.' });
            }
            
            // Update payload with bukti_transfer
            const updatedPayload = { ...request.payload, bukti_transfer };
            
            // Mark request as APPROVED with updated payload
            await supabaseAdmin
                .from('merchant_requests')
                .update({ status: 'APPROVED', payload: updatedPayload })
                .eq('id', id);
                
            // Mark payouts as COMPLETED
            await supabaseAdmin
                .from('payouts')
                .update({ status: 'COMPLETED' })
                .eq('id', id);
                
                // Send email notification
                const { Resend } = await import('resend');
                const resendApiKey = process.env.RESEND_API_KEY;
                if (resendApiKey && resendApiKey !== 're_dummy_key_12345') {
                    const resend = new Resend(resendApiKey);
                    const merchantEmail = request.merchants?.email;
                    if (merchantEmail) {
                        const amount = updatedPayload.amount || 0;
                        const bank = updatedPayload.bankCode || 'Bank';
                        const acc = updatedPayload.accountNumber || '';
                        
                        await resend.emails.send({
                            from: 'Admin Kitapay <noreply@rinzgroup.web.id>',
                            to: merchantEmail,
                            subject: 'Penarikan Dana Berhasil - Kitapay',
                            html: generateKitaPayEmail(
                                `Halo ${request.merchants?.business_name?.toUpperCase() || 'MERCHANT'},`,
                                `<p>Rp${amount.toLocaleString('id-ID')} telah berhasil ditarik ke rekening Anda (<strong>${bank} - ${acc}</strong>).</p>
                                 <p>Kamu dapat melihat detail penarikan lengkap dan bukti transfer kapan saja di rincian riwayat pada dashboard KitaPay.</p>`
                            )
                        }).catch(e => console.error(e));
                    }
                }

            logSecurityEvent({
                req,
                severity: 'HIGH',
                category: 'ADMIN_ACTION',
                event: 'ADMIN_APPROVE_WITHDRAWAL',
                statusCode: 200,
                details: { requestId: id, merchantId: request.merchant_id, amount: updatedPayload.amount, bank: updatedPayload.bankCode }
            });
            return res.status(200).json({ success: true });
        }

        // Mark request as APPROVED
        await supabaseAdmin
            .from('merchant_requests')
            .update({ status: 'APPROVED' })
            .eq('id', id);

        return res.status(200).json({ success: true });
    } catch (err: any) {
        console.error('Approve request error:', err);
        return res.status(500).json({ error: 'Internal server error' });
    }
});

// 4. Reject Request
router.post('/requests/:id/reject', async (req, res) => {
    try {
        const { id } = req.params;
        const { notes } = req.body;
        
        const { data: request, error: reqError } = await supabaseAdmin
            .from('merchant_requests')
            .select('*, merchants(email, business_name)')
            .eq('id', id)
            .single();
            
        if (reqError || !request) {
            return res.status(404).json({ error: 'Request not found' });
        }

        // Mark request as REJECTED
        const { error } = await supabaseAdmin
            .from('merchant_requests')
            .update({ status: 'REJECTED', notes: notes || '' })
            .eq('id', id);

        if (error) {
            return res.status(500).json({ error: 'Failed to reject request' });
        }

        if (request.request_type === 'KYC') {
            await supabaseAdmin
                .from('merchants')
                .update({ verification_status: 'REJECTED' })
                .eq('id', request.merchant_id);
                
            // Send email notification
            const { Resend } = await import('resend');
            const resendApiKey = process.env.RESEND_API_KEY;
            
            if (resendApiKey && resendApiKey !== 're_dummy_key_12345') {
                const resend = new Resend(resendApiKey);
                const merchantEmail = request.merchants?.email;
                const merchantName = request.merchants?.business_name || 'Merchant';
                
                if (merchantEmail) {
                    await resend.emails.send({
                        from: 'Admin Kitapay <noreply@rinzgroup.web.id>',
                        to: merchantEmail,
                        subject: 'Pemberitahuan Verifikasi KYC Kitapay - DITOLAK',
                        html: generateKitaPayEmail(
                            `Halo ${merchantName.toUpperCase()},`,
                            `<p>Mohon maaf, pengajuan verifikasi KYC Anda saat ini <strong>Ditolak</strong> oleh sistem kami.</p>
                             <div style="background-color: #fff3f3; border-left: 4px solid #ff4d4f; padding: 15px; margin: 20px 0;">
                                <strong>Alasan penolakan:</strong><br/>
                                ${notes || 'Dokumen tidak valid atau kurang jelas.'}
                             </div>
                             <p>Silakan login kembali ke Dashboard Kitapay dan lakukan pengajuan ulang KYC Anda sesuai dengan ketentuan yang berlaku.</p>`
                        )
                    }).catch(e => console.error('Failed to send email:', e));
                }
            } else {
                console.log(`[Simulated Email] To: ${request.merchants?.email} | Subject: KYC Rejected | Reason: ${notes}`);
            }
        } else if (request.request_type === 'PROFILE_EDIT') {
            const { Resend } = await import('resend');
            const resendApiKey = process.env.RESEND_API_KEY;
            if (resendApiKey && resendApiKey !== 're_dummy_key_12345') {
                const resend = new Resend(resendApiKey);
                const merchantEmail = request.merchants?.email;
                const merchantName = request.merchants?.business_name || 'Merchant';
                if (merchantEmail) {
                    await resend.emails.send({
                        from: 'Admin Kitapay <noreply@rinzgroup.web.id>',
                        to: merchantEmail,
                        subject: 'Pembaruan Profil Kitapay - DITOLAK',
                        html: generateKitaPayEmail(
                            `Halo ${merchantName.toUpperCase()},`,
                            `<p>Mohon maaf, pengajuan pembaruan profil bisnis Anda saat ini <strong>Ditolak</strong> oleh sistem kami.</p>
                             <div style="background-color: #fff3f3; border-left: 4px solid #ff4d4f; padding: 15px; margin: 20px 0;">
                                <strong>Alasan penolakan:</strong><br/>
                                ${notes || 'Ditolak oleh admin.'}
                             </div>
                             <p>Silakan login kembali ke Dashboard Kitapay dan lakukan pengajuan ulang pembaruan profil Anda.</p>`
                        )
                    }).catch(e => console.error('Failed to send email:', e));
                }
            } else {
                console.log(`[Simulated Email] To: ${request.merchants?.email} | Subject: Profile Edit Rejected | Reason: ${notes}`);
            }
        } else if (request.request_type === 'WITHDRAWAL') {
            // Mark payouts as FAILED
            await supabaseAdmin
                .from('payouts')
                .update({ status: 'FAILED' })
                .eq('id', id);
                
            // Refund the balance (including fee)
            const payload = request.payload;
            const refundAmount = payload.totalDeduction || payload.amount;
            
            if (refundAmount) {
                const { data: merchant } = await supabaseAdmin
                    .from('merchants')
                    .select('available_balance')
                    .eq('id', request.merchant_id)
                    .single();
                    
                if (merchant) {
                    await supabaseAdmin
                        .from('merchants')
                        .update({ available_balance: merchant.available_balance + refundAmount })
                        .eq('id', request.merchant_id);
                }
            }
        }

        return res.status(200).json({ success: true });
    } catch (err: any) {
        console.error('Reject request error:', err);
        return res.status(500).json({ error: 'Internal server error' });
    }
});

// 5. Super Admin Financial & Profit Analytics
router.get('/finance', async (req, res) => {
    try {
        const [{ data: txs, error: txErr }, { data: wds, error: wdErr }, { data: merchants, error: mErr }] = await Promise.all([
            supabaseAdmin
                .from('transactions')
                .select('merchant_id, amount, base_fee, kitapay_fee, total_deduction, net_amount, status, is_sandbox, created_at')
                .eq('is_sandbox', false)
                .in('status', ['PAID', 'COMPLETED'])
                .order('created_at', { ascending: true }),
            supabaseAdmin
                .from('merchant_requests')
                .select('merchant_id, status, payload, created_at')
                .eq('request_type', 'WITHDRAWAL')
                .neq('status', 'SOFT_DELETED'),
            supabaseAdmin
                .from('merchants')
                .select('id, business_name, email, verification_status, available_balance, pending_balance')
        ]);

        if (txErr) throw txErr;
        if (wdErr) throw wdErr;
        if (mErr) throw mErr;

        const bannedIds = new Set(
            (merchants || [])
                .filter((m: any) => m.verification_status === 'BANNED' || m.verification_status === 'SUSPENDED')
                .map((m: any) => m.id)
        );

        const toWibDate = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
        const nowWib = new Date(Date.now() + 7 * 3600 * 1000);
        const todayStr = nowWib.toISOString().slice(0, 10);
        const yesterdayStr = new Date(nowWib.getTime() - 86400000).toISOString().slice(0, 10);
        const thisMonthStr = todayStr.slice(0, 7);

        const emptyBucket = () => ({
            count: 0,
            gross: 0,
            merchantNet: 0,
            dokuFee: 0,
            qrisProfit: 0,
            withdrawalFees: 0,
            totalProfit: 0
        });

        const summary = {
            allTime: emptyBucket(),
            thisMonth: emptyBucket(),
            today: emptyBucket(),
            yesterday: emptyBucket()
        };

        const dailyMap = new Map<string, ReturnType<typeof emptyBucket> & { date: string }>();
        const monthlyMap = new Map<string, ReturnType<typeof emptyBucket> & { month: string }>();
        const merchantStats = new Map<string, { txCount: number; gross: number; qrisProfit: number }>();

        const addTxToBucket = (b: ReturnType<typeof emptyBucket>, t: any, dokuFee: number, kpProfit: number) => {
            b.count += 1;
            b.gross += Number(t.amount || 0);
            b.merchantNet += Number(t.net_amount || 0);
            b.dokuFee += dokuFee;
            b.qrisProfit += kpProfit;
            b.totalProfit += kpProfit;
        };

        for (const t of (txs || [])) {
            if (bannedIds.has(t.merchant_id)) continue;

            const wibDay = toWibDate(t.created_at);
            const wibMonth = wibDay.slice(0, 7);
            const gross = Number(t.amount || 0);
            const net = Number(t.net_amount || 0);
            const ded = Number(t.total_deduction || Math.max(0, gross - net));
            // For Nov 2026+, actual DOKU fee is Rp 555 (<= 100k) or 0.7% (> 100k); use stored base_fee if pre-Nov
            const dokuFee = wibDay >= '2026-11-01'
                ? (gross > 100000 ? Math.round(gross * 0.007) : Math.min(555, ded))
                : Number(t.base_fee || 0);
            const kpProfit = Math.max(0, ded - dokuFee);

            addTxToBucket(summary.allTime, t, dokuFee, kpProfit);
            if (wibMonth === thisMonthStr) addTxToBucket(summary.thisMonth, t, dokuFee, kpProfit);
            if (wibDay === todayStr) addTxToBucket(summary.today, t, dokuFee, kpProfit);
            if (wibDay === yesterdayStr) addTxToBucket(summary.yesterday, t, dokuFee, kpProfit);

            if (!dailyMap.has(wibDay)) dailyMap.set(wibDay, { date: wibDay, ...emptyBucket() });
            addTxToBucket(dailyMap.get(wibDay)!, t, dokuFee, kpProfit);

            if (!monthlyMap.has(wibMonth)) monthlyMap.set(wibMonth, { month: wibMonth, ...emptyBucket() });
            addTxToBucket(monthlyMap.get(wibMonth)!, t, dokuFee, kpProfit);

            if (!merchantStats.has(t.merchant_id)) merchantStats.set(t.merchant_id, { txCount: 0, gross: 0, qrisProfit: 0 });
            const ms = merchantStats.get(t.merchant_id)!;
            ms.txCount += 1;
            ms.gross += gross;
            ms.qrisProfit += kpProfit;
        }

        let pendingWithdrawalsAmount = 0;
        let pendingWithdrawalsCount = 0;
        for (const w of (wds || [])) {
            if (bannedIds.has(w.merchant_id)) continue;
            if (w.status === 'PENDING') {
                pendingWithdrawalsCount += 1;
                pendingWithdrawalsAmount += Number(w.payload?.amount || 0);
            } else if (w.status === 'APPROVED') {
                const fee = Number(w.payload?.fee || 0);
                if (fee > 0) {
                    const wibDay = toWibDate(w.created_at);
                    const wibMonth = wibDay.slice(0, 7);
                    summary.allTime.withdrawalFees += fee;
                    summary.allTime.totalProfit += fee;
                    if (wibMonth === thisMonthStr) {
                        summary.thisMonth.withdrawalFees += fee;
                        summary.thisMonth.totalProfit += fee;
                    }
                    if (wibDay === todayStr) {
                        summary.today.withdrawalFees += fee;
                        summary.today.totalProfit += fee;
                    }
                    if (wibDay === yesterdayStr) {
                        summary.yesterday.withdrawalFees += fee;
                        summary.yesterday.totalProfit += fee;
                    }
                    if (!dailyMap.has(wibDay)) dailyMap.set(wibDay, { date: wibDay, ...emptyBucket() });
                    dailyMap.get(wibDay)!.withdrawalFees += fee;
                    dailyMap.get(wibDay)!.totalProfit += fee;

                    if (!monthlyMap.has(wibMonth)) monthlyMap.set(wibMonth, { month: wibMonth, ...emptyBucket() });
                    monthlyMap.get(wibMonth)!.withdrawalFees += fee;
                    monthlyMap.get(wibMonth)!.totalProfit += fee;
                }
            }
        }

        let totalMerchantAvailable = 0;
        let totalMerchantPending = 0;
        const merchantBreakdown = (merchants || [])
            .filter((m: any) => !bannedIds.has(m.id))
            .map((m: any) => {
                const avail = Number(m.available_balance || 0);
                const pend = Number(m.pending_balance || 0);
                totalMerchantAvailable += avail;
                totalMerchantPending += pend;
                const st = merchantStats.get(m.id) || { txCount: 0, gross: 0, qrisProfit: 0 };
                return {
                    id: m.id,
                    businessName: m.business_name,
                    email: m.email,
                    verificationStatus: m.verification_status,
                    availableBalance: avail,
                    pendingBalance: pend,
                    txCount: st.txCount,
                    gross: st.gross,
                    qrisProfit: st.qrisProfit
                };
            })
            .filter((m: any) => m.txCount > 0 || m.availableBalance > 0 || m.pendingBalance > 0)
            .sort((a: any, b: any) => b.gross - a.gross);

        const dailySeries = Array.from(dailyMap.values())
            .sort((a, b) => a.date.localeCompare(b.date))
            .slice(-30);

        const monthlySeries = Array.from(monthlyMap.values())
            .sort((a, b) => a.month.localeCompare(b.month));

        return res.status(200).json({
            summary,
            escrow: {
                totalMerchantAvailable,
                totalMerchantPending,
                pendingWithdrawalsAmount,
                pendingWithdrawalsCount,
                totalObligation: totalMerchantAvailable + totalMerchantPending + pendingWithdrawalsAmount
            },
            dailySeries,
            monthlySeries,
            merchantBreakdown
        });
    } catch (err: any) {
        console.error('Admin finance error:', err);
        return res.status(500).json({ error: 'Internal server error' });
    }
});

// > Skema Validasi Query Filter Log Audit Keamanan
const securityLogsQuerySchema = z.object({
    severity: z.enum(['INFO', 'WARN', 'HIGH', 'CRITICAL']).optional(),
    category: z.string().trim().min(1).max(100).optional(),
    limit: z.coerce.number().int().positive().optional(),
});

// > Ambil Seluruh Log Audit Keamanan Secara Bertahap (Menghindari Batas Default 1000 Baris PostgREST)
export async function fetchAllSecurityLogs(
    fetchPage: (from: number, to: number, includeCount: boolean) => Promise<{ data: any[] | null; count?: number | null; error: any }>,
    limit?: number,
    batchSize = 1000
): Promise<{ logs: any[]; tableMissing: boolean }> {
    const allLogs: any[] = [];
    const seenIds = new Set<string>();
    let offset = 0;
    let totalCount: number | null = null;

    // shortcut: loads all matching rows into memory per request; switch to cursor pagination if security_audit_logs grows to tens of thousands of rows
    while (true) {
        const remaining = limit !== undefined ? limit - allLogs.length : batchSize;
        if (remaining <= 0) break;
        const pageSize = Math.min(batchSize, remaining);

        const { data, count, error } = await fetchPage(offset, offset + pageSize - 1, offset === 0);
        if (error) {
            if (error.code === '42P01') {
                return { logs: [], tableMissing: true };
            }
            throw error;
        }

        if (offset === 0 && typeof count === 'number') {
            totalCount = count;
        }

        const batch = data || [];
        if (batch.length === 0) break;

        for (const row of batch) {
            if (row?.id && seenIds.has(row.id)) continue;
            if (row?.id) seenIds.add(row.id);
            allLogs.push(row);
        }

        offset += batch.length;
        if (totalCount !== null && offset >= totalCount) break;
        if (totalCount === null && batch.length < pageSize) break;
    }

    return { logs: allLogs, tableMissing: false };
}

// > Ambil Daftar Log Audit Keamanan untuk Panel Admin (Terbaru di Atas, Muat Semua Data)
router.get('/security-logs', async (req, res) => {
    try {
        const rawSeverity = typeof req.query.severity === 'string' ? req.query.severity.trim().toUpperCase() : '';
        const rawCategory = typeof req.query.category === 'string' ? req.query.category.trim().toUpperCase() : '';
        const rawLimit = req.query.limit !== undefined && req.query.limit !== '' ? req.query.limit : undefined;

        const parsed = securityLogsQuerySchema.safeParse({
            severity: rawSeverity && rawSeverity !== 'ALL' ? rawSeverity : undefined,
            category: rawCategory && rawCategory !== 'ALL' ? rawCategory : undefined,
            limit: rawLimit,
        });

        if (!parsed.success) {
            return res.status(400).json({ error: 'Parameter filter log keamanan tidak valid' });
        }

        const { severity, category, limit } = parsed.data;
        const result = await fetchAllSecurityLogs(async (from, to, includeCount) => {
            let query = supabaseAdmin
                .from('security_audit_logs')
                .select('*', includeCount ? { count: 'exact' } : undefined)
                .order('created_at', { ascending: false })
                .order('id', { ascending: false })
                .range(from, to);

            if (severity) {
                query = query.eq('severity', severity);
            }
            if (category) {
                query = query.eq('category', category);
            }

            return await query;
        }, limit);

        return res.status(200).json(result);
    } catch (err: any) {
        console.error('Fetch security logs error:', err);
        return res.status(500).json({ error: 'Gagal memuat log keamanan' });
    }
});

// > Daftar IP yang Sedang Diblokir Sementara oleh Active Defense (Panel Admin)
router.get('/security-defense/bans', (_req, res) => {
    return res.status(200).json({ bans: listActiveBans() });
});

// > Cabut Blokir IP Secara Manual oleh Admin
router.delete('/security-defense/bans/:ip', async (req, res) => {
    const ip = decodeURIComponent(String(req.params.ip || '')).trim();
    if (!ip) return res.status(400).json({ error: 'IP wajib diisi' });
    const removed = await unbanIp(ip);
    return res.status(200).json({ success: true, removed, ip });
});

export default router;
