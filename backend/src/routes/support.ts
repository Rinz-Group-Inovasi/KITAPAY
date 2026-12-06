import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../supabase';
import { requireAdmin, requireMerchantAuth, AuthenticatedRequest } from '../middleware/auth';
import { sendOfficialWhatsAppNotification, normalizeWhatsappNumber } from '../services/whatsappNotifier';

const router = Router();

// > Skema Validasi Lampiran Gambar & Dokumen pada Tiket Support
const SupportAttachmentSchema = z.object({
    url: z.string().url().refine((u) => u.startsWith('https://') || u.startsWith('http://'), 'URL lampiran tidak valid'),
    name: z.string().trim().min(1).max(200),
    mimeType: z.string().trim().max(120).optional().default('application/octet-stream'),
    size: z.number().int().nonnegative().optional(),
    kind: z.enum(['image', 'document']),
});

const SupportAttachmentsArraySchema = z.array(SupportAttachmentSchema).max(5, 'Maksimal 5 lampiran per pesan');

// > Ambil Daftar Admin Beserta Nomor WhatsApp Masing-Masing (Disimpan di merchant_requests ADMIN_WA_PROFILE)
async function getAdminWaProfiles(): Promise<Array<{ id: string; email: string; whatsapp: string }>> {
    const [adminsRes, waRes] = await Promise.all([
        supabaseAdmin.from('admin_users').select('id, email').order('created_at', { ascending: true }),
        supabaseAdmin
            .from('merchant_requests')
            .select('id, payload')
            .eq('request_type', 'ADMIN_WA_PROFILE')
    ]);

    const waByAdminId = new Map<string, string>();
    for (const row of waRes.data || []) {
        const aId = String(row.payload?.adminId || '');
        const wa = String(row.payload?.whatsapp || '');
        if (aId) waByAdminId.set(aId, wa);
    }

    return (adminsRes.data || []).map((a) => ({
        id: a.id,
        email: a.email,
        whatsapp: waByAdminId.get(a.id) || ''
    }));
}

// > Bangun URL Langsung ke Halaman Tiket di Panel Admin
function buildAdminTicketUrl(req: AuthenticatedRequest, ticketId: string): string {
    const rawBase = process.env.FRONTEND_URL || String(req.headers.origin || '') || 'http://localhost:3000';
    const base = rawBase.replace(/\/$/, '');
    return `${base}/admin/support?ticket=${encodeURIComponent(ticketId)}`;
}

// > Middleware Autentikasi Dinamis untuk Balasan Tiket (Admin vs Merchant)
function requireTicketReplyAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    if (req.body?.sender === 'ADMIN') {
        return requireAdmin(req, res, next);
    }
    return requireMerchantAuth(req, res, next);
}

// > Ambil Seluruh Tiket Support Milik Merchant (Wajib JWT Merchant)
router.get('/merchant/:merchantId', requireMerchantAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    try {
        const merchantId = String(req.params.merchantId || '').trim();
        const { data, error } = await supabaseAdmin
            .from('merchant_requests')
            .select('*')
            .eq('merchant_id', merchantId)
            .eq('request_type', 'SUPPORT')
            .order('created_at', { ascending: false });

        if (error) throw error;
        return res.status(200).json({ tickets: data || [] });
    } catch (err: any) {
        return res.status(500).json({ error: err.message });
    }
});

