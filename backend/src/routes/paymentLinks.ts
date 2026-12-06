import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { supabaseAdmin } from '../supabase';
import { requireMerchantAuth } from '../middleware/auth';

const router = Router();

// > Wajib Autentikasi Merchant & Scoping merchantId untuk Seluruh Route KitaLink & Voucher
router.use(requireMerchantAuth);

const CreatePaymentLinkSchema = z.object({
    merchantId: z.string().uuid('Invalid merchant ID'),
    title: z.string().trim().min(2, 'Judul produk minimal 2 karakter').max(120),
    description: z.string().trim().max(5000, 'Deskripsi maksimal 5.000 karakter').optional().default(''),
    price: z.number().min(1000, 'Harga minimal Rp 1.000'),
    originalPrice: z.number().nullable().optional(),
    stock: z.number().int().min(0).nullable().optional(),
    perUnitDelivery: z.boolean().optional().default(false),
    digitalStockItems: z.array(z.string()).optional().default([]),
    flashSaleEnabled: z.boolean().optional().default(false),
    flashSalePrice: z.number().nullable().optional(),
    flashSaleStart: z.string().nullable().optional(),
    flashSaleEnd: z.string().nullable().optional(),
    maxQtyPerCheckout: z.number().int().min(1).nullable().optional(),
    chargeFeeToCustomer: z.boolean().optional().default(false),
    slug: z.string().trim().max(80).optional(),
    thumbnailUrl: z.string().trim().max(1000).optional().default(''),
    digitalContent: z.string().trim().max(5000).optional().default('')
});

const CustomLinkSchema = z.object({
    id: z.string().trim().max(50).optional().default(''),
    title: z.string().trim().min(1, 'Judul tautan wajib diisi').max(60),
    url: z.string().trim().refine((v) => /^https?:\/\//i.test(v), 'URL tautan harus diawali http:// atau https://'),
    icon: z.enum(['globe', 'youtube', 'store', 'link', 'file']).optional().default('globe')
});

const StoreSettingsSchema = z.object({
    merchantId: z.string().uuid('Invalid merchant ID'),
    storeBannerUrl: z.string().trim().max(500).optional().default(''),
    storeAvatarUrl: z.string().trim().max(500).optional().default(''),
    storeBio: z.string().trim().max(300).optional().default(''),
    storeTheme: z.enum(['light', 'dark', 'gradient']).optional().default('light'),
    showSocialProof: z.boolean().optional().default(false),
    hideWatermark: z.boolean().optional().default(false),
    storeSocials: z.object({
        whatsapp: z.string().trim().max(100).optional().default(''),
        tiktok: z.string().trim().max(150).optional().default(''),
        instagram: z.string().trim().max(150).optional().default(''),
        telegram: z.string().trim().max(150).optional().default(''),
        customLinks: z.array(CustomLinkSchema).max(10, 'Maksimal 10 tautan eksternal').optional().default([])
    }).optional().default({ whatsapp: '', tiktok: '', instagram: '', telegram: '', customLinks: [] })
});

function toSlug(input: string): string {
    return input
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 50);
}

