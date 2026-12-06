ta<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Project Agent Rules (KITAPAY)

1. **Rujukan Dokumen Utama:**
   - Baca [DESIGN.md](./DESIGN.md) sebelum mengubah UI, warna, animasi, atau skeleton.
   - Baca [SPEC.md](./SPEC.md) dan [ARCHITECTURE.md](./ARCHITECTURE.md) sebelum mengubah alur bisnis, skema database, atau API.
2. **Aturan UI & Animasi:**
   - Gunakan komponen UI kustom (seperti Headless UI `<Listbox>`) dan **dilarang** memakai `<select>` bawaan browser.
   - Semua modal harus memakai `createPortal(..., document.body)` dengan `z-[9999]`, `data-lenis-prevent="true"`, dan `overscroll-contain` agar kompatibel dengan Lenis.
   - Untuk skeleton `animate-pulse`, pasang hanya pada elemen placeholder di dalam—jangan pada wrapper luar `min-h-screen bg-white`.
   - Jaga konsistensi branding **KitaPay**, **KitaLink**, dan **KitaOrder** (jangan gunakan istilah *Payment Link* di teks antarmuka pengguna).
   - Setiap melakukan pembuatan atau pembaruan UI, wajib cek menggunakan skill **antislop** (`antislop`, `antislop-ui`, `antislop-layoutmobile`).
3. **Keamanan & Integritas Data:**
   - Validasi seluruh input API dengan Zod, pertahankan scoping `merchant_id` pada semua operasi CRUD/delete, dan jangan pernah membocorkan `digital_stock_items` ke endpoint publik sebelum transaksi berstatus `PAID`.
   - Fitur `hide_watermark` wajib mengecek `verification_status === 'VERIFIED'` di backend maupun frontend.
4. **Struktur Penulisan Kode:**
   - Setiap menulis atau memisahkan blok/fungsi kode baru, sertakan komentar pemisah di atasnya dengan format:
     ```ts
     // > Keterangan Fungsi Kode
     // (Kode di bawahnya)
     ```
     (atau `{/* > Keterangan Fungsi Kode */}` untuk JSX) agar struktur dan fungsi tiap bagian kode jelas terbaca.
5. **Verifikasi Wajib Setelah Edit:**
   - Backend: jalankan `npm run build` (`tsc`) di `backend/` sebelum me-restart `node dist/index.js`.
   - Frontend: jalankan `npx tsc --noEmit` di `frontend/`.
