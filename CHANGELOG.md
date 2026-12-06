# CHANGELOG.md — Riwayat Perubahan KitaPay & KitaLink

## [2026-12-04] Mode Live Non-KYC, Penarikan Instan Gratis, & Settlement H+1 (> 12.00 WIB)
### Fitur & Kebijakan Baru
- **Mode Live Terbatas untuk Merchant Non-KYC (Progressive KYC):**
  - Membuka akses **Mode Live** bagi merchant non-KYC di `frontend/src/app/dashboard/layout.tsx` dengan aturan batas bertingkat terpusat di `backend/src/utils/kycLimits.ts`:
    - Transaksi Live maksimal **Rp 500.000/transaksi** dan omzet maksimal **Rp 5.000.000/bulan** (`payments.ts`, `publicPay.ts`).
    - Penarikan Live maksimal **Rp 500.000/bulan** (`payouts.ts`).
    - KitaLink tetap tanpa batasan produk, voucher, maupun tautan eksternal untuk Non-KYC; hanya fitur sembunyikan watermark (`hide_watermark`) yang tetap khusus `VERIFIED`.
  - Menambahkan kartu **Mode Live Terbatas (Non-KYC)** beserta progress bar omzet bulanan dan ringkasan limit di `frontend/src/app/dashboard/page.tsx`.
- **Penarikan Instan Gratis & Channel Tujuan Terkurasi:**
  - Menghapus fitur **Penarikan Terjadwal (`SCHEDULED_FREE`)** dari dashboard & halaman penarikan (`dashboard/page.tsx`, `withdraw/page.tsx`) serta menonaktifkannya di `POST /api/payouts/request`.
  - Menjadikan **Penarikan Instan Gratis (`fee = 0`)** untuk seluruh merchant (`payouts.ts`, `KitaPayProvider.ts`) dengan minimal penarikan seragam **Rp 10.000**.
  - Membatasi tujuan penarikan khusus ke **Bank Jago, DANA, GoPay, dan SeaBank** untuk seluruh merchant (`isAllowedPayoutBank` di `kycLimits.ts`, dropdown `withdraw/page.tsx`, serta menghapus opsi **BRI/BCA** di `bank-accounts/page.tsx` dan `requests.ts`).
  - Menghapus menu dan halaman **Level Merchant** (`/dashboard/tier` redirect ke `/dashboard/withdraw`) karena seluruh penarikan instan sudah gratis.
- **Pembatasan API Key Khusus KYC Verified:**
  - Membatasi penggunaan (`requireMerchantOrApiKey` di `auth.ts`) dan pembuatan/reset API Key (`merchant.ts`, `api-keys/page.tsx`) khusus bagi merchant berstatus `VERIFIED`.
- **Perbaikan KitaOrder & Optimalisasi Mobile-First (Anti-Slop):**
  - Mengisolasi draf poster & caption KitaOrder per `merchantId` (`kitapay_promo_draft_${merchantId}`) dan menghapus *hardcoded fallback* poster lintas akun di `kitaorder/page.tsx`, serta membersihkan banner *dark-gradient* / *glassmorphic* dan perbaikan wrap filter role sesuai `DESIGN.md`.
  - Menerapkan shell mobile-first pada dashboard (`layout.tsx` `p-4 sm:p-6 lg:p-8` + `overflow-x-hidden`, **Bottom Navigation Bar** 5 tombol di `Topbar.tsx` dengan area sentuh `>= 44px` dan logo ringkas mobile, offset `FloatingSupportButton.tsx`), perbaikan tabel responsif di `dashboard/page.tsx`, dan mengganti seluruh modal lebar tetap `w-100` (`400px`) menjadi `w-full max-w-md` di `dashboard`, `withdraw`, `invoice`, dan `webhooks`.
  - Menambahkan animasi interaksi native berbasis **GSAP** (`MotionPrimitives.tsx`: transisi halaman `PageTransition`, `CountUpNumber` untuk saldo, `useStaggerReveal` untuk kartu/daftar, `GsapModal` untuk buka/tutup modal, efek tekan pada `EnvToggle` & bottom bar, serta slide sheet menu mobile di `Topbar.tsx`, dengan dukungan otomatis `prefers-reduced-motion`).
  - Menyederhanakan navigasi desktop & mobile dengan dropdown kelompok (`Akun & Verifikasi`, `Developer`) di `Sidebar.tsx` / `Topbar.tsx`, menyesuaikan ukuran toast mobile (`ToastProvider.tsx`), menyesuaikan header `/docs` saat pengguna sudah login, dan mengaktifkan fitur **Notifikasi Merchant** pada ikon lonceng (`GET /api/merchant/notifications/:merchantId` + `NotificationBell.tsx` layar penuh di mobile).
  - Memperbaiki backend tiket Support (`support.ts` memakai `merchant_requests` + auto-create profil `merchants` untuk akun baru, proteksi `requireMerchantAuth`/`requireAdmin`, sistem klaim/kunci 1 admin `claim`/`release` dengan *optimistic lock*, penyimpanan nomor WhatsApp per admin `ADMIN_WA_PROFILE`, pengiriman notifikasi WA otomatis via Bot Official KitaPay `6281219363321` lengkap dengan URL langsung `/admin/support?ticket=<id>`, serta dukungan **lampiran gambar & dokumen** maks. 10MB / 5 file per pesan melalui `/api/upload` dengan `resource_type: 'auto'`) dan merombak `/dashboard/support` serta `/admin/support` dengan kontrol **Ambil Tiket / Lepas / Tutup Tiket**, modal **No. WhatsApp Notifikasi Admin**, *deep-link* `?ticket=<id>`, komponen `SupportAttachments.tsx`, *auto-scroll*, transisi GSAP, dan copywriting santai bergaya Gojek.
