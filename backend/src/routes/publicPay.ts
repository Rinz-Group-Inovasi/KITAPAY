import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../supabase';
import { getPaymentProvider } from '../payments';
import { PaymentRequest } from '../payments/types';
import { validateNonKycTransactionLimit } from '../utils/kycLimits';

const router = Router();

function toSlug(input: string): string {
    return input
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 50);
}

function resolveProductPricing(row: any) {
    const basePrice = Number(row.price);
    const now = Date.now();
    const fsStart = row.flash_sale_start ? new Date(row.flash_sale_start).getTime() : null;
    const fsEnd = row.flash_sale_end ? new Date(row.flash_sale_end).getTime() : null;
    const fsPrice = row.flash_sale_price ? Number(row.flash_sale_price) : 0;
    const flashSaleActive = Boolean(
        row.flash_sale_enabled &&
        fsPrice >= 1000 &&
        (!fsStart || fsStart <= now) &&
        fsEnd && fsEnd > now
    );

    const effectivePrice = flashSaleActive ? fsPrice : basePrice;
    const rawOriginal = row.original_price ? Number(row.original_price) : null;
    const originalPrice = flashSaleActive
        ? (rawOriginal && rawOriginal > effectivePrice ? rawOriginal : (basePrice > effectivePrice ? basePrice : null))
        : (rawOriginal && rawOriginal > effectivePrice ? rawOriginal : null);
    const discountPercent = originalPrice && originalPrice > effectivePrice
        ? Math.round(((originalPrice - effectivePrice) / originalPrice) * 100)
        : 0;

    return {
        effectivePrice,
        originalPrice,
        discountPercent,
        flashSaleActive,
        flashSaleEnd: flashSaleActive && row.flash_sale_end ? String(row.flash_sale_end) : null,
        maxQtyPerCheckout: row.max_qty_per_checkout ? Number(row.max_qty_per_checkout) : null
    };
}

function maskBuyerLabel(wa?: string | null, email?: string | null, customerName?: string | null): string {
    const cleanName = String(customerName || '').trim();
    if (cleanName) {
        const parts = cleanName.split(/\s+/).filter(Boolean);
        if (parts.length >= 2) {
            return `${parts[0]} ${parts[1][0].toUpperCase()}.`;
        }
        return parts[0];
    }
    const cleanWa = String(wa || '').trim();
    if (cleanWa && cleanWa !== '081200000000' && cleanWa.length >= 8) {
        return `${cleanWa.slice(0, 4)}****${cleanWa.slice(-2)}`;
    }
    const cleanEmail = String(email || '').trim();
    if (cleanEmail && cleanEmail !== 'pembeli@kitapay.id' && cleanEmail.includes('@')) {
        const [name, domain] = cleanEmail.split('@');
        return `${name.slice(0, 2)}***@${domain}`;
    }
    return 'Pembeli';
}

async function validateVoucherForMerchant(merchantId: string, rawCode: string, subtotal: number) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) return { valid: false, error: 'Kode voucher kosong.' };

    const { data: voucher } = await supabaseAdmin
        .from('kitalink_vouchers')
        .select('*')
        .eq('merchant_id', merchantId)
        .eq('code', code)
        .maybeSingle();

    if (!voucher || !voucher.is_active) {
        return { valid: false, error: 'Kode voucher tidak ditemukan atau sudah tidak aktif.' };
    }
    if (voucher.expires_at && new Date(voucher.expires_at).getTime() <= Date.now()) {
        return { valid: false, error: 'Kode voucher sudah kadaluarsa.' };
    }
    if (voucher.max_uses !== null && voucher.max_uses !== undefined && Number(voucher.used_count || 0) >= Number(voucher.max_uses)) {
        return { valid: false, error: 'Kuota kode voucher sudah habis.' };
    }

    const rawDiscount = voucher.discount_type === 'PERCENT'
        ? Math.floor((subtotal * Number(voucher.discount_value)) / 100)
        : Number(voucher.discount_value);
    const discountAmount = Math.min(Math.max(0, rawDiscount), Math.max(0, subtotal - 1000));
    const finalSubtotal = Math.max(1000, subtotal - discountAmount);

    return {
        valid: true,
        voucher,
        code: voucher.code,
        discountType: voucher.discount_type,
        discountValue: Number(voucher.discount_value),
        discountAmount,
        finalSubtotal
    };
}