// > Buat Tiket Support Baru dari Merchant (Wajib JWT Merchant)
router.post('/merchant/:merchantId/create', requireMerchantAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    try {
        const merchantId = String(req.params.merchantId || '').trim();
        const { subject, message, businessName, attachments } = req.body || {};
        const cleanSubject = String(subject || '').trim();
        const cleanMessage = String(message || '').trim();
        if (!cleanSubject) {
            return res.status(400).json({ error: 'Subjek masalah wajib diisi.' });
        }

        const parsedAttachments = attachments
            ? SupportAttachmentsArraySchema.safeParse(attachments)
            : { success: true as const, data: [] };
        if (!parsedAttachments.success) {
            return res.status(400).json({ error: parsedAttachments.error.issues[0].message });
        }
        const validAttachments = parsedAttachments.data;

        if (!cleanMessage && validAttachments.length === 0) {
            return res.status(400).json({ error: 'Detail masalah atau lampiran wajib diisi.' });
        }

        const customStoreName = String(businessName || '').trim();

        // > Pastikan Baris Merchant Ada Sebelum Insert Tiket & Prioritaskan Nama Toko Asli
        const { data: existingMerchant } = await supabaseAdmin
            .from('merchants')
            .select('id, business_name')
            .eq('id', merchantId)
            .maybeSingle();

        let storeName = customStoreName || existingMerchant?.business_name || 'Toko Merchant';

        if (!existingMerchant) {
            const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(merchantId);
            if (!authUser?.user) {
                return res.status(404).json({ error: 'Akun merchant tidak ditemukan.' });
            }
            storeName = customStoreName || authUser.user.user_metadata?.full_name || 'Toko Merchant';
            const { error: createMerchantErr } = await supabaseAdmin
                .from('merchants')
                .insert({
                    id: merchantId,
                    email: authUser.user.email || `merchant-${merchantId.slice(0, 8)}@kitapay.id`,
                    business_name: storeName,
                });
            if (createMerchantErr) throw createMerchantErr;
        } else if (
            customStoreName &&
            (!existingMerchant.business_name || ['My Business', 'KitaPay', 'Merchant KitaPay'].includes(existingMerchant.business_name))
        ) {
            await supabaseAdmin
                .from('merchants')
                .update({ business_name: customStoreName })
                .eq('id', merchantId);
            storeName = customStoreName;
        }

        const payload = {
            subject: cleanSubject,
            assignedAdmin: null,
            messages: [{
                sender: 'MERCHANT',
                text: cleanMessage,
                timestamp: new Date().toISOString(),
                ...(validAttachments.length > 0 ? { attachments: validAttachments } : {})
            }]
        };

        const { data, error } = await supabaseAdmin
            .from('merchant_requests')
            .insert({
                merchant_id: merchantId,
                request_type: 'SUPPORT',
                status: 'OPEN',
                payload
            })
            .select()
            .single();

        if (error) throw error;

        // > Kirim Notifikasi WhatsApp dari Bot Official KitaPay (6281219363321) ke Semua Admin yang Terdaftar No. WA
        const ticketUrl = buildAdminTicketUrl(req, data.id);
        getAdminWaProfiles()
            .then((admins) => {
                const targets = admins.filter((a) => Boolean(a.whatsapp));
                if (targets.length === 0) return;
                const previewBase = cleanMessage || (validAttachments.length > 0 ? `[${validAttachments.length} lampiran file]` : '');
                const preview = previewBase.length > 160 ? `${previewBase.slice(0, 160)}...` : previewBase;
                const attachNote = validAttachments.length > 0 && cleanMessage ? ` (+${validAttachments.length} lampiran)` : '';
                const waText =
                    `📩 *Tiket Support Baru - KitaPay*\n\n` +
                    `• *Toko:* ${storeName}\n` +
                    `• *Subjek:* ${cleanSubject}\n` +
                    `• *Pesan:* ${preview}${attachNote}\n\n` +
                    `Klik link berikut untuk buka & ambil tiket:\n${ticketUrl}`;
                return Promise.allSettled(
                    targets.map((adm) => sendOfficialWhatsAppNotification(adm.whatsapp, waText))
                );
            })
            .catch(() => {});

        return res.status(200).json({ ticket: data });
    } catch (err: any) {
        return res.status(500).json({ error: err.message });
    }
});

