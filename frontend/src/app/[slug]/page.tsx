'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import gsap from 'gsap';
import {
  ShieldCheck, CircleNotch, ShoppingBag, MagnifyingGlass,
  WhatsappLogo, TiktokLogo, InstagramLogo, TelegramLogo, ShoppingCart, Plus, Lightning, CheckCircle, Globe, ArrowUpRight
} from '@phosphor-icons/react';
import { API_BASE_URL } from '@/lib/api';
import { addToStoreCart, getStoreCart, getStoreCartCount } from '@/lib/storeCart';
import { useToast } from '@/components/ToastProvider';

interface StoreProduct {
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
  thumbnailUrl?: string;
  hasDigitalContent?: boolean;
}

interface SocialProofItem {
  buyerLabel: string;
  productTitle: string;
  createdAt: string;
}

interface StoreData {
  merchantName: string;
  storeSlug: string;
  bannerUrl?: string;
  avatarUrl?: string;
  bio?: string;
  theme?: 'light' | 'dark' | 'gradient';
  showSocialProof?: boolean;
  isVerified?: boolean;
  hideWatermark?: boolean;
  socialProofs?: SocialProofItem[];
  socials?: {
    whatsapp?: string;
    tiktok?: string;
    instagram?: string;
    telegram?: string;
    customLinks?: Array<{
      id?: string;
      title: string;
      url: string;
      icon?: string;
    }>;
  };
  items: StoreProduct[];
}

function formatCountdown(endIso: string, nowMs: number): string {
  const diff = Math.max(0, Math.floor((new Date(endIso).getTime() - nowMs) / 1000));
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return d > 0 ? `${d}h ${pad(h)}j:${pad(m)}m:${pad(s)}d` : `${pad(h)}j:${pad(m)}m:${pad(s)}d`;
}

function normalizeSocialUrl(type: 'whatsapp' | 'tiktok' | 'instagram' | 'telegram', raw: string): string {
  const val = raw.trim();
  if (!val) return '';
  if (val.startsWith('http://') || val.startsWith('https://')) return val;
  const cleanHandle = val.replace(/^@/, '');
  if (type === 'whatsapp') {
    let digits = val.replace(/\D/g, '');
    if (digits.startsWith('0')) digits = '62' + digits.slice(1);
    return `https://wa.me/${digits}`;
  }
  if (type === 'tiktok') return `https://www.tiktok.com/@${cleanHandle}`;
  if (type === 'instagram') return `https://www.instagram.com/${cleanHandle}`;
  return `https://t.me/${cleanHandle}`;
}

