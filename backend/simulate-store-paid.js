global.WebSocket = require('ws');
require('dotenv').config();
const { supabaseAdmin } = require('./dist/supabase');
const { sendPaymentLinkWhatsAppReceipt } = require('./dist/services/whatsappNotifier');

async function main() {
    const targetId = process.argv[2];
    let query = supabaseAdmin.from('transactions').select('*');
    if (targetId) {
        query = query.or(`id.eq.${targetId},external_id.eq.${targetId}`);
    } else {
        query = query.eq('status', 'PENDING').order('created_at', { ascending: false }).limit(1);
    }

    const { data: rows, error } = await query;
    if (error || !rows || rows.length === 0) {
        console.error('Tidak ada transaksi PENDING ditemukan.');
        process.exit(1);
    }

    const tx = rows[0];
    await supabaseAdmin
        .from('transactions')
        .update({ status: 'PAID', updated_at: new Date().toISOString() })
        .eq('id', tx.id);

    console.log(`✅ Transaksi ${tx.external_id} (${tx.id}) diubah ke PAID.`);
    await sendPaymentLinkWhatsAppReceipt(tx);
    console.log(`📲 Notifikasi Invoice & Produk Digital dikirim ke WA: ${tx.customer_whatsapp}`);
    process.exit(0);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});