// > Balas Tiket (Admin Wajib Sudah Klaim Tiket; Merchant Wajib Pemilik Tiket)
router.post('/:ticketId/reply', requireTicketReplyAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    try {
        const ticketId = String(req.params.ticketId || '').trim();
        const sender = req.body?.sender === 'ADMIN' ? 'ADMIN' : 'MERCHANT';
        const messageText = String(req.body?.message || '').trim();

        const parsedAttachments = req.body?.attachments
            ? SupportAttachmentsArraySchema.safeParse(req.body.attachments)
            : { success: true as const, data: [] };
        if (!parsedAttachments.success) {
            return res.status(400).json({ error: parsedAttachments.error.issues[0].message });
        }
        const validAttachments = parsedAttachments.data;

        if (!messageText && validAttachments.length === 0) {
            return res.status(400).json({ error: 'Pesan atau lampiran wajib diisi.' });
        }

        const { data: ticket, error: fetchError } = await supabaseAdmin
            .from('merchant_requests')
            .select('*')
            .eq('id', ticketId)
            .eq('request_type', 'SUPPORT')
            .single();

        if (fetchError || !ticket) {
            return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
        }

        if (ticket.status === 'CLOSED') {
            return res.status(400).json({ error: 'Tiket ini sudah ditutup.' });
        }

        if (sender === 'ADMIN') {
            const assignedAdmin = ticket.payload?.assignedAdmin;
            if (!assignedAdmin) {
                return res.status(403).json({ error: 'Ambil tiket terlebih dahulu sebelum membalas.' });
            }
            if (assignedAdmin.id !== req.authAdmin?.id) {
                return res.status(403).json({
                    error: `Tiket ini sedang ditangani oleh admin ${assignedAdmin.email}.`
                });
            }
        } else if (ticket.merchant_id !== req.authMerchantId) {
            return res.status(403).json({ error: 'Forbidden: Tiket ini bukan milik akun Anda.' });
        }

        const nowIso = new Date().toISOString();
        const newMessages = [...(ticket.payload?.messages || []), {
            sender,
            text: messageText,
            timestamp: nowIso,
            ...(validAttachments.length > 0 ? { attachments: validAttachments } : {}),
            ...(sender === 'ADMIN' && req.authAdmin?.email ? { adminEmail: req.authAdmin.email } : {})
        }];

        const { data: updatedTicket, error: updateError } = await supabaseAdmin
            .from('merchant_requests')
            .update({
                payload: { ...ticket.payload, messages: newMessages },
                status: sender === 'ADMIN' ? 'ANSWERED' : 'OPEN',
                updated_at: nowIso
            })
            .eq('id', ticketId)
            .select()
            .single();

        if (updateError) throw updateError;
        return res.status(200).json({ ticket: updatedTicket });
    } catch (err: any) {
        return res.status(500).json({ error: err.message });
    }
});

// > Daftar Semua Tiket Support untuk Panel Admin (Wajib Admin Login)
router.get('/admin/all', requireAdmin, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    try {
        const { data, error } = await supabaseAdmin
            .from('merchant_requests')
            .select(`
                *,
                merchants (business_name, email)
            `)
            .eq('request_type', 'SUPPORT')
            .order('created_at', { ascending: false });

        if (error) throw error;
        return res.status(200).json({
            tickets: data || [],
            currentAdmin: req.authAdmin || null
        });
    } catch (err: any) {
        return res.status(500).json({ error: err.message });
    }
});

