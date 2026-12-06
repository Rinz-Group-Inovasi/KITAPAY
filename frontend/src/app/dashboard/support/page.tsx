'use client';

import { useState, useEffect, useRef } from 'react';
import gsap from 'gsap';
import { useAuth } from '@/components/AuthProvider';
import { API_BASE_URL, fetcher } from '@/lib/api';
import useSWR from 'swr';
import { Headset, PaperPlaneRight, Ticket, Plus, CheckCircle, ArrowLeft, Paperclip, CircleNotch } from '@phosphor-icons/react';
import { useToast } from '@/components/ToastProvider';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { prefersReducedMotion, useStaggerReveal } from '@/components/MotionPrimitives';
import {
  SupportAttachment,
  SUPPORT_FILE_ACCEPT,
  MAX_SUPPORT_ATTACHMENTS,
  uploadSupportFile,
  AttachmentPreviewStrip,
  MessageAttachments,
} from '@/components/SupportAttachments';

const cn = (...inputs: (string | undefined | null | false)[]) => twMerge(clsx(inputs));

export default function SupportPage() {
  const { user } = useAuth();
  const toast = useToast();
  const merchantId = user?.id || null;
  const { data, isLoading, mutate } = useSWR(merchantId ? `${API_BASE_URL}/support/merchant/${merchantId}` : null, fetcher);

  const [activeTicket, setActiveTicket] = useState<any>(null);
  const [newMessage, setNewMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [subject, setSubject] = useState('');
  const [initialMessage, setInitialMessage] = useState('');
  const [createAttachments, setCreateAttachments] = useState<SupportAttachment[]>([]);
  const [replyAttachments, setReplyAttachments] = useState<SupportAttachment[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  const chatPanelRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const tickets = data?.tickets || [];

  useStaggerReveal(listRef, [isLoading, isCreating, tickets.length]);

  // Sinkronkan tiket aktif saat data refresh
  useEffect(() => {
    if (activeTicket && tickets.length > 0) {
      const updated = tickets.find((t: any) => t.id === activeTicket.id);
      if (updated) setActiveTicket(updated);
    }
  }, [data, activeTicket, tickets]);

  // > Animasi Masuk Panel Chat Saat Membuka Tiket di Mobile
  useEffect(() => {
    const panel = chatPanelRef.current;
    if (!panel || !activeTicket || prefersReducedMotion()) return;
    if (window.innerWidth >= 768) return;

    const tween = gsap.fromTo(
      panel,
      { opacity: 0, y: 14 },
      { opacity: 1, y: 0, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity' }
    );
    return () => {
      tween.kill();
    };
  }, [activeTicket?.id]);

  // > Auto-Scroll ke Pesan Terbaru Saat Membuka atau Membalas Tiket
  useEffect(() => {
    if (!activeTicket) return;
    messagesEndRef.current?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [activeTicket?.id, activeTicket?.payload?.messages?.length]);

  // > Unggah Lampiran Gambar / Dokumen untuk Tiket Baru atau Balasan
  const handleSelectFiles = async (files: FileList | null, target: 'create' | 'reply') => {
    if (!files || files.length === 0 || uploadingFiles) return;
    const currentList = target === 'create' ? createAttachments : replyAttachments;
    const remainingSlots = MAX_SUPPORT_ATTACHMENTS - currentList.length;
    if (remainingSlots <= 0) {
      toast.error(`Maksimal ${MAX_SUPPORT_ATTACHMENTS} lampiran per pesan.`);
      return;
    }

    const picked = Array.from(files).slice(0, remainingSlots);
    setUploadingFiles(true);
    try {
      const uploaded: SupportAttachment[] = [];
      for (const file of picked) {
        const att = await uploadSupportFile(file);
        uploaded.push(att);
      }
      if (target === 'create') {
        setCreateAttachments((prev) => [...prev, ...uploaded]);
      } else {
        setReplyAttachments((prev) => [...prev, ...uploaded]);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Gagal mengunggah lampiran.');
    } finally {
      setUploadingFiles(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!merchantId || isSubmitting) return;
    if (!initialMessage.trim() && createAttachments.length === 0) {
      toast.error('Tulis detail masalah atau lampirkan file terlebih dahulu.');
      return;
    }
    setIsSubmitting(true);
    try {
      let localBusinessName = '';
      try {
        const rawProfile = localStorage.getItem(`kitapay_profile_${merchantId}_data`);
        if (rawProfile) localBusinessName = String(JSON.parse(rawProfile).businessName || '').trim();
      } catch {}

      const res = await fetch(`${API_BASE_URL}/support/merchant/${merchantId}/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject,
          message: initialMessage,
          attachments: createAttachments.length > 0 ? createAttachments : undefined,
          businessName: localBusinessName || undefined,
        }),
      });
      if (res.ok) {
        const created = await res.json().catch(() => ({}));
        toast.success('Tiket support berhasil dikirim!');
        setSubject('');
        setInitialMessage('');
        setCreateAttachments([]);
        setIsCreating(false);
        if (created?.ticket) setActiveTicket(created.ticket);
        mutate();
      } else {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Gagal membuat tiket');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Terjadi kesalahan saat membuat tiket.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || (!newMessage.trim() && replyAttachments.length === 0) || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/support/${activeTicket.id}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender: 'MERCHANT',
          message: newMessage,
          attachments: replyAttachments.length > 0 ? replyAttachments : undefined,
        }),
      });
      if (res.ok) {
        setNewMessage('');
        setReplyAttachments([]);
        mutate();
      } else {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Gagal mengirim pesan');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Gagal mengirim pesan.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="space-y-2">
          <div className="h-7 w-44 bg-slate-200 rounded-lg animate-pulse" />
          <div className="h-4 w-72 bg-slate-100 rounded-md animate-pulse" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="space-y-3">
            <div className="h-20 bg-white border border-slate-200 rounded-2xl p-4 animate-pulse" />
            <div className="h-20 bg-white border border-slate-200 rounded-2xl p-4 animate-pulse" />
          </div>
          <div className="hidden md:block md:col-span-2 h-[540px] bg-white border border-slate-200 rounded-2xl animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div ref={listRef} className="max-w-5xl mx-auto space-y-3 sm:space-y-4">
      {/* > Header Minimalis (Disembunyikan di Mobile Saat Sedang Membuka Chat Tiket) */}
      <div
        className={cn(
          'items-center justify-between gap-3',
          activeTicket && !isCreating ? 'hidden md:flex' : 'flex'
        )}
      >
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
            <Headset weight="duotone" className="w-5 h-5 text-[#00A8C6] shrink-0" />
            <span className="truncate">Pusat Bantuan</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5 truncate">
            Butuh bantuan? Tim kami siap bantu.
          </p>
        </div>
        {!isCreating && (
          <button
            type="button"
            onClick={() => setIsCreating(true)}
            aria-label="Buat tiket baru"
            className="shrink-0 min-h-[44px] inline-flex items-center justify-center gap-1.5 bg-[#00DDFD] text-slate-900 font-bold text-xs sm:text-sm px-3.5 py-2 rounded-xl hover:bg-[#00c5e3] active:scale-95 transition-all cursor-pointer"
          >
            <Plus weight="bold" className="w-4 h-4 shrink-0" />
            <span>Tiket</span>
          </button>
        )}
      </div>

      {/* > Form Buat Tiket Baru */}
      {isCreating && (
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200">
          <div className="flex justify-between items-center mb-3.5">
            <h2 className="font-bold text-base text-slate-900">Tiket Baru</h2>
            <button
              type="button"
              onClick={() => setIsCreating(false)}
              className="min-h-[44px] px-3 text-slate-500 hover:text-slate-900 text-xs font-semibold rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
            >
              Batal
            </button>
          </div>
          <form onSubmit={handleCreateTicket} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Subjek Masalah</label>
              <input
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                type="text"
                placeholder="Contoh: Gagal penarikan dana"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-[#00DDFD] focus:ring-1 focus:ring-[#00DDFD] font-medium text-slate-900 bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Detail Masalah</label>
              <textarea
                value={initialMessage}
                onChange={(e) => setInitialMessage(e.target.value)}
                placeholder="Ceritain detail kendala kamu di sini..."
                rows={3}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-[#00DDFD] focus:ring-1 focus:ring-[#00DDFD] font-medium text-slate-900 bg-white text-sm"
              />
            </div>

            {/* > Lampiran Gambar / Dokumen untuk Tiket Baru */}
            <div>
              <AttachmentPreviewStrip
                attachments={createAttachments}
                onRemove={(idx) => setCreateAttachments((prev) => prev.filter((_, i) => i !== idx))}
              />
              <label className="inline-flex min-h-[44px] items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer transition-colors">
                {uploadingFiles ? <CircleNotch className="w-4 h-4 animate-spin" /> : <Paperclip weight="bold" className="w-4 h-4" />}
                <span>{uploadingFiles ? 'Mengunggah...' : 'Lampirkan File (Maks 10MB)'}</span>
                <input
                  type="file"
                  multiple
                  accept={SUPPORT_FILE_ACCEPT}
                  disabled={uploadingFiles}
                  onChange={(e) => {
                    handleSelectFiles(e.target.files, 'create');
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || uploadingFiles}
              className="w-full min-h-[44px] bg-[#00DDFD] text-slate-900 font-bold text-sm py-2.5 rounded-xl hover:bg-[#00c5e3] active:scale-[0.99] transition-all disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? 'Mengirim...' : 'Kirim Tiket'}
            </button>
          </form>
        </div>
      )}

      {/* > Pola Master-Detail: Menyesuaikan Sisa Tinggi Viewport agar Tidak Perlu Scroll Halaman */}
      {!isCreating && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-5 md:h-[calc(100dvh-13.5rem)] lg:h-[calc(100dvh-14.5rem)] md:min-h-[320px] md:max-h-[700px]">
          {/* Master: Daftar Tiket Minimalis */}
          <div
            data-lenis-prevent="true"
            className={cn(
              'md:col-span-1 md:h-full md:min-h-0 max-h-[calc(100dvh-15rem)] md:max-h-none overflow-y-auto overscroll-contain',
              activeTicket ? 'hidden md:block' : 'block'
            )}
          >
            {tickets.length === 0 ? (
              <div className="text-center p-6 bg-white rounded-2xl border border-slate-200">
                <Ticket weight="duotone" className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p className="text-slate-700 font-semibold text-sm">Belum ada tiket</p>
                <p className="text-slate-400 text-xs mt-1">Tekan + Tiket di atas jika butuh bantuan CS.</p>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                {tickets.map((ticket: any) => {
                  const messages = ticket.payload?.messages || [];
                  const lastMsgObj = messages[messages.length - 1];
                  const lastMsg =
                    lastMsgObj?.text?.trim() ||
                    (lastMsgObj?.attachments?.length ? `Lampiran (${lastMsgObj.attachments.length})` : 'Belum ada pesan');
                  const lastTime = lastMsgObj?.timestamp || ticket.updated_at || ticket.created_at;
                  const isSelected = activeTicket?.id === ticket.id;
                  return (
                    <button
                      key={ticket.id}
                      type="button"
                      data-gsap-item
                      onClick={() => setActiveTicket(ticket)}
                      className={cn(
                        'w-full text-left px-3.5 py-3 transition-colors min-h-[60px] cursor-pointer active:bg-slate-100/70',
                        isSelected ? 'bg-[#00DDFD]/10' : 'hover:bg-slate-50'
                      )}
                    >
                      <div className="flex justify-between items-center gap-2 mb-1">
                        <h3 className="font-semibold text-slate-900 text-sm truncate">
                          {ticket.payload?.subject || 'Tiket Support'}
                        </h3>
                        {ticket.status === 'CLOSED' ? (
                          <span className="shrink-0 bg-slate-100 text-slate-600 text-[10px] font-semibold px-2 py-0.5 rounded-full">
                            Selesai
                          </span>
                        ) : ticket.status === 'ANSWERED' ? (
                          <span className="shrink-0 bg-emerald-50 text-emerald-700 text-[10px] font-semibold px-2 py-0.5 rounded-full">
                            Dibalas
                          </span>
                        ) : (
                          <span className="shrink-0 bg-amber-50 text-amber-700 text-[10px] font-semibold px-2 py-0.5 rounded-full">
                            Menunggu
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs text-slate-500 truncate">{lastMsg}</p>
                        {lastTime && (
                          <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                            {new Date(lastTime).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Detail: Ruang Chat Tiket */}
          <div
            ref={chatPanelRef}
            className={cn(
              'md:col-span-2 bg-white rounded-2xl border border-slate-200 flex-col overflow-hidden min-h-0',
              'h-[calc(100dvh-10.75rem)] min-h-[300px] md:h-full md:min-h-0',
              activeTicket ? 'flex' : 'hidden md:flex'
            )}
          >
            {activeTicket ? (
              <>
                <div className="px-3 py-2.5 sm:px-4 sm:py-3 border-b border-slate-100 bg-white flex justify-between items-center gap-2 shrink-0">
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setActiveTicket(null)}
                      aria-label="Kembali ke daftar tiket"
                      className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
                    >
                      <ArrowLeft weight="bold" className="w-5 h-5" />
                    </button>
                    <div className="min-w-0">
                      <h2 className="font-bold text-slate-900 text-sm sm:text-base truncate">
                        {activeTicket.payload?.subject || 'Tiket Support'}
                      </h2>
                      <p className="text-[11px] text-slate-400 font-mono">
                        #{activeTicket.id.split('-')[0]}
                      </p>
                    </div>
                  </div>
                  {activeTicket.status === 'CLOSED' && (
                    <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full shrink-0">
                      <CheckCircle weight="fill" className="w-3.5 h-3.5" />
                      <span>Selesai</span>
                    </div>
                  )}
                </div>

                {/* Area Pesan Chat (Lenis-Safe Scroll) */}
                <div
                  data-lenis-prevent="true"
                  className="flex-1 p-3.5 sm:p-4 overflow-y-auto overscroll-contain space-y-3.5 bg-slate-50/50"
                >
                  {(activeTicket.payload?.messages || []).map((msg: any, i: number) => (
                    <div
                      key={i}
                      className={cn(
                        'flex flex-col max-w-[85%] sm:max-w-[80%]',
                        msg.sender === 'MERCHANT' ? 'ml-auto items-end' : 'mr-auto items-start'
                      )}
                    >
                      <span className="text-[10px] font-bold text-slate-400 mb-1 px-1">
                        {msg.sender === 'MERCHANT' ? 'Kamu' : 'CS KitaPay'}
                      </span>
                      <div
                        className={cn(
                          'px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed wrap-break-word',
                          msg.sender === 'MERCHANT'
                            ? 'bg-[#00DDFD] text-slate-900 font-medium rounded-tr-sm'
                            : 'bg-white border border-slate-200 text-slate-800 rounded-tl-sm'
                        )}
                      >
                        {msg.text && <p className="whitespace-pre-wrap">{msg.text}</p>}
                        <MessageAttachments attachments={msg.attachments} />
                      </div>
                      <span className="text-[10px] text-slate-400 mt-1 px-1">
                        {new Date(msg.timestamp).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  ))}
                  <div ref={messagesEndRef} />
                </div>

                {activeTicket.status !== 'CLOSED' ? (
                  <form onSubmit={handleReply} className="p-3 sm:p-4 border-t border-slate-100 bg-white shrink-0">
                    <AttachmentPreviewStrip
                      attachments={replyAttachments}
                      onRemove={(idx) => setReplyAttachments((prev) => prev.filter((_, i) => i !== idx))}
                    />
                    <div className="flex items-center gap-2">
                      <label
                        title="Lampirkan gambar atau dokumen"
                        aria-label="Lampirkan gambar atau dokumen"
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition-colors cursor-pointer shrink-0"
                      >
                        {uploadingFiles ? <CircleNotch className="w-5 h-5 animate-spin" /> : <Paperclip weight="bold" className="w-5 h-5" />}
                        <input
                          type="file"
                          multiple
                          accept={SUPPORT_FILE_ACCEPT}
                          disabled={uploadingFiles}
                          onChange={(e) => {
                            handleSelectFiles(e.target.files, 'reply');
                            e.target.value = '';
                          }}
                          className="hidden"
                        />
                      </label>
                      <input
                        type="text"
                        value={newMessage}
                        onChange={(e) => setNewMessage(e.target.value)}
                        placeholder="Ketik balasan kamu..."
                        className="flex-1 min-h-[44px] bg-slate-100 border border-transparent focus:bg-white focus:border-[#00DDFD] focus:ring-1 focus:ring-[#00DDFD] rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none"
                      />
                      <button
                        type="submit"
                        disabled={(!newMessage.trim() && replyAttachments.length === 0) || isSubmitting || uploadingFiles}
                        aria-label="Kirim balasan"
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center bg-[#00DDFD] text-slate-900 rounded-xl hover:bg-[#00c5e3] active:scale-95 transition-all disabled:opacity-50 shrink-0 cursor-pointer"
                      >
                        <PaperPlaneRight weight="fill" className="w-5 h-5" />
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="p-3.5 sm:p-4 border-t border-slate-100 bg-slate-50 text-center text-xs sm:text-sm font-semibold text-slate-500 shrink-0">
                    Tiket ini udah ditutup. Bikin tiket baru kalau masih ada kendala lain, ya.
                  </div>
                )}
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-slate-400 p-8 text-center">
                <Headset weight="duotone" className="w-16 h-16 mb-4 text-slate-200" />
                <p className="font-semibold text-slate-500">Pilih tiket di samping</p>
                <p className="text-sm mt-1">Atau bikin tiket baru buat mulai ngobrol sama tim Support kita.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
