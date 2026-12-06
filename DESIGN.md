# DESIGN.md — KitaPay & KitaLink Design System

Dokumen ini mendefinisikan sistem desain resmi yang diambil langsung dari implementasi antarmuka **KitaPay**, **KitaLink**, dan **KitaOrder** saat ini.

---

## 1. Brand Identity & Color Tokens

### Core Palette
| Token | Hex / Tailwind | Penggunaan |
| :--- | :--- | :--- |
| **Primary Brand** | `#00DDFD` | Tombol CTA utama (`Tambah Produk`, `Beli`, `Buy Now`, `Simpan`), ikon aktif sidebar, fokus ring input (`focus:ring-[#00DDFD]/40`). |
| **Primary Hover** | `#00c5e3` | State hover tombol `#00DDFD`. |
| **Primary Text Accent** | `#00A8C6` | Teks harga produk, link aksi sekunder, badge persentase/info di latar terang. |
| **Sandbox Accent** | `#f97316` (`orange-500`) | Indikator aktif mode Sandbox di sidebar dan toggle dashboard. |
| **Surface Page (Dashboard)** | `#f8fafc` (`bg-slate-50`) | Latar belakang utama area dashboard dan halaman checkout. |
| **Surface Card** | `#ffffff` (`bg-white`) | Kartu konten, sidebar, modal, dan header sticky. |
| **Border Default** | `#e2e8f0` (`border-slate-200`) | Garis batas kartu, input form, dan divider halus (`border-slate-100`). |
| **Ink Primary** | `#0f172a` (`text-slate-900`) | Judul, label penting, harga tebal, dan tombol sekunder gelap (`bg-slate-900 text-white`). |
| **Ink Muted** | `#64748b` (`text-slate-500`) | Subjudul, deskripsi singkat, placeholder, dan metadata. |

### Semantic Status Colors
- **Success / Active / Verified:** `bg-emerald-50 text-emerald-700` (badge `Aktif`, status `PAID`, notifikasi Social Proof).
- **Warning / Stock / Flash Sale:** `bg-amber-50 text-amber-700` / `from-amber-500 to-rose-500` (badge sisa stok, `Wajib Verifikasi KYC`, banner Flash Sale).
- **Danger / Sold Out / Discount:** `bg-rose-50 text-rose-600` (badge `Stok Habis`, potongan diskon `-X%`, aksi nonaktif/hapus).

---

## 2. Typography & Iconography

- **Primary UI Font:** `Inter` (via `next/font/google` di `frontend/src/app/layout.tsx`).
- **Secondary / Display & Mono:** `Geist` (`--font-geist-sans`) dan `Geist Mono` (`--font-geist-mono`) untuk slug URL, nomor invoice, kode voucher, dan data stok per baris.
- **Iconography:**
  - `@phosphor-icons/react` sebagai library ikon utama (menggunakan `weight="duotone"` untuk navigasi/header, `weight="fill"` untuk badge/sosmed, dan `weight="bold"` untuk tombol aksi).
  - `idn-finlogos` untuk logo bank, e-wallet (Jago, SeaBank, BRI, BCA, GoPay, DANA), dan QRIS.

---

## 3. Layout, Radius & Surface Patterns

- **Sidebar & Dashboard Shell:**
  - Sidebar desktop tetap (`w-64`, `sticky top-0 h-screen`, `bg-white border-r border-slate-200`) dengan logo `KitaPay Emblem.png`.
  - Mobile menggunakan drawer/menu responsif dan tombol aksi ringkas.
- **Card & Input Geometry:**
  - Kartu utama & form: `rounded-2xl border border-slate-200 shadow-2xs`.
  - Frame preview & banner toko: `rounded-3xl`.
  - Input & tombol standar: `rounded-xl` (`px-3.5 py-2.5 text-sm` / `text-xs`).
  - Pill chips tautan eksternal & tab filter: `rounded-full`.
- **Custom Controls (Wajib):**
  - Dropdown harus menggunakan komponen kustom seperti **Headless UI `<Listbox>`** (dilarang memakai `<select>` bawaan browser).
  - Modal pop-up wajib dirender via `createPortal(..., document.body)` dengan `z-[9999]`, `data-lenis-prevent="true"`, dan `overscroll-contain` agar tidak bentrok dengan **Lenis** smooth scroll.

---

## 4. KitaLink Storefront Themes

Halaman katalog publik (`/[slug]`) mendukung 3 tema yang dikonfigurasi dari tab **Tampilan**:
1. **`light` (Clean Light):** `bg-white text-slate-900`, kartu `bg-white border-slate-200/80`.
2. **`dark` (Dark Mode):** `bg-slate-950 text-white`, kartu `bg-slate-900 border-slate-800`.
3. **`gradient` (Soft Cyan):** `bg-linear-to-b from-sky-50 via-white to-white text-slate-900`.

### Struktur Halaman Katalog (`/[slug]`)
1. **Sticky Top Bar:** Input pencarian (`Cari di [Nama Toko]...`) + ikon keranjang dengan badge jumlah item.
2. **Hero Profile:** Banner `aspect-[2/1]` (`rounded-3xl`), avatar bulat overlap (`-mt-11 w-22 h-22 border-4 border-white`), nama merchant + badge Verified, `@storeSlug`, bio, ikon sosial media, dan **Pill Chips** tautan eksternal.
3. **Catalog Tabs & Flash Sale:** Tab `Semua` / `⚡ Flash Sale` + kotak highlight **FLASH SALE** di atas daftar **Semua Produk**.
4. **Footer Watermark:** `Powered by KitaLink` + ***#TanpaMinimum #TransaksiBeres*** (dapat disembunyikan hanya jika merchant berstatus `VERIFIED` KYC).

---

## 5. Motion, Skeleton & Feedback States

- **Entrance & Tab Transitions (`GSAP`):**
  - Banner, profil, dan pill chips masuk dengan *staggered fade-up* (`kl-hero`, `kl-chip`).
  - Daftar kartu produk (`kl-card`) menggunakan *stagger* halus saat load awal maupun saat berpindah tab `Semua ↔ Flash Sale`.
- **Idle Animations (`CSS @keyframes` di `globals.css`):**
  - `animate-kitalink-pulse-soft` pada ikon Verified (`ShieldCheck`).
  - `kitalink-shimmer-wrap` pada tombol CTA **Beli** untuk kilau lembut berkala via GPU.
  - Tactile feedback `active:scale-[0.99]` pada kartu dan `active:scale-95` pada tombol.
- **Loading Skeletons:**
  - Setiap halaman menggunakan skeleton `animate-pulse` yang meniru tata letak UI aslinya.
  - **Aturan penting:** `animate-pulse` hanya dipasang pada container/elemen placeholder di dalam, **tidak boleh** pada wrapper luar `min-h-screen bg-white` agar background halaman tidak berkedip.