// > Klaim / Ambil Tiket oleh Satu Admin (Optimistic Lock: Admin Lain Ditolak 409)
router.post('/admin/:ticketId/claim', requireAdmin, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    try {
        const ticketId = String(req.params.ticketId || '').trim();
        const currentAdmin = req.authAdmin!;

        const { data: ticket, error: fetchError } = await supabaseAdmin
            .from('merchant_requests')
            .select('*')
            .eq('id', ticketId)
            .eq('request_type', 'SUPPORT')
            .single();

        if (fetchError || !ticket) {
            return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
        }
        if (ticket.status === 'CLOSED') {
            return res.status(400).json({ error: 'Tiket yang sudah ditutup tidak dapat diambil.' });
        }

        const existingAssignee = ticket.payload?.assignedAdmin;
        if (existingAssignee) {
            if (existingAssignee.id === currentAdmin.id) {
                return res.status(200).json({ ticket });
            }
            return res.status(409).json({
                error: `Tiket ini sudah diambil oleh admin ${existingAssignee.email}.`
            });
        }

        const nowIso = new Date().toISOString();
        const updatedPayload = {
            ...(ticket.payload || {}),
            assignedAdmin: {
                id: currentAdmin.id,
                email: currentAdmin.email,
                claimedAt: nowIso
            }
        };

        let claimQuery = supabaseAdmin
            .from('merchant_requests')
            .update({ payload: updatedPayload, updated_at: nowIso })
            .eq('id', ticketId);

        if (ticket.updated_at) {
            claimQuery = claimQuery.eq('updated_at', ticket.updated_at);
        }

        const { data: claimedRows, error: claimError } = await claimQuery.select(`
            *,
            merchants (business_name, email)
        `);

        if (claimError) throw claimError;
        if (!claimedRows || claimedRows.length === 0) {
            return res.status(409).json({ error: 'Tiket baru saja diambil oleh admin lain.' });
        }

        const claimedTicket = claimedRows[0];

        // > Kirim Notifikasi WhatsApp dari Bot Official (6281219363321) Beserta URL Langsung ke Tiket
        const ticketUrl = buildAdminTicketUrl(req, claimedTicket.id);
        getAdminWaProfiles()
            .then((admins) => {
                const claimerWa = admins.find((a) => a.id === currentAdmin.id)?.whatsapp;
                if (!claimerWa) return;
                const storeName = claimedTicket.merchants?.business_name || 'Toko Merchant';
                const subjectTitle = claimedTicket.payload?.subject || 'Tiket Support';
                const msgs = claimedTicket.payload?.messages || [];
                const lastText = msgs[msgs.length - 1]?.text || '';
                const preview = lastText.length > 160 ? `${lastText.slice(0, 160)}...` : lastText;
                const waText =
                    `✅ *Tiket Support Diambil*\n\n` +
                    `• *Toko:* ${storeName}\n` +
                    `• *Subjek:* ${subjectTitle}\n` +
                    (preview ? `• *Pesan Terakhir:* ${preview}\n` : '') +
                    `• *Admin:* ${currentAdmin.email}\n\n` +
                    `Buka langsung tiket ini di:\n${ticketUrl}`;
                return sendOfficialWhatsAppNotification(claimerWa, waText);
            })
            .catch(() => {});

        return res.status(200).json({ ticket: claimedTicket });
    } catch (err: any) {
        return res.status(500).json({ error: err.message });
    }
});

// > Ambil Daftar Admin Beserta Nomor WhatsApp Notifikasi Masing-Masing
router.get('/admin/whatsapp-profiles', requireAdmin, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    try {
        const admins = await getAdminWaProfiles();
        return res.status(200).json({
            admins,
            currentAdminId: req.authAdmin?.id || null
        });
    } catch (err: any) {
        return res.status(500).json({ error: err.message });
    }
});

