'use client';

import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import gsap from 'gsap';
import { CheckCircle, XCircle, Info, X } from '@phosphor-icons/react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { prefersReducedMotion } from './MotionPrimitives';

const cn = (...inputs: (string | undefined | null | false)[]) => twMerge(clsx(inputs));

type ToastType = 'success' | 'error' | 'info';

interface Toast {
  id: string;
  message: string;
  type: ToastType;
}

interface ToastContextType {
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

// > Item Toast dengan Animasi Masuk GSAP & Ukuran Ringkas di Mobile
function ToastItem({ toast, onClose }: { toast: Toast; onClose: (id: string) => void }) {
  const itemRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = itemRef.current;
    if (!el || prefersReducedMotion()) return;
    const tween = gsap.fromTo(
      el,
      { opacity: 0, y: -14, scale: 0.96 },
      { opacity: 1, y: 0, scale: 1, duration: 0.24, ease: 'power3.out', clearProps: 'transform,opacity' }
    );
    return () => {
      tween.kill();
    };
  }, []);

  return (
    <div
      ref={itemRef}
      className={cn(
        'flex items-center gap-2.5 sm:gap-3 px-3.5 py-2.5 sm:p-4 rounded-2xl shadow-lg w-fit max-w-full sm:min-w-64 sm:max-w-sm pointer-events-auto',
        toast.type === 'success'
          ? 'bg-white border border-emerald-200 text-slate-800'
          : toast.type === 'error'
          ? 'bg-rose-500 text-white shadow-rose-500/20'
          : 'bg-white border border-slate-200 text-slate-800'
      )}
    >
      {toast.type === 'success' && <CheckCircle weight="fill" className="w-5 h-5 sm:w-6 sm:h-6 text-emerald-500 shrink-0" />}
      {toast.type === 'error' && <XCircle weight="fill" className="w-5 h-5 sm:w-6 sm:h-6 text-white shrink-0" />}
      {toast.type === 'info' && <Info weight="fill" className="w-5 h-5 sm:w-6 sm:h-6 text-[#00A8C6] shrink-0" />}

      <p className="text-xs sm:text-sm font-semibold leading-snug">{toast.message}</p>

      <button
        type="button"
        onClick={() => onClose(toast.id)}
        className={cn(
          'p-1 rounded-md opacity-70 hover:opacity-100 transition-opacity shrink-0',
          toast.type === 'error' ? 'hover:bg-rose-600' : 'hover:bg-slate-100'
        )}
      >
        <X weight="bold" className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((message: string, type: ToastType) => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts(prev => [...prev, { id, message, type }]);
    
    // Auto remove after 3 seconds
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3000);
  }, []);

  const success = useCallback((msg: string) => addToast(msg, 'success'), [addToast]);
  const error = useCallback((msg: string) => addToast(msg, 'error'), [addToast]);
  const info = useCallback((msg: string) => addToast(msg, 'info'), [addToast]);

  const removeToast = (id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  return (
    <ToastContext.Provider value={{ success, error, info }}>
      {children}
      
      {/* > Container Toast Responsif (Tengah Atas di Mobile, Kanan Atas di Desktop) */}
      <div className="fixed top-3 inset-x-4 sm:inset-x-auto sm:top-4 sm:right-4 z-[9999] flex flex-col items-center sm:items-end gap-2 pointer-events-none">
        {toasts.map(toast => (
          <ToastItem key={toast.id} toast={toast} onClose={removeToast} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    return {
      success: (msg: string) => console.log('[Toast Success]:', msg),
      error: (msg: string) => console.error('[Toast Error]:', msg),
      info: (msg: string) => console.info('[Toast Info]:', msg),
    };
  }
  return context;
}
