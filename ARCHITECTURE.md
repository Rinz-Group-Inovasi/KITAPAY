# ARCHITECTURE.md — Arsitektur Sistem KitaPay

Dokumen ini menjelaskan struktur direktori, alur data, endpoint API, dan skema database **KitaPay**.

---

## 1. Topologi Layanan

> Lihat diagram visual lengkap (Flowchart, Sequence Diagram, dan ERD) di [docs/DIAGRAMS.md](./docs/DIAGRAMS.md).

```text
+---------------------------+        HTTP / REST         +---------------------------+
|   Next.js 16 Frontend     | -------------------------> |   Express.js Backend      |
|   (Port 3000)             |   /api/*                   |   (Port 4000)             |
+---------------------------+                            +-------------+-------------+
                                                                       |
                                        +------------------------------+------------------------------+
                                        |                              |                              |
                                        v                              v                              v
                          +---------------------------+  +---------------------------+  +---------------------------+
                          |   Supabase (PostgreSQL    |  |   Payment Provider        |  |   KITAPAY MERCHANT BOT    |
                          |   & Auth)                 |  |   (Pakasir QRIS/Payout)   |  |   (WhatsApp / Port 3005)  |
                          +---------------------------+  +---------------------------+  +---------------------------+
```

---

## 2. Struktur Direktori Utama

- `frontend/` — Next.js 16 (App Router, Turbopack, React 19, Tailwind CSS v4, SWR, GSAP, Lenis, Headless UI).
  - `src/app/dashboard/*` — Panel merchant (`transactions`, `invoice`, `payment-links` / KitaLink, `kitaorder`, `tier`, `webhooks`, `withdraw`, `bank-accounts`, `kyc`, `profile`, `api-keys`, `support`).
  - `src/app/[slug]/` — Katalog toko KitaLink (`page.tsx`), detail produk (`p/[productSlug]/page.tsx`), dan checkout multi-item (`cart/page.tsx`).
  - `src/app/pay/[slug]/` — Halaman bayar langsung 1 produk.
  - `src/lib/storeCart.ts` — Manajemen keranjang `localStorage` per toko dengan pembatasan stok & `maxQtyPerCheckout`.
- `backend/` — Express + TypeScript (`tsc` build ke `dist/`).
  - `src/index.ts` — Entrypoint server, Helmet, CORS, rawBody capture untuk webhook, healthcheck, scheduler settlement 5 menit, dan routing.
  - `src/routes/paymentLinks.ts` — CRUD KitaLink, pengaturan toko (`PUT /store-settings`), dan CRUD Voucher (`POST/PATCH/DELETE /vouchers`).
  - `src/routes/publicPay.ts` — Endpoint publik toko, harga efektif Flash Sale, validasi voucher (`POST /store/:storeSlug/validate-voucher`), checkout tunggal & bulk, serta delivery check.
  - `src/routes/payments.ts`, `payouts.ts`, `webhooks.ts`, `merchant.ts`, `requests.ts`, `admin.ts`, `tier.ts`, `support.ts`, `upload.ts`.
  - `src/services/whatsappNotifier.ts` — `fulfillPaymentLinkOrder` (pengurangan stok & pop `digital_stock_items` secara idempoten) dan `sendPaymentLinkWhatsAppReceipt`.
  - `src/utils/kycLimits.ts` — Konstanta limit bertingkat Non-KYC, helper penggunaan bulanan, dan validasi bank/e-wallet tujuan penarikan.
  - `src/utils/settlement.ts` — Logika settlement Live H+1 (`> 12.00 WIB` setiap hari termasuk weekend) dan pemindahan saldo atomik.
  - `src/utils/aes256.ts` — Enkripsi AES-256-GCM.
- `KITAPAY MERCHANT BOT/` — Layanan Node.js sesi WhatsApp merchant (port `3005`).
- `supabase/schema.sql` — Definisi tabel dan migrasi SQL.

---

## 3. Model Data Inti (`supabase/schema.sql`)

| Tabel | Fungsi Utama | Kolom Penting Terbaru |
| :--- | :--- | :--- |
| `merchants` | Profil usaha, saldo, status KYC, pengaturan toko | `charge_fee_to_customer`, `store_banner_url`, `store_avatar_url`, `store_bio`, `store_theme`, `store_socials` (termasuk `customLinks`), `show_social_proof`, `hide_watermark` |
| `payment_links` | Produk KitaLink & link pembayaran | `slug`, `price`, `original_price`, `stock`, `per_unit_delivery`, `digital_stock_items`, `flash_sale_enabled`, `flash_sale_price`, `flash_sale_start`, `flash_sale_end`, `max_qty_per_checkout` |
| `kitalink_vouchers` | Kode promo diskon KitaLink | `code`, `discount_type` (`PERCENT`\|`FIXED`), `discount_value`, `max_uses`, `used_count`, `expires_at`, `is_active` |
| `transactions` | Transaksi pembayaran QRIS | `external_id`, `amount`, `net_amount`, `status`, `metadata` (`source`, `items`, `deliveries`, `customerName`, `voucherCode`, `voucherDiscount`) |
| `payouts` | Penarikan dana merchant | `payout_type`, `status`, `bank_code`, `account_number` |
| `merchant_requests` | Pengajuan KYC, edit profil, tambah rekening | `request_type`, `payload`, `status` (`PENDING`, `APPROVED`, `REJECTED`) |
| `webhook_logs` | Log pengiriman webhook ke server merchant | `event_type`, `payload`, `response_status` |

---

## 4. Alur Checkout & Fulfillment KitaLink

1. **Harga & Validasi:** `publicPay.ts` menghitung harga efektif Flash Sale (`resolveProductPricing`), memvalidasi `stock` dan `max_qty_per_checkout`, memvalidasi voucher (`validateVoucherForMerchant`), dan mengambil `merchants.charge_fee_to_customer`.
2. **Pembuatan QRIS:** Backend membuat transaksi `PENDING` melalui provider pembayaran dan mengembalikan `qrisString`, `transactionId`, dan `expiresAt`.
3. **Pelunasan (`PAID`):** Webhook mengubah status transaksi menjadi `PAID`, memanggil `fulfillPaymentLinkOrder` (mengurangi stok, mengambil item unik dari `digital_stock_items` jika `per_unit_delivery` aktif, menambah `used_count` voucher, dan menyimpan hasil ke `transactions.metadata.deliveries`), lalu mengirim invoice + konten digital via WhatsApp bot.
4. **Halaman Sukses Web:** Polling `GET /api/public/store/:storeSlug/delivery` atau `/api/public/pay/:slug/delivery` menampilkan konten digital yang sama dari `metadata.deliveries`.

