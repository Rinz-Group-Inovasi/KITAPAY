import { createClientBrowser } from '@/lib/supabase/client';

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';
export const BOT_API_BASE_URL = process.env.NEXT_PUBLIC_BOT_API_URL || 'http://localhost:3005/api/bot';
export const LIVE_MERCHANT_ID = '34df3bc6-371a-4505-ac7e-85376a1f2dca';
export const SANDBOX_MERCHANT_ID = '253f3e50-7af3-4c64-a60d-6ea55d2c6160';

// > Ambil Header Autentikasi Merchant (Supabase JWT) dan Admin (Signed Token)
export async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (typeof window === 'undefined') return headers;
  try {
    const adminToken = localStorage.getItem('kitapay_admin_token');
    if (adminToken) headers['x-admin-token'] = adminToken;
    const supabase = createClientBrowser();
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.access_token) {
      headers['Authorization'] = `Bearer ${session.access_token}`;
    }
  } catch {}
  return headers;
}

// > Pasang Interceptor Fetch Otomatis untuk Semua Request ke API_BASE_URL (Non-Publik) & BOT_API_BASE_URL
let authFetchInstalled = false;
export function installApiAuthFetch() {
  if (typeof window === 'undefined' || authFetchInstalled) return;
  authFetchInstalled = true;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const isCoreApi = url.startsWith(API_BASE_URL) && !url.startsWith(`${API_BASE_URL}/public/`);
    const isBotApi = url.startsWith(BOT_API_BASE_URL);
    if (isCoreApi || isBotApi) {
      const authHeaders = await getAuthHeaders();
      const merged = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
      if (authHeaders['Authorization'] && !merged.has('Authorization')) {
        merged.set('Authorization', authHeaders['Authorization']);
      }
      if (isCoreApi && authHeaders['x-admin-token'] && !merged.has('x-admin-token')) {
        merged.set('x-admin-token', authHeaders['x-admin-token']);
      }
      return nativeFetch(input, { ...init, headers: merged });
    }
    return nativeFetch(input, init);
  };
}

export const fetcher = async (url: string) => {
  const authHeaders = await getAuthHeaders();
  const res = await fetch(url, { headers: authHeaders });
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
};

export function getEnv(): 'sandbox' | 'live' {
  if (typeof document !== 'undefined') {
    return document.cookie.includes('kitapay_env=sandbox') ? 'sandbox' : 'live';
  }
  return 'live';
}

export function getClientMerchantId(liveUserId?: string) {
  return liveUserId || '';
}

export interface CreatePaymentParams {
  merchantId: string;
  amount: number;
  customerEmail: string;
  customerWhatsapp: string;
  paymentMethod: string;
  chargeFeeToCustomer?: boolean;
}

export interface RequestPayoutParams {
  merchantId: string;
  amount: number;
  payoutType: 'SCHEDULED_FREE' | 'INSTANT_PAID';
  bankCode: string;
  accountNumber: string;
  accountName: string;
}

export async function createPayment(params: CreatePaymentParams) {
  const env = getEnv();
  const res = await fetch(`${API_BASE_URL}/payments/create?env=${env}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const error = await res.json();
    throw new Error(error.error || 'Failed to create payment');
  }
  return res.json();
}

export async function requestPayout(params: RequestPayoutParams) {
  const env = getEnv();
  const res = await fetch(`${API_BASE_URL}/payouts/request?env=${env}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const error = await res.json();
    throw new Error(error.error || 'Failed to request payout');
  }
  return res.json();
}

export async function getPayment(id: string) {
  const env = getEnv();
  const res = await fetch(`${API_BASE_URL}/payments/${id}?env=${env}`, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    const error = await res.json();
    throw new Error(error.error || 'Failed to get payment');
  }
  return res.json();
}

export async function simulatePayment(id: string) {
  const env = getEnv();
  const supabase = createClientBrowser();
  const { data: { session } } = await supabase.auth.getSession();
  
  const headers: any = { 'Content-Type': 'application/json' };
  if (session?.access_token) {
    headers['Authorization'] = `Bearer ${session.access_token}`;
  }

  const res = await fetch(`${API_BASE_URL}/payments/${id}/simulate?env=${env}`, {
    method: 'POST',
    headers: headers,
  });
  if (!res.ok) {
    const error = await res.json();
    throw new Error(error.error || 'Failed to simulate payment');
  }
  return res.json();
}

