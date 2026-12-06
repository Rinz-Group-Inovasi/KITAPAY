'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft, ShareNetwork, ShoppingCart, ShoppingBag,
  CircleNotch, CheckCircle, Sparkle, Copy, Plus, Lightning
} from '@phosphor-icons/react';
import { API_BASE_URL } from '@/lib/api';
import { addToStoreCart, getStoreCart, getStoreCartCount } from '@/lib/storeCart';
import { useToast } from '@/components/ToastProvider';

interface ProductDetail {
  id: string;
  slug: string;
  title: string;
  description: string;
  price: number;
  originalPrice?: number | null;
  discountPercent?: number;
  flashSaleActive?: boolean;
  flashSaleEnd?: string | null;
  maxQtyPerCheckout?: number | null;
  stock?: number | null;
  perUnitDelivery?: boolean;
  chargeFeeToCustomer: boolean;
  serviceFee: number;
  totalAmount: number;
  merchantName: string;
  thumbnailUrl?: string;
}

function formatFlashCountdown(endIso: string, nowMs: number): string {
  const diff = Math.max(0, Math.floor((new Date(endIso).getTime() - nowMs) / 1000));
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return d > 0 ? `${d}h ${pad(h)}j:${pad(m)}m:${pad(s)}d` : `${pad(h)}j:${pad(m)}m:${pad(s)}d`;
}