// GET /api/payment-links/:merchantId - List merchant's payment links
router.get('/:merchantId', async (req: Request, res: Response): Promise<any> => {
    try {
        const { merchantId } = req.params;
        if (!z.string().uuid().safeParse(merchantId).success) {
            return res.status(400).json({ error: 'Invalid merchant ID' });
        }

        const { data: merchant } = await supabaseAdmin
            .from('merchants')
            .select('business_name, verification_status, store_banner_url, store_avatar_url, store_bio, store_theme, store_socials, show_social_proof, hide_watermark')
            .eq('id', merchantId)
            .maybeSingle();

        const { data, error } = await supabaseAdmin
            .from('payment_links')
            .select('id, merchant_id, slug, title, description, price, original_price, stock, per_unit_delivery, digital_stock_items, flash_sale_enabled, flash_sale_price, flash_sale_start, flash_sale_end, max_qty_per_checkout, charge_fee_to_customer, is_active, thumbnail_url, digital_content, created_at')
            .eq('merchant_id', merchantId)
            .order('created_at', { ascending: false });

        if (error) {
            console.error('[PaymentLinks] List error:', error);
            return res.status(500).json({ error: 'Gagal memuat daftar KitaLink' });
        }

        const { data: vouchers } = await supabaseAdmin
            .from('kitalink_vouchers')
            .select('id, code, discount_type, discount_value, max_uses, used_count, expires_at, is_active, created_at')
            .eq('merchant_id', merchantId)
            .order('created_at', { ascending: false });

        const merchantName = merchant?.business_name || 'Toko KitaPay';
        const storeSlug = toSlug(merchantName) || merchantId;

        return res.json({
            paymentLinks: data || [],
            vouchers: vouchers || [],
            merchantName,
            storeSlug,
            isVerified: merchant?.verification_status === 'VERIFIED',
            storeProfile: {
                storeBannerUrl: merchant?.store_banner_url || '',
                storeAvatarUrl: merchant?.store_avatar_url || '',
                storeBio: merchant?.store_bio || '',
                storeTheme: merchant?.store_theme || 'light',
                showSocialProof: Boolean(merchant?.show_social_proof),
                hideWatermark: Boolean(merchant?.hide_watermark),
                storeSocials: merchant?.store_socials || {}
            }
        });
    } catch (err) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// POST /api/payment-links - Create a new payment link
router.post('/', async (req: Request, res: Response): Promise<any> => {
    try {
        const parsed = CreatePaymentLinkSchema.safeParse({
            ...req.body,
            price: Number(req.body?.price),
            originalPrice: req.body?.originalPrice ? Number(req.body.originalPrice) : null,
            stock: req.body?.stock !== undefined && req.body?.stock !== '' && req.body?.stock !== null ? Number(req.body.stock) : null,
            flashSalePrice: req.body?.flashSalePrice ? Number(req.body.flashSalePrice) : null,
            maxQtyPerCheckout: req.body?.maxQtyPerCheckout ? Number(req.body.maxQtyPerCheckout) : null
        });
        if (!parsed.success) {
            return res.status(400).json({ error: parsed.error.issues[0].message });
        }

        const {
            merchantId, title, description, price, originalPrice,
            stock, perUnitDelivery, digitalStockItems,
            flashSaleEnabled, flashSalePrice, flashSaleStart, flashSaleEnd, maxQtyPerCheckout,
            chargeFeeToCustomer, slug: rawSlug, thumbnailUrl, digitalContent
        } = parsed.data;

        if (flashSaleEnabled) {
            if (!flashSalePrice || flashSalePrice < 1000) {
                return res.status(400).json({ error: 'Harga Flash Sale minimal Rp 1.000.' });
            }
            if (!flashSaleEnd) {
                return res.status(400).json({ error: 'Waktu berakhir Flash Sale wajib diisi.' });
            }
        }

        const cleanStockItems = (digitalStockItems || []).map((s) => s.trim()).filter(Boolean);
        if (perUnitDelivery && cleanStockItems.length === 0) {
            return res.status(400).json({ error: 'Mode pengiriman per stok aktif: wajib isi minimal 1 baris data digital.' });
        }

        const effectiveStock = perUnitDelivery ? cleanStockItems.length : stock;
        const effectiveOriginalPrice = originalPrice && originalPrice > price ? Math.round(originalPrice) : null;

        const { data: merchant } = await supabaseAdmin
            .from('merchants')
            .select('id, verification_status')
            .eq('id', merchantId)
            .maybeSingle();

        if (!merchant) {
            return res.status(404).json({ error: 'Merchant tidak ditemukan' });
        }
        if (merchant.verification_status === 'BANNED' || merchant.verification_status === 'SUSPENDED') {
            return res.status(403).json({ error: 'Akun merchant diblokir' });
        }

        let slug = toSlug(rawSlug || title) || `pay-${crypto.randomBytes(3).toString('hex')}`;
        const { data: existingSlug } = await supabaseAdmin
            .from('payment_links')
            .select('id')
            .eq('slug', slug)
            .maybeSingle();

        if (existingSlug) {
            slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
        }

        const { data, error } = await supabaseAdmin
            .from('payment_links')
            .insert({
                merchant_id: merchantId,
                slug,
                title,
                description: description || '',
                price: Math.round(price),
                original_price: effectiveOriginalPrice,
                stock: effectiveStock,
                per_unit_delivery: Boolean(perUnitDelivery),
                digital_stock_items: perUnitDelivery ? cleanStockItems : [],
                flash_sale_enabled: Boolean(flashSaleEnabled),
                flash_sale_price: flashSaleEnabled && flashSalePrice ? Math.round(flashSalePrice) : null,
                flash_sale_start: flashSaleEnabled && flashSaleStart ? new Date(flashSaleStart).toISOString() : null,
                flash_sale_end: flashSaleEnabled && flashSaleEnd ? new Date(flashSaleEnd).toISOString() : null,
                max_qty_per_checkout: maxQtyPerCheckout && maxQtyPerCheckout > 0 ? maxQtyPerCheckout : null,
                charge_fee_to_customer: Boolean(chargeFeeToCustomer),
                thumbnail_url: thumbnailUrl || '',
                digital_content: perUnitDelivery ? '' : (digitalContent || ''),
                is_active: true
            })
            .select()
            .single();

        if (error) {
            console.error('[PaymentLinks] Insert error:', error);
            return res.status(500).json({ error: 'Gagal membuat Payment Link' });
        }

        return res.status(201).json({ success: true, paymentLink: data });
    } catch (err) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// PATCH /api/payment-links/:id - Update product fields or toggle active status (scoped to merchant_id)
router.patch('/:id', async (req: Request, res: Response): Promise<any> => {
    try {
        const id = String(req.params.id || '');
        const {
            merchantId,
            isActive,
            title,
            price,
            originalPrice,
            stock,
            perUnitDelivery,
            digitalStockItems,
            flashSaleEnabled,
            flashSalePrice,
            flashSaleStart,
            flashSaleEnd,
            maxQtyPerCheckout,
            description,
            thumbnailUrl,
            digitalContent,
            chargeFeeToCustomer
        } = req.body || {};

        if (!z.string().uuid().safeParse(id).success || !z.string().uuid().safeParse(merchantId).success) {
            return res.status(400).json({ error: 'Invalid ID' });
        }

        const updates: Record<string, any> = {};
        if (typeof isActive === 'boolean') updates.is_active = isActive;
        if (typeof title === 'string') {
            const cleanTitle = title.trim();
            if (cleanTitle.length < 2) return res.status(400).json({ error: 'Judul produk minimal 2 karakter' });
            updates.title = cleanTitle;
        }
        if (price !== undefined) {
            const numPrice = Number(price);
            if (!Number.isFinite(numPrice) || numPrice < 1000) {
                return res.status(400).json({ error: 'Harga minimal Rp 1.000' });
            }
            updates.price = Math.round(numPrice);
        }
        if (originalPrice !== undefined) {
            const numOrig = originalPrice === null || originalPrice === '' ? null : Number(originalPrice);
            updates.original_price = numOrig && Number.isFinite(numOrig) && numOrig > 0 ? Math.round(numOrig) : null;
        }
        if (typeof perUnitDelivery === 'boolean') {
            updates.per_unit_delivery = perUnitDelivery;
        }
        if (Array.isArray(digitalStockItems)) {
            const cleanItems = digitalStockItems.map((s: any) => String(s || '').trim()).filter(Boolean);
            if (perUnitDelivery === true && cleanItems.length === 0) {
                return res.status(400).json({ error: 'Mode pengiriman per stok aktif: wajib isi minimal 1 baris data digital.' });
            }
            updates.digital_stock_items = cleanItems;
            if (perUnitDelivery === true) {
                updates.stock = cleanItems.length;
            }
        }
        if (stock !== undefined && perUnitDelivery !== true) {
            updates.stock = stock === null || stock === '' ? null : Math.max(0, Math.floor(Number(stock)));
        }
        if (typeof description === 'string') {
            if (description.trim().length > 5000) {
                return res.status(400).json({ error: 'Deskripsi maksimal 5.000 karakter' });
            }
            updates.description = description.trim();
        }
        if (typeof thumbnailUrl === 'string') updates.thumbnail_url = thumbnailUrl.trim();
        if (typeof digitalContent === 'string') {
            if (digitalContent.trim().length > 5000) {
                return res.status(400).json({ error: 'Konten digital maksimal 5.000 karakter' });
            }
            updates.digital_content = digitalContent.trim();
        }
        if (typeof chargeFeeToCustomer === 'boolean') updates.charge_fee_to_customer = chargeFeeToCustomer;
        if (typeof flashSaleEnabled === 'boolean') {
            updates.flash_sale_enabled = flashSaleEnabled;
            if (flashSaleEnabled) {
                const fsPrice = Number(flashSalePrice);
                if (!Number.isFinite(fsPrice) || fsPrice < 1000) {
                    return res.status(400).json({ error: 'Harga Flash Sale minimal Rp 1.000.' });
                }
                if (!flashSaleEnd) {
                    return res.status(400).json({ error: 'Waktu berakhir Flash Sale wajib diisi.' });
                }
                updates.flash_sale_price = Math.round(fsPrice);
                updates.flash_sale_start = flashSaleStart ? new Date(flashSaleStart).toISOString() : null;
                updates.flash_sale_end = new Date(flashSaleEnd).toISOString();
            } else {
                updates.flash_sale_price = null;
                updates.flash_sale_start = null;
                updates.flash_sale_end = null;
            }
        }
        if (maxQtyPerCheckout !== undefined) {
            const mq = maxQtyPerCheckout === null || maxQtyPerCheckout === '' ? null : Math.floor(Number(maxQtyPerCheckout));
            updates.max_qty_per_checkout = mq && mq > 0 ? mq : null;
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ error: 'Tidak ada perubahan yang dikirim' });
        }

        const { data, error } = await supabaseAdmin
            .from('payment_links')
            .update(updates)
            .eq('id', id)
            .eq('merchant_id', merchantId)
            .select()
            .maybeSingle();

        if (error) {
            return res.status(500).json({ error: 'Gagal memperbarui Payment Link' });
        }
        if (!data) {
            return res.status(404).json({ error: 'Payment Link tidak ditemukan' });
        }

        return res.json({ success: true, paymentLink: data });
    } catch (err) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// DELETE /api/payment-links/:id - Delete a payment link (scoped to merchant_id)
router.delete('/:id', async (req: Request, res: Response): Promise<any> => {
    try {
        const id = String(req.params.id || '');
        const merchantId = String(req.query.merchantId || req.body?.merchantId || '');

        if (!z.string().uuid().safeParse(id).success || !z.string().uuid().safeParse(merchantId).success) {
            return res.status(400).json({ error: 'Invalid ID' });
        }

        const { data, error } = await supabaseAdmin
            .from('payment_links')
            .delete()
            .eq('id', id)
            .eq('merchant_id', merchantId)
            .select('id')
            .maybeSingle();

        if (error) {
            return res.status(500).json({ error: 'Gagal menghapus produk' });
        }
        if (!data) {
            return res.status(404).json({ error: 'Produk tidak ditemukan' });
        }

        return res.json({ success: true });
    } catch (err) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// PUT /api/payment-links/store-settings - Save banner, avatar, bio, theme, socials
router.put('/store-settings', async (req: Request, res: Response): Promise<any> => {
    try {
        const parsed = StoreSettingsSchema.safeParse(req.body || {});
        if (!parsed.success) {
            return res.status(400).json({ error: parsed.error.issues[0].message });
        }

        const { merchantId, storeBannerUrl, storeAvatarUrl, storeBio, storeTheme, storeSocials, showSocialProof, hideWatermark } = parsed.data;

        const { data: merchantRow } = await supabaseAdmin
            .from('merchants')
            .select('verification_status')
            .eq('id', merchantId)
            .maybeSingle();

        const isVerified = merchantRow?.verification_status === 'VERIFIED';
        if (hideWatermark && !isVerified) {
            return res.status(403).json({
                error: 'Fitur sembunyikan watermark hanya tersedia untuk merchant yang sudah terverifikasi KYC.'
            });
        }

        const { data, error } = await supabaseAdmin
            .from('merchants')
            .update({
                store_banner_url: storeBannerUrl || null,
                store_avatar_url: storeAvatarUrl || null,
                store_bio: storeBio || '',
                store_theme: storeTheme,
                store_socials: storeSocials,
                show_social_proof: Boolean(showSocialProof),
                hide_watermark: isVerified ? Boolean(hideWatermark) : false
            })
            .eq('id', merchantId)
            .select('id, store_banner_url, store_avatar_url, store_bio, store_theme, store_socials, show_social_proof, hide_watermark')
            .maybeSingle();

        if (error || !data) {
            console.error('[PaymentLinks] Store settings error:', error);
            return res.status(500).json({ error: 'Gagal menyimpan pengaturan toko' });
        }

        return res.json({ success: true, storeProfile: data });
    } catch (err) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// POST /api/payment-links/vouchers - Create voucher code
router.post('/vouchers', async (req: Request, res: Response): Promise<any> => {
    try {
        const schema = z.object({
            merchantId: z.string().uuid('Invalid merchant ID'),
            code: z.string().trim().min(3, 'Kode minimal 3 karakter').max(30),
            discountType: z.enum(['PERCENT', 'FIXED']),
            discountValue: z.number().min(1, 'Nilai diskon minimal 1'),
            maxUses: z.number().int().min(1).nullable().optional(),
            expiresAt: z.string().nullable().optional()
        });
        const parsed = schema.safeParse({
            ...req.body,
            discountValue: Number(req.body?.discountValue),
            maxUses: req.body?.maxUses ? Number(req.body.maxUses) : null
        });
        if (!parsed.success) {
            return res.status(400).json({ error: parsed.error.issues[0].message });
        }
        const { merchantId, code, discountType, discountValue, maxUses, expiresAt } = parsed.data;
        const cleanCode = code.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        if (cleanCode.length < 3) {
            return res.status(400).json({ error: 'Kode voucher hanya boleh huruf/angka/strip (min 3 karakter).' });
        }
        if (discountType === 'PERCENT' && (discountValue < 1 || discountValue > 99)) {
            return res.status(400).json({ error: 'Diskon persen harus antara 1% - 99%.' });
        }

        const { data, error } = await supabaseAdmin
            .from('kitalink_vouchers')
            .insert({
                merchant_id: merchantId,
                code: cleanCode,
                discount_type: discountType,
                discount_value: Math.round(discountValue),
                max_uses: maxUses || null,
                expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
                is_active: true
            })
            .select()
            .single();

        if (error) {
            if (error.code === '23505') return res.status(400).json({ error: 'Kode voucher sudah ada.' });
            return res.status(500).json({ error: 'Gagal membuat voucher.' });
        }
        return res.status(201).json({ success: true, voucher: data });
    } catch {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// PATCH /api/payment-links/vouchers/:id - Toggle voucher active
router.patch('/vouchers/:id', async (req: Request, res: Response): Promise<any> => {
    try {
        const id = String(req.params.id || '');
        const { merchantId, isActive } = req.body || {};
        if (!z.string().uuid().safeParse(id).success || !z.string().uuid().safeParse(merchantId).success) {
            return res.status(400).json({ error: 'Invalid ID' });
        }
        const { data, error } = await supabaseAdmin
            .from('kitalink_vouchers')
            .update({ is_active: Boolean(isActive) })
            .eq('id', id)
            .eq('merchant_id', merchantId)
            .select()
            .maybeSingle();
        if (error || !data) return res.status(404).json({ error: 'Voucher tidak ditemukan.' });
        return res.json({ success: true, voucher: data });
    } catch {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// DELETE /api/payment-links/vouchers/:id - Delete voucher
router.delete('/vouchers/:id', async (req: Request, res: Response): Promise<any> => {
    try {
        const id = String(req.params.id || '');
        const merchantId = String(req.query.merchantId || '');
        if (!z.string().uuid().safeParse(id).success || !z.string().uuid().safeParse(merchantId).success) {
            return res.status(400).json({ error: 'Invalid ID' });
        }
        await supabaseAdmin
            .from('kitalink_vouchers')
            .delete()
            .eq('id', id)
            .eq('merchant_id', merchantId);
        return res.json({ success: true });
    } catch {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

export default router;