- **Settlement H+1 Setiap Hari Setelah Pukul 12.00 WIB:**
  - Menambahkan modul `backend/src/utils/settlement.ts` (`getLiveSettlementCutoff`, `settleMerchantTransactions`, `runGlobalLiveSettlement`) dengan kunci atomik anti-*double-settlement*.
  - Dana `pending_balance` berpindah ke `available_balance` pada hari berikutnya **setelah pukul 12.00 WIB (`> 12:00:00 WIB`)**, **tetap berjalan pada hari weekend (Sabtu/Minggu) dan di luar jam operasional**, baik melalui scheduler berkala setiap 5 menit di `backend/src/index.ts` maupun saat dashboard dimuat (`merchant.ts`).

---

## [2026-12-01] Security Hardening & Dokumentasi Proyek
### Keamanan
- Menambahkan middleware autentikasi terpusat (`requireAdmin`, `requireMerchantAuth`, `requireMerchantOrApiKey`) di `backend/src/middleware/auth.ts`.
- Menutup akses tanpa login pada seluruh route `/api/admin/*`, `/api/merchant/*`, `/api/payment-links/*`, `/api/requests/*`, `POST /api/payments/create`, dan `POST /api/payouts/request`.
- Hashing password admin dengan `scrypt` + signed token HMAC-SHA256 (`x-admin-token`).
- Perbaikan *optimistic concurrency lock* pada pengurangan saldo penarikan (`payouts.ts`) dan lookup API key SHA-256.
- Menonaktifkan `/api/requests/simulate-approve` di production (`NODE_ENV === 'production'`).
- Menghapus penarikan kolom PII (`customer_email`, `customer_whatsapp`) dari `GET /api/stats`.

### Dokumentasi
- Melengkapi `DESIGN.md`, `SPEC.md`, `ARCHITECTURE.md`, `AGENTS.md`, `RUNBOOK.md`, `CHANGELOG.md`, `docs/DIAGRAMS.md`, `docs/openapi.yaml`, `docs/adr/*`, dan konfigurasi VitePress di `docs/`.

---

## [2026-11-29] KitaLink Storefront Pro, Flash Sale, Voucher & UX
### Fitur Baru
- **Stok, Diskon & Auto-Delivery Unik Per Stok:** Dukungan `stock`, `original_price` (`-X%`), dan toggle `per_unit_delivery` (`digital_stock_items` auto-pop saat `PAID`).
- **Flash Sale:** Harga promo berbatas waktu dengan countdown real-time, tab/section khusus Flash Sale, dan batas `max_qty_per_checkout` (otomatis kembali ke harga normal saat timer habis).
- **Kode Voucher Promo:** Tab manajemen Voucher di dashboard KitaLink + validasi & potongan harga di checkout (`kitalink_vouchers`).
- **Notifikasi Social Proof & Kontrol Watermark:** Popup pembelian terbaru di bagian atas toko (menggunakan Nama Pembeli wajib saat checkout) dan toggle sembunyikan watermark `Powered by KitaLink` khusus merchant KYC `VERIFIED`.
- **Tautan Eksternal & Animasi:** Input custom external links (tampil sebagai pill chips) dan animasi entrance/tab stagger via GSAP + idle shimmer/pulse CSS.
- **UI & Mobile Improvements:** Modul Tambah Produk 1 halaman penuh, tombol Preview Toko minimalis di mobile, skeleton loading sesuai UI asli, opsi bank **SeaBank** + perbaikan logo **BRI/BCA** via `idn-finlogos`, dan perbaikan dropdown/modal Lenis scroll.