export default function ProductDetailPage() {
  const params = useParams<{ slug: string; productSlug: string }>();
  const storeSlug = params?.slug || '';
  const productSlug = params?.productSlug || '';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [cartCount, setCartCount] = useState(0);
  const toast = useToast();

  const [showCheckout, setShowCheckout] = useState(false);
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerWhatsapp, setCustomerWhatsapp] = useState('');
  const [creating, setCreating] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [txId, setTxId] = useState('');
  const [qrString, setQrString] = useState('');
  const [txStatus, setTxStatus] = useState<'PENDING' | 'PAID'>('PENDING');
  const [digitalContent, setDigitalContent] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!product?.flashSaleActive) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [product?.flashSaleActive]);

  useEffect(() => {
    if (!storeSlug || !productSlug || !product?.flashSaleActive || !product?.flashSaleEnd) return;
    if (new Date(product.flashSaleEnd).getTime() > nowMs) return;
    fetch(`${API_BASE_URL}/public/store/${storeSlug}`)
      .then((res) => res.json())
      .then((json) => {
        const found = (json?.store?.items || []).find((i: any) => i.slug === productSlug);
        if (found) {
          setProduct({ ...found, merchantName: json.store.merchantName || 'Toko KitaPay' });
        }
      })
      .catch(() => {});
  }, [storeSlug, productSlug, product?.flashSaleActive, product?.flashSaleEnd, nowMs]);

  useEffect(() => {
    if (!storeSlug || !productSlug) return;
    setCartCount(getStoreCartCount(storeSlug));
    setLoading(true);
    fetch(`${API_BASE_URL}/public/store/${storeSlug}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Produk tidak ditemukan');
        const found = (json.store?.items || []).find((i: any) => i.slug === productSlug);
        if (!found) throw new Error('Produk tidak ditemukan atau sudah dinonaktifkan');
        setProduct({
          ...found,
          merchantName: json.store.merchantName || 'Toko KitaPay'
        });
      })
      .catch((err) => setError(err.message || 'Gagal memuat detail produk'))
      .finally(() => setLoading(false));
  }, [storeSlug, productSlug]);

  useEffect(() => {
    if (!txId || txStatus === 'PAID' || !product) return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/public/pay/${product.slug}/delivery?txId=${txId}`);
        const json = await res.json();
        if (json?.paid) {
          setTxStatus('PAID');
          if (json.digitalContent) setDigitalContent(json.digitalContent);
        }
      } catch {}
    }, 3000);
    return () => clearInterval(timer);
  }, [txId, txStatus, product]);

  const handleAddToCart = () => {
    if (!product || product.stock === 0) return;
    const inCart = getStoreCart(storeSlug).find((c) => c.slug === product.slug)?.qty || 0;
    if (product.stock !== null && product.stock !== undefined && inCart >= product.stock) {
      toast.error(`Stok "${product.title}" hanya tersisa ${product.stock}`);
      return;
    }
    if (product.maxQtyPerCheckout && inCart >= product.maxQtyPerCheckout) {
      toast.error(`Maksimal pembelian "${product.title}" adalah ${product.maxQtyPerCheckout} pcs per checkout`);
      return;
    }
    const updated = addToStoreCart(storeSlug, {
      slug: product.slug,
      title: product.title,
      price: product.price,
      chargeFeeToCustomer: product.chargeFeeToCustomer,
      thumbnailUrl: product.thumbnailUrl,
      stock: product.stock,
      maxQtyPerCheckout: product.maxQtyPerCheckout
    });
    setCartCount(updated.reduce((s, i) => s + i.qty, 0));
    toast.success(`${product.title} ditambahkan ke keranjang`);
  };

  const handleShare = () => {
    if (typeof window !== 'undefined') {
      navigator.clipboard.writeText(window.location.href);
      toast.info('Link produk disalin ke clipboard');
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;
    setCreating(true);
    setCheckoutError('');
    try {
      const res = await fetch(`${API_BASE_URL}/public/pay/${product.slug}/checkout`, {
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
      <div className="min-h-screen bg-slate-50 pb-28">
        <div className="max-w-lg mx-auto bg-white min-h-screen flex flex-col">
          {/* Top Nav Bar Skeleton */}
          <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between animate-pulse">
            <div className="h-5 w-36 bg-slate-200 rounded" />
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-slate-100" />
              <div className="w-8 h-8 rounded-full bg-slate-100" />
            </div>
          </div>

          {/* Product Image Skeleton */}
          <div className="w-full h-72 sm:h-80 bg-slate-100 border-b border-slate-100 animate-pulse" />

          {/* Product Info Skeleton */}
          <div className="p-5 space-y-5 flex-1 animate-pulse">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="h-5 w-48 bg-slate-200 rounded" />
                <div className="h-4 w-20 bg-slate-100 rounded-full" />
              </div>
              <div className="space-y-1.5 items-end flex flex-col">
                <div className="h-5 w-24 bg-slate-200 rounded" />
                <div className="h-3 w-16 bg-slate-100 rounded" />
              </div>
            </div>

            <div className="space-y-2.5 border-t border-slate-100 pt-4">
              <div className="h-3 w-20 bg-slate-100 rounded" />
              <div className="h-3.5 w-full bg-slate-100 rounded" />
              <div className="h-3.5 w-5/6 bg-slate-100 rounded" />
              <div className="h-3.5 w-2/3 bg-slate-100 rounded" />
            </div>
          </div>
        </div>

        {/* Sticky Bottom Bar Skeleton */}
        <div className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200">
          <div className="max-w-lg mx-auto px-4 py-3 flex items-center gap-3">
            <div className="w-16 h-11 rounded-xl bg-slate-100 shrink-0" />
            <div className="flex-1 h-11 rounded-xl bg-slate-200" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
          <h1 className="text-lg font-bold text-slate-900">Produk Tidak Tersedia</h1>
          <p className="text-sm text-slate-500">{error || 'Produk tidak ditemukan.'}</p>
          <Link href={`/${storeSlug}`} className="inline-block text-xs font-bold text-[#00A8C6] hover:underline">
            Kembali ke Toko
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      <div className="max-w-lg mx-auto bg-white min-h-screen shadow-2xs flex flex-col">
        {/* Top Nav Bar */}
        <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white/95 backdrop-blur-xs z-20">
          <Link
            href={`/${storeSlug}`}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 hover:text-slate-900"
          >
            <ArrowLeft className="w-5 h-5" />
            <span>{product.merchantName}</span>
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleShare}
              className="p-2 rounded-full border border-slate-200 text-slate-700 hover:bg-slate-50"
              aria-label="Bagikan produk"
            >
              <ShareNetwork className="w-4 h-4" />
            </button>
            <Link
              href={`/${storeSlug}/cart`}
              className="relative p-2 rounded-full border border-slate-200 text-slate-700 hover:bg-slate-50"
              aria-label="Keranjang"
            >
              <ShoppingCart className="w-4 h-4" />
              {cartCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#00DDFD] text-slate-900 text-[10px] font-bold flex items-center justify-center">
                  {cartCount}
                </span>
              )}
            </Link>
          </div>
        </div>

        {/* Full-Width Product Image */}
        {product.thumbnailUrl ? (
          <div className="w-full h-72 sm:h-80 bg-slate-50 border-b border-slate-100 flex items-center justify-center p-4 overflow-hidden">
            <img src={product.thumbnailUrl} alt={product.title} className="max-h-full max-w-full object-contain rounded-xl" />
          </div>
        ) : (
          <div className="w-full aspect-[16/10] bg-slate-100 flex items-center justify-center text-slate-400">
            <ShoppingBag weight="duotone" className="w-16 h-16" />
          </div>
        )}

        {/* Product Info */}
        <div className="p-5 space-y-5 flex-1">
          {product.flashSaleActive && product.flashSaleEnd && new Date(product.flashSaleEnd).getTime() > nowMs && (
            <div className="rounded-2xl bg-gradient-to-r from-amber-500 to-rose-500 text-white px-4 py-2.5 flex items-center justify-between gap-2 shadow-xs">
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <Lightning weight="fill" className="w-4 h-4 text-amber-200" />
                <span>FLASH SALE BERLANGSUNG</span>
              </div>
              <span className="font-mono text-xs font-extrabold bg-black/20 px-2.5 py-1 rounded-lg">
                {formatFlashCountdown(product.flashSaleEnd, nowMs)}
              </span>
            </div>
          )}

          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <h1 className="text-lg font-bold text-slate-900 leading-snug">{product.title}</h1>
              {product.stock === 0 ? (
                <span className="inline-block text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-600">
                  Stok Habis
                </span>
              ) : product.stock !== null && product.stock !== undefined ? (
                <span className="inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">
                  Sisa Stok: {product.stock}
                </span>
              ) : (
                <span className="inline-block text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                  Stok: Unlimited
                </span>
              )}
            </div>
            <div className="text-right shrink-0">
              <div className="flex items-center justify-end gap-1.5">
                {product.discountPercent && product.discountPercent > 0 && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-600">
                    -{product.discountPercent}%
                  </span>
                )}
                <p className="text-base font-extrabold text-[#00A8C6]">
                  IDR {product.price.toLocaleString('id-ID')}
                </p>
              </div>
              {product.discountPercent && product.discountPercent > 0 && product.originalPrice && (
                <p className="text-xs text-slate-400 line-through">
                  IDR {product.originalPrice.toLocaleString('id-ID')}
                </p>
              )}
              {product.chargeFeeToCustomer && (
                <p className="text-[11px] text-slate-400">+ biaya pemrosesan Rp 1.500</p>
              )}
            </div>
          </div>

          {/* Description */}
          <div className="space-y-2 border-t border-slate-100 pt-4">
            <p className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Description</p>
            <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">
              {product.description || 'Produk digital / layanan resmi siap diproses instan melalui KitaPay.'}
            </p>
          </div>

          {/* Inline Checkout Section (No Modal Popup) */}
          {showCheckout && (
            <div id="inline-checkout" className="border-t border-slate-200 pt-5 space-y-4">
              <h2 className="text-sm font-bold text-slate-900">Checkout Instan via QRIS</h2>

              <div className="bg-slate-50 rounded-2xl p-4 space-y-1.5 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Harga Produk</span>
                  <span>Rp {product.price.toLocaleString('id-ID')}</span>
                </div>
                {product.chargeFeeToCustomer && (
                  <div className="flex justify-between text-slate-600">
                    <span>Biaya Pemrosesan</span>
                    <span>Rp {product.serviceFee.toLocaleString('id-ID')}</span>
                  </div>
                )}
                <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-slate-900">
                  <span>Total Bayar</span>
                  <span>Rp {product.totalAmount.toLocaleString('id-ID')}</span>
                </div>
              </div>

              {txStatus === 'PAID' ? (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 text-center space-y-3">
                  <CheckCircle weight="fill" className="w-11 h-11 text-emerald-600 mx-auto" />
                  <div>
                    <h3 className="font-bold text-emerald-900">Pembayaran Berhasil!</h3>
                    <p className="text-xs text-emerald-700">Terima kasih telah bertransaksi melalui KitaPay.</p>
                  </div>
                  {digitalContent && (
                    <div className="bg-white border border-emerald-200 rounded-xl p-3.5 text-left space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                        <Sparkle weight="fill" className="w-4 h-4 text-[#00DDFD]" />
                        <span>Akses Produk Digital Anda:</span>
                      </div>
                      <p className="text-xs text-slate-800 break-all whitespace-pre-wrap">{digitalContent}</p>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard.writeText(digitalContent)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-bold"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Salin Konten</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : qrString ? (
                <div className="text-center space-y-3 bg-slate-50 rounded-2xl p-5 border border-slate-200">
                  <p className="text-xs font-semibold text-slate-600 uppercase tracking-wider">Scan QRIS untuk Membayar</p>
                  <div className="inline-block p-3 bg-white border border-slate-200 rounded-2xl">
                    <QRCodeSVG value={qrString} size={200} />
                  </div>
                  <p className="text-[11px] text-slate-500">Status akan otomatis terupdate setelah pembayaran lunas.</p>
                </div>
              ) : (
                <form onSubmit={handleCheckout} className="space-y-3">
                  <input
                    type="text"
                    value={customerWhatsapp}
                    onChange={(e) => setCustomerWhatsapp(e.target.value)}
                    placeholder="Nomor WhatsApp (Opsional, misal 0812xxx)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900"
                  />
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="Email Struk (Opsional)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900"
                  />
                  {checkoutError && <p className="text-xs text-rose-600 font-medium">{checkoutError}</p>}
                  <button
                    type="submit"
                    disabled={creating}
                    className="w-full py-3 rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 disabled:opacity-50 inline-flex items-center justify-center gap-2"
                  >
                    {creating && <CircleNotch className="w-4 h-4 animate-spin" />}
                    <span>Buat QRIS Pembayaran</span>
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Sticky Bottom Bar: [+Cart] & [Buy Now] */}
      <div className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200">
        <div className="max-w-lg mx-auto px-4 py-3 flex items-center gap-3">
          <button
            type="button"
            disabled={product.stock === 0}
            onClick={handleAddToCart}
            className="px-4 py-3 rounded-xl border-2 border-[#00DDFD] text-slate-900 hover:bg-[#00DDFD]/10 font-bold text-sm inline-flex items-center gap-1 shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
            title="Tambah ke Keranjang"
          >
            <Plus weight="bold" className="w-4 h-4" />
            <ShoppingCart weight="bold" className="w-5 h-5" />
          </button>
          {product.stock === 0 ? (
            <span className="flex-1 py-3 rounded-xl bg-slate-200 text-slate-500 font-bold text-sm text-center cursor-not-allowed">
              Stok Habis
            </span>
          ) : (
            <Link
              href={`/${storeSlug}/cart?buyNow=${encodeURIComponent(product.slug)}`}
              className="flex-1 py-3 rounded-xl bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 font-bold text-sm text-center transition-colors"
            >
              Buy Now
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

