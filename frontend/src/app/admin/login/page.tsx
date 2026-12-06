'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, Loader2 } from 'lucide-react';
import { API_BASE_URL } from '@/lib/api';
import { createClientBrowser } from '@/lib/supabase/client';

export default function AdminLogin() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const verifyExistingSession = async () => {
      try {
        const existingAdmin = localStorage.getItem('kitapay_admin_session');
        if (existingAdmin) {
          router.replace('/admin');
          return;
        }

        const supabase = createClientBrowser();
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.access_token) {
          setLoading(true);
          const res = await fetch(`${API_BASE_URL}/admin/google-login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ accessToken: session.access_token })
          });
          const data = await res.json();
          if (res.ok && data.admin) {
            if (data.token) {
              localStorage.setItem('kitapay_admin_token', data.token);
            }
            localStorage.setItem('kitapay_admin_session', JSON.stringify(data.admin));
            router.replace('/admin');
            return;
          }
          await supabase.auth.signOut();
          setError(data.error || 'Akun Google ini tidak memiliki akses Admin.');
        }
      } catch (err: any) {
        setError(err.message || 'Gagal memverifikasi sesi Google Admin.');
      } finally {
        setLoading(false);
        setChecking(false);
      }
    };

    verifyExistingSession();
  }, [router]);

  const handleGoogleAdminLogin = async () => {
    setLoading(true);
    setError('');
    try {
      const supabase = createClientBrowser();
      const { error: oauthErr } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=/admin/login`,
          queryParams: {
            prompt: 'select_account'
          }
        }
      });
      if (oauthErr) {
        throw oauthErr;
      }
    } catch (err: any) {
      setError(err.message || 'Gagal membuka login Google');
      setLoading(false);
    }
  };

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="w-8 h-8 animate-spin text-[#00DDFD]" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-sm p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-[#00DDFD]/15 text-slate-900 mx-auto flex items-center justify-center">
            <ShieldCheck className="w-7 h-7 text-[#00A8C6]" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Login Admin KitaPay</h1>
          <p className="text-sm text-slate-500">
            Masuk menggunakan akun Google Admin resmi (<span className="font-semibold text-slate-700">kitapay.sayangku@gmail.com</span>).
          </p>
        </div>

        {error && (
          <div className="bg-rose-50 text-rose-700 p-3.5 rounded-xl text-xs font-semibold border border-rose-200 text-center">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleAdminLogin}
          disabled={loading}
          className="w-full py-3.5 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-bold text-sm transition-colors flex items-center justify-center gap-3 shadow-2xs disabled:opacity-60 cursor-pointer"
        >
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin text-[#00DDFD]" />
          ) : (
            <svg className="w-5 h-5" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
              <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
              <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
            </svg>
          )}
          <span>{loading ? 'Memverifikasi...' : 'Masuk dengan Google'}</span>
        </button>
      </div>
    </div>
  );
}
