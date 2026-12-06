'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowsOutCardinal, Crop, MagnifyingGlassMinus, MagnifyingGlassPlus, ArrowCounterClockwise, X } from '@phosphor-icons/react';

interface ImageCropModalProps {
  file: File | null;
  field: 'banner' | 'avatar';
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void;
}

// > Modal Crop Gambar Presisi (2:1 Banner / 1:1 Foto Profil) untuk KitaLink
export function ImageCropModal({ file, field, onCancel, onConfirm }: ImageCropModalProps) {
  const [mounted, setMounted] = useState(false);
  const [imageUrl, setImageUrl] = useState<string>('');
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [zoom, setZoom] = useState<number>(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [processing, setProcessing] = useState(false);

  const boxRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  // > Buat Object URL Saat File Dipilih dan Reset State Crop
  useEffect(() => {
    if (!file) {
      setImageUrl('');
      setNaturalSize(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    setNaturalSize(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // > Pantau Ukuran Kontainer Crop Secara Responsif
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBoxSize({ w: rect.width, h: rect.height });
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [mounted, file]);

  if (!mounted || !file) return null;

  const isBanner = field === 'banner';
  const baseScale =
    naturalSize && boxSize.w > 0 && boxSize.h > 0
      ? Math.max(boxSize.w / naturalSize.w, boxSize.h / naturalSize.h)
      : 1;
  const displayScale = baseScale * zoom;
  const dispW = naturalSize ? naturalSize.w * displayScale : 0;
  const dispH = naturalSize ? naturalSize.h * displayScale : 0;

  // > Batasi Pergeseran Agar Area Crop Selalu Terisi Penuh Tanpa Ruang Kosong
  const clampOffset = (x: number, y: number, nextZoom = zoom) => {
    if (!naturalSize || boxSize.w <= 0 || boxSize.h <= 0) return { x: 0, y: 0 };
    const s = baseScale * nextZoom;
    const maxX = Math.max(0, (naturalSize.w * s - boxSize.w) / 2);
    const maxY = Math.max(0, (naturalSize.h * s - boxSize.h) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffset(clampOffset(dragRef.current.origX + dx, dragRef.current.origY + dy));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.active) {
      dragRef.current.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if already released
      }
    }
  };

  const handleZoomChange = (nextZoom: number) => {
    const clampedZoom = Math.min(3, Math.max(1, Number(nextZoom.toFixed(2))));
    setZoom(clampedZoom);
    setOffset((prev) => clampOffset(prev.x, prev.y, clampedZoom));
  };

  // > Render Hasil Crop ke Canvas Resolusi Tinggi Lalu Konversi ke File
  const handleConfirmCrop = async () => {
    if (!imgRef.current || !naturalSize || boxSize.w <= 0 || processing) return;
    setProcessing(true);
    try {
      const outW = isBanner ? 1200 : 600;
      const outH = isBanner ? 600 : 600;
      const ratio = outW / boxSize.w;

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas tidak didukung browser');

      const drawW = dispW * ratio;
      const drawH = dispH * ratio;
      const drawX = (outW - drawW) / 2 + offset.x * ratio;
      const drawY = (outH - drawH) / 2 + offset.y * ratio;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(imgRef.current, drawX, drawY, drawW, drawH);

      const isPng = file.type === 'image/png' || file.type === 'image/webp';
      const outputMime = isPng ? 'image/png' : 'image/jpeg';
      const ext = isPng ? 'png' : 'jpg';

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, outputMime, isPng ? undefined : 0.92)
      );
      if (!blob) throw new Error('Gagal memproses gambar hasil crop');

      const baseName = file.name.replace(/\.[^.]+$/, '') || field;
      const croppedFile = new File([blob], `${baseName}-cropped.${ext}`, { type: outputMime });
      onConfirm(croppedFile);
    } finally {
      setProcessing(false);
    }
  };

  return createPortal(
    <div
      data-lenis-prevent="true"
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4 overscroll-contain"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* > Header Modal Crop */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#00DDFD]/15 text-[#00A8C6] flex items-center justify-center">
              <Crop className="w-5 h-5" weight="duotone" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {isBanner ? 'Atur & Potong Banner Toko' : 'Atur & Potong Foto Profil'}
              </h3>
              <p className="text-xs text-slate-500">
                {isBanner ? 'Rasio 2:1 (1200×600 px) — geser atau zoom gambar' : 'Rasio 1:1 (600×600 px) — pas di bingkai bulat'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" weight="bold" />
          </button>
        </div>

        {/* > Area Preview & Drag Crop */}
        <div className="p-5 space-y-4">
          <div className="flex justify-center">
            <div
              ref={boxRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className={`relative w-full overflow-hidden rounded-2xl bg-slate-950 select-none touch-none cursor-grab active:cursor-grabbing border border-slate-200 ${
                isBanner ? 'aspect-[2/1]' : 'aspect-square max-w-[300px]'
              }`}
            >
              {imageUrl && (
                <img
                  ref={imgRef}
                  src={imageUrl}
                  alt="Preview crop"
                  draggable={false}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
                  }}
                  style={
                    naturalSize && dispW > 0
                      ? {
                          position: 'absolute',
                          left: '50%',
                          top: '50%',
                          width: `${dispW}px`,
                          height: `${dispH}px`,
                          maxWidth: 'none',
                          transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
                        }
                      : { opacity: 0 }
                  }
                />
              )}

              {/* > Panduan Bingkai Bulat untuk Foto Profil atau Grid Tipis untuk Banner */}
              {!isBanner ? (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-[88%] h-[88%] rounded-full border-2 border-white/85 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]" />
                </div>
              ) : (
                <div className="pointer-events-none absolute inset-0 border border-white/25 rounded-2xl">
                  <div className="absolute inset-x-0 top-1/3 border-t border-white/15" />
                  <div className="absolute inset-x-0 top-2/3 border-t border-white/15" />
                  <div className="absolute inset-y-0 left-1/3 border-l border-white/15" />
                  <div className="absolute inset-y-0 left-2/3 border-l border-white/15" />
                </div>
              )}

              <div className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-950/65 text-[11px] font-medium text-white backdrop-blur-xs">
                <ArrowsOutCardinal className="w-3.5 h-3.5 text-[#00DDFD]" />
                <span>Geser untuk atur posisi</span>
              </div>
            </div>
          </div>

          {/* > Kontrol Zoom & Reset */}
          <div className="flex items-center gap-3 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => handleZoomChange(zoom - 0.15)}
              className="p-1.5 rounded-lg text-slate-600 hover:bg-white hover:text-slate-900 transition-colors"
              aria-label="Perkecil"
            >
              <MagnifyingGlassMinus className="w-4 h-4" weight="bold" />
            </button>
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => handleZoomChange(Number(e.target.value))}
              className="flex-1 accent-[#00DDFD] cursor-pointer"
            />
            <button
              type="button"
              onClick={() => handleZoomChange(zoom + 0.15)}
              className="p-1.5 rounded-lg text-slate-600 hover:bg-white hover:text-slate-900 transition-colors"
              aria-label="Perbesar"
            >
              <MagnifyingGlassPlus className="w-4 h-4" weight="bold" />
            </button>
            <span className="text-xs font-mono font-semibold text-slate-600 w-11 text-right">
              {zoom.toFixed(1)}x
            </span>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setOffset({ x: 0, y: 0 });
              }}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-white hover:text-slate-900 transition-colors"
              title="Reset posisi"
              aria-label="Reset posisi"
            >
              <ArrowCounterClockwise className="w-4 h-4" weight="bold" />
            </button>
          </div>
        </div>

        {/* > Aksi Footer Modal */}
        <div className="flex items-center justify-end gap-2.5 px-5 py-4 bg-slate-50 border-t border-slate-100">
          <button
            type="button"
            onClick={onCancel}
            disabled={processing}
            className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleConfirmCrop}
            disabled={processing || !naturalSize}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#00DDFD] hover:bg-[#00c5e3] text-xs font-bold text-slate-900 transition-all active:scale-95 disabled:opacity-60"
          >
            <Crop className="w-4 h-4" weight="bold" />
            <span>{processing ? 'Memproses...' : 'Potong & Upload'}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
