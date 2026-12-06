# ADR-003: Arsitektur Storefront KitaLink, Tautan Eksternal & Motion

- **Status:** Accepted
- **Tanggal:** 2026-12-01

## Konteks
KitaLink membutuhkan halaman bio-storefront yang terasa modern seperti micro-site, mendukung tautan di luar sosial media, serta tetap ringan dan bebas konflik scroll dengan Lenis di desktop maupun mobile.

## Keputusan
1. **Tautan Eksternal di `store_socials.customLinks`:**
   Menyimpan array `customLinks` (maks. 10 item) di dalam kolom JSONB `merchants.store_socials` agar kompatibel tanpa migrasi tabel baru, dan menampilkannya sebagai **Pill Chips** di bawah ikon sosial media.
2. **GSAP Stagger + CSS Idle Motion:**
   Memanfaatkan `gsap` yang sudah terpasang untuk animasi *entrance stagger* dan transisi tab (`Semua ↔ Flash Sale`), dipadukan dengan `@keyframes` CSS (`globals.css`) untuk animasi idle ringan berbasis GPU (`animate-kitalink-pulse-soft` dan `kitalink-shimmer-wrap`).
3. **Lenis-Safe Modals & Skeletons:**
   Semua modal memakai `createPortal(..., document.body)` + `data-lenis-prevent="true"` + `overscroll-contain`; `animate-pulse` hanya dipasang pada elemen placeholder internal.

## Konsekuensi
- Tidak menambah dependensi npm baru.
- Pengaturan tampilan toko tetap ringkas dan aman di mobile maupun desktop.

