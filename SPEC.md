# SPEC.md — Spesifikasi Fungsional KitaPay & KitaLink

Dokumen ini menjelaskan spesifikasi fitur yang sudah berjalan pada platform **KitaPay** (Payment Gateway & QRIS Instan), **KitaLink** (Micro-Storefront & Payment Link), dan **KitaOrder** (Otomasi WhatsApp Merchant).

---

## 1. KitaPay Core (Merchant Dashboard & API)

- **Mode Live & Sandbox (Progressive KYC):** Pemisahan saldo (`available_balance`, `pending_balance` vs `sandbox_balance`, `sandbox_pending_balance`) dan transaksi uji coba. Merchant Non-KYC dapat langsung memakai **Mode Live Terbatas** (maks. Rp 500.000/transaksi, omzet Rp 5.000.000/bulan, penarikan Rp 500.000/bulan; produk, voucher, dan tautan eksternal KitaLink tidak dibatasi).
- **Settlement Otomatis H+1:** Pemindahan dana `pending_balance` ke `available_balance` berjalan otomatis setiap hari (termasuk weekend dan di luar jam operasional) **setelah pukul 12.00 WIB (`> 12:00:00 WIB`)** keesokan harinya untuk seluruh merchant.
- **Pembayaran QRIS Instan:** Pembuatan tagihan QRIS dinamis melalui payment provider (`Pakasir`) dengan masa berlaku QR, perhitungan fee (`base_fee`, `kitapay_fee`, `net_amount`), dan opsi global **Bebankan Biaya Layanan ke Pelanggan** (`merchants.charge_fee_to_customer`).
- **Transaksi & Invoice:** Riwayat transaksi dengan filter sumber (termasuk label **KitaLink**), halaman invoice, serta dukungan *payment snap/checkout*.
- **Penarikan Dana (Payouts) & Rekening Bank:** Penarikan saldo menggunakan **Penarikan Instan Gratis (`Rp 0` biaya admin)** dengan minimal penarikan **Rp 10.000** (Senin–Jumat, 09.00–20.00 WIB) khusus ke tujuan **Bank Jago, DANA, GoPay, dan SeaBank** untuk seluruh merchant.
- **Verifikasi KYC & Profil:** Pengajuan dokumen KYC dan perubahan profil (`PROFILE_EDIT`) melalui `merchant_requests` dengan review admin.
- **API Keys & Webhooks:** Enkripsi standar AES-256-GCM (`/api/security/aes-status`), manajemen webhook URL, dan log pengiriman webhook (`webhook_logs`).

---

## 2. KitaLink (Katalog Toko & Checkout Tanpa Kode)

### Manajemen Produk (`payment_links`)
- **CRUD Produk:** Tambah (tampilan penuh 1 halaman), edit (modal portal), aktif/nonaktif, salin link, dan hapus produk.
- **Harga & Diskon:** Harga jual (`price >= 1000`) dan harga coret opsional (`original_price`) yang otomatis menghitung persentase diskon (`-X%`).
- **Sistem Stok:** `stock = null` berarti unlimited; `stock >= 0` membatasi pembelian dan menonaktifkan tombol beli saat `stock === 0` (`Stok Habis`).
- **Auto-Delivery Digital:**
  - **Mode Umum (`per_unit_delivery = false`):** Konten digital (`digital_content`) yang sama dikirim ke semua pembeli setelah `PAID`.
  - **Mode Unik Per Stok (`per_unit_delivery = true`):** Merchant mengisi 1 baris per unit (`digital_stock_items`). Jumlah stok otomatis disinkronkan dengan jumlah baris. Saat lunas, sistem mengambil (`pop`) item sesuai `qty` secara idempoten dan menyimpannya ke `transactions.metadata.deliveries`.
- **Flash Sale:** Toggle per produk dengan `flash_sale_price`, `flash_sale_start`, `flash_sale_end`, dan batas maksimal pembelian per checkout (`max_qty_per_checkout`). Harga otomatis kembali normal dan bagian Flash Sale menghilang tepat saat timer habis.

### Katalog Toko Publik (`/[slug]`), Detail Produk (`/[slug]/p/[productSlug]`), & Keranjang (`/[slug]/cart`)
- **Multi-Item Cart & Buy Now:** Mendukung pembelian banyak item berbeda dalam 1 tagihan QRIS, dengan pembatasan jumlah keranjang sesuai `Math.min(stock, maxQtyPerCheckout)`.
- **Voucher Promo (`kitalink_vouchers`):** Merchant dapat membuat kode voucher (`PERCENT` atau `FIXED`), kuota pakai (`max_uses`), dan tanggal kadaluarsa (`expires_at`). Pembeli memvalidasi voucher di halaman checkout; `used_count` bertambah otomatis saat transaksi `PAID`.
- **Buyer Info & Social Proof:** Input **Nama Pembeli** wajib diisi saat checkout (`min 2 karakter`), Email opsional, dan WhatsApp opsional. Jika `show_social_proof` aktif di pengaturan toko, transaksi `PAID` terbaru tampil sebagai notifikasi berkala di bagian atas halaman katalog dengan nama/kontak tersamarkan.
- **Tampilan Toko & Tautan Eksternal:** Pengaturan banner, avatar, bio, tema (`light`/`dark`/`gradient`), tautan sosial media (WA, TikTok, IG, Telegram), dan **Tautan Eksternal** (maks. 10 link tampil sebagai pill chips).
- **Kontrol Watermark:** Opsi menyembunyikan watermark `Powered by KitaLink` (`hide_watermark`) dikunci dan **hanya tersedia bagi merchant yang sudah terverifikasi KYC** (`VERIFIED`).

---

## 3. KitaOrder (Integrasi Bot WhatsApp Merchant)

- **Service Bot Terpisah (`KITAPAY MERCHANT BOT`):** Sesi WhatsApp per merchant berjalan pada port `3005`.
- **Fulfillment Otomatis (`whatsappNotifier.ts`):** Ketika webhook menandai transaksi `payment_link` sebagai `PAID`, `fulfillPaymentLinkOrder` mengurangi stok/mengambil item unik per unit, lalu `sendPaymentLinkWhatsAppReceipt` mengirimkan invoice pembelian beserta produk digitalnya langsung ke nomor WhatsApp pembeli.

