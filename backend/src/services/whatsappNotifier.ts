import { supabaseAdmin } from '../supabase';
import { getInternalSecret } from '../middleware/auth';

export const OFFICIAL_KITAPAY_BOT_PHONE = process.env.OFFICIAL_BOT_PHONE || '6281219363321';

// > Normalisasi Nomor WhatsApp ke Format Internasional 628...
export function normalizeWhatsappNumber(raw?: string | null): string {
    let digits = String(raw || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('0')) digits = '62' + digits.slice(1);
    else if (digits.startsWith('8')) digits = '62' + digits;
    return digits;
}

/**
 * Helper to send WhatsApp notifications via internal KitaOrder Baileys bot.
 * Never throws so caller flows remain non-blocking.
 */
export async function sendWhatsAppNotification(
    toPhone: string | undefined,
    message: string,
    merchantId?: string,
    senderPhone?: string
): Promise<void> {
    if (!toPhone || !message) return;

    const botApiBase = (process.env.BOT_API_URL || 'http://localhost:3005/api/bot').replace(/\/$/, '');
    const internalSecret = getInternalSecret();
    if (!internalSecret) {
        console.warn('[WhatsAppNotifier] KITAPAY_INTERNAL_SECRET belum diset; melewati pengiriman WA.');
        return;
    }

    try {
        const res = await fetch(`${botApiBase}/session/notify`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-internal-secret': internalSecret
            },
            body: JSON.stringify({ phone: toPhone, message, merchantId, senderPhone }),
            signal: AbortSignal.timeout(5000)
        });

        if (!res.ok) {
            const errText = await res.text().catch(() => '');
            console.warn(`[WhatsAppNotifier] Bot responded ${res.status}: ${errText}`);
        }
    } catch (err: any) {
        console.warn('[WhatsAppNotifier] Failed to send WA notification (non-blocking):', err?.message || err);
    }
}

// > Kirim Notifikasi WhatsApp Melalui Bot Official KitaPay (6281219363321)
export async function sendOfficialWhatsAppNotification(
    toPhone: string | undefined,
    message: string
): Promise<void> {
    return sendWhatsAppNotification(toPhone, message, undefined, OFFICIAL_KITAPAY_BOT_PHONE);
}

export interface FulfilledDelivery {
    slug: string;
    title: string;
    qty: number;
    digitalContent: string;
}

/**
 * Idempotently decrements stock and pops unique per-unit digital items when a
 * Payment Link transaction becomes PAID, persisting allocated deliveries into tx.metadata.
 */
export async function fulfillPaymentLinkOrder(tx: any): Promise<FulfilledDelivery[]> {
    if (!tx || tx.metadata?.source !== 'payment_link') return [];
    if (Array.isArray(tx.metadata?.deliveries)) {
        return tx.metadata.deliveries;
    }

    const metaItems: Array<{ slug?: string; title?: string; price?: number; qty?: number }> = Array.isArray(tx.metadata?.items)
        ? tx.metadata.items
        : [];
    const slugs = metaItems.map((i) => i.slug).filter((s): s is string => Boolean(s));
    if (slugs.length === 0) return [];

    const { data: links } = await supabaseAdmin
        .from('payment_links')
        .select('id, slug, title, stock, per_unit_delivery, digital_content, digital_stock_items')
        .eq('merchant_id', tx.merchant_id)
        .in('slug', slugs);

    const linkMap = new Map((links || []).map((l: any) => [l.slug, l]));
    const deliveries: FulfilledDelivery[] = [];

    for (const item of metaItems) {
        if (!item.slug) continue;
        const dbLink = linkMap.get(item.slug);
        if (!dbLink) continue;

        const qty = Math.max(1, Number(item.qty || 1));
        const title = item.title || dbLink.title;

        if (dbLink.per_unit_delivery) {
            const stockArr: string[] = Array.isArray(dbLink.digital_stock_items) ? dbLink.digital_stock_items : [];
            const allocated = stockArr.slice(0, qty);
            const remaining = stockArr.slice(qty);

            await supabaseAdmin
                .from('payment_links')
                .update({
                    digital_stock_items: remaining,
                    stock: remaining.length
                })
                .eq('id', dbLink.id);

            if (allocated.length > 0) {
                deliveries.push({
                    slug: dbLink.slug,
                    title,
                    qty,
                    digitalContent: allocated.join('\n')
                });
            }
        } else {
            if (dbLink.stock !== null && dbLink.stock !== undefined) {
                const nextStock = Math.max(0, Number(dbLink.stock) - qty);
                await supabaseAdmin
                    .from('payment_links')
                    .update({ stock: nextStock })
                    .eq('id', dbLink.id);
            }
            if (dbLink.digital_content) {
                deliveries.push({
                    slug: dbLink.slug,
                    title,
                    qty,
                    digitalContent: dbLink.digital_content
                });
            }
        }
    }

    // Persist allocated deliveries on transaction metadata so web & WA show identical content
    try {
        await supabaseAdmin
            .from('transactions')
            .update({
                metadata: {
                    ...(tx.metadata || {}),
                    deliveries
                }
            })
            .eq('id', tx.id);
    } catch {}

    // Increment voucher used_count if a voucher was applied
    if (tx.metadata?.voucherCode && tx.merchant_id) {
        try {
            const { data: v } = await supabaseAdmin
                .from('kitalink_vouchers')
                .select('id, used_count')
                .eq('merchant_id', tx.merchant_id)
                .eq('code', String(tx.metadata.voucherCode).toUpperCase())
                .maybeSingle();
            if (v) {
                await supabaseAdmin
                    .from('kitalink_vouchers')
                    .update({ used_count: Number(v.used_count || 0) + 1 })
                    .eq('id', v.id);
            }
        } catch {}
    }

    return deliveries;
}

