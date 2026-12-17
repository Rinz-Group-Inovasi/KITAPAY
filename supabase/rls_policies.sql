-- > Row Level Security (RLS) Policies SUPER-STRICT untuk Seluruh Tabel Sensitif KitaPay
-- Jalankan file ini di Supabase SQL Editor.
-- PRINSIP: Seluruh operasi tulis (INSERT/UPDATE/DELETE) wajib lewat Backend (service_role key).
-- Role `anon` tidak memiliki akses apa pun; role `authenticated` hanya READ-ONLY pada data miliknya sendiri.

-- 1. Tabel merchant_requests (Payload KYC, NIK, Rekening, Penarikan)
ALTER TABLE public.merchant_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS merchant_requests_select_own ON public.merchant_requests;
DROP POLICY IF EXISTS merchant_requests_insert_own ON public.merchant_requests;
DROP POLICY IF EXISTS merchant_requests_update_own ON public.merchant_requests;
DROP POLICY IF EXISTS merchant_requests_delete_own ON public.merchant_requests;

REVOKE ALL ON TABLE public.merchant_requests FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.merchant_requests FROM authenticated;

CREATE POLICY merchant_requests_select_own
ON public.merchant_requests
FOR SELECT
TO authenticated
USING (merchant_id = auth.uid() AND status <> 'SOFT_DELETED');

-- 2. Tabel admin_users (Tertutup Penuh dari anon & authenticated; HANYA service_role)
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.admin_users FROM anon, authenticated;

-- 3. Tabel merchants (READ-ONLY untuk pemilik; blokir penuh UPDATE saldo/KYC dari client)
ALTER TABLE public.merchants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS merchants_select_own ON public.merchants;
DROP POLICY IF EXISTS merchants_insert_own ON public.merchants;
DROP POLICY IF EXISTS merchants_update_own ON public.merchants;
DROP POLICY IF EXISTS merchants_delete_own ON public.merchants;

REVOKE ALL ON TABLE public.merchants FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.merchants FROM authenticated;

CREATE POLICY merchants_select_own
ON public.merchants
FOR SELECT
TO authenticated
USING (id = auth.uid());

-- 4. Tabel payouts (READ-ONLY untuk pemilik; sembunyikan baris SOFT_DELETED)
ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payouts_select_own ON public.payouts;
DROP POLICY IF EXISTS payouts_insert_own ON public.payouts;
DROP POLICY IF EXISTS payouts_update_own ON public.payouts;
DROP POLICY IF EXISTS payouts_delete_own ON public.payouts;

REVOKE ALL ON TABLE public.payouts FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.payouts FROM authenticated;

CREATE POLICY payouts_select_own
ON public.payouts
FOR SELECT
TO authenticated
USING (merchant_id = auth.uid() AND status <> 'SOFT_DELETED');

-- 5. Tabel transactions (READ-ONLY untuk pemilik)
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS transactions_select_own ON public.transactions;
DROP POLICY IF EXISTS transactions_insert_own ON public.transactions;
DROP POLICY IF EXISTS transactions_update_own ON public.transactions;
DROP POLICY IF EXISTS transactions_delete_own ON public.transactions;

REVOKE ALL ON TABLE public.transactions FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.transactions FROM authenticated;

CREATE POLICY transactions_select_own
ON public.transactions
FOR SELECT
TO authenticated
USING (merchant_id = auth.uid() AND status <> 'SOFT_DELETED');

-- 6. Tabel webhook_logs (READ-ONLY untuk pemilik)
ALTER TABLE public.webhook_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS webhook_logs_select_own ON public.webhook_logs;
DROP POLICY IF EXISTS webhook_logs_insert_own ON public.webhook_logs;
DROP POLICY IF EXISTS webhook_logs_update_own ON public.webhook_logs;
DROP POLICY IF EXISTS webhook_logs_delete_own ON public.webhook_logs;

REVOKE ALL ON TABLE public.webhook_logs FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.webhook_logs FROM authenticated;

CREATE POLICY webhook_logs_select_own
ON public.webhook_logs
FOR SELECT
TO authenticated
USING (merchant_id = auth.uid());

-- 7. Tabel Produk Digital & Voucher (Tertutup Penuh dari akses langsung PostgREST; wajib lewat Backend API)
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['payment_links', 'digital_stock_items', 'vouchers', 'store_vouchers']
  LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', tbl);
    END IF;
  END LOOP;
END $$;

-- 8. Blokir Seluruh RPC / SQL Function di Schema `public` dari `PUBLIC`, `anon`, dan `authenticated`
-- (Termasuk `simulate_payment_transaction` agar TIDAK BISA dipanggil langsung via /rest/v1/rpc/!)
DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn.sig);
  END LOOP;
END $$;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

