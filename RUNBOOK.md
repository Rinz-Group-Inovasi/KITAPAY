# RUNBOOK.md — Panduan Operasional KitaPay

Panduan menjalankan, memverifikasi, memigrasi, dan menangani gangguan pada layanan **KitaPay**.

---

## 1. Menjalankan Layanan Secara Lokal

### A. Backend Express (Port `4000`)
```bash
cd ./backend
npm run build
node dist/index.js
```
Cek kesehatan server: `GET http://localhost:4000/health`

### B. Frontend Next.js 16 (Port `3000`)
```bash
cd ./frontend
npm run dev
```
Verifikasi tipe TypeScript setelah perubahan:
```bash
npx tsc --noEmit
```

### C. WhatsApp Bot KitaOrder (Port `3005`)
```bash
cd "../KITAPAY MERCHANT BOT"
node index.js
```

---

## 2. Migrasi Database (Supabase SQL Editor)

Setiap perubahan skema baru tersimpan di [supabase/schema.sql](./supabase/schema.sql). Jalankan blok `ALTER TABLE` / `CREATE TABLE` terbaru di **Supabase Dashboard → SQL Editor** sebelum menjalankan fitur terkait.

---

## 3. Keamanan & Environment Variables Penting

- **`ADMIN_JWT_SECRET` (atau `SUPABASE_SERVICE_ROLE_KEY`):** Digunakan untuk menandatangani token sesi admin HMAC-SHA256. Jika dirotasi, semua admin harus login ulang di `/admin/login`.
- **Supabase Email Provider:** Login KitaPay khusus menggunakan Google OAuth. Pastikan **Email Provider** dinonaktifkan di *Supabase Dashboard → Authentication → Providers → Email* agar tidak ada pendaftaran via REST API `/auth/v1/signup`.
- **CORS Headers:** Jika menambah header custom baru di frontend, daftarkan di `allowedHeaders` pada [backend/src/index.ts](./backend/src/index.ts).

---

## 4. Troubleshooting Cepat

- **Modal / Dropdown tidak bisa di-scroll:** Pastikan elemen scrollable memiliki `data-lenis-prevent="true"` dan `overscroll-contain` (dan modal memakai `createPortal(..., document.body)`).
- **Layar berkedip abu-abu saat loading:** Pastikan `animate-pulse` tidak dipasang pada wrapper luar `min-h-screen bg-white`.
- **Admin mendapat `401 Unauthorized`:** Logout dan login ulang di `/admin/login` untuk memperbarui `kitapay_admin_token`.

