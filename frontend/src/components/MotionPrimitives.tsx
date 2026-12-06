'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import gsap from 'gsap';

// > Cek Preferensi Pengguna untuk Mengurangi Gerakan (Accessibility)
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// > Transisi Masuk Halaman Dashboard agar Terasa Seperti Aplikasi Native
export function PageTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || prefersReducedMotion()) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { opacity: 0, y: 12 },
        { opacity: 1, y: 0, duration: 0.26, ease: 'power2.out', clearProps: 'transform,opacity' }
      );
    }, el);

    return () => ctx.revert();
  }, [pathname]);

  return (
    <div ref={containerRef} key={pathname}>
      {children}
    </div>
  );
}

// > Animasi Angka Saldo Berjalan Naik Halus Saat Dimuat
export function CountUpNumber({
  value,
  prefix = 'Rp ',
  className = '',
}: {
  value: number;
  prefix?: string;
  className?: string;
}) {
  const safeTarget = Math.max(0, Math.floor(Number(value) || 0));
  const [displayValue, setDisplayValue] = useState(safeTarget);
  const prevValueRef = useRef(0);

  useEffect(() => {
    if (prefersReducedMotion()) {
      setDisplayValue(safeTarget);
      prevValueRef.current = safeTarget;
      return;
    }

    const counter = { val: prevValueRef.current };
    const tween = gsap.to(counter, {
      val: safeTarget,
      duration: 0.45,
      ease: 'power2.out',
      onUpdate: () => setDisplayValue(Math.floor(counter.val)),
      onComplete: () => {
        setDisplayValue(safeTarget);
        prevValueRef.current = safeTarget;
      },
    });

    return () => {
      tween.kill();
    };
  }, [safeTarget]);

  return (
    <span className={className}>
      {prefix}
      {new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(displayValue)}
    </span>
  );
}

// > Hook Animasi Kemunculan Berurutan untuk Kartu & Baris Daftar
export function useStaggerReveal(
  containerRef: React.RefObject<HTMLElement | null>,
  deps: React.DependencyList = []
) {
  useEffect(() => {
    const el = containerRef.current;
    if (!el || prefersReducedMotion()) return;

    const items = el.querySelectorAll('[data-gsap-item]');
    if (!items.length) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        items,
        { opacity: 0, y: 12 },
        {
          opacity: 1,
          y: 0,
          duration: 0.26,
          stagger: 0.045,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        }
      );
    }, el);

    return () => ctx.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

// > Efek Sentuh (Tekan & Pantul Ringan) untuk Tombol Interaktif Native
export function useNativePress(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;

    const onDown = () => gsap.to(el, { scale: 0.96, duration: 0.1, ease: 'power2.out' });
    const onUp = () => gsap.to(el, { scale: 1, duration: 0.22, ease: 'back.out(2)', clearProps: 'transform' });

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointerleave', onUp);
    el.addEventListener('pointercancel', onUp);

    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointerleave', onUp);
      el.removeEventListener('pointercancel', onUp);
    };
  }, [ref]);
}

// > Wrapper Modal GSAP (Portal z-[9999] + Lenis Safe + Animasi Buka/Tutup Halus)
export function GsapModal({
  isOpen,
  onClose,
  children,
  panelClassName = 'bg-white rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain shadow-xl relative',
}: {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  panelClassName?: string;
}) {
  const [rendered, setRendered] = useState(isOpen);
  const backdropRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      setRendered(true);
    } else if (rendered) {
      const backdrop = backdropRef.current;
      const panel = panelRef.current;
      if (!backdrop || !panel || prefersReducedMotion()) {
        setRendered(false);
        return;
      }
      const isMobile = window.innerWidth < 640;
      const tl = gsap.timeline({
        onComplete: () => setRendered(false),
      });
      tl.to(panel, {
        opacity: 0,
        y: isMobile ? 28 : 10,
        scale: isMobile ? 1 : 0.96,
        duration: 0.18,
        ease: 'power2.in',
      }, 0);
      tl.to(backdrop, { opacity: 0, duration: 0.18, ease: 'power2.in' }, 0);
    }
  }, [isOpen, rendered]);

  useEffect(() => {
    if (!rendered || !isOpen) return;
    const backdrop = backdropRef.current;
    const panel = panelRef.current;
    if (!backdrop || !panel || prefersReducedMotion()) return;

    const isMobile = window.innerWidth < 640;
    const ctx = gsap.context(() => {
      gsap.fromTo(backdrop, { opacity: 0 }, { opacity: 1, duration: 0.22, ease: 'power2.out' });
      gsap.fromTo(
        panel,
        { opacity: 0, y: isMobile ? 36 : 14, scale: isMobile ? 1 : 0.95 },
        { opacity: 1, y: 0, scale: 1, duration: 0.28, ease: 'power3.out', clearProps: 'transform,opacity' }
      );
    });

    return () => ctx.revert();
  }, [rendered, isOpen]);

  if (!rendered || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={backdropRef}
      data-lenis-prevent="true"
      onClick={(e) => {
        if (e.target === backdropRef.current) onClose();
      }}
      className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs sm:p-4 overscroll-contain"
    >
      <div ref={panelRef} data-lenis-prevent="true" className={panelClassName}>
        {children}
      </div>
    </div>,
    document.body
  );
}

