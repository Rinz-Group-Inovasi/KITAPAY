'use client';

import React from 'react';
import { FileText, DownloadSimple, X, Image as ImageIcon } from '@phosphor-icons/react';
import { API_BASE_URL } from '@/lib/api';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

const cn = (...inputs: (string | undefined | null | false)[]) => twMerge(clsx(inputs));

export interface SupportAttachment {
  url: string;
  name: string;
  mimeType: string;
  size?: number;
  kind: 'image' | 'document';
}

export const SUPPORT_FILE_ACCEPT = 'image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip';
export const MAX_SUPPORT_ATTACHMENTS = 5;

// > Format Ukuran File ke KB / MB agar Mudah Dibaca
export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// > Unggah Lampiran Gambar / Dokumen Tiket Support ke Cloudinary
export async function uploadSupportFile(file: File): Promise<SupportAttachment> {
  if (file.size > 10 * 1024 * 1024) {
    throw new Error(`Ukuran file "${file.name}" melebihi 10MB.`);
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('folder', 'kitapay_support');

  const res = await fetch(`${API_BASE_URL}/upload`, {
    method: 'POST',
    body: formData,
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.secure_url) {
    throw new Error(json.details || json.error || `Gagal mengunggah "${file.name}".`);
  }

  const isImage = file.type.startsWith('image/');
  return {
    url: json.secure_url,
    name: file.name || json.original_name || 'Lampiran',
    mimeType: file.type || json.mime_type || 'application/octet-stream',
    size: file.size || json.size,
    kind: isImage ? 'image' : 'document',
  };
}

// > Pratinjau Lampiran Sebelum Pesan Dikirim
export function AttachmentPreviewStrip({
  attachments,
  onRemove,
}: {
  attachments: SupportAttachment[];
  onRemove: (index: number) => void;
}) {
  if (!attachments.length) return null;

  return (
    <div className="flex flex-wrap gap-2 mb-2.5">
      {attachments.map((att, idx) => (
        <div
          key={`${att.url}-${idx}`}
          className="relative group flex items-center gap-2 bg-slate-100 border border-slate-200 rounded-xl px-2.5 py-1.5 max-w-[210px]"
        >
          {att.kind === 'image' ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={att.url}
              alt={att.name}
              className="w-8 h-8 rounded-lg object-cover shrink-0 border border-slate-200 bg-white"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-600 shrink-0">
              <FileText weight="duotone" className="w-4 h-4" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-slate-800 truncate">{att.name}</p>
            {att.size ? (
              <p className="text-[10px] text-slate-400">{formatBytes(att.size)}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => onRemove(idx)}
            aria-label={`Hapus ${att.name}`}
            className="p-1 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shrink-0"
          >
            <X weight="bold" className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

// > Tampilkan Lampiran Gambar & Dokumen di Dalam Bubble Chat
export function MessageAttachments({
  attachments,
  darkBubble = false,
}: {
  attachments?: SupportAttachment[];
  darkBubble?: boolean;
}) {
  if (!Array.isArray(attachments) || attachments.length === 0) return null;

  return (
    <div className="space-y-2 mt-1.5">
      {attachments.map((att, idx) =>
        att.kind === 'image' ? (
          <a
            key={`${att.url}-${idx}`}
            href={att.url}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              'block rounded-xl overflow-hidden border transition-opacity hover:opacity-95',
              darkBubble ? 'border-slate-700 bg-slate-800' : 'border-slate-200/80 bg-white'
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={att.url}
              alt={att.name}
              className="max-h-44 sm:max-h-52 w-auto max-w-full object-contain bg-white mx-auto"
            />
            <div
              className={cn(
                'px-2.5 py-1.5 text-[10px] flex items-center gap-1.5 truncate border-t',
                darkBubble
                  ? 'bg-slate-800 border-slate-700 text-slate-200'
                  : 'bg-white border-slate-100 text-slate-600'
              )}
            >
              <ImageIcon className="w-3 h-3 shrink-0" />
              <span className="truncate">{att.name}</span>
            </div>
          </a>
        ) : (
          <a
            key={`${att.url}-${idx}`}
            href={att.url}
            target="_blank"
            rel="noopener noreferrer"
            download={att.name}
            className={cn(
              'flex items-center gap-2.5 p-2.5 rounded-xl border transition-colors',
              darkBubble
                ? 'bg-slate-800 border-slate-700 text-white hover:bg-slate-700'
                : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
            )}
          >
            <div
              className={cn(
                'w-8 h-8 rounded-lg flex items-center justify-center shrink-0',
                darkBubble ? 'bg-slate-700 text-[#00DDFD]' : 'bg-white border border-slate-200 text-slate-700'
              )}
            >
              <FileText weight="duotone" className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold truncate">{att.name}</p>
              <p className={cn('text-[10px]', darkBubble ? 'text-slate-300' : 'text-slate-500')}>
                {formatBytes(att.size) || 'Dokumen'}
              </p>
            </div>
            <DownloadSimple weight="bold" className="w-4 h-4 shrink-0 opacity-75" />
          </a>
        )
      )}
    </div>
  );
}

