'use client';

import { useState, useEffect } from 'react';
import { API_BASE_URL, fetcher } from '@/lib/api';
import useSWR from 'swr';
import {
  Headset,
  PaperPlaneRight,
  Ticket,
  LockKey,
  UserCheck,
  ArrowCounterClockwise,
  ArrowLeft,
  WhatsappLogo,
  X,
  Paperclip,
  CircleNotch,
} from '@phosphor-icons/react';
import { useToast } from '@/components/ToastProvider';
import { GsapModal } from '@/components/MotionPrimitives';
import {
  SupportAttachment,
  SUPPORT_FILE_ACCEPT,
  MAX_SUPPORT_ATTACHMENTS,
  uploadSupportFile,
  AttachmentPreviewStrip,
  MessageAttachments,
} from '@/components/SupportAttachments';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

const cn = (...inputs: (string | undefined | null | false)[]) => twMerge(clsx(inputs));

export default function AdminSupportPage() {
  const toast = useToast();
  const { data, isLoading, mutate } = useSWR(`${API_BASE_URL}/support/admin/all`, fetcher, {
    refreshInterval: 5000,
  });
  const { data: waData, mutate: mutateWa } = useSWR(
    `${API_BASE_URL}/support/admin/whatsapp-profiles`,
    fetcher
  );

  const [activeTicket, setActiveTicket] = useState<any>(null);
  const [newMessage, setNewMessage] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<SupportAttachment[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isWaModalOpen, setIsWaModalOpen] = useState(false);
  const [waInputs, setWaInputs] = useState<Record<string, string>>({});
  const [savingAdminId, setSavingAdminId] = useState<string | null>(null);
  const [deepLinkHandled, setDeepLinkHandled] = useState(false);

  const tickets = data?.tickets || [];
  const currentAdmin = data?.currentAdmin || null;
  const adminProfiles: Array<{ id: string; email: string; whatsapp: string }> = waData?.admins || [];
  const myProfile = adminProfiles.find((a) => a.id === currentAdmin?.id) || null;

  useEffect(() => {
    if (waData?.admins) {
      const map: Record<string, string> = {};
      for (const a of waData.admins) map[a.id] = a.whatsapp || '';
      setWaInputs(map);
    }
  }, [waData]);

  // > Buka Tiket Langsung Jika URL Mengandung Parameter ?ticket=<id> dari WhatsApp
  useEffect(() => {
    if (deepLinkHandled || tickets.length === 0 || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const targetId = params.get('ticket');
    if (targetId) {
      const found = tickets.find((t: any) => t.id === targetId);
      if (found) setActiveTicket(found);
    }
    setDeepLinkHandled(true);
  }, [tickets, deepLinkHandled]);

  // > Simpan Nomor WhatsApp Admin untuk Notifikasi Bot Official KitaPay
  const handleSaveAdminWa = async (adminId: string) => {
    if (savingAdminId) return;
    setSavingAdminId(adminId);
    try {
      const res = await fetch(`${API_BASE_URL}/support/admin/whatsapp-profiles`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminId, whatsapp: waInputs[adminId] || '' }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || 'Gagal menyimpan nomor WhatsApp.');
      }
      toast.success('Nomor WhatsApp admin berhasil disimpan!');
      mutateWa();
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menyimpan nomor WhatsApp.');
    } finally {
      setSavingAdminId(null);
    }
  };

  useEffect(() => {
    if (activeTicket && tickets.length > 0) {
      const updated = tickets.find((t: any) => t.id === activeTicket.id);
      if (updated) setActiveTicket(updated);
    }
  }, [data, activeTicket, tickets]);

  // > Klaim / Ambil Tiket untuk Admin yang Sedang Login
  const handleClaimTicket = async () => {
    if (!activeTicket || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/support/admin/${activeTicket.id}/claim`, {
        method: 'POST',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || 'Gagal mengambil tiket.');
      }
      if (body.ticket) setActiveTicket(body.ticket);
      toast.success('Tiket berhasil diambil oleh kamu.');
      mutate();
    } catch (err: any) {
      toast.error(err?.message || 'Gagal mengambil tiket.');
      mutate();
    } finally {
      setIsSubmitting(false);
    }
  };

  // > Lepas Klaim Tiket agar Dapat Diambil Admin Lain
  const handleReleaseTicket = async () => {
    if (!activeTicket || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/support/admin/${activeTicket.id}/release`, {
        method: 'POST',
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || 'Gagal melepas tiket.');
      }
      if (body.ticket) setActiveTicket(body.ticket);
      toast.info('Tiket dilepas kembali ke antrean.');
      mutate();
    } catch (err: any) {
      toast.error(err?.message || 'Gagal melepas tiket.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // > Unggah Lampiran Gambar / Dokumen Balasan Admin
  const handleSelectFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || uploadingFiles) return;
    const remainingSlots = MAX_SUPPORT_ATTACHMENTS - replyAttachments.length;
    if (remainingSlots <= 0) {
      toast.error(`Maksimal ${MAX_SUPPORT_ATTACHMENTS} lampiran per pesan.`);
      return;
    }

    const picked = Array.from(files).slice(0, remainingSlots);
    setUploadingFiles(true);
    try {
      const uploaded: SupportAttachment[] = [];
      for (const file of picked) {
        uploaded.push(await uploadSupportFile(file));
      }
      setReplyAttachments((prev) => [...prev, ...uploaded]);
    } catch (err: any) {
      toast.error(err?.message || 'Gagal mengunggah lampiran.');
    } finally {
      setUploadingFiles(false);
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
          sender: 'ADMIN',
          message: newMessage,
          attachments: replyAttachments.length > 0 ? replyAttachments : undefined,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        setNewMessage('');
        setReplyAttachments([]);
        if (body.ticket) setActiveTicket(body.ticket);
        mutate();
      } else {
        throw new Error(body.error || 'Gagal mengirim pesan');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Gagal mengirim pesan.');
      mutate();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCloseTicket = async () => {
    if (!activeTicket || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/support/admin/${activeTicket.id}/close`, {
        method: 'POST',
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success('Tiket berhasil ditutup.');
        mutate();
      } else {
        throw new Error(body.error || 'Gagal menutup tiket');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menutup tiket.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-52 bg-slate-200 rounded-lg animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="h-[460px] bg-white border border-slate-200 rounded-2xl animate-pulse" />
          <div className="hidden lg:block lg:col-span-2 h-[460px] bg-white border border-slate-200 rounded-2xl animate-pulse" />
        </div>
      </div>
    );
  }

  const assignedAdmin = activeTicket?.payload?.assignedAdmin || null;
  const isClaimedByMe = Boolean(assignedAdmin && currentAdmin && assignedAdmin.id === currentAdmin.id);
  const isClaimedByOther = Boolean(assignedAdmin && (!currentAdmin || assignedAdmin.id !== currentAdmin.id));

  return (
    <div className="space-y-4 sm:space-y-6 h-[calc(100vh-8rem)] flex flex-col">
      <div className={cn('flex-col sm:flex-row sm:items-center justify-between gap-3', activeTicket ? 'hidden lg:flex' : 'flex')}>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Support Tiket (CS)</h1>
          <p className="text-slate-500 mt-1 text-sm">
            Ambil tiket untuk menanganinya secara eksklusif agar tidak ditangani ganda oleh admin lain.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsWaModalOpen(true)}
          className={cn(
            'inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer shrink-0',
            myProfile?.whatsapp
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
              : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
          )}
        >
          <WhatsappLogo weight="fill" className="w-4 h-4" />
          <span>{myProfile?.whatsapp ? `WA Admin: +${myProfile.whatsapp}` : 'Atur No. WA Notifikasi Admin'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1 min-h-0">
        {/* Ticket List */}
        <div
          className={cn(
            'lg:col-span-1 bg-white rounded-2xl border border-slate-200 shadow-sm flex-col overflow-hidden',
            activeTicket ? 'hidden lg:flex' : 'flex'
          )}
        >
          <div className="p-4 border-b border-slate-100 bg-slate-50 font-bold text-slate-800">
            Daftar Tiket ({tickets.filter((t: any) => t.status !== 'CLOSED').length} Aktif)
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2" data-lenis-prevent="true">
            {tickets.length === 0 ? (
              <div className="text-center p-8 text-slate-400">
                <Ticket className="w-12 h-12 mx-auto mb-2 opacity-50" />
                <p className="text-sm">Tidak ada tiket</p>
              </div>
            ) : (
              tickets.map((ticket: any) => {
                const assignee = ticket.payload?.assignedAdmin;
                const mine = Boolean(assignee && currentAdmin && assignee.id === currentAdmin.id);
                return (
                  <button
                    key={ticket.id}
                    type="button"
                    onClick={() => setActiveTicket(ticket)}
                    className={cn(
                      'w-full text-left p-4 rounded-xl border transition-all cursor-pointer',
                      activeTicket?.id === ticket.id
                        ? 'bg-[#00DDFD]/10 border-[#00DDFD] ring-1 ring-[#00DDFD]'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    )}
                  >
                    <div className="flex justify-between items-start mb-1 gap-2">
                      <h3 className="font-bold text-slate-800 text-sm truncate">{ticket.payload?.subject}</h3>
                      {ticket.status === 'CLOSED' ? (
                        <span className="shrink-0 bg-slate-100 text-slate-600 text-[10px] font-bold px-2 py-0.5 rounded-full">
                          Selesai
                        </span>
                      ) : ticket.status === 'ANSWERED' ? (
                        <span className="shrink-0 bg-green-100 text-green-700 text-[10px] font-bold px-2 py-0.5 rounded-full">
                          Dibalas CS
                        </span>
                      ) : (
                        <span className="shrink-0 bg-orange-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                          Perlu Balasan
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-semibold text-slate-500 truncate mb-1">
                      {ticket.merchants?.business_name}
                    </p>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] text-slate-400 truncate">
                        {ticket.payload?.messages?.[ticket.payload.messages.length - 1]?.text}
                      </p>
                      {ticket.status !== 'CLOSED' && (
                        <span
                          className={cn(
                            'shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-md',
                            mine
                              ? 'bg-emerald-50 text-emerald-700'
                              : assignee
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-amber-50 text-amber-700'
                          )}
                        >
                          {mine ? 'Ditangani Kamu' : assignee ? `Oleh: ${String(assignee.email).split('@')[0]}` : 'Belum Diambil'}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Chat Interface */}
        <div
          className={cn(
            'lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm flex-col overflow-hidden',
            activeTicket ? 'flex' : 'hidden lg:flex'
          )}
        >
          {activeTicket ? (
            <>
              <div className="p-3.5 sm:p-4 border-b border-slate-100 bg-slate-50 flex flex-wrap justify-between items-center gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setActiveTicket(null)}
                    aria-label="Kembali ke daftar tiket"
                    className="lg:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-200/70"
                  >
                    <ArrowLeft weight="bold" className="w-5 h-5" />
                  </button>
                  <div className="min-w-0">
                    <h2 className="font-bold text-slate-800 truncate">{activeTicket.payload?.subject}</h2>
                    <p className="text-xs text-slate-500 font-semibold mt-0.5 truncate">
                      {activeTicket.merchants?.business_name || 'Tanpa Nama Toko'}
                    </p>
                  </div>
                </div>

                {activeTicket.status !== 'CLOSED' && (
                  <div className="flex items-center gap-2 shrink-0">
                    {!assignedAdmin && (
                      <button
                        type="button"
                        onClick={handleClaimTicket}
                        disabled={isSubmitting}
                        className="flex items-center gap-1.5 text-xs font-bold bg-[#00DDFD] text-slate-900 hover:bg-[#00c5e3] px-3.5 py-2 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <UserCheck weight="bold" className="w-4 h-4" />
                        <span>Ambil Tiket</span>
                      </button>
                    )}

                    {isClaimedByMe && (
                      <>
                        <button
                          type="button"
                          onClick={handleReleaseTicket}
                          disabled={isSubmitting}
                          className="flex items-center gap-1 text-xs font-bold bg-slate-200 text-slate-700 hover:bg-slate-300 px-3 py-1.5 rounded-full transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <ArrowCounterClockwise weight="bold" />
                          <span>Lepas</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleCloseTicket}
                          disabled={isSubmitting}
                          className="flex items-center gap-1 text-xs font-bold bg-slate-900 text-white hover:bg-rose-600 px-3 py-1.5 rounded-full transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <LockKey weight="fill" />
                          <span>Tutup Tiket</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Banner Status Klaim */}
              {activeTicket.status !== 'CLOSED' && isClaimedByOther && (
                <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-200 text-xs font-semibold text-rose-800 flex items-center gap-2">
                  <LockKey weight="fill" className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>
                    Tiket ini sudah diambil oleh admin <strong>{assignedAdmin.email}</strong>. Admin lain tidak dapat mengambil atau membalas tiket ini.
                  </span>
                </div>
              )}
              {activeTicket.status !== 'CLOSED' && !assignedAdmin && (
                <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs font-semibold text-amber-900 flex items-center justify-between gap-2">
                  <span>Klik <strong>Ambil Tiket</strong> terlebih dahulu agar tiket terkunci untuk kamu sebelum membalas.</span>
                </div>
              )}

              <div className="flex-1 p-4 sm:p-6 overflow-y-auto space-y-4 bg-slate-50/30" data-lenis-prevent="true">
                {activeTicket.payload?.messages?.map((msg: any, i: number) => (
                  <div
                    key={i}
                    className={`flex flex-col max-w-[80%] ${
                      msg.sender === 'ADMIN' ? 'ml-auto items-end' : 'mr-auto items-start'
                    }`}
                  >
                    <span className="text-[10px] font-bold text-slate-400 mb-1 ml-1">
                      {msg.sender === 'ADMIN'
                        ? msg.adminEmail
                          ? `CS (${msg.adminEmail})`
                          : 'Anda (CS)'
                        : activeTicket.merchants?.business_name}
                    </span>
                    <div
                      className={`p-3.5 rounded-2xl text-sm ${
                        msg.sender === 'ADMIN'
                          ? 'bg-[#00DDFD] text-slate-900 font-medium rounded-tr-sm'
                          : 'bg-white border border-slate-200 text-slate-800 rounded-tl-sm shadow-sm'
                      }`}
                    >
                      {msg.text && <p className="whitespace-pre-wrap">{msg.text}</p>}
                      <MessageAttachments attachments={msg.attachments} darkBubble={false} />
                    </div>
                    <span className="text-[10px] text-slate-400 mt-1">
                      {new Date(msg.timestamp).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                ))}
              </div>

              {activeTicket.status === 'CLOSED' ? (
                <div className="p-4 border-t border-slate-100 bg-slate-50 text-center text-sm font-semibold text-slate-500">
                  Tiket ini telah ditutup. Tidak dapat membalas lagi.
                </div>
              ) : isClaimedByMe ? (
                <form onSubmit={handleReply} className="p-4 border-t border-slate-100 bg-white">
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
                          handleSelectFiles(e.target.files);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                    <input
                      type="text"
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      placeholder="Ketik balasan ke merchant..."
                      className="flex-1 min-h-[44px] bg-slate-100 border-transparent focus:bg-white focus:border-[#00DDFD] focus:ring-1 focus:ring-[#00DDFD] rounded-xl px-4 py-3 text-sm font-medium text-slate-900 outline-none"
                    />
                    <button
                      type="submit"
                      disabled={(!newMessage.trim() && replyAttachments.length === 0) || isSubmitting || uploadingFiles}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center bg-[#00DDFD] text-slate-900 rounded-xl hover:bg-[#00c5e3] transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      <PaperPlaneRight weight="fill" className="w-5 h-5" />
                    </button>
                  </div>
                </form>
              ) : (
                <div className="p-4 border-t border-slate-100 bg-slate-50 text-center text-xs sm:text-sm font-semibold text-slate-500">
                  {isClaimedByOther
                    ? `Balasan dikunci karena tiket sedang ditangani oleh ${assignedAdmin.email}.`
                    : 'Ambil tiket terlebih dahulu untuk mulai membalas merchant.'}
                </div>
              )}
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-400 p-8 text-center">
              <Headset weight="duotone" className="w-16 h-16 mb-4 text-slate-200" />
              <p className="font-semibold text-slate-500">Pilih tiket merchant di samping untuk membalas</p>
            </div>
          )}
        </div>
      </div>

      {/* > Modal Pengaturan Nomor WhatsApp Tiap Admin */}
      <GsapModal
        isOpen={isWaModalOpen}
        onClose={() => setIsWaModalOpen(false)}
        panelClassName="bg-white rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 w-full max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain shadow-xl relative"
      >
        <button
          type="button"
          onClick={() => setIsWaModalOpen(false)}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1 rounded-lg"
        >
          <X weight="bold" className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2.5 mb-1.5">
          <WhatsappLogo weight="fill" className="w-6 h-6 text-emerald-600" />
          <h2 className="text-lg font-bold text-slate-900">No. WhatsApp Notifikasi Admin</h2>
        </div>
        <p className="text-xs text-slate-500 mb-4 leading-relaxed">
          Setiap ada tiket baru atau admin mengambil tiket, Bot Official KitaPay (<strong>6281219363321</strong>) mengirim notifikasi beserta link langsung untuk membuka tiket.
        </p>

        <div className="space-y-3">
          {adminProfiles.map((adm) => {
            const isMe = adm.id === currentAdmin?.id;
            return (
              <div key={adm.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 truncate">{adm.email}</span>
                  {isMe && (
                    <span className="px-2 py-0.5 rounded-md bg-[#00DDFD]/20 text-[#00A8C6] text-[10px] font-bold shrink-0">
                      Akun Kamu
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={waInputs[adm.id] ?? ''}
                    onChange={(e) => setWaInputs((prev) => ({ ...prev, [adm.id]: e.target.value }))}
                    placeholder="Contoh: 081234567890 atau 62812..."
                    className="flex-1 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#00DDFD]"
                  />
                  <button
                    type="button"
                    disabled={savingAdminId === adm.id}
                    onClick={() => handleSaveAdminWa(adm.id)}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {savingAdminId === adm.id ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </GsapModal>
    </div>
  );
}
