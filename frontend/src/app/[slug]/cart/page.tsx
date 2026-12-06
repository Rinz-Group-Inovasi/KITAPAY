'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft, Trash, Plus, Minus, ShoppingCart, ShoppingBag,
  CircleNotch, CheckCircle, Sparkle, Copy, ShieldCheck, QrCode,
  DownloadSimple, CaretDown, Warning, Clock, Ticket
} from '@phosphor-icons/react';
import { API_BASE_URL } from '@/lib/api';
import { getStoreCart, saveStoreCart, StoreCartItem } from '@/lib/storeCart';
import { useToast } from '@/components/ToastProvider';

function QrisLogo({ className = 'h-5 w-auto' }: { className?: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    import('idn-finlogos')
      .then(({ getLogo }) => getLogo('qris'))
      .then((res) => { if (res?.svg) setSvg(res.svg); })
      .catch(() => {});
  }, []);
  if (!svg) return <QrCode weight="duotone" className="w-5 h-5" />;
  return <span className={`inline-flex items-center [&>svg]:h-full [&>svg]:w-auto ${className}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export default function StoreCheckoutPage() {
  const params = useParams<{ slug: string }>();
  const searchParams = useSearchParams();
  const storeSlug = params?.slug || '';
  const buyNowSlug = searchParams?.get('buyNow') || '';

  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<StoreCartItem[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerWhatsapp, setCustomerWhatsapp] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [creating, setCreating] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [txId, setTxId] = useState('');
  const [externalId, setExternalId] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [countdown, setCountdown] = useState('10:00');
  const [qrString, setQrString] = useState('');
  const [showHowToPay, setShowHowToPay] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const toast = useToast();
  const [txStatus, setTxStatus] = useState<'PENDING' | 'PAID'>('PENDING');
  const [deliveries, setDeliveries] = useState<Array<{ slug: string; title: string; qty?: number; digitalContent: string }>>([]);
  const [voucherInput, setVoucherInput] = useState('');
  const [applyingVoucher, setApplyingVoucher] = useState(false);
  const [appliedVoucher, setAppliedVoucher] = useState<{ code: string; discountAmount: number } | null>(null);

  const qrStorageKey = `kitapay_active_qr_${storeSlug}`;

  useEffect(() => {
    if (!storeSlug) return;
    try {
      const savedRaw = sessionStorage.getItem(qrStorageKey);
      if (savedRaw) {
        const saved = JSON.parse(savedRaw);
        const notExpired = !saved.expiresAt || new Date(saved.expiresAt).getTime() > Date.now();
        if (saved.qrString && saved.txId && notExpired) {
          setTxId(saved.txId);
          setExternalId(saved.externalId || '');
          setExpiresAt(saved.expiresAt || '');
          setQrString(saved.qrString);
          if (Array.isArray(saved.items) && saved.items.length > 0) setItems(saved.items);
          if (saved.customerEmail) setCustomerEmail(saved.customerEmail);
          setLoading(false);
          return;
        }
        sessionStorage.removeItem(qrStorageKey);
      }
    } catch {}

    if (buyNowSlug) {
      setLoading(true);
      fetch(`${API_BASE_URL}/public/store/${storeSlug}`)
        .then((r) => r.json())
        .then((json) => {
          const found = (json.store?.items || []).find((i: any) => i.slug === buyNowSlug);
          if (found) {
            setItems([{
              slug: found.slug,
              title: found.title,
              price: found.price,
              chargeFeeToCustomer: Boolean(found.chargeFeeToCustomer),
              thumbnailUrl: found.thumbnailUrl,
              stock: found.stock ?? null,
              maxQtyPerCheckout: found.maxQtyPerCheckout ?? null,
              qty: 1
            }]);
          }
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    } else {
      const localItems = getStoreCart(storeSlug);
      setItems(localItems);
      setLoading(false);
      if (localItems.length > 0) {
        fetch(`${API_BASE_URL}/public/store/${storeSlug}`)
          .then((r) => r.json())
          .then((json) => {
            const storeMap = new Map<string, any>((json.store?.items || []).map((i: any) => [i.slug, i]));
            const synced = localItems.map((c) => {
              const latest = storeMap.get(c.slug);
              if (!latest) return c;
              const maxAllowed = Math.min(
                latest.stock !== null && latest.stock !== undefined ? latest.stock : Infinity,
                latest.maxQtyPerCheckout ?? Infinity
              );
              return {
                ...c,
                price: latest.price,
                stock: latest.stock ?? null,
                maxQtyPerCheckout: latest.maxQtyPerCheckout ?? null,
                qty: maxAllowed > 0 ? Math.min(c.qty, maxAllowed) : c.qty
              };
            });
            setItems(synced);
            saveStoreCart(storeSlug, synced);
          })
          .catch(() => {});
      }
    }
  }, [storeSlug, buyNowSlug]);

  useEffect(() => {
    if (!txId || txStatus === 'PAID' || items.length === 0) return;
    const slugs = items.map((i) => i.slug).join(',');
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/public/store/${storeSlug}/delivery?txId=${txId}&slugs=${encodeURIComponent(slugs)}`);
        const json = await res.json();
        if (json?.paid) {
          setTxStatus('PAID');
          setDeliveries(json.deliveries || []);
          sessionStorage.removeItem(qrStorageKey);
          if (!buyNowSlug) saveStoreCart(storeSlug, []);
        }
      } catch {}
    }, 3000);
    return () => clearInterval(timer);
  }, [txId, txStatus, storeSlug, items, buyNowSlug]);

  useEffect(() => {
    if (!expiresAt || txStatus === 'PAID') return;
    const tick = () => {
      const diff = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
      const m = String(Math.floor(diff / 60)).padStart(2, '0');
      const s = String(diff % 60).padStart(2, '0');
      setCountdown(`${m}:${s}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAt, txStatus]);

  const checkTransactionNow = async () => {
    if (!txId || items.length === 0) return;
    setCheckingStatus(true);
    try {
      const slugs = items.map((i) => i.slug).join(',');
      const res = await fetch(`${API_BASE_URL}/public/store/${storeSlug}/delivery?txId=${txId}&slugs=${encodeURIComponent(slugs)}`);
      const json = await res.json();
      if (json?.paid) {
        setTxStatus('PAID');
        setDeliveries(json.deliveries || []);
        sessionStorage.removeItem(qrStorageKey);
        if (!buyNowSlug) saveStoreCart(storeSlug, []);
        toast.success('Pembayaran berhasil dikonfirmasi!');
      } else {
        toast.info('Pembayaran belum masuk. Silakan selesaikan transfer QRIS lalu coba lagi.');
      }
    } catch {
      toast.error('Gagal memeriksa status transaksi. Silakan coba lagi.');
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleDownloadQr = () => {
    const svg = document.getElementById('kitapay-qris-svg');
    if (!svg) return;
    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(svg);
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `KitaPay-QRIS-${externalId || txId || 'payment'}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const updateQty = (slug: string, delta: number) => {
    const target = items.find((i) => i.slug === slug);
    if (target && delta > 0) {
      if (target.maxQtyPerCheckout && target.qty + delta > target.maxQtyPerCheckout) {
        toast.error(`Maksimal pembelian "${target.title}" adalah ${target.maxQtyPerCheckout} pcs per checkout`);
        return;
      }
      if (target.stock !== null && target.stock !== undefined && target.qty + delta > target.stock) {
        toast.error(`Stok "${target.title}" hanya tersisa ${target.stock}`);
        return;
      }
    }
    const next = items
      .map((i) => (i.slug === slug ? { ...i, qty: i.qty + delta } : i))
      .filter((i) => i.qty > 0);
    setItems(next);
    if (!buyNowSlug) saveStoreCart(storeSlug, next);
  };

  const subtotal = items.reduce((sum, i) => sum + i.price * i.qty, 0);
  const voucherDiscount = appliedVoucher ? Math.min(appliedVoucher.discountAmount, Math.max(0, subtotal - 1000)) : 0;
  const hasServiceFee = items.some((i) => i.chargeFeeToCustomer);
  const serviceFee = hasServiceFee && items.length > 0 ? 1500 : 0;
  const totalAmount = Math.max(1000, subtotal - voucherDiscount) + serviceFee;

  const handleApplyVoucher = async () => {
    const code = voucherInput.trim().toUpperCase();
    if (!code) return;
    setApplyingVoucher(true);
    try {
      const res = await fetch(`${API_BASE_URL}/public/store/${storeSlug}/validate-voucher`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, subtotal })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Voucher tidak valid');
      setAppliedVoucher({ code: json.code, discountAmount: json.discountAmount });
      toast.success(`Voucher ${json.code} diterapkan (-Rp ${Number(json.discountAmount).toLocaleString('id-ID')})`);
    } catch (err: any) {
      setAppliedVoucher(null);
      toast.error(err.message || 'Voucher tidak valid');
    } finally {
      setApplyingVoucher(false);
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) return;
    if (!customerName.trim()) {
      setCheckoutError('Nama pembeli wajib diisi');
      return;
    }
    setCreating(true);
    setCheckoutError('');
    try {
      const res = await fetch(`${API_BASE_URL}/public/store/${storeSlug}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: items.map((i) => ({ slug: i.slug, qty: i.qty })),
          voucherCode: appliedVoucher?.code || undefined,
          customerName: customerName.trim() || undefined,
          customerEmail: customerEmail.trim() || undefined,
          customerWhatsapp: customerWhatsapp.trim() || undefined
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal membuat tagihan QRIS');
      const qr = json.qrisString || json.qrString || json.paymentNumber || '';
      if (!qr) throw new Error('QRIS tidak tersedia dari server pembayaran');
      const nextTxId = json.transactionId || '';
      const nextExtId = json.externalId || '';
      const nextExpiresAt = json.expiresAt || new Date(Date.now() + 10 * 60 * 1000).toISOString();
      setTxId(nextTxId);
      setExternalId(nextExtId);
      setExpiresAt(nextExpiresAt);
      setQrString(qr);
      try {
        sessionStorage.setItem(qrStorageKey, JSON.stringify({
          txId: nextTxId,
          externalId: nextExtId,
          expiresAt: nextExpiresAt,
          qrString: qr,
          items,
          customerEmail
        }));
      } catch {}
    } catch (err: any) {
      setCheckoutError(err.message || 'Terjadi kesalahan saat checkout');
    } finally {
      setCreating(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 pb-12">
        <div className="bg-white border-b border-slate-100">
          <div className="max-w-4xl mx-auto px-4 py-3.5 flex items-center justify-between animate-pulse">
            <div className="w-5 h-5 bg-slate-200 rounded" />
            <div className="h-4 w-20 bg-slate-200 rounded" />
            <div className="w-5" />
          </div>
        </div>
        <div className="max-w-4xl mx-auto px-4 py-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-start animate-pulse">
          <div className="md:col-span-5 space-y-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="h-3 w-16 bg-slate-100 rounded" />
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-slate-200" />
                  <div className="space-y-2">
                    <div className="h-4 w-32 bg-slate-200 rounded" />
                    <div className="h-5 w-16 bg-slate-100 rounded" />
                  </div>
                </div>
                <div className="h-4 w-14 bg-slate-200 rounded" />
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5">
              <div className="h-3 w-20 bg-slate-100 rounded" />
              <div className="h-10 w-full bg-slate-100 rounded-xl" />
              <div className="h-10 w-full bg-slate-100 rounded-xl" />
              <div className="h-10 w-full bg-slate-100 rounded-xl" />
            </div>
          </div>
          <div className="md:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
            <div className="h-3 w-24 bg-slate-100 rounded" />
            <div className="flex gap-2">
              <div className="flex-1 h-9 bg-slate-100 rounded-xl" />
              <div className="w-16 h-9 bg-slate-200 rounded-xl" />
            </div>
            <div className="space-y-2.5">
              <div className="h-4 w-full bg-slate-100 rounded" />
              <div className="h-4 w-full bg-slate-100 rounded" />
              <div className="h-5 w-full bg-slate-200 rounded pt-2" />
            </div>
            <div className="h-16 w-full bg-slate-100 rounded-2xl" />
            <div className="h-12 w-full bg-slate-200 rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  if (qrString && txStatus !== 'PAID') {
    const trxDate = new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
    return (
      <div
        className="min-h-screen bg-[#00DDFD] bg-cover bg-center bg-fixed py-8 px-4"
        style={{ backgroundImage: "url('/kitapay-pay-bg.webp')" }}
      >
        <div className="max-w-md mx-auto space-y-3.5">
          {/* Card 1: Merchant & Order Summary */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-sm">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setQrString('');
                  try { sessionStorage.removeItem(qrStorageKey); } catch {}
                }}
                className="p-1.5 -ml-1.5 rounded-lg text-slate-700 hover:bg-slate-100"
                aria-label="Kembali ke Checkout"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <img src="/KitaPay Blue Typograph.png" alt="KitaPay" className="h-7 w-auto object-contain" />
              <div className="w-7" />
            </div>

            <div className="bg-[#00DDFD]/10 border border-[#00DDFD]/30 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] text-slate-600">Anda akan melakukan pembayaran ke</p>
                <p className="text-xs font-bold text-[#00A8C6] truncate">@{storeSlug}</p>
              </div>
              <Link href={`/${storeSlug}`} className="text-xs font-bold text-[#00A8C6] hover:underline shrink-0">
                Lihat Toko
              </Link>
            </div>

            <div className="space-y-1 text-xs text-slate-600">
              <div className="flex gap-2">
                <span className="text-slate-400 w-20 shrink-0">Products :</span>
                <span className="font-semibold text-slate-800">
                  {items.map((i) => `${i.qty}x ${i.title}`).join(', ')}
                </span>
              </div>
              {customerEmail && (
                <div className="flex gap-2">
                  <span className="text-slate-400 w-20 shrink-0">Your email :</span>
                  <span className="font-medium text-slate-700">{customerEmail}</span>
                </div>
              )}
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 flex items-start gap-2.5">
              <Warning weight="fill" className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <p className="text-[11px] text-amber-900 leading-snug">
                Pastikan nama merchant, nominal, dan detail sudah benar sebelum melanjutkan pembayaran.
              </p>
            </div>
          </div>

          {/* Card 2: QRIS Payment Card */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-sm text-center">
            <div className="flex items-start justify-between text-left text-[11px] text-slate-500">
              <div className="space-y-0.5 min-w-0">
                <p className="truncate">Inv. Number: <span className="font-mono text-slate-700">{externalId || txId}</span></p>
                <p>Trx. Date: <span className="text-slate-700">{trxDate}</span></p>
              </div>
              <span className="inline-flex items-center gap-1 font-bold text-slate-700 shrink-0">
                <Clock className="w-3.5 h-3.5 text-[#00A8C6]" />
                {countdown}
              </span>
            </div>

            <div className="pt-1">
              <p className="text-xs text-slate-500">Payment Amount</p>
              <p className="text-3xl font-extrabold text-[#00A8C6] tracking-tight mt-0.5">
                Rp {totalAmount.toLocaleString('id-ID')}
              </p>
            </div>

            <div className="bg-[#00DDFD]/10 border border-[#00DDFD]/30 rounded-xl py-2 px-3 text-xs font-medium text-slate-700 flex items-center justify-center gap-2">
              <QrisLogo className="h-4 w-auto shrink-0" />
              <span>Scan kode QR ini dengan aplikasi pembayaran Anda</span>
            </div>

            <div className="inline-block p-3.5 bg-white border border-slate-200 rounded-2xl shadow-2xs">
              <QRCodeSVG id="kitapay-qris-svg" value={qrString} size={210} />
            </div>

            <div>
              <button
                type="button"
                onClick={handleDownloadQr}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#00A8C6] hover:underline"
              >
                <DownloadSimple weight="bold" className="w-4 h-4" />
                <span>Download QR code</span>
              </button>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <p className="text-[11px] text-slate-400 font-medium">
                Mendukung GoPay · OVO · DANA · ShopeePay · Bank Jago · BCA · Mandiri · BNI
              </p>
            </div>
          </div>

          {/* Card 3: How to Pay Accordion */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <button
              type="button"
              onClick={() => setShowHowToPay(!showHowToPay)}
              className="w-full px-5 py-3.5 flex items-center justify-between text-xs font-bold text-slate-800 hover:bg-slate-50"
            >
              <span>Cara Pembayaran (How to pay)</span>
              <CaretDown className={`w-4 h-4 transition-transform ${showHowToPay ? 'rotate-180' : ''}`} />
            </button>
            {showHowToPay && (
              <ol className="px-5 pb-4 text-xs text-slate-600 space-y-1.5 list-decimal list-inside border-t border-slate-100 pt-3">
                <li>Buka aplikasi e-wallet atau mobile banking yang mendukung QRIS.</li>
                <li>Pilih menu <strong>Scan / Bayar QRIS</strong> lalu arahkan ke kode QR di atas (atau upload hasil download QR).</li>
                <li>Periksa nominal <strong>Rp {totalAmount.toLocaleString('id-ID')}</strong> dan konfirmasi pembayaran.</li>
              </ol>
            )}
          </div>

          {/* Button: Check Transaction */}
          <button
            type="button"
            disabled={checkingStatus}
            onClick={checkTransactionNow}
            className="w-full py-3.5 rounded-2xl bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 font-bold text-sm shadow-sm transition-colors disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {checkingStatus && <CircleNotch className="w-4 h-4 animate-spin" />}
            <span>{checkingStatus ? 'Memeriksa...' : 'Check Transaction'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      {/* Top Centered Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between">
          <Link
            href={buyNowSlug ? `/${storeSlug}/p/${buyNowSlug}` : `/${storeSlug}`}
            className="p-2 -ml-2 rounded-xl text-slate-700 hover:bg-slate-100"
            aria-label="Kembali"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <h1 className="text-base font-bold text-slate-900">Checkout</h1>
          <div className="w-9" />
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 pt-6">
        {txStatus === 'PAID' ? (
          <div className="max-w-lg mx-auto bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4 shadow-2xs">
            <CheckCircle weight="fill" className="w-14 h-14 text-emerald-500 mx-auto" />
            <div>
              <h2 className="text-lg font-bold text-slate-900">Pembayaran Berhasil!</h2>
              <p className="text-xs text-slate-500 mt-1">Terima kasih telah bertransaksi melalui KitaPay.</p>
            </div>
            {deliveries.length > 0 && (
              <div className="space-y-2.5 text-left">
                {deliveries.map((d) => (
                  <div key={d.slug} className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                      <Sparkle weight="fill" className="w-4 h-4 text-[#00DDFD]" />
                      <span>{d.qty && d.qty > 1 ? `${d.qty}x ` : ''}{d.title}</span>
                    </div>
                    <p className="text-xs text-slate-800 break-all whitespace-pre-wrap">{d.digitalContent}</p>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard.writeText(d.digitalContent)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00DDFD] text-slate-900 text-[11px] font-bold"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Salin</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
            <Link
              href={`/${storeSlug}`}
              className="inline-block px-5 py-2.5 rounded-xl bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 text-xs font-bold"
            >
              Kembali ke Toko
            </Link>
          </div>
        ) : items.length === 0 ? (
          <div className="max-w-md mx-auto bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3 shadow-2xs">
            <ShoppingCart className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm text-slate-500">Keranjang Anda masih kosong.</p>
            <Link
              href={`/${storeSlug}`}
              className="inline-block px-5 py-2.5 rounded-xl bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 text-xs font-bold"
            >
              Lihat Katalog Produk
            </Link>
          </div>
        ) : (
          <form onSubmit={handleCheckout} className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            {/* Left Column: PRODUCT & BUYER INFO */}
            <div className="md:col-span-5 space-y-5">
              {/* PRODUCT CARD */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-2xs">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Product</p>
                <div className="divide-y divide-slate-100">
                  {items.map((item) => (
                    <div key={item.slug} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-xs font-bold text-slate-500 shrink-0">{item.qty}x</span>
                        {item.thumbnailUrl ? (
                          <img src={item.thumbnailUrl} alt={item.title} className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0" />
                        ) : (
                          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center shrink-0">
                            <ShoppingBag className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">{item.title}</p>
                          <div className="flex items-center gap-1.5 mt-1">
                            <button
                              type="button"
                              onClick={() => updateQty(item.slug, -1)}
                              className="w-5 h-5 rounded border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50"
                            >
                              {item.qty === 1 ? <Trash className="w-3 h-3 text-rose-500" /> : <Minus className="w-3 h-3" />}
                            </button>
                            <button
                              type="button"
                              disabled={
                                (item.stock !== null && item.stock !== undefined && item.qty >= item.stock) ||
                                (item.maxQtyPerCheckout !== null && item.maxQtyPerCheckout !== undefined && item.qty >= item.maxQtyPerCheckout)
                              }
                              onClick={() => updateQty(item.slug, 1)}
                              className="w-5 h-5 rounded border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                            {item.stock !== null && item.stock !== undefined && (
                              <span className="text-[10px] text-slate-400 ml-1">Sisa {item.stock}</span>
                            )}
                            {item.maxQtyPerCheckout && (
                              <span className="text-[10px] font-semibold text-amber-600 ml-1">· Maks {item.maxQtyPerCheckout}</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <span className="text-sm font-semibold text-slate-800 shrink-0">
                        {(item.price * item.qty).toLocaleString('id-ID')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* BUYER INFO CARD */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5 shadow-2xs">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Buyer Info</p>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nama Pembeli <span className="text-rose-500">*</span></label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Email (Opsional)</label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="emailanda@gmail.com"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nomor WhatsApp (Isi untuk terima invoice &amp; produk via WA)</label>
                  <input
                    type="text"
                    value={customerWhatsapp}
                    onChange={(e) => setCustomerWhatsapp(e.target.value)}
                    placeholder="081234567890"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                  />
                </div>
              </div>
            </div>

            {/* Right Column: PAYMENT DETAIL */}
            <div className="md:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-2xs">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Payment Detail</p>

              {/* Voucher Input */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Ticket className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={voucherInput}
                    onChange={(e) => setVoucherInput(e.target.value.toUpperCase())}
                    placeholder="Kode voucher promo (opsional)"
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-mono uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                  />
                </div>
                {appliedVoucher ? (
                  <button
                    type="button"
                    onClick={() => { setAppliedVoucher(null); setVoucherInput(''); }}
                    className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-600 text-xs font-bold shrink-0"
                  >
                    Hapus
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={applyingVoucher || !voucherInput.trim()}
                    onClick={handleApplyVoucher}
                    className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50 shrink-0"
                  >
                    {applyingVoucher ? '...' : 'Pakai'}
                  </button>
                )}
              </div>

              <div className="space-y-2.5 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span>Rp {subtotal.toLocaleString('id-ID')}</span>
                </div>
                {voucherDiscount > 0 && appliedVoucher && (
                  <div className="flex justify-between text-emerald-600 font-semibold">
                    <span>Diskon Voucher ({appliedVoucher.code})</span>
                    <span>- Rp {voucherDiscount.toLocaleString('id-ID')}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>Biaya Pemrosesan</span>
                  <span>Rp {serviceFee.toLocaleString('id-ID')}</span>
                </div>
                <div className="pt-3 border-t border-slate-100 flex justify-between font-bold text-slate-900 text-base">
                  <span>TOTAL</span>
                  <span>Rp {totalAmount.toLocaleString('id-ID')}</span>
                </div>
              </div>

              {/* Payment Method Box */}
              <div className="rounded-2xl border border-[#00DDFD]/60 overflow-hidden">
                <div className="px-4 py-3 flex items-center justify-between bg-white">
                  <div className="flex items-center gap-3">
                    <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                      <QrisLogo className="h-5 w-auto" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-slate-900">QRIS Instan</p>
                      <p className="text-[11px] text-slate-500">GoPay, OVO, DANA, ShopeePay, Bank Jago, BCA, dll.</p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-[#00A8C6]">Aktif</span>
                </div>

                <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 flex items-center gap-3">
                  <ShieldCheck weight="fill" className="w-7 h-7 text-[#00DDFD] shrink-0" />
                  <div>
                    <p className="text-xs font-bold text-slate-800">Pembayaran Aman KitaPay</p>
                    <p className="text-[11px] text-slate-500">Seluruh transaksi diproses otomatis dan terenkripsi resmi oleh KitaPay.</p>
                  </div>
                </div>
              </div>

              {checkoutError && <p className="text-xs text-rose-600 font-medium">{checkoutError}</p>}
              <button
                type="submit"
                disabled={creating}
                className="w-full py-3.5 rounded-xl bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 text-sm font-bold transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {creating && <CircleNotch className="w-4 h-4 animate-spin" />}
                <span>Buy Now - IDR {totalAmount.toLocaleString('id-ID')}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
