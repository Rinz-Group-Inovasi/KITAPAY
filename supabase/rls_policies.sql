-- > Row Level Security (RLS) Policies untuk Tabel Sensitif KitaPay (KYC, Merchant, Keuangan, Admin)
-- Jalankan file ini di Supabase SQL Editor. Backend menggunakan service_role key yang otomatis bypass RLS.

-- 1. Tabel merchant_requests (Menyimpan Payload KYC, NIK, Data Pribadi, Rekening, Penarikan)
ALTER TABLE public.merchant_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS merchant_requests_select_own ON public.merchant_requests;
CREATE POLICY merchant_requests_select_own
ON public.merchant_requests
FOR SELECT
TO authenticated
USING (merchant_id = auth.uid());

DROP POLICY IF EXISTS merchant_requests_insert_own ON public.merchant_requests;
CREATE POLICY merchant_requests_insert_own
ON public.merchant_requests
FOR INSERT
TO authenticated
WITH CHECK (merchant_id = auth.uid());

DROP POLICY IF EXISTS merchant_requests_delete_own ON public.merchant_requests;
CREATE POLICY merchant_requests_delete_own
ON public.merchant_requests
FOR DELETE
TO authenticated
USING (merchant_id = auth.uid());

-- Catatan: Tidak ada policy UPDATE untuk authenticated maupun policy untuk anon.
-- Perubahan status (APPROVED/REJECTED) hanya boleh dilakukan backend via service_role.

-- 2. Tabel admin_users (Tertutup Penuh dari anon & authenticated; hanya service_role)
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

-- 3. Tabel merchants (Merchant hanya dapat melihat & mengubah data miliknya sendiri)
ALTER TABLE public.merchants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS merchants_select_own ON public.merchants;
CREATE POLICY merchants_select_own
ON public.merchants
FOR SELECT
TO authenticated
USING (id = auth.uid());

DROP POLICY IF EXISTS merchants_update_own ON public.merchants;
CREATE POLICY merchants_update_own
ON public.merchants
FOR UPDATE
TO authenticated
USING (id = auth.uid())
WITH CHECK (id = auth.uid());

-- 4. Tabel payouts (Merchant hanya dapat melihat data penarikan miliknya sendiri)
ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payouts_select_own ON public.payouts;
CREATE POLICY payouts_select_own
ON public.payouts
FOR SELECT
TO authenticated
USING (merchant_id = auth.uid());

-- 5. Tabel transactions (Merchant hanya dapat melihat transaksi miliknya sendiri)
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS transactions_select_own ON public.transactions;
CREATE POLICY transactions_select_own
ON public.transactions
FOR SELECT
TO authenticated
USING (merchant_id = auth.uid());

-- 6. Tabel webhook_logs (Merchant hanya dapat melihat log webhook miliknya sendiri)
ALTER TABLE public.webhook_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS webhook_logs_select_own ON public.webhook_logs;
CREATE POLICY webhook_logs_select_own
ON public.webhook_logs
FOR SELECT
TO authenticated
USING (merchant_id = auth.uid());

