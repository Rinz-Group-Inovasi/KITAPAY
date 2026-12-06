'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import useSWR from 'swr';
import gsap from 'gsap';
import { useRouter } from 'next/navigation';
import {
  Bell,
  X,
  Check,
  ArrowDownLeft,
  CheckCircle,
  DownloadSimple,
  ShieldCheck,
  WarningCircle,
} from '@phosphor-icons/react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { API_BASE_URL, fetcher, getClientMerchantId } from '@/lib/api';
import { useAuth } from './AuthProvider';
import { prefersReducedMotion } from './MotionPrimitives';

const cn = (...inputs: (string | undefined | null | false)[]) => twMerge(clsx(inputs));

interface MerchantNotification {
  id: string;
  category: 'payment' | 'settlement' | 'payout' | 'account' | 'warning';
  title: string;
  message: string;
  href: string;
  createdAt: string;
}

interface ReadState {
  readIds: string[];
  lastReadAllAt: number;
}

// > Format Waktu Relatif Sederhana dalam Bahasa Indonesia
function formatRelativeTime(isoDate: string): string {
  const diffMs = Math.max(0, Date.now() - new Date(isoDate).getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Baru saja';
  if (mins < 60) return `${mins} mnt lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} hari lalu`;
  return new Date(isoDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

// > Ikon Kategori Notifikasi Sesuai Semantic Color DESIGN.md
function NotificationIcon({ category }: { category: MerchantNotification['category'] }) {
  if (category === 'payment') {
    return (
      <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
        <ArrowDownLeft weight="bold" className="w-4 h-4" />
      </div>
    );
  }
  if (category === 'settlement') {
    return (
      <div className="w-9 h-9 rounded-xl bg-[#00DDFD]/15 text-[#00A8C6] flex items-center justify-center shrink-0">
        <CheckCircle weight="fill" className="w-4 h-4" />
      </div>
    );
  }
  if (category === 'payout') {
    return (
      <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
        <DownloadSimple weight="duotone" className="w-4 h-4" />
      </div>
    );
  }
  if (category === 'account') {
    return (
      <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
        <ShieldCheck weight="fill" className="w-4 h-4" />
      </div>
    );
  }
  return (
    <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
      <WarningCircle weight="fill" className="w-4 h-4" />
    </div>
  );
}

// > Komponen Lonceng & Panel Notifikasi Merchant (Dropdown Desktop + Sheet Mobile)
export function NotificationBell({ isSandbox }: { isSandbox: boolean }) {
  const { user } = useAuth();
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [filterTab, setFilterTab] = useState<'all' | 'unread'>('all');
  const [readState, setReadState] = useState<ReadState>({ readIds: [], lastReadAllAt: 0 });

  const containerRef = useRef<HTMLDivElement>(null);
  const desktopPanelRef = useRef<HTMLDivElement>(null);
  const mobileSheetRef = useRef<HTMLDivElement>(null);

  const merchantId = user ? getClientMerchantId(user.id) : null;
  const env = isSandbox ? 'sandbox' : 'live';
  const storageKey = merchantId ? `kitapay_notif_read_${merchantId}_${env}` : null;

  const { data } = useSWR<{ notifications: MerchantNotification[] }>(
    merchantId && user
      ? `${API_BASE_URL}/merchant/notifications/${merchantId}?liveUserId=${user.id}&env=${env}`
      : null,
    fetcher,
    { refreshInterval: 30000 }
  );

  const notifications = data?.notifications || [];

  // Muat status dibaca per merchant & mode dari localStorage
  useEffect(() => {
    if (!storageKey || typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        setReadState({
          readIds: Array.isArray(parsed.readIds) ? parsed.readIds : [],
          lastReadAllAt: Number(parsed.lastReadAllAt || 0),
        });
      } else {
        setReadState({ readIds: [], lastReadAllAt: 0 });
      }
    } catch {
      setReadState({ readIds: [], lastReadAllAt: 0 });
    }
  }, [storageKey]);

  const persistReadState = (next: ReadState) => {
    setReadState(next);
    if (!storageKey || typeof window === 'undefined') return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {}
  };

  const isUnread = (n: MerchantNotification) => {
    if (readState.readIds.includes(n.id)) return false;
    return new Date(n.createdAt).getTime() > readState.lastReadAllAt;
  };

  const unreadCount = useMemo(
    () => notifications.filter(isUnread).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notifications, readState]
  );

  const visibleList = useMemo(
    () => (filterTab === 'unread' ? notifications.filter(isUnread) : notifications),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notifications, filterTab, readState]
  );

  const markOneRead = (id: string) => {
    if (readState.readIds.includes(id)) return;
    persistReadState({
      ...readState,
      readIds: [...readState.readIds.slice(-100), id],
    });
  };

  const markAllRead = () => {
    persistReadState({
      readIds: [],
      lastReadAllAt: Date.now(),
    });
  };

  // Tutup dropdown desktop saat klik di luar
  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (window.innerWidth < 640) return;
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen]);

  // Animasi GSAP saat panel dibuka
  useEffect(() => {
    if (!isOpen || prefersReducedMotion()) return;
    if (window.innerWidth >= 640 && desktopPanelRef.current) {
      gsap.fromTo(
        desktopPanelRef.current,
        { opacity: 0, y: -8, scale: 0.98 },
        { opacity: 1, y: 0, scale: 1, duration: 0.2, ease: 'power2.out', clearProps: 'transform,opacity' }
      );
    } else if (window.innerWidth < 640 && mobileSheetRef.current) {
      gsap.fromTo(
        mobileSheetRef.current,
        { opacity: 0, y: 36 },
        { opacity: 1, y: 0, duration: 0.25, ease: 'power3.out', clearProps: 'transform,opacity' }
      );
    }
  }, [isOpen]);

  const handleItemClick = (n: MerchantNotification) => {
    markOneRead(n.id);
    setIsOpen(false);
    router.push(n.href);
  };

  const panelBody = (
    <div className="flex flex-col h-full sm:h-auto sm:max-h-[440px]">
      {/* Header Panel */}
      <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-bold text-slate-900">Notifikasi</h3>
          {unreadCount > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 text-[11px] font-bold">
              {unreadCount} baru
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllRead}
              className="text-[11px] font-semibold text-[#00A8C6] hover:text-slate-900 px-2 py-1 rounded-lg hover:bg-slate-50 transition-colors flex items-center gap-1 cursor-pointer"
            >
              <Check weight="bold" className="w-3.5 h-3.5" />
              <span>Tandai dibaca</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="sm:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            aria-label="Tutup notifikasi"
          >
            <X weight="bold" className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="px-4 py-2 border-b border-slate-100 flex items-center gap-1.5 shrink-0 bg-slate-50/50">
        <button
          type="button"
          onClick={() => setFilterTab('all')}
          className={cn(
            'px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer',
            filterTab === 'all' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-200/70'
          )}
        >
          Semua
        </button>
        <button
          type="button"
          onClick={() => setFilterTab('unread')}
          className={cn(
            'px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer',
            filterTab === 'unread' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-200/70'
          )}
        >
          Belum Dibaca ({unreadCount})
        </button>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100" data-lenis-prevent="true">
        {visibleList.length === 0 ? (
          <div className="py-12 px-6 text-center">
            <Bell weight="duotone" className="w-9 h-9 text-slate-300 mx-auto mb-2" />
            <p className="text-xs font-semibold text-slate-600">
              {filterTab === 'unread' ? 'Semua notifikasi udah dibaca' : 'Belum ada kabar baru, nih.'}
            </p>
            <p className="text-[11px] text-slate-400 mt-1">
              Info pembayaran masuk, saldo cair, dan status akun kamu bakal muncul di sini.
            </p>
          </div>
        ) : (
          visibleList.map((n) => {
            const unread = isUnread(n);
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => handleItemClick(n)}
                className={cn(
                  'w-full text-left px-4 py-3 flex items-start gap-3 transition-colors hover:bg-slate-50 cursor-pointer',
                  unread && 'bg-[#00DDFD]/5'
                )}
              >
                <NotificationIcon category={n.category} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <p className={cn('text-xs text-slate-900 truncate', unread ? 'font-bold' : 'font-semibold')}>
                      {n.title}
                    </p>
                    {unread && <span className="w-2 h-2 rounded-full bg-[#00DDFD] shrink-0 mt-1" />}
                  </div>
                  <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5 leading-relaxed">
                    {n.message}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-1 font-medium">
                    {formatRelativeTime(n.createdAt)}
                  </p>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        aria-label="Notifikasi"
        onClick={() => setIsOpen((prev) => !prev)}
        className="relative min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-[#00A8C6] transition-colors rounded-full hover:bg-slate-50 cursor-pointer"
      >
        <Bell weight={isOpen ? 'fill' : 'regular'} className="w-5 h-5" />
        {unreadCount > 0 && (
          <span className="absolute top-1.5 right-1.5 min-w-[17px] h-[17px] px-1 bg-rose-500 text-white text-[10px] font-bold rounded-full border-2 border-white flex items-center justify-center leading-none">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* Desktop Dropdown */}
      {isOpen && (
        <div
          ref={desktopPanelRef}
          className="hidden sm:block absolute right-0 mt-2 w-96 bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden z-120"
        >
          {panelBody}
        </div>
      )}

      {/* > Panel Notifikasi Layar Penuh Khusus Mobile */}
      {isOpen && typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={mobileSheetRef}
            data-lenis-prevent="true"
            className="sm:hidden fixed inset-0 z-[9999] bg-white flex flex-col overscroll-contain pb-[env(safe-area-inset-bottom)]"
          >
            {panelBody}
          </div>,
          document.body
        )}
    </div>
  );
}

