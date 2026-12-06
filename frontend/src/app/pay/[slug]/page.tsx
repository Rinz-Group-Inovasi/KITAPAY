'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { ShieldCheck, CheckCircle, CircleNotch, Storefront } from '@phosphor-icons/react';
import { API_BASE_URL } from '@/lib/api';

interface PublicLinkData {
  id: string;
  slug: string;
  title: string;
  description: string;
  price: number;
  chargeFeeToCustomer: boolean;
  serviceFee: number;
  totalAmount: number;
  merchantName: string;
}

export default function PublicPaySlugPage() {
  const params = useParams<{ slug: string }>();
  const slug = params?.slug;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [linkData, setLinkData] = useState<PublicLinkData | null>(null);

  const [customerEmail, setCustomerEmail] = useState('');
  const [customerWhatsapp, setCustomerWhatsapp] = useState('');
  const [creating, setCreating] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');

  const [txId, setTxId] = useState('');
  const [qrString, setQrString] = useState('');
  const [txStatus, setTxStatus] = useState<'PENDING' | 'PAID'>('PENDING');

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    fetch(`${API_BASE_URL}/public/pay/${slug}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Link tidak ditemukan');
        setLinkData(json.paymentLink);
      })
      .catch((err) => setError(err.message || 'Gagal memuat halaman pembayaran'))
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(() => {
    if (!txId || txStatus === 'PAID') return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/payments/${txId}?env=live`);
        const json = await res.json();
        if (json?.status === 'PAID' || json?.transaction?.status === 'PAID') {
          setTxStatus('PAID');
        }
      } catch {}
    }, 3000);
    return () => clearInterval(timer);
  }, [txId, txStatus]);

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug) return;
    setCreating(true);
    setCheckoutError('');
    try {
      const res = await fetch(`${API_BASE_URL}/public/pay/${slug}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerEmail: customerEmail.trim() || undefined,
          customerWhatsapp: customerWhatsapp.trim() || undefined
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal membuat tagihan QRIS');
      const qr = json.qrisString || json.qrString || json.paymentNumber || '';
      if (!qr) throw new Error('QRIS tidak tersedia dari server pembayaran');
      setTxId(json.transactionId || '');
      setQrString(qr);
    } catch (err: any) {
      setCheckoutError(err.message || 'Terjadi kesalahan saat checkout');
    } finally {
      setCreating(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-6 space-y-5 animate-pulse">
          <div className="space-y-2">
            <div className="h-4 w-28 bg-slate-100 rounded" />
            <div className="h-6 w-48 bg-slate-200 rounded" />
          </div>
          <div className="rounded-2xl bg-slate-100 p-4 space-y-2">
            <div className="h-4 w-full bg-slate-200 rounded" />
            <div className="h-6 w-1/2 bg-slate-200 rounded" />
          </div>
          <div className="space-y-3">
            <div className="h-10 w-full bg-slate-100 rounded-xl" />
            <div className="h-10 w-full bg-slate-100 rounded-xl" />
            <div className="h-11 w-full bg-slate-200 rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !linkData) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
          <h1 className="text-lg font-bold text-slate-900">Link Tidak Tersedia</h1>
          <p className="text-sm text-slate-500">{error || 'KitaLink ini tidak ditemukan atau sudah dinonaktifkan.'}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4">
      <div className="max-w-md mx-auto bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Header Branding KitaPay */}
        <div className="px-6 py-4 bg-white border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img src="/KitaPay Blue Typograph.png" alt="KitaPay" className="h-7 w-auto object-contain" />
            <span className="font-bold text-sm text-slate-900 tracking-tight">KitaPay Checkout</span>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#00A8C6]">
            <ShieldCheck weight="fill" className="w-4 h-4 text-[#00DDFD]" />
            Pembayaran Aman
          </span>
        </div>

        <div className="p-6 space-y-6">
          {/* Merchant & Product Info */}
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 bg-slate-100 px-3 py-1 rounded-full">
              <Storefront className="w-3.5 h-3.5" />
              <span>{linkData.merchantName}</span>
            </div>
            <h1 className="text-xl font-bold text-slate-900">{linkData.title}</h1>
            {linkData.description && <p className="text-sm text-slate-500">{linkData.description}</p>}
          </div>

          {/* Price Breakdown */}
          <div className="bg-slate-50 rounded-2xl p-4 space-y-2 text-sm">
            <div className="flex justify-between text-slate-600">
              <span>Harga Produk</span>
              <span>Rp {linkData.price.toLocaleString('id-ID')}</span>
            </div>
            {linkData.chargeFeeToCustomer && (
              <div className="flex justify-between text-slate-600">
                <span>Biaya Pemrosesan</span>
                <span>Rp {linkData.serviceFee.toLocaleString('id-ID')}</span>
              </div>
            )}
            <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-slate-900 text-base">
              <span>Total Bayar</span>
              <span>Rp {linkData.totalAmount.toLocaleString('id-ID')}</span>
            </div>
          </div>

          {txStatus === 'PAID' ? (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 text-center space-y-2">
              <CheckCircle weight="fill" className="w-12 h-12 text-emerald-600 mx-auto" />
              <h2 className="font-bold text-emerald-900">Pembayaran Berhasil!</h2>
              <p className="text-xs text-emerald-700">Terima kasih telah bertransaksi melalui KitaPay.</p>
            </div>
          ) : qrString ? (
            <div className="text-center space-y-4">
              <p className="text-xs font-semibold text-slate-600 uppercase tracking-wider">Scan QRIS untuk Membayar</p>
              <div className="inline-block p-4 bg-white border border-slate-200 rounded-2xl">
                <QRCodeSVG value={qrString} size={210} />
              </div>
              <p className="text-xs text-slate-500">Mendukung GoPay, OVO, DANA, ShopeePay, BCA, Mandiri, Bank Jago, dan semua aplikasi QRIS.</p>
            </div>
          ) : (
            <form onSubmit={handleCheckout} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Nomor WhatsApp (Opsional)</label>
                <input
                  type="text"
                  value={customerWhatsapp}
                  onChange={(e) => setCustomerWhatsapp(e.target.value)}
                  placeholder="081234567890"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Email Struk (Opsional)</label>
                <input
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                />
              </div>
              {checkoutError && <p className="text-xs text-rose-600 font-medium">{checkoutError}</p>}
              <button
                type="submit"
                disabled={creating}
                className="w-full py-3 rounded-xl bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 text-sm font-bold disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {creating && <CircleNotch className="w-4 h-4 animate-spin" />}
                <span>Bayar Sekarang - Rp {linkData.totalAmount.toLocaleString('id-ID')}</span>
              </button>
            </form>
          )}

          <p className="text-center text-[11px] text-slate-400">
            Diproses secara resmi &amp; aman oleh <strong>KitaPay</strong>
          </p>
        </div>
      </div>
    </div>
  );
}

