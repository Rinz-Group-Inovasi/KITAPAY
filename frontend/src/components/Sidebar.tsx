'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  SquaresFour,
  FileText,
  Receipt,
  ChartLineUp,
  DownloadSimple,
  Bank,
  ShieldCheck,
  BookOpen,
  Key,
  User,
  Headset,
  WhatsappLogo,
  LinkSimple,
  CaretDown,
  GearSix,
  PlugsConnected,
} from '@phosphor-icons/react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

const cn = (...inputs: (string | undefined | null | false)[]) => twMerge(clsx(inputs));

export interface NavItem {
  name: string;
  href: string;
  icon: React.ComponentType<any>;
}

export interface NavGroup {
  id: string;
  name: string;
  icon: React.ComponentType<any>;
  items: NavItem[];
}

// > Menu Utama Ringkas (Menu Inti + KitaOrder & Support Langsung Terlihat)
export const DASHBOARD_MAIN_LINKS: NavItem[] = [
  { name: 'Dashboard', href: '/dashboard', icon: SquaresFour },
  { name: 'Transaksi', href: '/dashboard/transactions', icon: ChartLineUp },
  { name: 'Invoice', href: '/dashboard/invoice', icon: Receipt },
  { name: 'KitaLink', href: '/dashboard/payment-links', icon: LinkSimple },
  { name: 'KitaOrder (WhatsApp)', href: '/dashboard/kitaorder', icon: WhatsappLogo },
  { name: 'Penarikan', href: '/dashboard/withdraw', icon: DownloadSimple },
  { name: 'Support', href: '/dashboard/support', icon: Headset },
];

// > Menu Pelengkap Dikelompokkan dalam Dropdown agar Tampilan Tetap Ringkas
export const DASHBOARD_DROPDOWN_GROUPS: NavGroup[] = [
  {
    id: 'account',
    name: 'Akun & Verifikasi',
    icon: GearSix,
    items: [
      { name: 'Rekening Bank', href: '/dashboard/bank-accounts', icon: Bank },
      { name: 'KYC', href: '/dashboard/kyc', icon: ShieldCheck },
      { name: 'Pengaturan Profil', href: '/dashboard/profile', icon: User },
    ],
  },
  {
    id: 'integrations',
    name: 'Developer',
    icon: PlugsConnected,
    items: [
      { name: 'API Keys', href: '/dashboard/api-keys', icon: Key },
      { name: 'Webhook Log', href: '/dashboard/webhooks', icon: FileText },
      { name: 'Panduan', href: '/docs', icon: BookOpen },
    ],
  },
];

// > Komponen Daftar Navigasi Ringkas dengan Dropdown (Dipakai di Sidebar Desktop & Sheet Mobile)
export function CompactNavList({
  isSandbox = false,
  onNavigate,
  mobile = false,
}: {
  isSandbox?: boolean;
  onNavigate?: () => void;
  mobile?: boolean;
}) {
  const pathname = usePathname();
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  // Otomatis buka dropdown jika halaman aktif berada di dalamnya
  useEffect(() => {
    const activeGroup = DASHBOARD_DROPDOWN_GROUPS.find((g) =>
      g.items.some((item) => pathname === item.href)
    );
    if (activeGroup) {
      setOpenGroups((prev) => ({ ...prev, [activeGroup.id]: true }));
    }
  }, [pathname]);

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const activeColor = isSandbox
    ? 'bg-orange-500/10 text-orange-500'
    : 'bg-[#00DDFD]/10 text-[#00A8C6]';

  return (
    <div className="space-y-1.5">
      {DASHBOARD_MAIN_LINKS.map((link) => {
        const isActive = pathname === link.href;
        const Icon = link.icon;
        return (
          <Link
            key={link.href}
            href={link.href}
            data-mobile-nav-item={mobile ? '' : undefined}
            onClick={onNavigate}
            className={cn(
              'flex items-center space-x-3 px-3.5 py-2.5 rounded-xl font-semibold transition-colors',
              mobile ? 'text-base py-3' : 'text-sm',
              isActive ? activeColor : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            )}
          >
            <Icon weight={isActive ? 'fill' : 'duotone'} className="w-5 h-5 shrink-0" />
            <span>{link.name}</span>
          </Link>
        );
      })}

      <div className="pt-2 mt-2 border-t border-slate-100 space-y-1.5">
        {DASHBOARD_DROPDOWN_GROUPS.map((group) => {
          const GroupIcon = group.icon;
          const hasActiveChild = group.items.some((item) => pathname === item.href);
          const isOpen = Boolean(openGroups[group.id]);

          return (
            <div key={group.id} data-mobile-nav-item={mobile ? '' : undefined}>
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                className={cn(
                  'w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl font-semibold transition-colors cursor-pointer',
                  mobile ? 'text-base py-3' : 'text-sm',
                  hasActiveChild
                    ? 'text-slate-900 bg-slate-50'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                )}
              >
                <span className="flex items-center space-x-3">
                  <GroupIcon weight="duotone" className="w-5 h-5 shrink-0 text-slate-500" />
                  <span>{group.name}</span>
                </span>
                <CaretDown
                  weight="bold"
                  className={cn(
                    'w-4 h-4 text-slate-400 transition-transform duration-200',
                    isOpen && 'rotate-180'
                  )}
                />
              </button>

              {isOpen && (
                <div className="mt-1 ml-4 pl-3 border-l border-slate-200 space-y-1">
                  {group.items.map((item) => {
                    const isActive = pathname === item.href;
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={onNavigate}
                        className={cn(
                          'flex items-center space-x-3 px-3 py-2 rounded-xl font-medium transition-colors',
                          mobile ? 'text-sm py-2.5' : 'text-[13px]',
                          isActive
                            ? activeColor
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                        )}
                      >
                        <Icon weight={isActive ? 'fill' : 'duotone'} className="w-4 h-4 shrink-0" />
                        <span>{item.name}</span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Sidebar({ isSandbox = false }: { isSandbox?: boolean }) {
  return (
    <aside className="w-64 bg-white border-r border-slate-200 hidden md:flex md:flex-col shrink-0 sticky top-0 h-screen">
      <div className="h-16 flex items-center px-6 border-b border-slate-100 shrink-0">
        <Link href="/dashboard" className="flex items-center gap-2">
          <img src="/KitaPay Emblem.png" alt="KitaPay Emblem" className="h-9 w-auto object-contain" />
        </Link>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-4 py-4 overflow-y-auto pb-10" data-lenis-prevent="true">
        <CompactNavList isSandbox={isSandbox} />
      </nav>
    </aside>
  );
}
