# ADR-002: Pengurangan Saldo Atomik & Fulfillment Digital Idempoten

- **Status:** Accepted
- **Tanggal:** 2026-12-01

## Konteks
1. Pada `POST /api/payouts/request`, pembacaan saldo dan pengurangan saldo yang terpisah rentan terhadap *race condition* (TOCTOU) jika ada dua request penarikan bersamaan.
2. Pada pelunasan produk digital KitaLink (`PAID`), webhook dapat dipanggil ulang oleh provider atau bersamaan dengan polling halaman sukses.

## Keputusan
1. **Optimistic Concurrency Lock pada Payout ([payouts.ts](../../backend/src/routes/payouts.ts)):**
   Pengurangan saldo dilakukan dengan filter `.eq('id', merchantId).eq(balanceCol, currentBalance).gte(balanceCol, totalDeduction).select('id')`. Jika 0 baris ter-update, request ditolak dengan `409 Conflict`.
2. **Idempotent Fulfillment ([whatsappNotifier.ts](../../backend/src/services/whatsappNotifier.ts)):**
   `fulfillPaymentLinkOrder` mengecek `tx.metadata?.digital_fulfilled` sebelum mengurangi `stock`, mengambil item unik dari `digital_stock_items`, dan menambah `used_count` voucher, lalu menyimpan hasil pengiriman ke `transactions.metadata.deliveries`.

## Konsekuensi
- Mencegah *double-spend* saldo saat penarikan paralel tanpa memerlukan migrasi fungsi RPC tambahan.
- Data digital yang diterima pembeli di WhatsApp dan halaman sukses web selalu identik.