export default function PublicStorePage() {
  const params = useParams<{ slug: string }>();
  const slug = params?.slug;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [store, setStore] = useState<StoreData | null>(null);
  const [search, setSearch] = useState('');
  const [catalogTab, setCatalogTab] = useState<'all' | 'flash_sale'>('all');
  const [cartCount, setCartCount] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [proofIdx, setProofIdx] = useState(0);
  const [proofVisible, setProofVisible] = useState(false);
  const storeRootRef = useRef<HTMLDivElement>(null);
  const productListRef = useRef<HTMLDivElement>(null);
  const hasAnimatedEntrance = useRef(false);
  const toast = useToast();

  // Opsi 2B: GSAP entrance stagger (banner -> profil -> pill chips)
  useEffect(() => {
    if (loading || !store || hasAnimatedEntrance.current || !storeRootRef.current) return;
    hasAnimatedEntrance.current = true;
    const ctx = gsap.context(() => {
      gsap.from('.kl-hero', {
        y: 16,
        opacity: 0,
        duration: 0.45,
        stagger: 0.08,
        ease: 'power2.out',
        clearProps: 'transform,opacity'
      });
      gsap.from('.kl-chip', {
        scale: 0.9,
        opacity: 0,
        duration: 0.3,
        stagger: 0.04,
        delay: 0.15,
        ease: 'back.out(1.4)',
        clearProps: 'transform,opacity'
      });
    }, storeRootRef);
    return () => ctx.revert();
  }, [loading, store]);

  // Opsi 2B: GSAP stagger on initial product list & tab switch
  useEffect(() => {
    if (loading || !store || !productListRef.current) return;
    const ctx = gsap.context(() => {
      gsap.from('.kl-card', {
        y: 16,
        opacity: 0,
        duration: 0.36,
        stagger: 0.05,
        ease: 'power2.out',
        clearProps: 'transform,opacity'
      });
    }, productListRef);
    return () => ctx.revert();
  }, [loading, store?.storeSlug, catalogTab]);

  useEffect(() => {
    const hasFlash = store?.items?.some((i) => i.flashSaleActive);
    if (!hasFlash) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [store]);

  // Auto-refresh store data as soon as any active Flash Sale expires
  useEffect(() => {
    if (!slug || !store) return;
    const expired = store.items.some(
      (i) => i.flashSaleActive && i.flashSaleEnd && new Date(i.flashSaleEnd).getTime() <= nowMs
    );
    if (!expired) return;
    fetch(`${API_BASE_URL}/public/store/${slug}`)
      .then((res) => res.json())
      .then((json) => {
        if (json?.store) {
          setStore(json.store);
          if (!json.store.items?.some((i: StoreProduct) => i.flashSaleActive)) {
            setCatalogTab('all');
          }
        }
      })
      .catch(() => {});
  }, [slug, store, nowMs]);

  useEffect(() => {
    const proofs = store?.socialProofs || [];
    if (!store?.showSocialProof || proofs.length === 0) return;
    let hideTimer: ReturnType<typeof setTimeout>;
    const showNext = () => {
      setProofVisible(true);
      hideTimer = setTimeout(() => {
        setProofVisible(false);
        setProofIdx((prev) => (prev + 1) % proofs.length);
      }, 4500);
    };
    const initial = setTimeout(showNext, 2000);
    const loop = setInterval(showNext, 8000);
    return () => {
      clearTimeout(initial);
      clearTimeout(hideTimer);
      clearInterval(loop);
    };
  }, [store]);

  useEffect(() => {
    if (!slug) return;
    setCartCount(getStoreCartCount(slug));
    setLoading(true);
    fetch(`${API_BASE_URL}/public/store/${slug}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Toko tidak ditemukan');
        setStore(json.store);
        setCartCount(getStoreCartCount(json.store.storeSlug || slug));
      })
      .catch((err) => setError(err.message || 'Gagal memuat toko'))
      .finally(() => setLoading(false));
  }, [slug]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!store) return [];
    if (!q) return store.items;
    return store.items.filter(
      (i) => i.title.toLowerCase().includes(q) || i.description.toLowerCase().includes(q)
    );
  }, [store, search]);

  const isItemFlashActive = (item: StoreProduct) =>
    Boolean(item.flashSaleActive && item.flashSaleEnd && new Date(item.flashSaleEnd).getTime() > nowMs);

  const flashSaleItems = useMemo(
    () => filteredItems.filter((i) => i.flashSaleActive && i.flashSaleEnd && new Date(i.flashSaleEnd).getTime() > nowMs),
    [filteredItems, nowMs]
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-white pb-12">
        {/* Sticky Top Header Bar Skeleton */}
        <div className="sticky top-0 z-20 bg-white/95 border-b border-slate-100">
          <div className="max-w-lg mx-auto px-4 py-2.5 flex items-center gap-2.5 animate-pulse">
            <div className="flex-1 h-9 rounded-xl bg-slate-100" />
            <div className="w-8 h-8 rounded-full bg-slate-100 shrink-0" />
          </div>
        </div>

        <div className="max-w-lg mx-auto px-4 pt-2 space-y-5 animate-pulse">
          {/* Banner + Overlapping Avatar Skeleton */}
          <div>
            <div className="w-full aspect-[2/1] rounded-3xl bg-slate-200" />
            <div className="-mt-11 flex justify-center relative z-10">
              <div className="w-22 h-22 rounded-full border-4 border-white bg-slate-200" />
            </div>
          </div>

          {/* Store Name, Handle, Bio, Socials & Pill Chips Skeleton */}
          <div className="flex flex-col items-center space-y-2.5">
            <div className="h-5 w-40 bg-slate-200 rounded-lg" />
            <div className="h-3 w-28 bg-slate-100 rounded" />
            <div className="h-3 w-52 bg-slate-100 rounded" />
            <div className="flex items-center gap-4 pt-1">
              {[1, 2, 3].map((n) => (
                <div key={n} className="w-9 h-9 rounded-full bg-slate-100" />
              ))}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <div className="h-7 w-24 rounded-full bg-slate-100" />
              <div className="h-7 w-28 rounded-full bg-slate-100" />
            </div>
          </div>

          {/* Product Cards Skeleton */}
          <div className="space-y-3 pt-1">
            {[1, 2, 3].map((n) => (
              <div key={n} className="rounded-2xl border border-slate-200 p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="w-14 h-14 rounded-xl bg-slate-200 shrink-0" />
                  <div className="space-y-2 flex-1">
                    <div className="flex items-center gap-1.5">
                      <div className="h-4 w-32 bg-slate-200 rounded" />
                      <div className="h-4 w-14 bg-slate-100 rounded" />
                    </div>
                    <div className="h-3 w-40 bg-slate-100 rounded" />
                    <div className="h-3.5 w-20 bg-slate-200 rounded" />
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="w-9 h-8 rounded-xl bg-slate-100" />
                  <div className="w-14 h-8 rounded-xl bg-slate-200" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error || !store) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
          <h1 className="text-lg font-bold text-slate-900">Toko Tidak Tersedia</h1>
          <p className="text-sm text-slate-500">{error || 'Halaman toko tidak ditemukan.'}</p>
        </div>
      </div>
    );
  }

  const theme = store.theme || 'light';
  const pageBg =
    theme === 'dark'
      ? 'bg-slate-950 text-white'
      : theme === 'gradient'
        ? 'bg-linear-to-b from-sky-50 via-white to-white text-slate-900'
        : 'bg-white text-slate-900';

  const cardBg =
    theme === 'dark'
      ? 'bg-slate-900 border-slate-800 hover:border-[#00DDFD] text-white'
      : 'bg-white border-slate-200/80 hover:border-[#00DDFD] text-slate-900 shadow-2xs';

  const subText = theme === 'dark' ? 'text-slate-400' : 'text-slate-500';
  const initial = store.merchantName.trim().charAt(0).toUpperCase() || 'K';

  const socials = [
    { key: 'whatsapp' as const, url: store.socials?.whatsapp, icon: WhatsappLogo, label: 'WhatsApp' },
    { key: 'tiktok' as const, url: store.socials?.tiktok, icon: TiktokLogo, label: 'TikTok' },
    { key: 'instagram' as const, url: store.socials?.instagram, icon: InstagramLogo, label: 'Instagram' },
    { key: 'telegram' as const, url: store.socials?.telegram, icon: TelegramLogo, label: 'Telegram' }
  ].filter((s) => Boolean(s.url && s.url.trim()));

  const renderProductCard = (item: StoreProduct) => {
    const soldOut = item.stock === 0;
    const disc = item.discountPercent || 0;
    return (
      <div
        key={item.id}
        className={`kl-card w-full text-left rounded-2xl border p-3.5 transition-all duration-200 active:scale-[0.99] flex items-center justify-between gap-3 ${cardBg} ${soldOut ? 'opacity-65' : ''}`}
      >
        <Link
          href={`/${slug}/p/${item.slug}`}
          className="flex items-center gap-3.5 min-w-0 flex-1"
        >
          {item.thumbnailUrl ? (
            <img
              src={item.thumbnailUrl}
              alt={item.title}
              className="w-14 h-14 rounded-xl object-cover shrink-0 border border-slate-200/40"
            />
          ) : (
            <div className="w-14 h-14 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
              <ShoppingBag weight="duotone" className="w-6 h-6" />
            </div>
          )}
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="font-semibold text-sm truncate">{item.title}</h2>
              {isItemFlashActive(item) && item.flashSaleEnd && (
                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 shrink-0">
                  <Lightning weight="fill" className="w-3 h-3 text-amber-500" />
                  <span>{formatCountdown(item.flashSaleEnd, nowMs)}</span>
                </span>
              )}
              {soldOut ? (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-600 shrink-0">
                  Stok Habis
                </span>
              ) : item.stock !== null && item.stock !== undefined ? (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 shrink-0">
                  Stok: {item.stock}
                </span>
              ) : (
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 shrink-0">
                  Stok: Unlimited
                </span>
              )}
            </div>
            {item.description && (
              <p className={`text-xs line-clamp-1 ${subText}`}>{item.description}</p>
            )}
            <div className="flex items-center gap-1.5 flex-wrap">
              <p className="text-xs font-bold text-[#00A8C6]">
                Rp {item.price.toLocaleString('id-ID')}
              </p>
              {disc > 0 && item.originalPrice && (
                <>
                  <span className="text-[11px] text-slate-400 line-through">
                    Rp {item.originalPrice.toLocaleString('id-ID')}
                  </span>
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-600">
                    -{disc}%
                  </span>
                </>
              )}
            </div>
          </div>
        </Link>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={soldOut}
            onClick={() => {
              const inCart = getStoreCart(String(slug)).find((c) => c.slug === item.slug)?.qty || 0;
              if (item.stock !== null && item.stock !== undefined && inCart >= item.stock) {
                toast.error(`Stok "${item.title}" hanya tersisa ${item.stock}`);
                return;
              }
              if (item.maxQtyPerCheckout && inCart >= item.maxQtyPerCheckout) {
                toast.error(`Maksimal pembelian "${item.title}" adalah ${item.maxQtyPerCheckout} pcs per checkout`);
                return;
              }
              const updated = addToStoreCart(String(slug), {
                slug: item.slug,
                title: item.title,
                price: item.price,
                chargeFeeToCustomer: item.chargeFeeToCustomer,
                thumbnailUrl: item.thumbnailUrl,
                stock: item.stock,
                maxQtyPerCheckout: item.maxQtyPerCheckout
              });
              setCartCount(updated.reduce((s, i) => s + i.qty, 0));
              toast.success(`${item.title} ditambahkan ke keranjang`);
            }}
            className="p-2 rounded-xl border border-[#00DDFD] text-slate-800 hover:bg-[#00DDFD]/15 transition-colors inline-flex items-center gap-0.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Tambah ke Keranjang"
          >
            <Plus weight="bold" className="w-3 h-3" />
            <ShoppingCart weight="bold" className="w-4 h-4" />
          </button>
          {soldOut ? (
            <span className="px-3.5 py-2 rounded-xl bg-slate-200 text-slate-500 text-xs font-bold cursor-not-allowed">
              Habis
            </span>
          ) : (
            <Link
              href={`/${slug}/cart?buyNow=${encodeURIComponent(item.slug)}`}
              className="kitalink-shimmer-wrap px-3.5 py-2 rounded-xl bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 text-xs font-bold transition-all active:scale-95"
            >
              Beli
            </Link>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className={`min-h-screen ${pageBg} pb-12`}>
      {/* Sticky Top Header Bar with Search + Cart Icon */}
      <div className={`sticky top-0 z-20 backdrop-blur-xs border-b ${theme === 'dark' ? 'bg-slate-950/90 border-slate-900' : 'bg-white/95 border-slate-100'}`}>
        <div className="max-w-lg mx-auto px-4 py-2.5 flex items-center gap-2.5">
          {store.items.length > 0 ? (
            <div className="relative flex-1 min-w-0">
              <MagnifyingGlass className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${subText}`} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Cari di ${store.merchantName}...`}
                className={`w-full pl-9 pr-3 py-2 rounded-xl border text-xs focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40 ${
                  theme === 'dark'
                    ? 'bg-slate-900 border-slate-800 text-white placeholder:text-slate-500'
                    : 'bg-slate-50 border-slate-200 text-slate-900'
                }`}
              />
            </div>
          ) : (
            <span className={`text-xs font-semibold flex-1 ${subText}`}>@{store.storeSlug}</span>
          )}
          <Link
            href={`/${slug}/cart`}
            className={`relative p-2 rounded-full border transition-colors shrink-0 ${
              theme === 'dark' ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
            }`}
            aria-label="Keranjang Belanja"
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

      <div ref={storeRootRef} className="max-w-lg mx-auto px-4 pt-2 space-y-5">
        {/* Banner + Overlapping Avatar */}
        <div className="kl-hero">
          {store.bannerUrl ? (
            <div className="w-full aspect-[2/1] rounded-3xl overflow-hidden border border-slate-200/40 shadow-2xs">
              <img src={store.bannerUrl} alt={store.merchantName} className="w-full h-full object-cover" />
            </div>
          ) : (
            <div className="w-full aspect-[2.4/1] rounded-3xl bg-slate-100 border border-slate-200 flex items-center justify-center">
              <span className="text-xl font-bold tracking-tight text-slate-700">{store.merchantName}</span>
            </div>
          )}

          <div className="-mt-11 flex justify-center relative z-10">
            {store.avatarUrl ? (
              <img
                src={store.avatarUrl}
                alt={store.merchantName}
                className="w-22 h-22 rounded-full object-cover border-4 border-white shadow-sm bg-white"
              />
            ) : (
              <div className="w-22 h-22 rounded-full border-4 border-white shadow-sm bg-[#00DDFD]/15 text-slate-900 font-bold text-2xl flex items-center justify-center">
                {initial}
              </div>
            )}
          </div>
        </div>

        {/* Store Name, Bio & Social Icons */}
        <div className="kl-hero text-center space-y-2">
          <div className="inline-flex items-center gap-1.5">
            <h1 className="text-lg font-bold">{store.merchantName}</h1>
            {store.isVerified && (
              <ShieldCheck weight="fill" className="w-5 h-5 text-[#00DDFD] animate-kitalink-pulse-soft" />
            )}
          </div>
          <p className={`text-[11px] font-medium ${subText}`}>@{store.storeSlug}</p>
          {store.bio && <p className={`text-xs max-w-sm mx-auto ${subText}`}>{store.bio}</p>}

          {socials.length > 0 && (
            <div className="flex items-center justify-center gap-4 pt-1">
              {socials.map((s) => {
                const Icon = s.icon;
                return (
                  <a
                    key={s.key}
                    href={normalizeSocialUrl(s.key, s.url || '')}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={s.label}
                    className={`p-2 rounded-full transition-transform hover:scale-110 ${
                      theme === 'dark' ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-800'
                    }`}
                  >
                    <Icon weight="fill" className="w-5 h-5" />
                  </a>
                );
              })}
            </div>
          )}

          {Array.isArray(store.socials?.customLinks) && store.socials.customLinks.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1.5">
              {store.socials.customLinks.map((cl, idx) => (
                <a
                  key={cl.id || idx}
                  href={cl.url}
                  target="_blank"
                  rel="noreferrer"
                  className={`kl-chip inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-all hover:border-[#00DDFD] active:scale-95 ${
                    theme === 'dark'
                      ? 'bg-slate-900 border-slate-800 text-slate-200'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5 text-[#00A8C6] shrink-0" />
                  <span className="truncate max-w-[160px]">{cl.title}</span>
                  <ArrowUpRight weight="bold" className="w-3 h-3 opacity-60 shrink-0" />
                </a>
              ))}
            </div>
          )}
        </div>

        {/* Flash Sale + Catalog Tabs */}
        {flashSaleItems.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCatalogTab('all')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors ${
                catalogTab === 'all'
                  ? 'bg-slate-900 text-white'
                  : theme === 'dark' ? 'bg-slate-900/60 text-slate-400 border border-slate-800' : 'bg-slate-100 text-slate-600'
              }`}
            >
              Semua ({filteredItems.length})
            </button>
            <button
              type="button"
              onClick={() => setCatalogTab('flash_sale')}
              className={`inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors ${
                catalogTab === 'flash_sale'
                  ? 'bg-gradient-to-r from-amber-500 to-rose-500 text-white shadow-xs'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              <Lightning weight="fill" className="w-3.5 h-3.5" />
              <span>Flash Sale ({flashSaleItems.length})</span>
            </button>
          </div>
        )}

        {/* Product List: Stable min-height so searching never shifts the layout above */}
        <div ref={productListRef} className="min-h-[320px] space-y-5">
          {filteredItems.length === 0 ? (
            <div className={`rounded-2xl border p-8 text-center text-sm ${cardBg}`}>
              {store.items.length === 0 ? 'Belum ada produk aktif di toko ini.' : 'Produk tidak ditemukan.'}
            </div>
          ) : catalogTab === 'flash_sale' ? (
            <div className="space-y-3">
              {flashSaleItems.map(renderProductCard)}
            </div>
          ) : (
            <>
              {flashSaleItems.length > 0 && (
                <div className={`rounded-2xl border p-3.5 space-y-3 ${theme === 'dark' ? 'border-amber-500/40 bg-amber-950/20' : 'border-amber-200 bg-amber-50/40'}`}>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-700">
                      <Lightning weight="fill" className="w-4 h-4 text-amber-500" />
                      <span>FLASH SALE</span>
                    </span>
                    <span className="text-[11px] font-semibold text-rose-600">Promo Terbatas!</span>
                  </div>
                  <div className="space-y-2.5">
                    {flashSaleItems.map(renderProductCard)}
                  </div>
                </div>
              )}

              <div className="space-y-3">
                {flashSaleItems.length > 0 && (
                  <p className={`text-[11px] font-bold uppercase tracking-wider px-1 ${subText}`}>Semua Produk</p>
                )}
                {filteredItems.map(renderProductCard)}
              </div>
            </>
          )}
        </div>

        {!store.hideWatermark && (
          <div className={`text-center pt-4 space-y-0.5 ${subText}`}>
            <p className="text-[11px]">
              Powered by <strong>KitaLink</strong>
            </p>
            <p className="text-[11px] font-bold italic">
              #TanpaMinimum #TransaksiBeres
            </p>
          </div>
        )}
      </div>

      {/* Social Proof Floating Notification */}
      {store.showSocialProof && store.socialProofs && store.socialProofs.length > 0 && proofVisible && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-sm bg-white/95 backdrop-blur-sm border border-slate-200 shadow-lg rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5 animate-in fade-in slide-in-from-top-2 duration-300">
          <CheckCircle weight="fill" className="w-5 h-5 text-emerald-500 shrink-0" />
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-slate-800 truncate">
              {store.socialProofs[proofIdx % store.socialProofs.length].buyerLabel} baru saja membeli
            </p>
            <p className="text-[11px] text-[#00A8C6] font-semibold truncate">
              {store.socialProofs[proofIdx % store.socialProofs.length].productTitle}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