// > Simpan / Perbarui Nomor WhatsApp Admin untuk Notifikasi Tiket
router.put('/admin/whatsapp-profiles', requireAdmin, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    try {
        const targetAdminId = String(req.body?.adminId || req.authAdmin?.id || '').trim();
        const normalizedWa = normalizeWhatsappNumber(req.body?.whatsapp);

        if (!targetAdminId) {
            return res.status(400).json({ error: 'ID admin wajib disertakan.' });
        }
        if (req.body?.whatsapp && (!normalizedWa || normalizedWa.length < 10 || normalizedWa.length > 16)) {
            return res.status(400).json({ error: 'Format nomor WhatsApp tidak valid (contoh: 081234567890 atau 6281234567890).' });
        }

        const { data: adminExists } = await supabaseAdmin
            .from('admin_users')
            .select('id, email')
            .eq('id', targetAdminId)
            .maybeSingle();

        if (!adminExists) {
            return res.status(404).json({ error: 'Admin tidak ditemukan.' });
        }

        const { data: existingRows } = await supabaseAdmin
            .from('merchant_requests')
            .select('id, payload')
            .eq('request_type', 'ADMIN_WA_PROFILE');

        const existingRow = (existingRows || []).find((r) => String(r.payload?.adminId || '') === targetAdminId);
        const nowIso = new Date().toISOString();

        if (existingRow) {
            const { error: updErr } = await supabaseAdmin
                .from('merchant_requests')
                .update({
                    payload: { adminId: targetAdminId, email: adminExists.email, whatsapp: normalizedWa },
                    updated_at: nowIso
                })
                .eq('id', existingRow.id);
            if (updErr) throw updErr;
        } else {
            const { error: insErr } = await supabaseAdmin
                .from('merchant_requests')
                .insert({
                    merchant_id: null,
                    request_type: 'ADMIN_WA_PROFILE',
                    status: 'ACTIVE',
                    payload: { adminId: targetAdminId, email: adminExists.email, whatsapp: normalizedWa }
                });
            if (insErr) throw insErr;
        }

        const admins = await getAdminWaProfiles();
        return res.status(200).json({ success: true, admins });
    } catch (err: any) {
        return res.status(500).json({ error: err.message });
    }
});

// > Lepas Klaim Tiket (Hanya Admin yang Sedang Mengambil Tiket Tersebut)
router.post('/admin/:ticketId/release', requireAdmin, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    try {
        const ticketId = String(req.params.ticketId || '').trim();
        const currentAdmin = req.authAdmin!;

        const { data: ticket, error: fetchError } = await supabaseAdmin
            .from('merchant_requests')
            .select('*')
            .eq('id', ticketId)
            .eq('request_type', 'SUPPORT')
            .single();

        if (fetchError || !ticket) {
            return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
        }

        const existingAssignee = ticket.payload?.assignedAdmin;
        if (existingAssignee && existingAssignee.id !== currentAdmin.id) {
            return res.status(403).json({
                error: `Tiket ini hanya bisa dilepas oleh admin ${existingAssignee.email}.`
            });
        }

        const nowIso = new Date().toISOString();
        const { data: updatedTicket, error: releaseError } = await supabaseAdmin
            .from('merchant_requests')
            .update({
                payload: { ...(ticket.payload || {}), assignedAdmin: null },
                updated_at: nowIso
            })
            .eq('id', ticketId)
            .select(`
                *,
                merchants (business_name, email)
            `)
            .single();

        if (releaseError) throw releaseError;
        return res.status(200).json({ ticket: updatedTicket });
    } catch (err: any) {
        return res.status(500).json({ error: err.message });
    }
});

// > Tutup Tiket oleh Admin (Hanya Admin Penanggung Jawab Jika Sudah Diklaim)
router.post('/admin/:ticketId/close', requireAdmin, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    try {
        const ticketId = String(req.params.ticketId || '').trim();
        const currentAdmin = req.authAdmin!;

        const { data: ticket, error: fetchError } = await supabaseAdmin
            .from('merchant_requests')
            .select('*')
            .eq('id', ticketId)
            .eq('request_type', 'SUPPORT')
            .single();

        if (fetchError || !ticket) {
            return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
        }

        const existingAssignee = ticket.payload?.assignedAdmin;
        if (existingAssignee && existingAssignee.id !== currentAdmin.id) {
            return res.status(403).json({
                error: `Tiket ini sedang ditangani oleh admin ${existingAssignee.email}.`
            });
        }

        const { error } = await supabaseAdmin
            .from('merchant_requests')
            .update({ status: 'CLOSED', updated_at: new Date().toISOString() })
            .eq('id', ticketId);

        if (error) throw error;
        return res.status(200).json({ success: true });
    } catch (err: any) {
        return res.status(500).json({ error: err.message });
    }
});

export default router;
