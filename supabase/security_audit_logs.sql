-- > Tabel Log Audit Keamanan KitaPay (Append-Only untuk Forensik Serangan, API Abuse, & Session Hijack)
-- Jalankan file ini di Supabase SQL Editor.
-- PRINSIP: Tertutup penuh dari role `anon` dan `authenticated` (HANYA `service_role` yang dapat membaca/menulis).

CREATE TABLE IF NOT EXISTS public.security_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  severity text NOT NULL CHECK (severity IN ('INFO', 'WARN', 'HIGH', 'CRITICAL')),
  category text NOT NULL,
  event text NOT NULL,
  actor_type text NOT NULL DEFAULT 'ANONYMOUS',
  actor_id text,
  ip_address text,
  user_agent text,
  method text,
  path text,
  status_code integer,
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_security_audit_logs_created_at ON public.security_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_audit_logs_severity ON public.security_audit_logs (severity, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_audit_logs_category ON public.security_audit_logs (category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_audit_logs_actor ON public.security_audit_logs (actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_audit_logs_ip ON public.security_audit_logs (ip_address, created_at DESC);

ALTER TABLE public.security_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.security_audit_logs FROM anon, authenticated;

