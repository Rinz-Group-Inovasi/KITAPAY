'use client';

import React, { useState, useEffect, useRef } from 'react';
import gsap from 'gsap';
import { CaretDown, User as UserIcon, SignOut, List, X, SquaresFour, ChartLineUp, LinkSimple, DownloadSimple } from '@phosphor-icons/react';
import { EnvToggle } from '@/components/EnvToggle';
import { NotificationBell } from '@/components/NotificationBell';
import { useAuth } from '@/components/AuthProvider';
import { getClientMerchantId } from '@/lib/api';
import { useRouter, usePathname } from 'next/navigation';
import { DASHBOARD_MAIN_LINKS, CompactNavList } from './Sidebar';
import { prefersReducedMotion } from './MotionPrimitives';
import Link from 'next/link';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

const cn = (...inputs: (string | undefined | null | false)[]) => twMerge(clsx(inputs));

interface TopbarProps {
  initialIsSandbox: boolean;
  kycStatus: string;
  defaultName: string;
}

export function Topbar({ initialIsSandbox, kycStatus, defaultName }: TopbarProps) {
  const { user, signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [displayName, setDisplayName] = useState(defaultName);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMobileMenuRendered, setIsMobileMenuRendered] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const mobileSheetRef = useRef<HTMLDivElement>(null);

  // > Animasi Buka/Tutup Menu Lengkap Mobile dengan GSAP
  useEffect(() => {
    if (isMobileMenuOpen) {
      setIsMobileMenuRendered(true);
    } else if (isMobileMenuRendered) {
      const sheet = mobileSheetRef.current;
      if (!sheet || prefersReducedMotion()) {
        setIsMobileMenuRendered(false);
        return;
      }
      gsap.to(sheet, {
        y: 48,
        opacity: 0,
        duration: 0.2,
        ease: 'power2.in',
        onComplete: () => setIsMobileMenuRendered(false),
      });
    }
  }, [isMobileMenuOpen, isMobileMenuRendered]);

  useEffect(() => {
    if (!isMobileMenuRendered || !isMobileMenuOpen) return;
    const sheet = mobileSheetRef.current;
    if (!sheet || prefersReducedMotion()) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(sheet, { y: 48, opacity: 0 }, { y: 0, opacity: 1, duration: 0.28, ease: 'power3.out' });
      const links = sheet.querySelectorAll('[data-mobile-nav-item]');
      if (links.length) {
        gsap.fromTo(
          links,
          { y: 12, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.22, stagger: 0.02, delay: 0.05, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    }, sheet);

    return () => ctx.revert();
  }, [isMobileMenuRendered, isMobileMenuOpen]);

  // > Efek Sentuh Memantul Ringan pada Tombol Navigasi Bawah
  const handleNavTap = (el: HTMLElement | null) => {
    if (!el || prefersReducedMotion()) return;
    gsap.fromTo(el, { scale: 0.9 }, { scale: 1, duration: 0.28, ease: 'back.out(2.4)', clearProps: 'transform' });
  };

  // block scroll when menu is open
  useEffect(() => {
    if (isMobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => { document.body.style.overflow = 'unset'; };
  }, [isMobileMenuOpen]);

  // close mobile menu when pathname changes
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const loadProfile = () => {
    if (user) {
      const merchantId = getClientMerchantId(user.id);
      const profileKey = `kitapay_profile_${merchantId}`;
      const savedData = localStorage.getItem(profileKey + '_data');
      let localBusinessName = '';
      if (savedData) {
        try {
          const profile = JSON.parse(savedData);
          if (profile.businessName) {
            localBusinessName = String(profile.businessName).trim();
            setDisplayName(localBusinessName);
          }
        } catch(e) {}
      }

      // Fetch securely via API & sinkronkan jika DB belum menyimpan nama toko dari onboarding
      fetch('/api/merchant/profile')
        .then(async res => {
          const ct = res.headers.get('content-type') || '';
          if (!res.ok || !ct.includes('application/json')) return null;
          return res.json();
        })
        .then(data => {
          if (!data) return;
          const dbName = String(data?.business_name || '').trim();
          const isGenericDbName = !dbName || ['My Business', 'KitaPay', 'Merchant KitaPay'].includes(dbName);
          if (localBusinessName && (!data || data.error || isGenericDbName)) {
            setDisplayName(localBusinessName);
            fetch('/api/merchant/profile', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ businessName: localBusinessName }),
            }).catch(() => {});
          } else if (data && !data.error && dbName && dbName !== 'My Business') {
            setDisplayName(dbName);
          }
        })
        .catch(() => {});
    }
  };

  useEffect(() => {
    loadProfile();
  }, [user]);

  // Update name if profile changes
  useEffect(() => {
    const handleProfileUpdate = () => {
      if (user) {
        const merchantId = getClientMerchantId(user.id);
        const profileKey = `kitapay_profile_${merchantId}`;
        const saved = localStorage.getItem(`kitapay_profile_${merchantId}_data`) || localStorage.getItem(profileKey);
        if (saved && saved !== 'synced') {
          try {
            const p = JSON.parse(saved);
            if (p.businessName) {
              setDisplayName(p.businessName);
            }
          } catch (e) {
            console.error('Failed to parse profile data from localStorage', e);
          }
        }
      }
    };
    window.addEventListener('profileUpdated', handleProfileUpdate);
    return () => window.removeEventListener('profileUpdated', handleProfileUpdate);
  }, [user]);

  const handleProfileClick = () => {
    setIsDropdownOpen(false);
    router.push('/dashboard/profile');
  };

  const handleLogout = () => {
    setIsDropdownOpen(false);
    signOut();
  };

  return (
    <>
      <header className="bg-white border-b border-slate-200 text-slate-800 px-3 sm:px-6 md:px-8 py-3 md:py-4 flex items-center justify-between shadow-2xs sticky top-0 z-100">
        
        <div className="flex items-center gap-2.5 md:gap-4 min-w-0">
          {/* > Logo Ringkas Mobile (Menu Navigasi Sudah Dipindah ke Bottom Bar) */}
          <Link href="/dashboard" className="md:hidden shrink-0 flex items-center">
            <img src="/KitaPay Emblem.png" alt="KitaPay" className="h-7 w-auto object-contain" />
          </Link>
          
          <EnvToggle initialIsSandbox={initialIsSandbox} kycStatus={kycStatus} />
        </div>
        
        <div className="flex items-center space-x-1.5 sm:space-x-4 shrink-0">
          <NotificationBell isSandbox={initialIsSandbox} />
          
          {/* Profile Dropdown */}
          <div className="relative" ref={dropdownRef}>
            <button 
              type="button"
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              className="flex items-center space-x-2 sm:space-x-3 p-1 sm:p-1.5 sm:pr-3 rounded-full hover:bg-slate-50 transition-colors border border-transparent hover:border-slate-100 min-h-[44px]"
            >
              <div className="w-9 h-9 rounded-full bg-[#00DDFD]/10 overflow-hidden flex items-center justify-center text-[#00b5d1] font-bold shrink-0">
                {displayName.charAt(0).toUpperCase()}
              </div>
              <div className="hidden sm:flex flex-col items-start">
                <span className="font-bold text-sm text-slate-800 leading-none">{displayName}</span>
                <span className="text-xs text-slate-500 mt-1">Admin</span>
              </div>
              <CaretDown weight="bold" className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${isDropdownOpen ? 'rotate-180' : ''}`} />
            </button>

            {/* Dropdown Menu */}
            {isDropdownOpen && (
              <div className="absolute right-0 mt-2 w-56 bg-white rounded-2xl shadow-xl border border-slate-100 py-2 animate-in fade-in slide-in-from-top-2 duration-200 origin-top-right">
                <div className="px-4 py-3 border-b border-slate-50 mb-2">
                  <p className="text-sm font-bold text-slate-800 truncate">{displayName}</p>
                  <p className="text-xs text-slate-500 truncate">{user?.email}</p>
                </div>
                
                <div className="px-2 space-y-1">
                  <button 
                    onClick={handleProfileClick}
                    className="w-full text-left px-3 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-xl transition-colors flex items-center gap-3"
                  >
                    <UserIcon weight="duotone" className="w-5 h-5 text-slate-400" />
                    Pengaturan Profil
                  </button>
                  
                  <button 
                    onClick={handleLogout}
                    className="w-full text-left px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 rounded-xl transition-colors flex items-center gap-3"
                  >
                    <SignOut weight="duotone" className="w-5 h-5 text-red-500" />
                    Keluar (Log Out)
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* > Menu Navigasi Lengkap Mobile (GSAP Slide Up/Down) */}
      {isMobileMenuRendered && (
        <div
          ref={mobileSheetRef}
          className="fixed inset-0 z-200 bg-white flex flex-col md:hidden"
        >
          <div className="h-16 flex items-center justify-between px-6 border-b border-slate-100 shrink-0">
            <Link href="/dashboard" onClick={() => setIsMobileMenuOpen(false)}>
              <img src="/KitaPay Emblem.png" alt="KitaPay Emblem" className="h-9 w-auto object-contain" />
            </Link>
            <button 
              onClick={() => setIsMobileMenuOpen(false)}
              className="p-2 -mr-2 text-slate-500 hover:text-slate-800 rounded-lg bg-slate-50"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
          
          <div className="flex-1 overflow-y-auto px-4 py-6 pb-[calc(7rem+env(safe-area-inset-bottom))]" data-lenis-prevent="true">
            <CompactNavList
              isSandbox={initialIsSandbox}
              onNavigate={() => setIsMobileMenuOpen(false)}
              mobile
            />
          </div>
        </div>
      )}

      {/* > Navigasi Bawah Khusus Mobile (Thumb-Zone, Min 44x44px Tap Target + GSAP Tap) */}
      <nav
        aria-label="Navigasi cepat mobile"
        className="md:hidden fixed bottom-0 inset-x-0 z-90 bg-white border-t border-slate-200 px-1.5 pt-1 pb-[max(0.375rem,env(safe-area-inset-bottom))] grid grid-cols-5 gap-1 shadow-2xs"
      >
        {[
          { label: 'Home', href: '/dashboard', icon: SquaresFour },
          { label: 'Transaksi', href: '/dashboard/transactions', icon: ChartLineUp },
          { label: 'KitaLink', href: '/dashboard/payment-links', icon: LinkSimple },
          { label: 'Tarik', href: '/dashboard/withdraw', icon: DownloadSimple },
        ].map((item) => {
          const isActive = pathname === item.href;
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.label}
              title={item.label}
              onPointerDown={(e) => handleNavTap(e.currentTarget)}
              className={cn(
                'flex items-center justify-center min-h-[48px] rounded-xl transition-colors',
                isActive
                  ? (initialIsSandbox ? 'text-orange-600 bg-orange-50' : 'text-[#00A8C6] bg-[#00DDFD]/10')
                  : 'text-slate-500 hover:text-slate-800'
              )}
            >
              <Icon weight={isActive ? 'fill' : 'duotone'} className="w-6 h-6" />
            </Link>
          );
        })}
        <button
          type="button"
          aria-label="Menu"
          title="Menu"
          onPointerDown={(e) => handleNavTap(e.currentTarget)}
          onClick={() => setIsMobileMenuOpen(true)}
          className="flex items-center justify-center min-h-[48px] rounded-xl text-slate-500 hover:text-slate-800 transition-colors"
        >
          <List weight="duotone" className="w-6 h-6" />
        </button>
      </nav>
    </>
  );
}
