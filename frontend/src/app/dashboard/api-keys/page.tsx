'use client';

import React, { useState, useEffect } from 'react';
import { Key, Copy, Check, Warning, Eye, EyeSlash, ArrowsClockwise, Code, Lightning, CircleNotch } from '@phosphor-icons/react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

import { useAuth } from '@/components/AuthProvider';
import { useEnv } from '@/components/EnvProvider';
import { useToast } from '@/components/ToastProvider';
import { useConfirm } from '@/components/ConfirmModalProvider';
import { API_BASE_URL, SANDBOX_MERCHANT_ID, fetcher } from '@/lib/api';
import { PageSkeleton } from '@/components/PageSkeleton';
import useSWR from 'swr';
import { jsPDF } from 'jspdf';

const cn = (...inputs: (string | undefined | null | false)[]) => twMerge(clsx(inputs));

export default function ApiKeysPage() {
  const { user } = useAuth();
  const isSandbox = useEnv();
  const toast = useToast();
  const modal = useConfirm();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showLiveSecret, setShowLiveSecret] = useState(false);
  const [showTestSecret, setShowTestSecret] = useState(false);
  const [activeTab, setActiveTab] = useState<'keys' | 'quick-start'>('keys');
  const [embedAmount, setEmbedAmount] = useState('50000');
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [webhookTestResult, setWebhookTestResult] = useState<{ status: number; targetUrl: string; body: string } | null>(null);
  
  const { data, isLoading: loading, mutate } = useSWR(
    user ? `${API_BASE_URL}/merchant/api-keys/${user.id}` : null,
    fetcher
  );

  const [liveSecretKey, setLiveSecretKey] = useState<string | null>(null);
  const [sandboxSecretKey, setSandboxSecretKey] = useState<string | null>(null);
  const isVerified = data?.kycStatus === 'VERIFIED';

  useEffect(() => {
    if (data) {
      setLiveSecretKey(data.liveSecretKey);
      setSandboxSecretKey(data.sandboxSecretKey);
    }
  }, [data]);

  const generateKey = async (type: 'live' | 'sandbox') => {
    const isConfirmed = await modal.confirm(
      <div className="space-y-4 mt-1">
        <p>Apakah Anda yakin ingin membuat/mereset Secret Key <strong className="text-slate-700">{type.toUpperCase()}</strong>?</p>
        <p>Key lama tidak akan bisa digunakan lagi.</p>
        <div className="bg-orange-50 text-orange-800 p-4 rounded-xl border border-orange-200">
          <p className="font-bold mb-1">PENTING:</p>
          <p>Key yang baru <strong>HANYA AKAN DITAMPILKAN SATU KALI</strong> setelah Anda menekan tombol konfirmasi ini. Pastikan Anda bersiap untuk menyalinnya.</p>
        </div>
      </div>
    );
    if (!isConfirmed) return;
    
    try {
      const res = await fetch(`${API_BASE_URL}/merchant/api-keys/${user?.id}/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type })
      });
      if (res.ok) {
        const data = await res.json();
        if (type === 'live') setLiveSecretKey(data.key);
        else setSandboxSecretKey(data.key);
        
        downloadKeyPDF(type, data.key);
        
        toast.success(`Secret Key ${type.toUpperCase()} berhasil dibuat! PDF berhasil diunduh. Salin SEKARANG.`);
      }
    } catch (err) {
      console.error(err);
      toast.error('Gagal membuat key baru');
    }
  };

  const downloadKeyPDF = async (type: 'live' | 'sandbox', key: string) => {
    const doc = new jsPDF();
    
    const typeLabel = type === 'live' ? 'LIVE SECRET KEY' : 'SANDBOX SECRET KEY';
    const dateStr = new Date().toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' }) + ' WIB';
    
    // Header
    try {
      const img = new window.Image();
      img.src = '/KitaPay Blue Typograph.png';
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });
      
      const imgWidth = 45;
      const imgHeight = (img.height * imgWidth) / img.width;
      doc.addImage(img, 'PNG', 20, 12, imgWidth, imgHeight);
      
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      doc.setTextColor(0, 221, 253); // #00DDFD
      doc.text("Security", 20 + imgWidth + 4, 12 + imgHeight - 2);
    } catch (e) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(22);
      doc.setTextColor(0, 221, 253);
      doc.text("KitaPay Security", 20, 20);
    }
    
    doc.setFontSize(14);
    doc.setTextColor(30, 41, 59);
    doc.text("KREDENSIAL API", 20, 35);
    
    // Status
    doc.setFontSize(10);
    doc.setTextColor(239, 68, 68);
    doc.text("[DOKUMEN RAHASIA]", 150, 35);

    // Line
    doc.setDrawColor(226, 232, 240);
    doc.line(20, 42, 190, 42);
    
    // Content
    doc.setFont("helvetica", "normal");
    doc.setTextColor(100, 116, 139);
    doc.text("Tipe Key:", 20, 55);
    doc.text("Tanggal Dibuat:", 20, 65);
    doc.text("API Key:", 20, 85);
    
    doc.setFont("helvetica", "bold");
    doc.setTextColor(15, 23, 42);
    doc.text(typeLabel, 60, 55);
    doc.text(dateStr, 60, 65);
    
    // Key Box
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(20, 90, 170, 20, 3, 3, "FD");
    
    doc.setFont("courier", "bold");
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(key, 25, 103);
    
    // Warning
    doc.setFillColor(255, 247, 237);
    doc.setDrawColor(254, 215, 170);
    doc.roundedRect(20, 130, 170, 40, 3, 3, "FD");
    
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(154, 52, 18);
    doc.text("PERINGATAN KEAMANAN:", 25, 140);
    
    doc.setFont("helvetica", "normal");
    doc.setTextColor(194, 65, 12);
    doc.text("- Simpan file ini di tempat yang aman (Vault, .env file).", 25, 150);
    doc.text("- Jangan pernah bagikan atau commit kunci ini ke repository publik.", 25, 158);
    doc.text("- KitaPay TIDAK MENYIMPAN kunci asli ini. Jika hilang, Anda harus reset.", 25, 166);
    
    // Footer
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text("Dokumen ini di-generate otomatis secara aman di browser Anda.", 20, 280);
    
    doc.save(`KitaPay-${type.toUpperCase()}-SecretKey.pdf`);
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const API_KEYS = [
    { id: 'pk_live', name: 'Live Public Key (Merchant ID)', key: user?.id || 'Memuat...', type: 'live', isSecret: false, canGenerate: false },
    { id: 'sk_live', name: 'Live Secret Key', key: liveSecretKey || '', type: 'live', isSecret: true, canGenerate: true },
    { id: 'pk_test', name: 'Sandbox Public Key (Merchant ID)', key: user?.id || 'Memuat...', type: 'test', isSecret: false, canGenerate: false }, // Use same ID for public key, separated by secret key
    { id: 'sk_test', name: 'Sandbox Secret Key', key: sandboxSecretKey || '', type: 'test', isSecret: true, canGenerate: true },
  ];

  if (loading) {
    return <PageSkeleton />;
  }

  return (
    <div className="space-y-8 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <Key weight="duotone" className="w-6 h-6 text-[#00DDFD]" />
            API Keys &amp; Integrasi
          </h1>
          <p className="text-slate-500 text-sm mt-1">Atur API Key atau pasang tombol bayar instan di website kamu.</p>
        </div>

        <div className="inline-flex bg-slate-100 p-1 rounded-xl shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('keys')}
            className={cn(
              'px-4 py-2 rounded-lg text-xs font-bold transition-colors',
              activeTab === 'keys' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            API Keys
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('quick-start')}
            className={cn(
              'px-4 py-2 rounded-lg text-xs font-bold transition-colors',
              activeTab === 'quick-start' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            Integrasi Cepat (Copy-Paste)
          </button>
        </div>
      </div>

      {activeTab === 'quick-start' ? (
        <div className="space-y-6">
          {/* 3-Baris Embed Button Generator */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div>
                <h2 className="font-bold text-slate-900 flex items-center gap-2">
                  <Code weight="duotone" className="w-5 h-5 text-[#00DDFD]" />
                  <span>Embed Button Instan (3 Baris Kode)</span>
                </h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  Tempel kode di bawah ke halaman HTML / landing page Anda untuk menampilkan tombol &ldquo;Bayar Instan via KitaPay&rdquo;.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-500">Nominal (Rp):</span>
                <input
                  type="number"
                  min={1000}
                  value={embedAmount}
                  onChange={(e) => setEmbedAmount(e.target.value)}
                  className="w-28 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800"
                />
              </div>
            </div>

            {(() => {
              const clientId = user?.id || 'YOUR_CLIENT_ID';
              const snippet =
                `<button id="kitapay-pay-btn" data-client-id="${clientId}" data-amount="${Number(embedAmount) || 50000}" style="background:#0f172a;color:#fff;padding:12px 20px;border-radius:12px;font-weight:700;border:none;cursor:pointer;">Bayar Instan via KitaPay</button>\n` +
                `<script src="https://kitapay.rinzgroup.web.id/snap/embed.js" defer></script>`;
              return (
                <div className="space-y-3">
                  <pre className="bg-slate-900 text-slate-100 rounded-xl p-4 text-xs overflow-x-auto font-mono leading-relaxed">
                    {snippet}
                  </pre>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(snippet, 'embed_snippet')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
                  >
                    {copiedKey === 'embed_snippet' ? <Check weight="bold" className="w-4 h-4 text-emerald-400" /> : <Copy weight="bold" className="w-4 h-4" />}
                    <span>{copiedKey === 'embed_snippet' ? 'Kode Tersalin!' : 'Salin Kode Embed'}</span>
                  </button>
                </div>
              );
            })()}
          </div>

          {/* Sandbox Webhook Simulator */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 space-y-4">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <h2 className="font-bold text-slate-900 flex items-center gap-2">
                  <Lightning weight="fill" className="w-5 h-5 text-orange-500" />
                  <span>Test Webhook / Simulasi Bayar Sukses</span>
                </h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  Kirim callback webhook <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">PAID</code> simulasi ke server Anda dalam 1 klik tanpa scan QRIS manual.
                </p>
              </div>
              <button
                type="button"
                disabled={!isSandbox || testingWebhook || !user}
                onClick={async () => {
                  if (!user) return;
                  setTestingWebhook(true);
                  setWebhookTestResult(null);
                  try {
                    const res = await fetch(`${API_BASE_URL}/webhooks/sandbox-test`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ merchantId: user.id, amount: Number(embedAmount) || 25000 })
                    });
                    const json = await res.json();
                    if (!res.ok) throw new Error(json.error || 'Gagal mengirim simulasi webhook');
                    setWebhookTestResult({
                      status: json.responseStatus,
                      targetUrl: json.targetUrl,
                      body: json.responseBody || ''
                    });
                    toast.success(`Simulasi webhook terkirim (HTTP ${json.responseStatus})`);
                  } catch (err: any) {
                    toast.error(err.message || 'Gagal menjalankan simulasi webhook');
                  } finally {
                    setTestingWebhook(false);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {testingWebhook ? <CircleNotch className="w-4 h-4 animate-spin" /> : <Lightning weight="bold" className="w-4 h-4" />}
                <span>Test Webhook / Simulasi Bayar Sukses</span>
              </button>
            </div>

            {!isSandbox && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">
                Aktifkan toggle <strong>Sandbox</strong> di header dashboard untuk menggunakan simulator webhook ini.
              </p>
            )}

            {webhookTestResult && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs space-y-1">
                <p className="font-bold text-slate-800">
                  Target: <span className="font-mono font-normal">{webhookTestResult.targetUrl}</span>
                </p>
                <p className="font-bold text-slate-800">
                  HTTP Status: <span className={webhookTestResult.status >= 200 && webhookTestResult.status < 300 ? 'text-emerald-600' : 'text-rose-600'}>{webhookTestResult.status}</span>
                </p>
                {webhookTestResult.body && (
                  <pre className="bg-white border border-slate-200 rounded-lg p-2.5 mt-2 overflow-x-auto text-slate-700">
                    {webhookTestResult.body}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
      <>
      {/* Warning Banner */}
      <div className="bg-orange-50 border border-orange-200 p-4 rounded-2xl flex items-start space-x-3">
        <Warning weight="duotone" className="w-5 h-5 text-orange-600 shrink-0 mt-0.5" />
        <div>
          <h4 className="text-sm font-bold text-orange-800">Peringatan Keamanan</h4>
          <p className="text-sm text-orange-700 mt-1">Jangan pernah membagikan Secret Key Anda atau mengeksposnya pada kode frontend. Simpan Secret Key dengan aman di server Anda. Public Key aman digunakan di frontend.</p>
        </div>
      </div>

      {/* > Banner Wajib KYC untuk Penggunaan API Key */}
      {!isVerified && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Warning weight="fill" className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <p className="text-sm text-amber-900 font-medium">
              <strong>API Key masih terkunci.</strong> Yuk, verifikasi KYC dulu biar kamu bisa bikin dan pakai API Key.
            </p>
          </div>
          <a
            href="/dashboard/kyc"
            className="shrink-0 inline-flex items-center justify-center px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 transition-colors"
          >
            Lengkapi KYC
          </a>
        </div>
      )}

      <div className="space-y-6">
        {/* Live Environment */}
        {!isSandbox && (
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="p-6 border-b border-slate-200 flex items-center justify-between bg-slate-50/50">
              <div>
                <h3 className="font-semibold text-slate-800">Lingkungan Live</h3>
                <p className="text-sm text-slate-500 mt-0.5">Gunakan key ini untuk memproses transaksi uang sungguhan.</p>
              </div>
              <div className="px-3 py-1 bg-green-100 text-green-700 text-xs font-bold rounded-full">PRODUCTION</div>
            </div>
            <div className="p-6 space-y-6">
              {API_KEYS.filter(k => k.type === 'live').map(k => (
                <div key={k.id}>
                  <div className="text-sm font-medium text-slate-700 mb-1.5 flex justify-between items-center">
                    <span>{k.name}</span>
                  </div>
                  <div className="flex items-center">
                    <input 
                      type={k.isSecret && !showLiveSecret ? "password" : "text"} 
                      value={k.key} 
                      readOnly 
                      placeholder={k.isSecret ? "Belum dibuat. Silakan generate key baru." : ""}
                      className="w-full bg-slate-50 border border-slate-200 border-r-0 rounded-l-xl px-4 py-3 text-sm font-mono text-slate-700 focus:outline-none"
                    />
                    {k.isSecret && k.key && (
                      <button 
                        onClick={() => setShowLiveSecret(!showLiveSecret)}
                        className="bg-slate-50 border border-y-slate-200 border-x-0 px-3 py-3 text-slate-400 hover:text-slate-600 transition-colors"
                      >
                        {showLiveSecret ? <EyeSlash weight="bold" className="w-4 h-4" /> : <Eye weight="bold" className="w-4 h-4" />}
                      </button>
                    )}
                    {k.canGenerate && (
                      <button 
                        disabled={!isVerified}
                        onClick={() => generateKey('live')}
                        className="bg-slate-50 border border-y-slate-200 border-x-0 px-3 py-3 text-orange-500 hover:text-orange-600 transition-colors border-l disabled:opacity-40 disabled:cursor-not-allowed"
                        title={isVerified ? 'Generate / Reset Key' : 'Wajib KYC untuk membuat API Key'}
                      >
                        <ArrowsClockwise weight="bold" className="w-4 h-4" />
                      </button>
                    )}
                    <button 
                      onClick={() => k.key && copyToClipboard(k.key, k.id)}
                      disabled={!k.key}
                      className={cn(
                        "border border-slate-200 rounded-r-xl px-4 py-3 font-semibold text-sm transition-colors flex items-center space-x-2",
                        !k.key ? "bg-slate-100 text-slate-400 cursor-not-allowed" : 
                        copiedKey === k.id ? "bg-green-500 text-white border-green-500" : "bg-white text-slate-700 hover:bg-slate-50 hover:text-[#00DDFD]"
                      )}
                    >
                      {copiedKey === k.id ? <Check weight="bold" className="w-4 h-4" /> : <Copy weight="bold" className="w-4 h-4" />}
                      <span className="hidden sm:inline">{copiedKey === k.id ? 'Tersalin!' : 'Salin'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        
        {/* Test Environment */}
        {isSandbox && (
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-6 border-b border-slate-200 flex items-center justify-between bg-slate-50/50">
            <div>
              <h3 className="font-semibold text-slate-800">Lingkungan Uji Coba</h3>
              <p className="text-sm text-slate-500 mt-0.5">Gunakan key ini untuk mensimulasikan transaksi tanpa uang sungguhan.</p>
            </div>
            <div className="px-3 py-1 bg-slate-100 text-slate-600 text-xs font-bold rounded-full">SANDBOX</div>
          </div>
          <div className="p-6 space-y-6">
            {API_KEYS.filter(k => k.type === 'test').map(k => (
              <div key={k.id}>
                <div className="text-sm font-medium text-slate-700 mb-1.5 flex justify-between items-center">
                  <span>{k.name}</span>
                </div>
                <div className="flex items-center">
                  <input 
                    type={k.isSecret && !showTestSecret ? "password" : "text"} 
                    value={k.key} 
                    readOnly 
                    placeholder={k.isSecret ? "Belum dibuat. Silakan generate key baru." : ""}
                    className="w-full bg-slate-50 border border-slate-200 border-r-0 rounded-l-xl px-4 py-3 text-sm font-mono text-slate-700 focus:outline-none"
                  />
                  {k.isSecret && k.key && (
                    <button 
                      onClick={() => setShowTestSecret(!showTestSecret)}
                      className="bg-slate-50 border border-y-slate-200 border-x-0 px-3 py-3 text-slate-400 hover:text-slate-600 transition-colors"
                    >
                      {showTestSecret ? <EyeSlash weight="bold" className="w-4 h-4" /> : <Eye weight="bold" className="w-4 h-4" />}
                    </button>
                  )}
                  {k.canGenerate && (
                    <button 
                      disabled={!isVerified}
                      onClick={() => generateKey('sandbox')}
                      className="bg-slate-50 border border-y-slate-200 border-x-0 px-3 py-3 text-orange-500 hover:text-orange-600 transition-colors border-l disabled:opacity-40 disabled:cursor-not-allowed"
                      title={isVerified ? 'Generate / Reset Key' : 'Wajib KYC untuk membuat API Key'}
                    >
                      <ArrowsClockwise weight="bold" className="w-4 h-4" />
                    </button>
                  )}
                  <button 
                    onClick={() => k.key && copyToClipboard(k.key, k.id)}
                    disabled={!k.key}
                    className={cn(
                      "border border-slate-200 rounded-r-xl px-4 py-3 font-semibold text-sm transition-colors flex items-center space-x-2",
                      !k.key ? "bg-slate-100 text-slate-400 cursor-not-allowed" : 
                      copiedKey === k.id ? "bg-green-500 text-white border-green-500" : "bg-white text-slate-700 hover:bg-slate-50 hover:text-[#00DDFD]"
                    )}
                  >
                    {copiedKey === k.id ? <Check weight="bold" className="w-4 h-4" /> : <Copy weight="bold" className="w-4 h-4" />}
                    <span className="hidden sm:inline">{copiedKey === k.id ? 'Tersalin!' : 'Salin'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
        )}
      </div>
      </>
      )}
    </div>
  );
}