// GET /api/public/store/:storeSlug - Lynk.id-style storefront with all active products
router.get('/store/:storeSlug', async (req: Request, res: Response): Promise<any> => {
    try {
        const storeSlug = String(req.params.storeSlug || '');
        const isUuid = z.string().uuid().safeParse(storeSlug).success;

        let merchant: {
            id: string;
            business_name: string | null;
            verification_status: string | null;
            charge_fee_to_customer?: boolean | null;
            show_social_proof?: boolean | null;
            hide_watermark?: boolean | null;
            store_banner_url?: string | null;
            store_avatar_url?: string | null;
            store_bio?: string | null;
            store_theme?: string | null;
            store_socials?: Record<string, string> | null;
        } | null = null;
        if (isUuid) {
            const { data } = await supabaseAdmin
                .from('merchants')
                .select('id, business_name, verification_status, charge_fee_to_customer, show_social_proof, hide_watermark, store_banner_url, store_avatar_url, store_bio, store_theme, store_socials')
                .eq('id', storeSlug)
                .maybeSingle();
            merchant = data;
        } else {
            const { data: merchants } = await supabaseAdmin
                .from('merchants')
                .select('id, business_name, verification_status, charge_fee_to_customer, show_social_proof, hide_watermark, store_banner_url, store_avatar_url, store_bio, store_theme, store_socials');
            const target = toSlug(storeSlug);
            const matches = (merchants || []).filter(
                (m) => toSlug(m.business_name || '') === target && m.verification_status !== 'BANNED' && m.verification_status !== 'SUSPENDED'
            );
            // Prefer non-sandbox merchant and merchant with configured storefront profile
            matches.sort((a, b) => {
                const score = (m: typeof a) =>
                    (m.id !== '253f3e50-7af3-4c64-a60d-6ea55d2c6160' ? 4 : 0) +
                    (m.store_banner_url || m.store_avatar_url ? 2 : 0);
                return score(b) - score(a);
            });
            merchant = matches[0] || null;
        }

        if (!merchant || merchant.verification_status === 'BANNED' || merchant.verification_status === 'SUSPENDED') {
            return res.status(404).json({ error: 'Toko tidak ditemukan atau tidak aktif.' });
        }

        const { data: links, error } = await supabaseAdmin
            .from('payment_links')
            .select('id, slug, title, description, price, original_price, stock, per_unit_delivery, flash_sale_enabled, flash_sale_price, flash_sale_start, flash_sale_end, max_qty_per_checkout, charge_fee_to_customer, thumbnail_url, digital_content')
            .eq('merchant_id', merchant.id)
            .eq('is_active', true)
            .order('created_at', { ascending: false });

        if (error) {
            return res.status(500).json({ error: 'Gagal memuat katalog toko.' });
        }

        const merchantChargeFee = Boolean(merchant.charge_fee_to_customer);
        const items = (links || []).map((l) => {
            const pricing = resolveProductPricing(l);
            const serviceFee = merchantChargeFee ? 1500 : 0;
            return {
                id: l.id,
                slug: l.slug,
                title: l.title,
                description: l.description || '',
                price: pricing.effectivePrice,
                originalPrice: pricing.originalPrice,
                discountPercent: pricing.discountPercent,
                flashSaleActive: pricing.flashSaleActive,
                flashSaleEnd: pricing.flashSaleEnd,
                maxQtyPerCheckout: pricing.maxQtyPerCheckout,
                stock: l.stock === null || l.stock === undefined ? null : Number(l.stock),
                perUnitDelivery: Boolean(l.per_unit_delivery),
                chargeFeeToCustomer: merchantChargeFee,
                serviceFee,
                totalAmount: pricing.effectivePrice + serviceFee,
                thumbnailUrl: l.thumbnail_url || '',
                hasDigitalContent: Boolean(l.digital_content) || Boolean(l.per_unit_delivery)
            };
        });

        let socialProofs: Array<{ buyerLabel: string; productTitle: string; createdAt: string }> = [];
        if (merchant.show_social_proof) {
            const { data: recentTxs } = await supabaseAdmin
                .from('transactions')
                .select('customer_whatsapp, customer_email, metadata, created_at')
                .eq('merchant_id', merchant.id)
                .in('status', ['PAID', 'COMPLETED'])
                .order('created_at', { ascending: false })
                .limit(15);

            socialProofs = (recentTxs || [])
                .filter((t: any) => t.metadata?.source === 'payment_link' && Array.isArray(t.metadata?.items) && t.metadata.items.length > 0)
                .slice(0, 8)
                .map((t: any) => ({
                    buyerLabel: maskBuyerLabel(t.customer_whatsapp, t.customer_email, t.metadata?.customerName),
                    productTitle: String(t.metadata.items[0].title || 'Produk'),
                    createdAt: t.created_at
                }));
        }

        return res.json({
            store: {
                merchantName: merchant.business_name || 'Merchant KitaPay',
                storeSlug: toSlug(merchant.business_name || '') || merchant.id,
                bannerUrl: merchant.store_banner_url || '',
                avatarUrl: merchant.store_avatar_url || '',
                bio: merchant.store_bio || '',
                theme: merchant.store_theme || 'light',
                showSocialProof: Boolean(merchant.show_social_proof),
                isVerified: merchant.verification_status === 'VERIFIED',
                hideWatermark: merchant.verification_status === 'VERIFIED' && Boolean(merchant.hide_watermark),
                socials: merchant.store_socials || {},
                socialProofs,
                items
            }
        });
    } catch (err) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

const PublicCheckoutSchema = z.object({
    customerEmail: z.string().email('Format email tidak valid').optional().or(z.literal('')),
    customerWhatsapp: z.string().regex(/^(08|628)[0-9]{7,12}$/, 'Format WhatsApp harus diawali 08 atau 628').optional().or(z.literal(''))
});

// GET /api/public/pay/:slug - Public product & store details
router.get('/pay/:slug', async (req: Request, res: Response): Promise<any> => {
    try {
        const { slug } = req.params;
        const { data: link, error } = await supabaseAdmin
            .from('payment_links')
            .select('id, merchant_id, slug, title, description, price, original_price, stock, per_unit_delivery, flash_sale_enabled, flash_sale_price, flash_sale_start, flash_sale_end, max_qty_per_checkout, charge_fee_to_customer, is_active')
            .eq('slug', slug)
            .maybeSingle();

        if (error || !link || !link.is_active) {
            return res.status(404).json({ error: 'Link pembayaran tidak ditemukan atau sudah dinonaktifkan.' });
        }

        const { data: merchant } = await supabaseAdmin
            .from('merchants')
            .select('business_name, verification_status, charge_fee_to_customer')
            .eq('id', link.merchant_id)
            .maybeSingle();

        if (!merchant || merchant.verification_status === 'BANNED' || merchant.verification_status === 'SUSPENDED') {
            return res.status(404).json({ error: 'Merchant tidak aktif.' });
        }

        const pricing = resolveProductPricing(link);
        const merchantChargeFee = Boolean(merchant.charge_fee_to_customer);
        const serviceFee = merchantChargeFee ? 1500 : 0;

        return res.json({
            paymentLink: {
                id: link.id,
                slug: link.slug,
                title: link.title,
                description: link.description || '',
                price: pricing.effectivePrice,
                originalPrice: pricing.originalPrice,
                discountPercent: pricing.discountPercent,
                flashSaleActive: pricing.flashSaleActive,
                flashSaleEnd: pricing.flashSaleEnd,
                maxQtyPerCheckout: pricing.maxQtyPerCheckout,
                stock: link.stock === null || link.stock === undefined ? null : Number(link.stock),
                perUnitDelivery: Boolean(link.per_unit_delivery),
                chargeFeeToCustomer: merchantChargeFee,
                serviceFee,
                totalAmount: pricing.effectivePrice + serviceFee,
                merchantName: merchant.business_name || 'Merchant KitaPay'
            }
        });
    } catch (err) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// POST /api/public/pay/:slug/checkout - Create public QRIS invoice without buyer API key
router.post('/pay/:slug/checkout', async (req: Request, res: Response): Promise<any> => {
    try {
        const { slug } = req.params;
        const parsed = PublicCheckoutSchema.safeParse(req.body || {});
        if (!parsed.success) {
            return res.status(400).json({ error: parsed.error.issues[0].message });
        }

        const { data: link } = await supabaseAdmin
            .from('payment_links')
            .select('id, merchant_id, slug, title, price, original_price, stock, flash_sale_enabled, flash_sale_price, flash_sale_start, flash_sale_end, max_qty_per_checkout, charge_fee_to_customer, is_active')
            .eq('slug', slug)
            .maybeSingle();

        if (!link || !link.is_active) {
            return res.status(404).json({ error: 'Link pembayaran tidak ditemukan atau sudah dinonaktifkan.' });
        }
        if (link.stock !== null && link.stock !== undefined && Number(link.stock) <= 0) {
            return res.status(400).json({ error: 'Maaf, stok produk ini sudah habis.' });
        }

        const pricing = resolveProductPricing(link);

        const { data: merchant } = await supabaseAdmin
            .from('merchants')
            .select('verification_status, charge_fee_to_customer')
            .eq('id', link.merchant_id)
            .maybeSingle();

        if (!merchant || merchant.verification_status === 'BANNED' || merchant.verification_status === 'SUSPENDED') {
            return res.status(403).json({ error: 'Merchant tidak dapat menerima pembayaran saat ini.' });
        }

        // > Validasi Limit Transaksi Live Non-KYC (Single Pay Link)
        const limitCheck = await validateNonKycTransactionLimit(
            link.merchant_id,
            merchant.verification_status,
            pricing.effectivePrice,
            false
        );
        if (!limitCheck.allowed) {
            return res.status(403).json({ error: limitCheck.error });
        }

        const provider = getPaymentProvider();
        const paymentRequest = {
            merchantId: link.merchant_id,
            amount: pricing.effectivePrice,
            customerEmail: parsed.data.customerEmail || 'pembeli@kitapay.id',
            customerWhatsapp: parsed.data.customerWhatsapp || '081200000000',
            paymentMethod: 'QRIS',
            chargeFeeToCustomer: Boolean(merchant.charge_fee_to_customer),
            isSandbox: false,
            metadata: {
                source: 'payment_link',
                items: [{
                    slug: link.slug,
                    title: link.title,
                    price: pricing.effectivePrice,
                    qty: 1
                }]
            }
        } as PaymentRequest & { isSandbox: boolean };

        const paymentRes = await provider.createPayment(paymentRequest);
        if (!paymentRes.success) {
            return res.status(500).json({ error: paymentRes.error || 'Gagal membuat tagihan QRIS.' });
        }

        return res.status(201).json(paymentRes);
    } catch (err) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// GET /api/public/pay/:slug/delivery?txId=... - Reveal digital content only when transaction is PAID
router.get('/pay/:slug/delivery', async (req: Request, res: Response): Promise<any> => {
    try {
        const slug = String(req.params.slug || '');
        const txId = String(req.query.txId || '');
        if (!txId || !z.string().uuid().safeParse(txId).success) {
            return res.status(400).json({ error: 'txId tidak valid' });
        }

        const { data: link } = await supabaseAdmin
            .from('payment_links')
            .select('merchant_id, digital_content')
            .eq('slug', slug)
            .maybeSingle();

        if (!link) {
            return res.status(404).json({ error: 'Produk tidak ditemukan' });
        }

        const { data: tx } = await supabaseAdmin
            .from('transactions')
            .select('status, merchant_id, metadata')
            .eq('id', txId)
            .maybeSingle();

        if (!tx || tx.merchant_id !== link.merchant_id) {
            return res.status(404).json({ error: 'Transaksi tidak ditemukan' });
        }

        // > Pastikan Transaksi Benar-Benar Membeli Produk Slug Ini (Cegah IDOR Tukar txId Produk Murah)
        const metaItems: Array<{ slug?: string }> = Array.isArray(tx.metadata?.items) ? tx.metadata.items : [];
        const metaDeliveries: Array<{ slug?: string; digitalContent?: string }> = Array.isArray(tx.metadata?.deliveries)
            ? tx.metadata.deliveries
            : [];
        const purchasedThisSlug =
            tx.metadata?.source === 'payment_link' &&
            (metaItems.some((item) => item.slug === slug) || metaDeliveries.some((d) => d.slug === slug));

        if (!purchasedThisSlug) {
            return res.status(403).json({ error: 'Transaksi ini tidak mencakup produk tersebut.' });
        }

        const isPaid = tx.status === 'PAID' || tx.status === 'COMPLETED';
        const allocatedDelivery = metaDeliveries.find((d) => d.slug === slug);
        return res.json({
            paid: isPaid,
            digitalContent: isPaid ? (allocatedDelivery?.digitalContent || link.digital_content || null) : null
        });
    } catch (err) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

const BulkCheckoutSchema = z.object({
    items: z.array(z.object({
        slug: z.string().min(1),
        qty: z.number().int().min(1).max(50).default(1)
    })).min(1, 'Keranjang masih kosong'),
    voucherCode: z.string().trim().max(40).optional().or(z.literal('')),
    customerName: z.string().trim().min(2, 'Nama pembeli minimal 2 karakter').max(60),
    customerEmail: z.string().email('Format email tidak valid').optional().or(z.literal('')),
    customerWhatsapp: z.string().regex(/^(08|628)[0-9]{7,12}$/, 'Format WhatsApp harus diawali 08 atau 628').optional().or(z.literal(''))
});

// POST /api/public/store/:storeSlug/validate-voucher
router.post('/store/:storeSlug/validate-voucher', async (req: Request, res: Response): Promise<any> => {
    try {
        const storeSlug = String(req.params.storeSlug || '');
        const code = String(req.body?.code || '').trim();
        const subtotal = Number(req.body?.subtotal || 0);
        if (!code) return res.status(400).json({ error: 'Masukkan kode voucher.' });

        const isUuid = z.string().uuid().safeParse(storeSlug).success;
        let merchantId: string | null = null;
        if (isUuid) {
            merchantId = storeSlug;
        } else {
            const { data: merchants } = await supabaseAdmin
                .from('merchants')
                .select('id, business_name, verification_status');
            const target = toSlug(storeSlug);
            const match = (merchants || []).find(
                (m) => toSlug(m.business_name || '') === target && m.verification_status !== 'BANNED' && m.verification_status !== 'SUSPENDED'
            );
            merchantId = match?.id || null;
        }
        if (!merchantId) return res.status(404).json({ error: 'Toko tidak ditemukan.' });

        const result = await validateVoucherForMerchant(merchantId, code, subtotal);
        if (!result.valid) {
            return res.status(400).json({ error: result.error });
        }
        return res.json({
            valid: true,
            code: result.code,
            discountType: result.discountType,
            discountValue: result.discountValue,
            discountAmount: result.discountAmount,
            finalSubtotal: result.finalSubtotal
        });
    } catch {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// POST /api/public/store/:storeSlug/checkout - Bulk checkout multiple products into 1 QRIS invoice
router.post('/store/:storeSlug/checkout', async (req: Request, res: Response): Promise<any> => {
    try {
        const storeSlug = String(req.params.storeSlug || '');
        const parsed = BulkCheckoutSchema.safeParse(req.body || {});
        if (!parsed.success) {
            return res.status(400).json({ error: parsed.error.issues[0].message });
        }

        const isUuid = z.string().uuid().safeParse(storeSlug).success;
        let merchant: { id: string; verification_status: string | null; business_name: string | null; charge_fee_to_customer?: boolean | null } | null = null;
        if (isUuid) {
            const { data } = await supabaseAdmin
                .from('merchants')
                .select('id, verification_status, business_name, charge_fee_to_customer')
                .eq('id', storeSlug)
                .maybeSingle();
            merchant = data;
        } else {
            const { data: merchants } = await supabaseAdmin
                .from('merchants')
                .select('id, verification_status, business_name, charge_fee_to_customer, store_banner_url, store_avatar_url');
            const target = toSlug(storeSlug);
            const matches = (merchants || []).filter(
                (m) => toSlug(m.business_name || '') === target && m.verification_status !== 'BANNED' && m.verification_status !== 'SUSPENDED'
            );
            matches.sort((a, b) => {
                const score = (m: typeof a) =>
                    (m.id !== '253f3e50-7af3-4c64-a60d-6ea55d2c6160' ? 4 : 0) +
                    (m.store_banner_url || m.store_avatar_url ? 2 : 0);
                return score(b) - score(a);
            });
            merchant = matches[0] || null;
        }

        if (!merchant || merchant.verification_status === 'BANNED' || merchant.verification_status === 'SUSPENDED') {
            return res.status(403).json({ error: 'Merchant tidak dapat menerima pembayaran saat ini.' });
        }

        const slugs = parsed.data.items.map((i) => i.slug);
        const { data: links } = await supabaseAdmin
            .from('payment_links')
            .select('id, slug, title, price, original_price, stock, flash_sale_enabled, flash_sale_price, flash_sale_start, flash_sale_end, max_qty_per_checkout, charge_fee_to_customer, is_active')
            .eq('merchant_id', merchant.id)
            .in('slug', slugs)
            .eq('is_active', true);

        if (!links || links.length === 0) {
            return res.status(404).json({ error: 'Produk di keranjang tidak ditemukan atau nonaktif.' });
        }

        const linkMap = new Map(links.map((l) => [l.slug, l]));
        let totalProductAmount = 0;
        const metadataItems: Array<{ slug: string; title: string; price: number; qty: number }> = [];

        for (const reqItem of parsed.data.items) {
            const dbItem = linkMap.get(reqItem.slug);
            if (!dbItem) {
                return res.status(400).json({ error: `Produk "${reqItem.slug}" tidak tersedia.` });
            }
            if (dbItem.stock !== null && dbItem.stock !== undefined && Number(dbItem.stock) < reqItem.qty) {
                return res.status(400).json({
                    error: Number(dbItem.stock) <= 0
                        ? `Stok produk "${dbItem.title}" sudah habis.`
                        : `Stok "${dbItem.title}" tersisa ${dbItem.stock}.`
                });
            }
            if (dbItem.max_qty_per_checkout && reqItem.qty > Number(dbItem.max_qty_per_checkout)) {
                return res.status(400).json({
                    error: `Maksimal pembelian "${dbItem.title}" adalah ${dbItem.max_qty_per_checkout} pcs per checkout.`
                });
            }
            const pricing = resolveProductPricing(dbItem);
            totalProductAmount += pricing.effectivePrice * reqItem.qty;
            metadataItems.push({
                slug: dbItem.slug,
                title: dbItem.title,
                price: pricing.effectivePrice,
                qty: reqItem.qty
            });
        }

        let finalAmount = totalProductAmount;
        let appliedVoucherCode: string | null = null;
        let voucherDiscount = 0;

        if (parsed.data.voucherCode) {
            const vRes = await validateVoucherForMerchant(merchant.id, parsed.data.voucherCode, totalProductAmount);
            if (!vRes.valid) {
                return res.status(400).json({ error: vRes.error });
            }
            appliedVoucherCode = vRes.code || null;
            voucherDiscount = vRes.discountAmount || 0;
            finalAmount = vRes.finalSubtotal || totalProductAmount;
        }

        if (finalAmount < 1000) {
            return res.status(400).json({ error: 'Total pembayaran minimal Rp 1.000' });
        }

        // > Validasi Limit Transaksi Live Non-KYC (Store Bulk Checkout)
        const limitCheck = await validateNonKycTransactionLimit(
            merchant.id,
            merchant.verification_status,
            finalAmount,
            false
        );
        if (!limitCheck.allowed) {
            return res.status(403).json({ error: limitCheck.error });
        }

        const provider = getPaymentProvider();
        const paymentRequest = {
            merchantId: merchant.id,
            amount: finalAmount,
            customerEmail: parsed.data.customerEmail || 'pembeli@kitapay.id',
            customerWhatsapp: parsed.data.customerWhatsapp || '081200000000',
            paymentMethod: 'QRIS',
            chargeFeeToCustomer: Boolean(merchant.charge_fee_to_customer),
            isSandbox: false,
            metadata: {
                source: 'payment_link',
                storeSlug,
                customerName: parsed.data.customerName || null,
                voucherCode: appliedVoucherCode,
                voucherDiscount,
                items: metadataItems
            }
        } as PaymentRequest & { isSandbox: boolean };

        const paymentRes = await provider.createPayment(paymentRequest);
        if (!paymentRes.success) {
            return res.status(500).json({ error: paymentRes.error || 'Gagal membuat tagihan QRIS.' });
        }

        return res.status(201).json(paymentRes);
    } catch (err) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// GET /api/public/store/:storeSlug/delivery?txId=...&slugs=a,b - Reveal digital contents for paid bulk order
router.get('/store/:storeSlug/delivery', async (req: Request, res: Response): Promise<any> => {
    try {
        const txId = String(req.query.txId || '');
        const slugsParam = String(req.query.slugs || '');
        if (!txId || !z.string().uuid().safeParse(txId).success) {
            return res.status(400).json({ error: 'txId tidak valid' });
        }

        const { data: tx } = await supabaseAdmin
            .from('transactions')
            .select('*')
            .eq('id', txId)
            .maybeSingle();

        if (!tx) {
            return res.status(404).json({ error: 'Transaksi tidak ditemukan' });
        }

        const isPaid = tx.status === 'PAID' || tx.status === 'COMPLETED';
        if (!isPaid) {
            return res.json({ paid: false, deliveries: [] });
        }

        // Prefer pre-allocated per-unit deliveries saved on transaction metadata when fulfilled
        if (Array.isArray(tx.metadata?.deliveries) && tx.metadata.deliveries.length > 0) {
            return res.json({ paid: true, deliveries: tx.metadata.deliveries });
        }

        // > Hanya Izinkan Pengambilan Konten Digital dari Item Otoritatif di Metadata Transaksi Payment Link
        if (tx.metadata?.source !== 'payment_link') {
            return res.json({ paid: true, deliveries: [] });
        }

        const metaItems: Array<{ slug?: string; qty?: number }> = Array.isArray(tx.metadata?.items)
            ? tx.metadata.items
            : [];
        const qtyMap = new Map<string, number>();
        for (const mi of metaItems) {
            if (mi.slug) qtyMap.set(mi.slug, Number(mi.qty || 1));
        }

        const slugs = Array.from(qtyMap.keys());

        if (slugs.length === 0) {
            return res.json({ paid: true, deliveries: [] });
        }

        const { data: links } = await supabaseAdmin
            .from('payment_links')
            .select('slug, title, digital_content')
            .eq('merchant_id', tx.merchant_id)
            .in('slug', slugs);

        const deliveries = (links || [])
            .filter((l) => Boolean(l.digital_content))
            .map((l) => ({
                slug: l.slug,
                title: l.title,
                qty: qtyMap.get(l.slug) || 1,
                digitalContent: l.digital_content
            }));

        return res.json({ paid: true, deliveries });
    } catch (err) {
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

export default router;

