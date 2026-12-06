# ADR-001: Autentikasi Terpusat & Isolasi Tenant Merchant

- **Status:** Accepted
- **Tanggal:** 2026-12-01

## Konteks
Sebelumnya endpoint backend (`/api/merchant/*`, `/api/payment-links/*`, `/api/payouts/*`, `/api/payments/*`, `/api/requests/*`, dan `/api/admin/*`) memercayai `merchantId` dari parameter URL/body atau tidak memverifikasi sesi admin, sehingga berisiko IDOR, spoofing penarikan dana, dan akses admin tanpa otorisasi.

## Keputusan
1. Menambahkan middleware terpusat di [auth.ts](../../backend/src/middleware/auth.ts):
   - `requireMerchantAuth`: memverifikasi Supabase Bearer JWT (`supabaseAdmin.auth.getUser(token)`) dan menegakkan `user.id === merchantId`.
   - `requireMerchantOrApiKey`: mewajibkan API Key (`sk_live_` / `sk_test_`, dicocokkan via hash SHA-256) atau Supabase JWT untuk transaksi & payout.
   - `requireAdmin`: memverifikasi signed HMAC-SHA256 admin token (`x-admin-token`) atau Supabase JWT yang email-nya terdaftar di `admin_users`.
2. Password admin di-hash dengan `crypto.scryptSync` + salt acak.
3. Frontend menggunakan `installApiAuthFetch` di [api.ts](../../frontend/src/lib/api.ts) agar seluruh request non-publik otomatis menyertakan header autentikasi.

## Konsekuensi
- Seluruh integrasi merchant & panel admin wajib memiliki sesi aktif atau API key yang valid.
- Endpoint `POST /api/requests/simulate-approve` dinonaktifkan di `NODE_ENV === 'production'`.