/**
 * Fulfills stock/per-unit digital delivery and sends a purchase invoice + digital
 * items via the merchant's KitaOrder WhatsApp session when PAID.
 */
export async function sendPaymentLinkWhatsAppReceipt(tx: any): Promise<void> {
    try {
        if (!tx || tx.metadata?.source !== 'payment_link') return;

        // Always fulfill stock & per-unit digital items first (even if buyer didn't enter WA)
        const deliveries = await fulfillPaymentLinkOrder(tx);

        if (tx.is_sandbox) return;
        const buyerWa = String(tx.customer_whatsapp || '').trim();
        if (!buyerWa || buyerWa === '081200000000') return;

        const { data: merchant } = await supabaseAdmin
            .from('merchants')
            .select('business_name')
            .eq('id', tx.merchant_id)
            .maybeSingle();

        const businessName = merchant?.business_name || 'Toko KitaPay';
        const metaItems: Array<{ slug?: string; title?: string; price?: number; qty?: number }> = Array.isArray(tx.metadata?.items)
            ? tx.metadata.items
            : [];

        const itemLines = metaItems.map((i) => {
            const qty = Number(i.qty || 1);
            const title = i.title || 'Produk';
            const sub = Number(i.price || 0) * qty;
            return sub > 0
                ? `• ${qty}x ${title} (Rp ${sub.toLocaleString('id-ID')})`
                : `• ${qty}x ${title}`;
        });

        const deliveryBlocks = deliveries.map(
            (d) => `▸ *${d.qty > 1 ? `${d.qty}x ` : ''}${d.title}*\n${d.digitalContent}`
        );

        const paidTime = new Date().toLocaleString('id-ID', {
            timeZone: 'Asia/Jakarta',
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });

        let msg =
            `🧾 *INVOICE PEMBELIAN — ${businessName}*\n` +
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `• *No. Invoice:* ${tx.external_id || tx.id}\n` +
            `• *Status:* ✅ LUNAS\n` +
            `• *Waktu:* ${paidTime} WIB\n` +
            `• *Total Bayar:* Rp ${Number(tx.amount || 0).toLocaleString('id-ID')}\n`;

        if (itemLines.length > 0) {
            msg += `\n*Rincian Produk:*\n${itemLines.join('\n')}\n`;
        }

        if (deliveryBlocks.length > 0) {
            msg += `\n🎁 *PRODUK DIGITAL ANDA:*\n${deliveryBlocks.join('\n\n')}\n`;
        }

        msg += `\n_Terima kasih telah berbelanja di ${businessName} melalui KitaPay._`;

        await sendWhatsAppNotification(buyerWa, msg, tx.merchant_id);
    } catch (err: any) {
        console.warn('[WhatsAppReceipt] Error sending receipt:', err?.message || err);
    }
}
