'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  WhatsappLogo,
  Package,
  Lightning,
  Wrench,
  QrCode,
  Plus,
  PencilSimple,
  Trash,
  CheckCircle,
  XCircle,
  Clock,
  ChatText,
  Copy,
  ArrowsClockwise,
  DeviceMobile,
  ShoppingBag,
  MagnifyingGlass,
  ArrowSquareOut,
  X,
  UsersThree,
  CircleNotch,
  PaperPlaneRight,
  Tag,
  Sparkle,
  UploadSimple,
  WarningCircle,
  ShieldCheck,
  Image as ImageIcon,
  Eye,
  Receipt,
  Printer,
  Check,
  ArrowLeft,
  CaretDown,
  UserCircle,
  Phone
} from '@phosphor-icons/react';
import { Listbox, Transition } from '@headlessui/react';
import { QRCodeSVG } from 'qrcode.react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

import { useAuth } from '@/components/AuthProvider';
import { useEnv } from '@/components/EnvProvider';
import { useToast } from '@/components/ToastProvider';
import { useConfirm } from '@/components/ConfirmModalProvider';
import { API_BASE_URL, BOT_API_BASE_URL } from '@/lib/api';

const cn = (...inputs: (string | undefined | null | false)[]) => twMerge(clsx(inputs));

export interface BotProduct {
  id?: string;
  merchant_id?: string;
  code: string;
  name: string;
  description: string;
  price: number;
  type: 'digital' | 'physical' | 'service';
  stock: number;
  digital_payload?: string | null;
  image_url?: string | null;
  is_active?: boolean;
}

export interface BotSessionStatus {
  merchantId: string;
  status: 'CONNECTED' | 'PAIRING' | 'CONNECTING' | 'DISCONNECTED';
  phoneNumber: string | null;
  ownerPhone: string | null;
  qr: string | null;
  pairingCode: string | null;
  botName: string;
  greetingMessage: string;
}

export interface BotOrder {
  id: string;
  invoice_code: string;
  customer_phone: string;
  customer_name: string | null;
  shipping_address: string | null;
  order_notes: string | null;
  items: Array<{
    code: string;
    name: string;
    price: number;
    qty: number;
    type: string;
    subtotal: number;
  }>;
  total_amount: number;
  status: 'UNPAID' | 'PAID' | 'SHIPPED' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED';
  payment_method: string;
  digital_delivered?: boolean;
  created_at: string;
  kitapay_transaction_id?: string | null;
}

export interface BotGroup {
  id: string;
  name: string;
  description?: string;
  participantCount: number;
  isWhitelisted: boolean;
  creationTime?: string | null;
}

export interface BotAdmin {
  id: string;
  merchant_id?: string;
  name: string;
  phone: string;
  role: 'sales' | 'service' | 'support' | 'general';
  role_label: string;
  description?: string;
  is_active: boolean;
  auto_notify?: boolean;
  created_at?: string;
}

export interface BotLiveSession {
  id: string;
  merchantId: string;
  customerPhone: string;
  customerName: string;
  adminPhone: string;
  adminName: string;
  adminRole: string;
  adminRoleLabel: string;
  reason: string;
  status: 'ACTIVE' | 'CLOSED';
  startedAt: string;
  lastActivityAt: string;
  messageCount: number;
}

// > Tipe Data Preset Promosi (Poster, Teks & Pengaturan Target)
export interface PromoPreset {
  id: string;
  name: string;
  posterUrl: string;
  caption: string;
  productCode?: string;
  targetStatus: boolean;
  targetGroups: boolean;
  targetGroupJids: string[];
  createdAt?: string;
  updatedAt?: string;
}

export const ROLE_OPTIONS = [
  { id: 'sales', name: 'CS Penjualan & Produk', desc: 'Menangani rekomendasi produk, stok & pemesanan baru' },
  { id: 'service', name: 'Tim Desain & Jasa', desc: 'Menangani konsultasi materi, brief desain, revisi & jasa' },
  { id: 'support', name: 'Bantuan & Komplain', desc: 'Menangani kendala pembayaran, akun/lisensi & komplain' },
  { id: 'general', name: 'Admin Umum / Kasir', desc: 'Menangani seluruh pertanyaan umum toko & backup CS' },
];

export default function KitaOrderPage() {
  const { user } = useAuth();
  const isSandbox = useEnv();
  const toast = useToast();
  const modal = useConfirm();

  // > Gunakan ID Merchant dari Sesi Login Aktif (Tanpa Fallback UUID Hardcoded)
  const merchantId = user?.id || '';

  // Navigation tab
  const [activeTab, setActiveTab] = useState<'katalog' | 'promosi' | 'admins' | 'koneksi' | 'pesanan'>('katalog');

  // Loading states
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Multi-Admin State
  const [admins, setAdmins] = useState<BotAdmin[]>([]);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState<BotAdmin | null>(null);
  const [adminForm, setAdminForm] = useState<{
    name: string;
    phone: string;
    role: 'sales' | 'service' | 'support' | 'general';
    description: string;
    is_active: boolean;
    auto_notify: boolean;
  }>({
    name: '',
    phone: '',
    role: 'sales',
    description: '',
    is_active: true,
    auto_notify: true,
  });
  const [isSubmittingAdmin, setIsSubmittingAdmin] = useState(false);
  const [searchAdmin, setSearchAdmin] = useState('');
  const [filterAdminRole, setFilterAdminRole] = useState<'all' | 'sales' | 'service' | 'support' | 'general'>('all');

  // Live Chat Sessions State (Proxy Relay Dua Arah)
  const [liveSessions, setLiveSessions] = useState<BotLiveSession[]>([]);
  const [closingSessionId, setClosingSessionId] = useState<string | null>(null);

  // Promo & Broadcast State (Uploaded Poster via Cloudinary & Custom Caption)
  const [posterUrl, setPosterUrl] = useState<string>('');
  const [posterBase64, setPosterBase64] = useState<string>('');
  const [isUploadingPoster, setIsUploadingPoster] = useState(false);
  const [captionText, setCaptionText] = useState<string>('');
  const [selectedProductCode, setSelectedProductCode] = useState<string>('');
  const [targetStatus, setTargetStatus] = useState(true);
  const [targetGroups, setTargetGroups] = useState(true);
  const [promoTargetGroupJids, setPromoTargetGroupJids] = useState<string[]>([]);
  const [promoGroupSearch, setPromoGroupSearch] = useState<string>('');
  const [publishingPromo, setPublishingPromo] = useState(false);
  const [promoHistory, setPromoHistory] = useState<any[]>([]);
  const [loadingPromoHistory, setLoadingPromoHistory] = useState(false);
  const [promoContactsCount, setPromoContactsCount] = useState<number>(0);
  const [syncingPromoContacts, setSyncingPromoContacts] = useState(false);
  const [showImportContacts, setShowImportContacts] = useState(false);
  const [importContactsText, setImportContactsText] = useState('');
  const [importingContacts, setImportingContacts] = useState(false);

  // > State Preset Promosi (Simpan, Pakai, & Edit Preset)
  const [promoPresets, setPromoPresets] = useState<PromoPreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [isPresetModalOpen, setIsPresetModalOpen] = useState(false);
  const [editingPreset, setEditingPreset] = useState<PromoPreset | null>(null);
  const [presetNameInput, setPresetNameInput] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);

  // Bot Session State
  const [session, setSession] = useState<BotSessionStatus | null>(null);
  const [connectMode, setConnectMode] = useState<'qr' | 'pairing'>('qr');
  const [pairingPhoneInput, setPairingPhoneInput] = useState('');
  const [isStartingSession, setIsStartingSession] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Group Whitelist State
  const [groups, setGroups] = useState<BotGroup[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [togglingGroupId, setTogglingGroupId] = useState<string | null>(null);
  const [searchGroup, setSearchGroup] = useState('');

  // Settings State (Owner Phone & Bot Profile)
  const [ownerPhoneInput, setOwnerPhoneInput] = useState('');
  const [botNameInput, setBotNameInput] = useState('KitaOrder');
  const [greetingInput, setGreetingInput] = useState('');
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Products State
  const [products, setProducts] = useState<BotProduct[]>([]);
  const [productFilter, setProductFilter] = useState<'all' | 'digital' | 'physical' | 'service'>('all');
  const [searchProduct, setSearchProduct] = useState('');
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<BotProduct | null>(null);
  const [productForm, setProductForm] = useState<BotProduct>({
    code: '',
    name: '',
    description: '',
    price: 10000,
    type: 'digital',
    stock: 10,
    digital_payload: '',
  });
  const [isSubmittingProduct, setIsSubmittingProduct] = useState(false);

  // Orders State
  const [orders, setOrders] = useState<BotOrder[]>([]);
  const [searchOrder, setSearchOrder] = useState('');
  const [orderFilter, setOrderFilter] = useState<'active' | 'all' | 'PAID' | 'UNPAID' | 'EXPIRED'>('active');
  const [selectedOrderForDetail, setSelectedOrderForDetail] = useState<BotOrder | null>(null);
  const [copiedCheckoutUrl, setCopiedCheckoutUrl] = useState(false);

  // Helper status kedaluwarsa pesanan (> 60 menit)
  const isOrderExpired = (ord: BotOrder): boolean => {
    if (ord.status === 'EXPIRED') return true;
    if (ord.status === 'PAID' || ord.status === 'COMPLETED') return false;
    const createdAt = new Date(ord.created_at).getTime();
    if (isNaN(createdAt)) return false;
    return Date.now() - createdAt > 60 * 60 * 1000;
  };

  const getEffectiveOrderStatus = (ord: BotOrder): 'PAID' | 'UNPAID' | 'EXPIRED' => {
    if (ord.status === 'PAID' || ord.status === 'COMPLETED') return 'PAID';
    if (isOrderExpired(ord)) return 'EXPIRED';
    return 'UNPAID';
  };

  // Webhook Simulator State
  const [isSimulatorOpen, setIsSimulatorOpen] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState('');
  const [customInvoiceInput, setCustomInvoiceInput] = useState('');
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationResult, setSimulationResult] = useState<any>(null);
  const [quickSimulatingId, setQuickSimulatingId] = useState<string | null>(null);

  // Run Webhook Simulation (Khusus Mode Sandbox)
  const handleRunSimulation = async (targetInvoice?: string) => {
    if (!isSandbox) {
      toast.error('Simulasi webhook hanya dapat dilakukan dalam mode Sandbox.');
      return;
    }

    const invoiceToSimulate = (targetInvoice || selectedInvoice || customInvoiceInput).trim().toUpperCase();
    if (!invoiceToSimulate) {
      toast.error('Pilih atau masukkan kode Invoice yang ingin disimulasikan');
      return;
    }

    if (targetInvoice) {
      setQuickSimulatingId(targetInvoice);
    } else {
      setIsSimulating(true);
      setSimulationResult(null);
    }

    try {
      const res = await fetch(`${BOT_API_BASE_URL}/webhook/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceCode: invoiceToSimulate,
          merchantId,
          isSandbox: true,
        }),
      });

      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(
          res.status === 413
            ? 'Ukuran poster terlalu besar (maksimal 50MB).'
            : res.status === 502 || res.status === 503
              ? 'Layanan bot WhatsApp sedang offline. Silakan coba sesaat lagi.'
              : `Respon server bot tidak valid (HTTP ${res.status}).`
        );
      }

      if (res.ok && json.success) {
        toast.success(`Pembayaran ${invoiceToSimulate} berhasil disimulasikan LUNAS!`);
        setSimulationResult(json);
        setOrders((prev) =>
          prev.map((o) => (o.invoice_code === invoiceToSimulate ? { ...o, status: 'PAID' } : o))
        );
        setSelectedOrderForDetail((prev) =>
          prev && prev.invoice_code === invoiceToSimulate ? { ...prev, status: 'PAID' } : prev
        );
        await Promise.allSettled([fetchOrders(), fetchProducts()]);
      } else {
        toast.error(json.error || 'Simulasi gagal');
        setSimulationResult({ error: json.error || 'Gagal memproses simulasi' });
      }
    } catch (err: any) {
      toast.error(err.message || 'Terjadi kesalahan saat memproses simulasi');
      setSimulationResult({ error: err.message || 'Network error' });
    } finally {
      setIsSimulating(false);
      setQuickSimulatingId(null);
    }
  };

  // Fetch Live Chat Sessions (Proxy Relay Dua Arah)
  const fetchLiveSessions = useCallback(async () => {
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/admins/sessions/${merchantId}`);
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setLiveSessions(json.data);
        }
      }
    } catch (err) {
      console.warn('Bot live sessions service unreachable:', err);
    }
  }, [merchantId]);

  const handleCloseLiveSession = async (sess: BotLiveSession) => {
    const ok = await modal.confirm(
      `Akhiri sesi live chat antara Admin ${sess.adminName} dan pelanggan +${sess.customerPhone}? Bot WhatsApp akan kembali melayani pelanggan ini secara otomatis.`,
      'Akhiri Sesi Live Chat'
    );
    if (!ok) return;

    setClosingSessionId(sess.id);
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/admins/sessions/${sess.id}/close`, { method: 'POST' });
      if (res.ok) {
        toast.success('Sesi live chat berhasil diakhiri.');
        fetchLiveSessions();
      } else {
        toast.error('Gagal mengakhiri sesi.');
      }
    } catch (err: any) {
      toast.error(err.message || 'Gagal terhubung ke bot');
    } finally {
      setClosingSessionId(null);
    }
  };

  // Fetch Admins
  const fetchAdmins = useCallback(async () => {
    setLoadingAdmins(true);
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/admins/${merchantId}`);
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setAdmins(json.data);
        }
      }
      // Ambil juga status sesi live chat aktif
      fetchLiveSessions();
    } catch (err) {
      console.warn('Bot admins service unreachable:', err);
    } finally {
      setLoadingAdmins(false);
    }
  }, [merchantId, fetchLiveSessions]);

  // Fetch session status
  const fetchSessionStatus = useCallback(async () => {
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/session/status/${merchantId}`);
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          setSession(json.data);
          if (json.data.ownerPhone) {
            setOwnerPhoneInput(json.data.ownerPhone);
          }
          if (json.data.botName) setBotNameInput(json.data.botName);
          if (json.data.greetingMessage) setGreetingInput(json.data.greetingMessage);
        }
      }
    } catch (err) {
      console.warn('Bot session status service unreachable:', err);
    }
  }, [merchantId]);

  // Fetch products
  const fetchProducts = useCallback(async () => {
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/products/${merchantId}`);
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setProducts(json.data);
        }
      }
    } catch (err) {
      console.warn('Bot products service unreachable:', err);
    }
  }, [merchantId]);

  // Fetch orders (realtime & no-cache)
  const fetchOrders = useCallback(async () => {
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/orders/${merchantId}?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setOrders(json.data);
          setSelectedOrderForDetail((prev) => {
            if (!prev) return null;
            const updated = json.data.find((o: any) => o.invoice_code === prev.invoice_code);
            return updated || prev;
          });
        }
      }
    } catch (err) {
      console.warn('Bot orders service unreachable:', err);
    }
  }, [merchantId]);

  // Fetch groups
  const fetchGroups = useCallback(async () => {
    if (!merchantId) return;
    setLoadingGroups(true);
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/groups/${merchantId}`);
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setGroups(json.data);
          // Jika belum ada grup yang dipilih, pilih grup whitelist sebagai default
          setPromoTargetGroupJids((prev) => {
            if (prev.length > 0) return prev;
            const whitelisted = json.data.filter((g: any) => g.isWhitelisted).map((g: any) => g.id);
            return whitelisted;
          });
        }
      }
    } catch (e) {
      console.warn('Gagal fetch daftar grup bot:', e);
    } finally {
      setLoadingGroups(false);
    }
  }, [merchantId]);

  // Toggle Group Whitelist
  const handleToggleGroup = async (group: BotGroup) => {
    setTogglingGroupId(group.id);
    const newStatus = !group.isWhitelisted;
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/groups/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          merchantId,
          groupJid: group.id,
          enabled: newStatus,
          groupName: group.name
        })
      });
      if (res.ok) {
        const json = await res.json();
        toast.success(json.message || `Grup ${group.name} berhasil ${newStatus ? 'diaktifkan' : 'dinonaktifkan'}`);
        setGroups(prev => prev.map(g => g.id === group.id ? { ...g, isWhitelisted: newStatus } : g));
      } else {
        toast.error('Gagal memperbarui izin grup');
      }
    } catch (e: any) {
      toast.error(e.message || 'Gagal mengubah status grup');
    } finally {
      setTogglingGroupId(null);
    }
  };

  // Promo: Upload Poster Image to Cloudinary (same Cloudinary as KitaPay project)
  const handlePosterUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      toast.error('Ukuran poster maksimal 10MB');
      return;
    }

    // Baca base64 lokal untuk penyiaran instan tanpa lag
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        setPosterBase64(ev.target.result);
      }
    };
    reader.readAsDataURL(file);

    setIsUploadingPoster(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('folder', 'kitapay_promosi');

      const res = await fetch(`${API_BASE_URL}/upload`, {
        method: 'POST',
        body: formData,
      });

      const json = await res.json();
      if (res.ok && json.secure_url) {
        setPosterUrl(json.secure_url);
        toast.success('Poster iklan berhasil diunggah ke Cloudinary!');
      } else {
        toast.error(json.error || json.details || 'Gagal mengunggah poster ke Cloudinary');
      }
    } catch (err: any) {
      console.error('Cloudinary upload error:', err);
      toast.error(`Gagal upload poster: ${err.message}`);
    } finally {
      setIsUploadingPoster(false);
      e.target.value = '';
    }
  };

  // Promo: Insert Product Info Template
  const handleInsertProductInfo = (code: string) => {
    const prod = products.find(p => p.code === code);
    if (!prod) return;

    setSelectedProductCode(code);
    const formattedPrice = new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0
    }).format(prod.price);

    const template = `🔥 *RESTOCK: ${prod.name.toUpperCase()}*\n` +
      `HARGANYA CUMAN ${formattedPrice}!!\n` +
      `Stok: ${prod.stock} Tersedia\n\n` +
      `👉 *Cara Pembelian:*\n` +
      `Balas di chat ini: ketik *!beli ${prod.code}*\n` +
      `Atau hubungi bot toko untuk order instan.`;

    if (!captionText) {
      setCaptionText(template);
    } else {
      setCaptionText(prev => prev + '\n\n' + template);
    }
    toast.success(`Format info ${prod.name} dimasukkan ke teks.`);
  };

  // > Muat Draf Promosi Terisolasi per Merchant (Tanpa Gambar Default Lintas Akun)
  useEffect(() => {
    if (typeof window === 'undefined' || !merchantId) return;
    try {
      const saved = localStorage.getItem(`kitapay_promo_draft_${merchantId}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        setPosterUrl(parsed.posterUrl || '');
        setCaptionText(parsed.captionText || '');
        setSelectedProductCode(parsed.selectedProductCode || '');
        return;
      }
    } catch { }
    setPosterUrl('');
    setCaptionText('');
    setSelectedProductCode('');
  }, [merchantId]);

  // > Simpan Draf Promosi per Merchant ke LocalStorage
  useEffect(() => {
    if (typeof window === 'undefined' || !merchantId) return;
    try {
      const storageKey = `kitapay_promo_draft_${merchantId}`;
      if (posterUrl || captionText || selectedProductCode) {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            posterUrl,
            captionText,
            selectedProductCode
          })
        );
      } else {
        localStorage.removeItem(storageKey);
      }
    } catch { }
  }, [merchantId, posterUrl, captionText, selectedProductCode]);

  // Promo: Fetch History
  const fetchPromoHistory = useCallback(async () => {
    setLoadingPromoHistory(true);
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/promo/history/${merchantId}`);
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setPromoHistory(json.data);
        }
      }
    } catch (e) {
      console.warn('Gagal memuat riwayat promo:', e);
    } finally {
      setLoadingPromoHistory(false);
    }
  }, [merchantId]);

  // > Ambil Daftar Preset Promosi Merchant
  const fetchPromoPresets = useCallback(async () => {
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/promo/presets/${merchantId}`);
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setPromoPresets(json.data);
        }
      }
    } catch (e) {
      console.warn('Gagal memuat preset promo:', e);
    }
  }, [merchantId]);

  // > Terapkan Preset Promosi ke Form Siaran
  const handleApplyPreset = (preset: PromoPreset) => {
    setPosterUrl(preset.posterUrl || '');
    setPosterBase64('');
    setCaptionText(preset.caption || '');
    setSelectedProductCode(preset.productCode || '');
    setTargetStatus(preset.targetStatus !== false);
    setTargetGroups(Boolean(preset.targetGroups));
    setPromoTargetGroupJids(Array.isArray(preset.targetGroupJids) ? preset.targetGroupJids : []);
    setActivePresetId(preset.id);
    toast.success(`Preset "${preset.name}" diterapkan.`);
  };

  // > Buka Modal Simpan Preset Baru atau Edit Preset Tertentu
  const handleOpenPresetModal = (presetToEdit?: PromoPreset) => {
    if (presetToEdit) {
      handleApplyPreset(presetToEdit);
      setEditingPreset(presetToEdit);
      setPresetNameInput(presetToEdit.name);
    } else {
      setEditingPreset(null);
      setPresetNameInput('');
    }
    setIsPresetModalOpen(true);
  };

  // > Simpan atau Perbarui Preset Promosi ke Server
  const handleSavePreset = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanName = presetNameInput.trim();
    if (!cleanName) {
      toast.error('Masukkan nama preset terlebih dahulu.');
      return;
    }
    if (!posterUrl && !captionText.trim()) {
      toast.error('Unggah poster atau isi teks pesan terlebih dahulu.');
      return;
    }

    setSavingPreset(true);
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/promo/presets/${merchantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingPreset?.id,
          name: cleanName,
          posterUrl,
          caption: captionText,
          productCode: selectedProductCode,
          targetStatus,
          targetGroups,
          targetGroupJids: promoTargetGroupJids,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Gagal menyimpan preset.');
      }
      if (Array.isArray(json.presets)) {
        setPromoPresets(json.presets);
      } else {
        await fetchPromoPresets();
      }
      if (json.data?.id) {
        setActivePresetId(json.data.id);
      }
      setIsPresetModalOpen(false);
      setEditingPreset(null);
      toast.success(editingPreset ? `Preset "${cleanName}" diperbarui.` : `Preset "${cleanName}" disimpan.`);
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menyimpan preset promosi.');
    } finally {
      setSavingPreset(false);
    }
  };

  // > Simpan Perubahan Langsung ke Preset yang Sedang Aktif
  const handleQuickUpdateActivePreset = async () => {
    const activeObj = promoPresets.find((p) => p.id === activePresetId);
    if (!activeObj) return;
    setSavingPreset(true);
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/promo/presets/${merchantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activeObj.id,
          name: activeObj.name,
          posterUrl,
          caption: captionText,
          productCode: selectedProductCode,
          targetStatus,
          targetGroups,
          targetGroupJids: promoTargetGroupJids,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Gagal memperbarui preset.');
      }
      if (Array.isArray(json.presets)) setPromoPresets(json.presets);
      toast.success(`Perubahan pada preset "${activeObj.name}" disimpan.`);
    } catch (err: any) {
      toast.error(err?.message || 'Gagal memperbarui preset.');
    } finally {
      setSavingPreset(false);
    }
  };

  // > Hapus Preset Promosi
  const handleDeletePreset = async (preset: PromoPreset) => {
    const confirmed = await modal.confirm(
      `Hapus preset promosi "${preset.name}"?`,
      'Hapus Preset Promosi'
    );
    if (!confirmed) return;

    try {
      const res = await fetch(`${BOT_API_BASE_URL}/promo/presets/${merchantId}/${preset.id}`, {
        method: 'DELETE',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Gagal menghapus preset.');
      }
      if (Array.isArray(json.data)) {
        setPromoPresets(json.data);
      } else {
        setPromoPresets((prev) => prev.filter((p) => p.id !== preset.id));
      }
      if (activePresetId === preset.id) setActivePresetId(null);
      toast.success(`Preset "${preset.name}" dihapus.`);
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menghapus preset.');
    }
  };

  // Promo: Fetch Contacts Count
  const fetchPromoContacts = useCallback(async () => {
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/promo/contacts/${merchantId}`);
      if (res.ok) {
        const json = await res.json();
        if (json.success && typeof json.count === 'number') {
          setPromoContactsCount(json.count);
        }
      }
    } catch (e) {
      console.warn('Gagal memuat kontak bot promo:', e);
    }
  }, [merchantId]);

  // > Sinkronkan Ulang Kontak WhatsApp (App State + Mapping LID) untuk Status WA
  const handleSyncPromoContacts = async () => {
    if (syncingPromoContacts) return;
    setSyncingPromoContacts(true);
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/promo/contacts/${merchantId}/sync`, {
        method: 'POST',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Gagal menyinkronkan kontak.');
      }
      if (typeof json.count === 'number') setPromoContactsCount(json.count);
      toast.success(
        `Kontak disinkronkan: ${json.count ?? 0} nomor${json.added > 0 ? ` (+${json.added} baru)` : ''}.`
      );
    } catch (err: any) {
      toast.error(err?.message || 'Gagal menyinkronkan kontak WA.');
    } finally {
      setSyncingPromoContacts(false);
    }
  };

  // > Impor Daftar Nomor / File .VCF dari HP ke Penerima Status WA
  const handleImportPromoContacts = async (overrideText?: string) => {
    const rawText = (overrideText ?? importContactsText).trim();
    if (!rawText || importingContacts) return;
    setImportingContacts(true);
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/promo/contacts/${merchantId}/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Gagal mengimpor kontak.');
      }
      if (typeof json.count === 'number') setPromoContactsCount(json.count);
      setImportContactsText('');
      setShowImportContacts(false);
      toast.success(
        `Berhasil memproses ${json.parsedCount ?? 0} nomor${json.imported > 0 ? ` (${json.imported} kontak baru)` : ''}. Total: ${json.count ?? 0} kontak.`
      );
    } catch (err: any) {
      toast.error(err?.message || 'Gagal mengimpor kontak.');
    } finally {
      setImportingContacts(false);
    }
  };

  // Promo: Publish Promo to Status WA and/or Groups
  const handlePublishPromo = async () => {
    if (!posterUrl) {
      toast.error('Harap unggah poster gambar iklan terlebih dahulu.');
      return;
    }
    if (!captionText.trim()) {
      toast.error('Teks iklan / caption tidak boleh kosong.');
      return;
    }
    if (!targetStatus && !targetGroups) {
      toast.error('Pilih minimal satu target publikasi (Status WhatsApp atau Grup).');
      return;
    }
    if (targetGroups && promoTargetGroupJids.length === 0) {
      toast.error('Pilih minimal 1 grup sasaran iklan di daftar grup WhatsApp di bawah.');
      return;
    }

    setPublishingPromo(true);
    try {
      const targets: string[] = [];
      if (targetStatus) targets.push('status');
      if (targetGroups) targets.push('groups');

      const res = await fetch(`${BOT_API_BASE_URL}/promo/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          merchantId,
          posterUrl,
          posterBase64: posterBase64 || undefined,
          caption: captionText,
          productCode: selectedProductCode || undefined,
          targets,
          targetGroupJids: promoTargetGroupJids
        })
      });

      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(
          res.status === 413
            ? 'Ukuran poster terlalu besar (maksimal 50MB).'
            : res.status === 502 || res.status === 503
              ? 'Layanan bot WhatsApp sedang offline. Silakan coba sesaat lagi.'
              : `Respon server bot tidak valid (HTTP ${res.status}).`
        );
      }

      if (res.ok && json.success) {
        const data = json.data;
        const statusOk = !targets.includes('status') || !!data.statusResult?.success;
        const groupsOk = !targets.includes('groups') || (!!data.groupsResult?.success && data.groupsResult?.sentCount > 0);

        if (statusOk && groupsOk) {
          let successMsg = 'Iklan berhasil diterbitkan!';
          if (data.statusResult?.success && data.groupsResult?.sentCount) {
            successMsg = `Iklan berhasil diposting ke Status WA (${data.statusResult.recipientsCount} kontak) dan ${data.groupsResult.sentCount} grup!`;
          } else if (data.statusResult?.success) {
            successMsg = `Iklan berhasil diposting ke Status WA (menjangkau ${data.statusResult.recipientsCount} kontak)!`;
          } else if (data.groupsResult?.sentCount) {
            successMsg = `Iklan berhasil dikirimkan ke ${data.groupsResult.sentCount} grup WhatsApp!`;
          }
          toast.success(successMsg);
        } else if (statusOk || groupsOk) {
          const warnMsg = data.statusResult?.error || data.groupsResult?.error || 'Sebagian target penyiaran gagal.';
          toast.info(`Terkirim sebagian: ${warnMsg}`);
        } else {
          const errMsg = data.statusResult?.error || data.groupsResult?.error || json.error || 'Gagal menerbitkan iklan.';
          toast.error(`Gagal: ${errMsg}`);
        }

        fetchPromoHistory();
        fetchPromoContacts();
      } else {
        toast.error(json.error || 'Gagal menerbitkan iklan.');
      }
    } catch (err: any) {
      toast.error(`Terjadi kesalahan: ${err.message}`);
    } finally {
      setPublishingPromo(false);
    }
  };

  // Initial load
  useEffect(() => {
    if (!merchantId) return;
    const loadAll = async () => {
      setLoading(true);
      await Promise.allSettled([fetchSessionStatus(), fetchProducts(), fetchOrders(), fetchGroups(), fetchPromoHistory(), fetchPromoPresets(), fetchPromoContacts(), fetchAdmins()]);
      setLoading(false);
    };
    loadAll();
  }, [merchantId, fetchSessionStatus, fetchProducts, fetchOrders, fetchGroups, fetchPromoHistory, fetchPromoPresets, fetchPromoContacts, fetchAdmins]);

  // Periodic poll if pairing or connecting
  useEffect(() => {
    if (session?.status === 'PAIRING' || session?.status === 'CONNECTING') {
      const interval = setInterval(() => {
        fetchSessionStatus();
      }, 3500);
      return () => clearInterval(interval);
    }
  }, [session?.status, fetchSessionStatus]);

  // Periodic poll for orders (realtime status check agar status pesanan otomatis terupdate tanpa nempel status lama)
  useEffect(() => {
    if (!merchantId) return;
    const interval = setInterval(() => {
      fetchOrders();
    }, 3500);
    return () => clearInterval(interval);
  }, [merchantId, fetchOrders]);

  // Refresh handler
  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.allSettled([fetchSessionStatus(), fetchProducts(), fetchOrders(), fetchGroups(), fetchAdmins()]);
    setRefreshing(false);
    toast.success('Data berhasil disinkronkan');
  };

  // Start WhatsApp Session
  const handleStartSession = async (mode: 'qr' | 'pairing') => {
    if (mode === 'pairing' && !pairingPhoneInput) {
      toast.error('Masukkan nomor WhatsApp untuk mode pairing code');
      return;
    }

    setIsStartingSession(true);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/session/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          merchantId,
          mode,
          phoneNumber: pairingPhoneInput.trim(),
        }),
      });

      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(
          res.status === 413
            ? 'Ukuran poster terlalu besar (maksimal 50MB).'
            : res.status === 502 || res.status === 503
              ? 'Layanan bot WhatsApp sedang offline. Silakan coba sesaat lagi.'
              : `Respon server bot tidak valid (HTTP ${res.status}).`
        );
      }

      if (res.ok && json.success) {
        if (json.data?.status === 'CONNECTED') {
          toast.success('WhatsApp Bot sudah terhubung.');
        } else if (mode === 'pairing' && !json.data?.pairingCode) {
          toast.error('Gagal mendapatkan kode pairing. Silakan coba lagi.');
        } else if (mode === 'qr' && !json.data?.qr) {
          toast.error('Gagal membuat QR Code. Silakan coba lagi.');
        } else {
          toast.success(
            mode === 'qr'
              ? 'QR Code berhasil dibuat. Silakan scan di WhatsApp.'
              : 'Kode pairing berhasil dibuat.'
          );
        }
        await fetchSessionStatus();
      } else {
        toast.error(json.error || 'Gagal memulai sesi WhatsApp');
      }
    } catch (err: any) {
      toast.error(
        err?.name === 'AbortError'
          ? 'Permintaan koneksi WhatsApp timeout. Pastikan layanan bot aktif lalu coba lagi.'
          : err.message || 'Terjadi kesalahan saat memulai sesi'
      );
    } finally {
      clearTimeout(timeoutId);
      setIsStartingSession(false);
    }
  };

  // Logout Session
  const handleLogoutSession = async () => {
    const confirmed = await modal.confirm(
      'Apakah Anda yakin ingin memutuskan sambungan bot WhatsApp?',
      'Putuskan Sesi WhatsApp'
    );
    if (!confirmed) return;

    setIsLoggingOut(true);
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/session/logout/${merchantId}`, {
        method: 'POST',
      });
      if (res.ok) {
        toast.success('Sesi WhatsApp berhasil diputuskan');
        await fetchSessionStatus();
      } else {
        const json = await res.json();
        toast.error(json.error || 'Gagal logout');
      }
    } catch (err: any) {
      toast.error(err.message || 'Gagal logout');
    } finally {
      setIsLoggingOut(false);
    }
  };

  // Save Settings (Owner Phone, Bot Name, Greeting)
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSettings(true);
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/session/settings/${merchantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner_phone: ownerPhoneInput.trim(),
          bot_name: botNameInput.trim(),
          greeting_message: greetingInput.trim(),
        }),
      });

      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(
          res.status === 413
            ? 'Ukuran poster terlalu besar (maksimal 50MB).'
            : res.status === 502 || res.status === 503
              ? 'Layanan bot WhatsApp sedang offline. Silakan coba sesaat lagi.'
              : `Respon server bot tidak valid (HTTP ${res.status}).`
        );
      }

      if (res.ok && json.success) {
        toast.success('Pengaturan WhatsApp Owner berhasil disimpan');
        await fetchSessionStatus();
      } else {
        toast.error(json.error || 'Gagal menyimpan pengaturan');
      }
    } catch (err: any) {
      toast.error(err.message || 'Terjadi kesalahan saat menyimpan pengaturan');
    } finally {
      setIsSavingSettings(false);
    }
  };

  // Open Modal Create Product
  const handleOpenAddProduct = () => {
    setEditingProduct(null);
    setProductForm({
      code: '',
      name: '',
      description: '',
      price: '' as any,
      type: 'digital',
      stock: '' as any,
      digital_payload: '',
    });
    setIsProductModalOpen(true);
  };

  // Open Modal Edit Product
  const handleOpenEditProduct = (prod: BotProduct) => {
    setEditingProduct(prod);
    setProductForm({
      code: prod.code,
      name: prod.name,
      description: prod.description || '',
      price: prod.price,
      type: prod.type,
      stock: prod.stock,
      digital_payload: prod.digital_payload || '',
    });
    setIsProductModalOpen(true);
  };

  // Save Product (Create or Update)
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productForm.code.trim() || !productForm.name.trim()) {
      toast.error('Kode dan Nama Produk wajib diisi');
      return;
    }

    if (!productForm.price || Number(productForm.price) <= 0) {
      toast.error('Harga produk harus lebih dari 0');
      return;
    }

    setIsSubmittingProduct(true);
    try {
      const payload = {
        code: productForm.code.trim().toUpperCase(),
        name: productForm.name.trim(),
        description: (productForm.description || '').trim(),
        price: Number(productForm.price),
        type: productForm.type,
        stock: Number(productForm.stock) || 0,
        digital_payload: productForm.type === 'digital' ? (productForm.digital_payload || null) : null,
      };

      const res = await fetch(`${BOT_API_BASE_URL}/products/${merchantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(
          res.status === 413
            ? 'Ukuran poster terlalu besar (maksimal 50MB).'
            : res.status === 502 || res.status === 503
              ? 'Layanan bot WhatsApp sedang offline. Silakan coba sesaat lagi.'
              : `Respon server bot tidak valid (HTTP ${res.status}).`
        );
      }

      if (res.ok && json.success) {
        toast.success(`Produk "${payload.name}" berhasil disimpan`);
        setIsProductModalOpen(false);
        await fetchProducts();
      } else {
        toast.error(json.error || 'Gagal menyimpan produk');
      }
    } catch (err: any) {
      toast.error(err.message || 'Gagal menyimpan produk');
    } finally {
      setIsSubmittingProduct(false);
    }
  };

  // Delete Product
  const handleDeleteProduct = async (prod: BotProduct) => {
    const confirmed = await modal.confirm(
      `Hapus produk "${prod.name}" (${prod.code}) dari katalog WhatsApp?`,
      'Hapus Produk'
    );
    if (!confirmed) return;

    try {
      const targetId = encodeURIComponent(prod.id || prod.code);
      const codeQuery = prod.code ? `?code=${encodeURIComponent(prod.code)}` : '';
      const res = await fetch(`${BOT_API_BASE_URL}/products/${merchantId}/${targetId}${codeQuery}`, {
        method: 'DELETE',
      });
      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(
          res.status === 413
            ? 'Ukuran poster terlalu besar (maksimal 50MB).'
            : res.status === 502 || res.status === 503
              ? 'Layanan bot WhatsApp sedang offline. Silakan coba sesaat lagi.'
              : `Respon server bot tidak valid (HTTP ${res.status}).`
        );
      }

      if (res.ok && json.success) {
        setProducts((prev) => prev.filter((item) => item.id !== prod.id && item.code !== prod.code));
        toast.success(`Produk "${prod.name}" berhasil dihapus`);
        await fetchProducts();
      } else {
        toast.error(json.error || 'Gagal menghapus produk');
      }
    } catch (err: any) {
      toast.error(err.message || 'Gagal menghapus produk');
    }
  };

  // Open Add Admin Modal
  const handleOpenAddAdmin = () => {
    setEditingAdmin(null);
    setAdminForm({
      name: '',
      phone: '',
      role: 'sales',
      description: '',
      is_active: true,
      auto_notify: true,
    });
    setIsAdminModalOpen(true);
  };

  // Open Edit Admin Modal
  const handleOpenEditAdmin = (admin: BotAdmin) => {
    setEditingAdmin(admin);
    setAdminForm({
      name: admin.name,
      phone: admin.phone,
      role: admin.role,
      description: admin.description || '',
      is_active: admin.is_active,
      auto_notify: admin.auto_notify !== undefined ? admin.auto_notify : true,
    });
    setIsAdminModalOpen(true);
  };

  // Save Admin (Create or Update)
  const handleSaveAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminForm.name.trim()) {
      toast.error('Nama admin wajib diisi');
      return;
    }
    if (!adminForm.phone.trim()) {
      toast.error('Nomor WhatsApp admin wajib diisi');
      return;
    }

    setIsSubmittingAdmin(true);
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/admins/${merchantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(editingAdmin ? { id: editingAdmin.id } : {}),
          name: adminForm.name.trim(),
          phone: adminForm.phone.trim(),
          role: adminForm.role,
          role_label: ROLE_OPTIONS.find((r) => r.id === adminForm.role)?.name || 'Admin',
          description: adminForm.description.trim(),
          is_active: adminForm.is_active,
          auto_notify: adminForm.auto_notify,
        }),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(editingAdmin ? 'Data admin berhasil diperbarui' : 'Admin baru berhasil ditambahkan');
        setIsAdminModalOpen(false);
        setEditingAdmin(null);
        await fetchAdmins();
      } else {
        toast.error(json.error || 'Gagal menyimpan admin');
      }
    } catch (err: any) {
      toast.error(err.message || 'Gagal menyimpan admin');
    } finally {
      setIsSubmittingAdmin(false);
    }
  };

  // Delete Admin
  const handleDeleteAdmin = async (admin: BotAdmin) => {
    const confirmed = await modal.confirm(
      `Apakah Anda yakin ingin menghapus admin "${admin.name}" (${admin.role_label})? Delegasi otomatis tidak akan lagi dikirim ke nomor ini.`,
      'Hapus Admin'
    );
    if (!confirmed) return;

    try {
      const res = await fetch(`${BOT_API_BASE_URL}/admins/${merchantId}/${admin.id}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(`Admin "${admin.name}" berhasil dihapus`);
        setAdmins((prev) => prev.filter((a) => a.id !== admin.id));
      } else {
        toast.error(json.error || 'Gagal menghapus admin');
      }
    } catch (err: any) {
      toast.error(err.message || 'Gagal menghapus admin');
    }
  };

  // Toggle Admin Status
  const handleToggleAdminStatus = async (admin: BotAdmin) => {
    try {
      const res = await fetch(`${BOT_API_BASE_URL}/admins/${merchantId}/${admin.id}/toggle`, {
        method: 'PATCH',
      });
      const json = await res.json();
      if (res.ok && json.success) {
        toast.success(`Status admin ${admin.name} diubah menjadi ${json.data.is_active ? 'Aktif' : 'Istirahat'}`);
        setAdmins((prev) => prev.map((a) => (a.id === admin.id ? { ...a, is_active: json.data.is_active } : a)));
      } else {
        toast.error(json.error || 'Gagal mengubah status');
      }
    } catch (err: any) {
      toast.error(err.message || 'Gagal mengubah status admin');
    }
  };

  // Copy helper
  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast.success(`${label} berhasil disalin`);
  };

  // Format IDR
  const formatRupiah = (val: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(val);
  };

  // Filtered Products
  const filteredProducts = products.filter((p) => {
    const matchCategory = productFilter === 'all' || p.type === productFilter;
    const matchSearch =
      searchProduct === '' ||
      p.name.toLowerCase().includes(searchProduct.toLowerCase()) ||
      p.code.toLowerCase().includes(searchProduct.toLowerCase()) ||
      (p.description && p.description.toLowerCase().includes(searchProduct.toLowerCase()));
    return matchCategory && matchSearch;
  });

  // Filtered Admins
  const filteredAdmins = admins.filter((a) => {
    const matchRole = filterAdminRole === 'all' || a.role === filterAdminRole;
    const matchSearch =
      searchAdmin === '' ||
      a.name.toLowerCase().includes(searchAdmin.toLowerCase()) ||
      a.phone.includes(searchAdmin) ||
      (a.role_label && a.role_label.toLowerCase().includes(searchAdmin.toLowerCase())) ||
      (a.description && a.description.toLowerCase().includes(searchAdmin.toLowerCase()));
    return matchRole && matchSearch;
  });

  // Hitung jumlah pesanan berdasarkan status efektif
  const paidOrdersCount = orders.filter((o) => getEffectiveOrderStatus(o) === 'PAID').length;
  const waitingOrdersCount = orders.filter((o) => getEffectiveOrderStatus(o) === 'UNPAID').length;
  const expiredOrdersCount = orders.filter((o) => getEffectiveOrderStatus(o) === 'EXPIRED').length;
  const activeOrdersCount = waitingOrdersCount + paidOrdersCount;

  // Filtered & Prioritized Orders
  const filteredOrders = orders
    .filter((o) => {
      const status = getEffectiveOrderStatus(o);
      const isPaid = status === 'PAID';
      const isWaiting = status === 'UNPAID';
      const isExpired = status === 'EXPIRED';

      let matchFilter = true;
      if (orderFilter === 'active') {
        matchFilter = isWaiting || isPaid;
      } else if (orderFilter === 'PAID') {
        matchFilter = isPaid;
      } else if (orderFilter === 'UNPAID') {
        matchFilter = isWaiting;
      } else if (orderFilter === 'EXPIRED') {
        matchFilter = isExpired;
      } else {
        matchFilter = true;
      }

      const matchSearch =
        searchOrder === '' ||
        o.invoice_code.toLowerCase().includes(searchOrder.toLowerCase()) ||
        o.customer_phone.includes(searchOrder) ||
        (o.customer_name && o.customer_name.toLowerCase().includes(searchOrder.toLowerCase())) ||
        (o.shipping_address && o.shipping_address.toLowerCase().includes(searchOrder.toLowerCase())) ||
        (o.order_notes && o.order_notes.toLowerCase().includes(searchOrder.toLowerCase()));
      return matchFilter && matchSearch;
    })
    .sort((a, b) => {
      // Prioritaskan pesanan aktif di atas: UNPAID aktif (0) -> PAID (1) -> EXPIRED (2)
      const rank = (ord: BotOrder) => {
        const st = getEffectiveOrderStatus(ord);
        if (st === 'UNPAID') return 0;
        if (st === 'PAID') return 1;
        return 2;
      };
      const rankDiff = rank(a) - rank(b);
      if (rankDiff !== 0) return rankDiff;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* 1. Header (Clean KitaPay Standard) */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-800">KitaOrder</h1>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
              <CheckCircle weight="fill" className="w-3.5 h-3.5" />
              GRATIS (Aktif)
            </span>
          </div>
          <p className="text-slate-500 text-sm mt-1">
            Bundling gratis bot WhatsApp auto-order untuk merchant aktif KitaPay dengan pembayaran otomatis KitaPay.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 sm:gap-2.5 w-full sm:w-auto">
          {isSandbox && (
            <button
              onClick={() => {
                const pending = orders.find((o) => o.status === 'UNPAID');
                if (pending) setSelectedInvoice(pending.invoice_code);
                setSimulationResult(null);
                setIsSimulatorOpen(true);
              }}
              className="flex items-center justify-center space-x-1.5 bg-white border border-orange-200 text-orange-700 px-3 sm:px-3.5 py-2.5 sm:py-2 rounded-xl text-xs font-semibold hover:bg-orange-50 transition-colors shadow-2xs min-h-[40px]"
              title="Simulator Webhook Transaksi Sukses (Mode Sandbox)"
            >
              <Lightning weight="bold" className="w-3.5 h-3.5 text-orange-500 shrink-0" />
              <span className="truncate">Simulasi Webhook</span>
            </button>
          )}
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="flex items-center justify-center space-x-1.5 bg-white border border-slate-200 text-slate-700 px-3 sm:px-3.5 py-2.5 sm:py-2 rounded-xl text-xs font-semibold hover:bg-slate-50 transition-colors shadow-2xs min-h-[40px]"
          >
            <ArrowsClockwise weight="bold" className={cn('w-3.5 h-3.5 text-slate-500 shrink-0', refreshing && 'animate-spin')} />
            <span>Sinkronkan</span>
          </button>
          {activeTab === 'admins' ? (
            <button
              onClick={handleOpenAddAdmin}
              className={cn(
                'flex items-center justify-center space-x-1.5 bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 px-4 py-2.5 sm:py-2 rounded-xl text-xs font-bold transition-colors shadow-2xs cursor-pointer min-h-[40px]',
                isSandbox ? 'col-span-2 sm:col-span-1' : 'col-span-1'
              )}
            >
              <Plus weight="bold" className="w-4 h-4" />
              <span>Tambah Admin</span>
            </button>
          ) : (
            <button
              onClick={handleOpenAddProduct}
              className={cn(
                'flex items-center justify-center space-x-1.5 bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 px-4 py-2.5 sm:py-2 rounded-xl text-xs font-bold transition-colors shadow-2xs cursor-pointer min-h-[40px]',
                isSandbox ? 'col-span-2 sm:col-span-1' : 'col-span-1'
              )}
            >
              <Plus weight="bold" className="w-4 h-4" />
              <span>Tambah Produk</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Metrics (2x2 di Mobile, 4 Kolom di Desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        {/* Card 1: Bot WhatsApp */}
        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200/90 shadow-2xs min-w-0">
          <p className="text-[11px] sm:text-xs font-semibold text-slate-400 uppercase tracking-wider truncate">Status Bot</p>
          <h3 className="text-base sm:text-xl font-bold text-slate-800 mt-1 truncate">
            {session?.status === 'CONNECTED' ? `+${session.phoneNumber}` : 'Tidak Aktif'}
          </h3>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 flex items-center gap-1.5 truncate">
            <span
              className={cn(
                'w-1.5 h-1.5 rounded-full shrink-0',
                session?.status === 'CONNECTED' ? 'bg-emerald-500' : 'bg-slate-300'
              )}
            />
            <span className="truncate">
              {session?.status === 'CONNECTED' ? 'Online & siap order' : 'Sambungkan di Pengaturan'}
            </span>
          </p>
        </div>

        {/* Card 2: Multi-Admin CS Team */}
        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200/90 shadow-2xs min-w-0">
          <p className="text-[11px] sm:text-xs font-semibold text-slate-400 uppercase tracking-wider truncate">Tim Multi-Admin</p>
          <h3 className="text-base sm:text-xl font-bold text-slate-800 mt-1">
            {admins.filter((a) => a.is_active).length} <span className="text-[11px] sm:text-xs font-normal text-slate-400">aktif</span>
          </h3>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">
            {admins.length} tim · Delegasi CS
          </p>
        </div>

        {/* Card 3: Total Produk */}
        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200/90 shadow-2xs min-w-0">
          <p className="text-[11px] sm:text-xs font-semibold text-slate-400 uppercase tracking-wider truncate">Katalog Produk</p>
          <h3 className="text-base sm:text-xl font-bold text-slate-800 mt-1">
            {products.length} <span className="text-[11px] sm:text-xs font-normal text-slate-400">item</span>
          </h3>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">
            {products.filter((p) => p.type === 'digital').length} Dig ·{' '}
            {products.filter((p) => p.type === 'physical').length} Fsk ·{' '}
            {products.filter((p) => p.type === 'service').length} Jasa
          </p>
        </div>

        {/* Card 4: Total Pesanan */}
        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200/90 shadow-2xs min-w-0">
          <p className="text-[11px] sm:text-xs font-semibold text-slate-400 uppercase tracking-wider truncate">Pesanan WA</p>
          <h3 className="text-base sm:text-xl font-bold text-slate-800 mt-1">
            {orders.length} <span className="text-[11px] sm:text-xs font-normal text-slate-400">pesanan</span>
          </h3>
          <p className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">
            {paidOrdersCount} Selesai · {waitingOrdersCount} Tunggu
          </p>
        </div>
      </div>

      {/* 3. Navigasi Tab (Pill Wrap di Mobile agar Semua Terlihat, Underline di Desktop) */}
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-0 sm:space-x-6 sm:border-b sm:border-slate-200">
        <button
          onClick={() => setActiveTab('katalog')}
          className={cn(
            'px-3 py-2 sm:px-0 sm:py-0 sm:pb-3 rounded-xl sm:rounded-none text-xs sm:text-sm font-semibold transition-colors border sm:border-0 sm:border-b-2 sm:-mb-px whitespace-nowrap cursor-pointer',
            activeTab === 'katalog'
              ? 'bg-slate-900 text-white border-slate-900 sm:bg-transparent sm:text-slate-900 sm:border-[#00DDFD]'
              : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900 sm:bg-transparent sm:text-slate-500 sm:border-transparent'
          )}
        >
          <span className="sm:hidden">Produk ({products.length})</span>
          <span className="hidden sm:inline">Katalog Produk ({products.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('promosi')}
          className={cn(
            'px-3 py-2 sm:px-0 sm:py-0 sm:pb-3 rounded-xl sm:rounded-none text-xs sm:text-sm font-semibold transition-colors border sm:border-0 sm:border-b-2 sm:-mb-px flex items-center gap-1.5 whitespace-nowrap cursor-pointer',
            activeTab === 'promosi'
              ? 'bg-slate-900 text-white border-slate-900 sm:bg-transparent sm:text-slate-900 sm:border-[#00DDFD]'
              : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900 sm:bg-transparent sm:text-slate-500 sm:border-transparent'
          )}
        >
          <span className="sm:hidden">Promosi</span>
          <span className="hidden sm:inline">Promosi &amp; Iklan (Story &amp; Grup)</span>
          <span className="px-1.5 py-0.5 text-[10px] bg-cyan-100 text-cyan-800 font-bold rounded-full">Baru</span>
        </button>

        <button
          onClick={() => setActiveTab('admins')}
          className={cn(
            'px-3 py-2 sm:px-0 sm:py-0 sm:pb-3 rounded-xl sm:rounded-none text-xs sm:text-sm font-semibold transition-colors border sm:border-0 sm:border-b-2 sm:-mb-px flex items-center gap-1.5 whitespace-nowrap cursor-pointer',
            activeTab === 'admins'
              ? 'bg-slate-900 text-white border-slate-900 sm:bg-transparent sm:text-slate-900 sm:border-[#00DDFD]'
              : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900 sm:bg-transparent sm:text-slate-500 sm:border-transparent'
          )}
        >
          <UsersThree weight="bold" className="w-3.5 h-3.5 sm:w-4 sm:h-4 opacity-75" />
          <span className="sm:hidden">Tim CS ({admins.length})</span>
          <span className="hidden sm:inline">Tim &amp; Multi-Admin ({admins.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('koneksi')}
          className={cn(
            'px-3 py-2 sm:px-0 sm:py-0 sm:pb-3 rounded-xl sm:rounded-none text-xs sm:text-sm font-semibold transition-colors border sm:border-0 sm:border-b-2 sm:-mb-px whitespace-nowrap cursor-pointer',
            activeTab === 'koneksi'
              ? 'bg-slate-900 text-white border-slate-900 sm:bg-transparent sm:text-slate-900 sm:border-[#00DDFD]'
              : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900 sm:bg-transparent sm:text-slate-500 sm:border-transparent'
          )}
        >
          <span className="sm:hidden">Koneksi</span>
          <span className="hidden sm:inline">Koneksi &amp; Notifikasi Owner</span>
        </button>

        <button
          onClick={() => {
            setActiveTab('pesanan');
            setSelectedOrderForDetail(null);
          }}
          className={cn(
            'px-3 py-2 sm:px-0 sm:py-0 sm:pb-3 rounded-xl sm:rounded-none text-xs sm:text-sm font-semibold transition-colors border sm:border-0 sm:border-b-2 sm:-mb-px whitespace-nowrap cursor-pointer',
            activeTab === 'pesanan'
              ? 'bg-slate-900 text-white border-slate-900 sm:bg-transparent sm:text-slate-900 sm:border-[#00DDFD]'
              : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900 sm:bg-transparent sm:text-slate-500 sm:border-transparent'
          )}
        >
          <span className="sm:hidden">Pesanan ({orders.length})</span>
          <span className="hidden sm:inline">Riwayat Pesanan WA ({orders.length})</span>
        </button>
      </div>

      {/* TAB CONTENT 1: KATALOG PRODUK */}
      {activeTab === 'katalog' && (
        <div className="space-y-4">
          {/* Controls Bar */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            {/* Filter Segmented Control */}
            <div className="inline-flex bg-slate-100 p-1 rounded-xl">
              {(['all', 'digital', 'physical', 'service'] as const).map((cat) => (
                <button
                  key={cat}
                  onClick={() => setProductFilter(cat)}
                  className={cn(
                    'px-3 py-1 rounded-lg text-xs font-semibold transition',
                    productFilter === cat
                      ? 'bg-white text-slate-800 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  )}
                >
                  {cat === 'all' && 'Semua'}
                  {cat === 'digital' && 'Digital'}
                  {cat === 'physical' && 'Fisik'}
                  {cat === 'service' && 'Jasa'}
                </button>
              ))}
            </div>

            {/* Search Bar */}
            <div className="relative w-full sm:w-64">
              <MagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="Cari kode atau nama produk..."
                value={searchProduct}
                onChange={(e) => setSearchProduct(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800"
              />
            </div>
          </div>

          {/* > Daftar Produk: Card List di Mobile (< md) */}
          <div className="md:hidden space-y-2.5">
            {filteredProducts.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200/90 p-8 text-center text-slate-400">
                <p className="font-medium text-slate-600 text-sm">Tidak ada produk ditemukan</p>
                <p className="text-xs text-slate-400 mt-1">
                  Klik tombol &quot;Tambah Produk&quot; di atas untuk menambahkan item baru.
                </p>
              </div>
            ) : (
              filteredProducts.map((p) => (
                <div key={p.code} className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-semibold text-[11px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                          {p.code}
                        </span>
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-cyan-50 text-[#00A8C6]">
                          {p.type === 'digital' ? 'Digital' : p.type === 'physical' ? 'Fisik' : 'Jasa'}
                        </span>
                      </div>
                      <h4 className="font-semibold text-slate-900 text-sm mt-1.5">{p.name}</h4>
                      {p.description && (
                        <p className="text-xs text-slate-500 line-clamp-2 mt-0.5">{p.description}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleOpenEditProduct(p)}
                        className="p-2 text-slate-500 hover:text-slate-900 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 transition-colors"
                        title="Edit"
                      >
                        <PencilSimple className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDeleteProduct(p)}
                        className="p-2 text-rose-500 hover:text-rose-700 rounded-xl bg-rose-50/70 hover:bg-rose-100 border border-rose-200/70 transition-colors"
                        title="Hapus"
                      >
                        <Trash className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                    <span className="font-bold text-slate-900">{formatRupiah(p.price)}</span>
                    <span className={p.stock > 0 ? 'text-slate-600' : 'text-rose-600 font-semibold'}>
                      {p.stock > 0 ? `Stok: ${p.stock}` : 'Stok Habis'}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Product Table (Desktop >= md) */}
          <div className="hidden md:block bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50/75 text-slate-500 font-semibold text-xs border-b border-slate-200">
                <tr>
                  <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px]">Kode</th>
                  <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px]">Nama Produk</th>
                  <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px]">Tipe</th>
                  <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px]">Harga</th>
                  <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px]">Stok</th>
                  <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px]">Keterangan</th>
                  <th className="py-3.5 px-4 text-right font-semibold uppercase tracking-wider text-[11px]">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      <p className="font-medium text-slate-600 text-sm">Tidak ada produk ditemukan</p>
                      <p className="text-xs text-slate-400 mt-1">
                        Klik tombol "Tambah Produk" di atas untuk menambahkan item baru ke katalog WhatsApp.
                      </p>
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((p) => (
                    <tr key={p.code} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3.5 px-4 font-mono font-semibold text-xs text-slate-800">
                        {p.code}
                      </td>

                      <td className="py-3.5 px-4">
                        <p className="font-medium text-slate-900 text-xs">{p.name}</p>
                        {p.description && (
                          <p className="text-[11px] text-slate-500 line-clamp-1">{p.description}</p>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-xs font-medium text-slate-600 capitalize">
                        {p.type === 'digital' ? 'Digital' : p.type === 'physical' ? 'Fisik' : 'Jasa'}
                      </td>

                      <td className="py-3.5 px-4 font-semibold text-slate-900 text-xs">
                        {formatRupiah(p.price)}
                      </td>

                      <td className="py-3.5 px-4 text-xs">
                        {p.stock > 0 ? (
                          <span className="text-slate-600">{p.stock}</span>
                        ) : (
                          <span className="text-rose-600 font-medium">Habis</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 max-w-xs text-xs text-slate-500">
                        {p.type === 'digital' ? (
                          p.digital_payload ? (
                            <span className="font-mono text-slate-600 truncate block max-w-[200px]" title={p.digital_payload}>
                              {p.digital_payload}
                            </span>
                          ) : (
                            <span className="text-slate-400 italic">Otomatis saat lunas</span>
                          )
                        ) : p.type === 'physical' ? (
                          <span>Kirim fisik + alert owner</span>
                        ) : (
                          <span>Layanan jasa + alert owner</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => handleOpenEditProduct(p)}
                            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors"
                            title="Edit"
                          >
                            <PencilSimple className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteProduct(p)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors"
                            title="Hapus"
                          >
                            <Trash className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB CONTENT: PROMOSI & PENYIARAN WHATSAPP (CLEAN BESPOKE FINTECH UI) */}
      {activeTab === 'promosi' && (
        <div className="space-y-6">
          {/* Header Section */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1 border-b border-slate-200/80">
            <div>
              <h2 className="text-base font-bold text-slate-900 tracking-tight">Siaran &amp; Promosi</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Kirim materi promosi visual langsung ke Status WhatsApp (Story) dan Grup Komunitas pilihan Anda.
              </p>
            </div>
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-50 border border-slate-200/90 text-xs text-slate-600 font-medium">
                <span className={cn('w-2 h-2 rounded-full', session?.status === 'CONNECTED' ? 'bg-emerald-500' : 'bg-slate-300')} />
                <span>{session?.status === 'CONNECTED' ? 'Bot Siap Siar' : 'Bot Offline'}</span>
                {session?.phoneNumber && (
                  <>
                    <span className="text-slate-300">•</span>
                    <span className="font-mono text-slate-500 text-[11px]">+{session.phoneNumber}</span>
                  </>
                )}
              </span>
            </div>
          </div>

          {/* Form & Live Preview Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Form Materi & Target (7 cols) */}
            <div className="lg:col-span-7 space-y-5">
              {/* Card 1: Materi Penyiaran */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Materi Promosi</h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">Poster gambar dan pesan penawaran yang akan disiarkan.</p>
                  </div>
                  <span className="text-[11px] text-slate-400 font-mono">PNG / JPG / WebP</span>
                </div>

                {/* > Bagian Preset Promosi Terpadu (Pakai, Simpan & Edit Preset di Satu Tempat) */}
                <div className="p-3 bg-slate-50/70 border border-slate-200/80 rounded-xl space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700">
                      Preset Promosi {promoPresets.length > 0 ? `(${promoPresets.length})` : ''}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {activePresetId && (
                        <button
                          type="button"
                          onClick={handleQuickUpdateActivePreset}
                          disabled={savingPreset}
                          className="px-2.5 py-1 bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-950 text-[11px] font-bold rounded-lg transition disabled:opacity-60 cursor-pointer"
                        >
                          {savingPreset ? 'Menyimpan...' : 'Simpan Perubahan Preset'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleOpenPresetModal()}
                        disabled={!posterUrl && !captionText.trim()}
                        className={cn(
                          'inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg transition',
                          !posterUrl && !captionText.trim()
                            ? 'bg-slate-200/70 text-slate-400 cursor-not-allowed'
                            : 'bg-slate-900 hover:bg-black text-white cursor-pointer active:scale-95'
                        )}
                      >
                        <Plus className="w-3 h-3" weight="bold" />
                        <span>{activePresetId ? 'Simpan Preset Baru' : 'Simpan Preset'}</span>
                      </button>
                    </div>
                  </div>

                  {promoPresets.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      Unggah poster dan atur pesan/target, lalu klik <strong>Simpan Preset</strong> agar bisa dipakai ulang 1 klik.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {promoPresets.map((preset) => {
                        const isActive = activePresetId === preset.id;
                        return (
                          <div
                            key={preset.id}
                            className={cn(
                              'inline-flex items-center gap-2 pl-1.5 pr-2 py-1 rounded-xl border text-xs transition max-w-full',
                              isActive
                                ? 'bg-white border-[#00A8C6] shadow-2xs'
                                : 'bg-white/80 border-slate-200 hover:border-slate-300'
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => handleApplyPreset(preset)}
                              className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
                              title="Klik untuk memakai preset ini"
                            >
                              {preset.posterUrl ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={preset.posterUrl}
                                  alt={preset.name}
                                  className="w-6 h-6 rounded-md object-cover border border-slate-200 shrink-0"
                                />
                              ) : (
                                <ImageIcon className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              <span className={cn('text-[11px] font-semibold truncate max-w-[140px]', isActive ? 'text-[#00A8C6]' : 'text-slate-800')}>
                                {preset.name}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenPresetModal(preset)}
                              className="p-1 text-slate-400 hover:text-slate-800 rounded-md hover:bg-slate-100 transition cursor-pointer"
                              title="Edit Preset"
                            >
                              <PencilSimple className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePreset(preset)}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded-md hover:bg-rose-50 transition cursor-pointer"
                              title="Hapus Preset"
                            >
                              <Trash className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Upload Poster Zone */}
                <div>
                  <input
                    id="poster-upload-input"
                    type="file"
                    accept="image/png, image/jpeg, image/jpg, image/webp"
                    onChange={handlePosterUpload}
                    className="hidden"
                  />

                  {isUploadingPoster ? (
                    <div className="border border-dashed border-slate-300 rounded-xl p-8 flex flex-col items-center justify-center text-center bg-slate-50/60">
                      <CircleNotch className="w-6 h-6 text-slate-700 animate-spin mb-2" />
                      <p className="text-xs font-semibold text-slate-800">Mengunggah ke Cloudinary...</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">Menyimpan aset gambar di CDN KitaPay</p>
                    </div>
                  ) : posterUrl ? (
                    <div className="space-y-2.5">
                      <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50 p-3 flex items-center justify-center">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={posterUrl}
                          alt="Poster Iklan"
                          className="w-auto max-w-full max-h-[260px] object-contain rounded-lg"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <label
                            htmlFor="poster-upload-input"
                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-lg cursor-pointer transition flex items-center gap-1.5"
                          >
                            <UploadSimple className="w-3.5 h-3.5" />
                            <span>Ganti Poster</span>
                          </label>
                          <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-1 rounded-md">
                            Siap Siar
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => { setPosterUrl(''); setPosterBase64(''); }}
                          className="px-2.5 py-1.5 text-rose-600 hover:bg-rose-50 text-xs font-medium rounded-lg transition flex items-center gap-1"
                        >
                          <Trash className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <label
                      htmlFor="poster-upload-input"
                      className="border border-dashed border-slate-300 hover:border-slate-700 rounded-xl p-7 flex flex-col items-center justify-center text-center bg-slate-50/50 hover:bg-slate-50 cursor-pointer transition group"
                    >
                      <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-400 group-hover:text-slate-800 transition shadow-2xs mb-2.5">
                        <UploadSimple className="w-5 h-5" />
                      </div>
                      <p className="text-xs font-semibold text-slate-800">Klik untuk Unggah Poster</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">Seret file gambar promosi Anda ke sini (Maksimal 10MB)</p>
                    </label>
                  )}
                </div>

                {/* Teks / Pesan WhatsApp */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700">Teks Pesan WhatsApp</label>
                    {products.length > 0 && (
                      <div className="flex items-center gap-1.5 relative">
                        <span className="text-[11px] text-slate-400">Sisipkan:</span>
                        {/* > Dropdown Kustom Headless UI Listbox untuk Sisipkan Produk */}
                        <Listbox
                          value=""
                          onChange={(code: string) => {
                            if (code) handleInsertProductInfo(code);
                          }}
                        >
                          <div className="relative">
                            <Listbox.Button className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-lg transition cursor-pointer">
                              <span>+ Pilih Produk</span>
                              <CaretDown className="w-3 h-3 text-slate-500" />
                            </Listbox.Button>
                            <Listbox.Options anchor="bottom end" data-lenis-prevent="true" className="z-[10000] [--anchor-gap:4px] w-56 max-h-56 overflow-y-auto overscroll-contain bg-white border border-slate-200 rounded-xl shadow-xl py-1 focus:outline-none">
                              {products.map((p) => (
                                <Listbox.Option
                                  key={p.code}
                                  value={p.code}
                                  className={({ active }) =>
                                    cn(
                                      'px-3 py-2 text-[11px] cursor-pointer flex items-center justify-between gap-2',
                                      active ? 'bg-slate-100 text-slate-900' : 'text-slate-700'
                                    )
                                  }
                                >
                                  <span className="font-medium truncate">{p.name}</span>
                                  <span className="text-slate-500 font-mono shrink-0">{formatRupiah(p.price)}</span>
                                </Listbox.Option>
                              ))}
                            </Listbox.Options>
                          </div>
                        </Listbox>
                      </div>
                    )}
                  </div>

                  <textarea
                    value={captionText}
                    onChange={(e) => setCaptionText(e.target.value)}
                    placeholder="Tulis pesan promosi yang ingin disiarkan bersama poster..."
                    rows={5}
                    className="w-full px-3 py-2.5 text-xs text-slate-900 bg-slate-50/50 border border-slate-200 rounded-xl focus:outline-none focus:border-slate-800 font-normal placeholder:text-slate-400 leading-relaxed font-sans"
                  />

                  {/* Helpers Toolbar */}
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCaptionText(
                            `🔥 *RESTOCK PRODUK TERBARU*\nDapatkan harga spesial terbatas hari ini.\n\n👉 *Pemesanan Cepat:*\nBalas pesan ini: ketik *!beli [KODE]*`
                          );
                        }}
                        className="text-slate-600 hover:text-slate-900 hover:underline"
                      >
                        + Template Restock
                      </button>
                      <span>•</span>
                      <button
                        type="button"
                        onClick={() => {
                          setCaptionText(
                            `⚡ *FLASH SALE HARI INI*\nPenawaran terbatas untuk pelanggan setia.\n\n👉 Ketik *!katalog* untuk melihat seluruh produk.`
                          );
                        }}
                        className="text-slate-600 hover:text-slate-900 hover:underline"
                      >
                        + Template Flash Sale
                      </button>
                      <span>•</span>
                      <button
                        type="button"
                        onClick={() => {
                          setCaptionText('');
                          setSelectedProductCode('');
                        }}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        Kosongkan
                      </button>
                    </div>
                    <span>{captionText.length} Karakter</span>
                  </div>
                </div>
              </div>

              {/* Card 2: Target Saluran Penyiaran */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
                <div className="border-b border-slate-100 pb-2.5">
                  <h3 className="text-sm font-bold text-slate-900">Target Saluran Penyiaran</h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">Tentukan saluran WhatsApp yang dituju untuk penyiaran iklan ini.</p>
                </div>

                <div className="space-y-3">
                  {/* > Saluran 1: Status WA dengan Sinkronisasi & Impor Kontak HP */}
                  <div
                    className={cn(
                      'p-3.5 rounded-xl border transition',
                      targetStatus ? 'bg-slate-50/80 border-slate-300' : 'bg-white border-slate-200 hover:bg-slate-50/50'
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        id="promo-target-status"
                        type="checkbox"
                        checked={targetStatus}
                        onChange={(e) => setTargetStatus(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900 cursor-pointer"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label htmlFor="promo-target-status" className="flex items-center gap-2 cursor-pointer">
                            <span className="text-xs font-semibold text-slate-900">Status WhatsApp (Story)</span>
                            <span className="px-1.5 py-0.5 text-[10px] bg-slate-100 text-slate-600 font-medium rounded">Pembaruan</span>
                          </label>
                          <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                            {promoContactsCount > 0 ? `${promoContactsCount} Kontak` : 'Kontak Saya'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                          Dikirim ke kontak WA tersinkron, pelanggan, &amp; kontak impor. Pastikan kontak Anda juga menyimpan nomor WA yang ditautkan sebagai bot agar Status muncul di HP mereka.
                        </p>
                        <div className="flex flex-wrap items-center gap-2 mt-2.5">
                          <button
                            type="button"
                            onClick={handleSyncPromoContacts}
                            disabled={syncingPromoContacts}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 transition cursor-pointer disabled:opacity-50"
                          >
                            <ArrowsClockwise className={cn('w-3.5 h-3.5', syncingPromoContacts && 'animate-spin')} />
                            <span>{syncingPromoContacts ? 'Menyinkronkan...' : 'Sync Kontak WA'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowImportContacts((v) => !v)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-[#00DDFD] hover:bg-sky-50/40 text-[11px] font-semibold text-slate-700 transition cursor-pointer"
                          >
                            <UploadSimple className="w-3.5 h-3.5" />
                            <span>Impor Kontak HP (.vcf / Nomor)</span>
                          </button>
                        </div>

                        {showImportContacts && (
                          <div className="mt-3 p-3 rounded-xl bg-white border border-slate-200 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-slate-800">Tambah Kontak untuk Status WA</span>
                              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer transition">
                                <UploadSimple className="w-3.5 h-3.5" />
                                <span>Pilih File .VCF / .CSV</span>
                                <input
                                  type="file"
                                  accept=".vcf,.csv,.txt,text/vcard,text/csv,text/plain"
                                  className="hidden"
                                  disabled={importingContacts}
                                  onChange={async (e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = '';
                                    if (!file) return;
                                    try {
                                      const text = await file.text();
                                      await handleImportPromoContacts(text);
                                    } catch {
                                      toast.error('Gagal membaca file kontak.');
                                    }
                                  }}
                                />
                              </label>
                            </div>
                            <textarea
                              rows={3}
                              value={importContactsText}
                              onChange={(e) => setImportContactsText(e.target.value)}
                              placeholder={'Tempel daftar nomor WA (1 baris 1 nomor atau dipisah koma):\n08123456789\n628571234567, Budi'}
                              className="w-full px-3 py-2 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#00DDFD] resize-y"
                            />
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setShowImportContacts(false)}
                                className="px-3 py-1.5 text-[11px] font-semibold text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                              >
                                Tutup
                              </button>
                              <button
                                type="button"
                                onClick={() => handleImportPromoContacts()}
                                disabled={!importContactsText.trim() || importingContacts}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 text-[11px] font-bold transition disabled:opacity-50 cursor-pointer"
                              >
                                {importingContacts && <CircleNotch className="w-3 h-3 animate-spin" />}
                                <span>Simpan Kontak</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Saluran 2: Grup WhatsApp */}
                  <div className="space-y-3">
                    <label className={cn(
                      'flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition',
                      targetGroups ? 'bg-slate-50/80 border-slate-300' : 'bg-white border-slate-200 hover:bg-slate-50/50'
                    )}>
                      <input
                        type="checkbox"
                        checked={targetGroups}
                        onChange={(e) => setTargetGroups(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                      />
                      <div className="flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900">Grup WhatsApp Komunitas / Toko</span>
                          <span className="text-[11px] font-medium text-slate-500">
                            {promoTargetGroupJids.length} dari {groups.length} grup dipilih
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                          Menyiarkan poster &amp; pesan penawaran langsung ke obrolan grup WhatsApp terpilih.
                        </p>
                      </div>
                    </label>

                    {/* Group Selector Box */}
                    {targetGroups && (
                      <div className="p-3.5 bg-slate-50/60 border border-slate-200 rounded-xl space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between text-xs pb-2 border-b border-slate-200/70 gap-2">
                          <span className="font-semibold text-slate-700">Daftar Grup Sasaran:</span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPromoTargetGroupJids(groups.map((g) => g.id))}
                              className="text-[11px] text-slate-600 hover:text-slate-900 font-medium"
                            >
                              Pilih Semua
                            </button>
                            {groups.some(g => g.isWhitelisted) && (
                              <>
                                <span className="text-slate-300">•</span>
                                <button
                                  type="button"
                                  onClick={() => setPromoTargetGroupJids(groups.filter(g => g.isWhitelisted).map(g => g.id))}
                                  className="text-[11px] text-slate-600 hover:text-slate-900 font-medium"
                                >
                                  Hanya Whitelist
                                </button>
                              </>
                            )}
                            <span className="text-slate-300">•</span>
                            <button
                              type="button"
                              onClick={() => setPromoTargetGroupJids([])}
                              className="text-[11px] text-rose-600 hover:underline"
                            >
                              Kosongkan
                            </button>
                          </div>
                        </div>

                        {groups.length > 3 && (
                          <div className="relative">
                            <MagnifyingGlass className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                              type="text"
                              placeholder="Cari grup..."
                              value={promoGroupSearch}
                              onChange={(e) => setPromoGroupSearch(e.target.value)}
                              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-800 placeholder:text-slate-400"
                            />
                          </div>
                        )}

                        {groups.length === 0 ? (
                          <p className="py-2 text-center text-slate-400 text-xs">
                            Tidak ada grup yang terdeteksi pada bot ini.
                          </p>
                        ) : (
                          <div className="max-h-48 overflow-y-auto space-y-1 pr-1 divide-y divide-slate-100">
                            {groups
                              .filter((grp) => !promoGroupSearch || grp.name.toLowerCase().includes(promoGroupSearch.toLowerCase()))
                              .map((grp) => {
                                const isSelected = promoTargetGroupJids.includes(grp.id);
                                return (
                                  <div
                                    key={grp.id}
                                    onClick={() => {
                                      if (isSelected) {
                                        setPromoTargetGroupJids((prev) => prev.filter((id) => id !== grp.id));
                                      } else {
                                        setPromoTargetGroupJids((prev) => [...prev, grp.id]);
                                      }
                                    }}
                                    className={cn(
                                      'flex items-center justify-between py-2 px-2.5 rounded-lg cursor-pointer text-xs transition border',
                                      isSelected
                                        ? 'bg-white border-slate-400 shadow-2xs'
                                        : 'bg-transparent border-transparent hover:bg-white hover:border-slate-200'
                                    )}
                                  >
                                    <div className="flex items-center gap-2.5 overflow-hidden min-w-0">
                                      <input
                                        type="checkbox"
                                        checked={isSelected}
                                        onChange={() => { }}
                                        className="rounded border-slate-300 text-slate-900 focus:ring-slate-900 shrink-0"
                                      />
                                      <div className="min-w-0">
                                        <p className="font-medium text-slate-900 truncate" title={grp.name}>
                                          {grp.name}
                                        </p>
                                        <p className="text-[10px] text-slate-400">
                                          {grp.participantCount} anggota
                                        </p>
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0 ml-2" onClick={(e) => e.stopPropagation()}>
                                      {grp.isWhitelisted ? (
                                        <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold rounded">
                                          Whitelist
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => handleToggleGroup(grp)}
                                          disabled={togglingGroupId === grp.id}
                                          className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-medium rounded border border-slate-200 transition"
                                          title="Izinkan bot melayani pesanan di grup ini"
                                        >
                                          {togglingGroupId === grp.id ? '...' : '+ Whitelist'}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                          </div>
                        )}

                        {promoTargetGroupJids.length === 0 && groups.length > 0 && (
                          <div className="p-2.5 bg-amber-50/70 border border-amber-200/80 rounded-lg text-amber-800 text-[11px] flex items-center gap-1.5">
                            <WarningCircle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                            <span>Pilih minimal 1 grup WhatsApp di atas sebagai tujuan iklan.</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Subtle Policy Note */}
                <div className="pt-2 text-[11px] text-slate-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>Pesan hanya disiarkan ke saluran yang Anda pilih. Tidak ada broadcast chat pribadi massal.</span>
                </div>
              </div>

              {/* Publish Action Button */}
              <button
                type="button"
                onClick={handlePublishPromo}
                disabled={publishingPromo || !posterUrl || !captionText.trim() || (!targetStatus && !targetGroups)}
                className={cn(
                  'w-full py-3.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-2xs',
                  publishingPromo || !posterUrl || !captionText.trim() || (!targetStatus && !targetGroups)
                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200'
                    : 'bg-slate-900 hover:bg-black text-white cursor-pointer active:scale-[0.99]'
                )}
              >
                {publishingPromo ? (
                  <>
                    <CircleNotch className="w-4 h-4 animate-spin" />
                    <span>Sedang Menyiarkan Materi ke WhatsApp...</span>
                  </>
                ) : (
                  <>
                    <PaperPlaneRight className="w-4 h-4" />
                    <span>Terbitkan Siaran Sekarang</span>
                  </>
                )}
              </button>
            </div>

            {/* Right Column: Live Pratinjau Siaran (5 cols) */}
            <div className="lg:col-span-5 space-y-3 lg:sticky lg:top-6">
              <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Pratinjau Siaran</h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">Tampilan materi yang akan diterima audiens.</p>
                  </div>
                  <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                    WhatsApp
                  </span>
                </div>

                {/* Target Pills */}
                <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                  {targetStatus && (
                    <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded-md font-medium">
                      Status WA
                    </span>
                  )}
                  {targetGroups && (
                    <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded-md font-medium">
                      {promoTargetGroupJids.length} Grup
                    </span>
                  )}
                </div>

                {/* Clean Realistic Message Card */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                  {/* Poster Image */}
                  <div className="w-full bg-slate-900/5 rounded-lg overflow-hidden flex items-center justify-center min-h-[160px] border border-slate-200/70">
                    {posterUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={posterUrl}
                        alt="Poster Iklan"
                        className="w-full h-auto object-contain max-h-[300px] rounded-lg"
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center text-slate-400 py-8 px-4 text-center">
                        <ImageIcon className="w-8 h-8 mb-1.5 opacity-40" />
                        <span className="text-xs font-medium text-slate-500">Poster belum diunggah</span>
                        <span className="text-[10px] text-slate-400 mt-0.5">Unggah gambar di panel sebelah kiri</span>
                      </div>
                    )}
                  </div>

                  {/* Caption Content */}
                  <div className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap font-sans bg-white p-3 rounded-lg border border-slate-200/60 shadow-2xs">
                    {captionText || (
                      <span className="text-slate-400 italic text-[11px]">
                        Teks penawaran akan ditampilkan di sini bersama poster...
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-slate-400 pt-0.5">
                    <span>Format: Gambar + Teks</span>
                    <span>Sekarang ✓✓</span>
                  </div>
                </div>

                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Gambar disiarkan dengan resolusi penuh langsung melalui CDN Cloudinary KitaPay.
                </p>
              </div>
            </div>
          </div>

          {/* Bottom Card: Riwayat Penyiaran */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Riwayat Penyiaran</h3>
                <p className="text-xs text-slate-500 mt-0.5">Daftar penyiaran iklan yang telah diterbitkan ke WhatsApp.</p>
              </div>
              <button
                type="button"
                onClick={fetchPromoHistory}
                disabled={loadingPromoHistory}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-lg transition flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowsClockwise className={cn('w-3.5 h-3.5', loadingPromoHistory && 'animate-spin')} />
                <span>Segarkan</span>
              </button>
            </div>

            {promoHistory.length === 0 ? (
              <div className="text-center py-8 text-slate-400 text-xs">
                Belum ada riwayat iklan yang disiarkan.
              </div>
            ) : (
              <>
                {/* > Riwayat Penyiaran Mobile Card List (< md) */}
                <div className="md:hidden space-y-2.5">
                  {promoHistory.map((item, idx) => {
                    const statusSuccess = item.statusResult?.success;
                    const groupsSuccess = item.groupsResult?.success && item.groupsResult?.sentCount > 0;
                    const targets = item.targets || [];
                    const expectsStatus = targets.includes('status');
                    const expectsGroups = targets.includes('groups');
                    const allSuccess = (!expectsStatus || statusSuccess) && (!expectsGroups || groupsSuccess);
                    const partialSuccess = (expectsStatus && statusSuccess) || (expectsGroups && groupsSuccess);
                    const snippet = item.caption
                      ? item.caption.replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim()
                      : item.productName || 'Iklan WhatsApp';

                    return (
                      <div key={item.id || idx} className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                        <div className="flex items-start gap-2.5">
                          {item.posterUrl ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={item.posterUrl} alt="Poster" className="w-11 h-11 object-cover rounded-lg border border-slate-200 shrink-0" />
                          ) : (
                            <div className="w-11 h-11 bg-slate-100 rounded-lg flex items-center justify-center text-slate-400 shrink-0">
                              <ImageIcon className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-slate-900 line-clamp-2">{snippet}</p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {new Date(item.createdAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {targets.includes('status') && (
                              <span className="px-2 py-0.5 text-[10px] font-medium rounded bg-white border border-slate-200 text-slate-700">
                                Status WA ({item.statusResult?.recipientsCount || 0})
                              </span>
                            )}
                            {targets.includes('groups') && (
                              <span className="px-2 py-0.5 text-[10px] font-medium rounded bg-white border border-slate-200 text-slate-700">
                                {item.groupsResult?.sentCount || 0} Grup
                              </span>
                            )}
                          </div>
                          <span className={cn('text-[11px] font-semibold shrink-0', allSuccess ? 'text-emerald-600' : partialSuccess ? 'text-amber-600' : 'text-rose-600')}>
                            {allSuccess ? 'Terkirim' : partialSuccess ? 'Sebagian' : 'Gagal'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table (>= md) */}
                <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 text-slate-400 uppercase tracking-wider text-[10px]">
                      <th className="py-2.5 px-3">Waktu</th>
                      <th className="py-2.5 px-3">Poster</th>
                      <th className="py-2.5 px-3">Cuplikan Pesan</th>
                      <th className="py-2.5 px-3">Saluran</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {promoHistory.map((item, idx) => (
                      <tr key={item.id || idx} className="hover:bg-slate-50/60">
                        <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                          {new Date(item.createdAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}
                        </td>
                        <td className="py-3 px-3">
                          {item.posterUrl ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={item.posterUrl}
                              alt="Poster"
                              className="w-9 h-9 object-cover rounded-lg border border-slate-200"
                            />
                          ) : (
                            <div className="w-9 h-9 bg-slate-100 rounded-lg flex items-center justify-center text-slate-400">
                              <ImageIcon className="w-4 h-4" />
                            </div>
                          )}
                        </td>
                        {/* > Cuplikan Pesan: Prioritaskan Isi Caption Aktual Sebelum Nama Produk */}
                        <td
                          className="py-3 px-3 font-medium text-slate-900 max-w-xs truncate"
                          title={item.caption || item.productName || ''}
                        >
                          {item.caption
                            ? item.caption.replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim()
                            : item.productName || 'Iklan WhatsApp'}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {item.targets?.includes('status') && (
                              <span className="px-2 py-0.5 text-[10px] font-medium rounded bg-slate-100 text-slate-700">
                                Status WA ({item.statusResult?.recipientsCount || 0} kontak)
                              </span>
                            )}
                            {item.targets?.includes('groups') && (
                              <span className="px-2 py-0.5 text-[10px] font-medium rounded bg-slate-100 text-slate-700">
                                {item.groupsResult?.sentCount || 0} Grup
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          {(() => {
                            const statusSuccess = item.statusResult?.success;
                            const groupsSuccess = item.groupsResult?.success && item.groupsResult?.sentCount > 0;
                            const targets = item.targets || [];
                            const expectsStatus = targets.includes('status');
                            const expectsGroups = targets.includes('groups');

                            const allSuccess = (!expectsStatus || statusSuccess) && (!expectsGroups || groupsSuccess);
                            const partialSuccess = (expectsStatus && statusSuccess) || (expectsGroups && groupsSuccess);

                            if (allSuccess) {
                              return (
                                <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold text-[11px]">
                                  <CheckCircle className="w-3.5 h-3.5" />
                                  <span>Terkirim</span>
                                </span>
                              );
                            } else if (partialSuccess) {
                              return (
                                <span
                                  className="inline-flex items-center gap-1 text-amber-600 font-semibold text-[11px] cursor-help"
                                  title={item.errorMessage || item.statusResult?.error || item.groupsResult?.error || 'Sebagian target penyiaran gagal'}
                                >
                                  <WarningCircle className="w-3.5 h-3.5" />
                                  <span>Sebagian</span>
                                </span>
                              );
                            } else {
                              return (
                                <span
                                  className="inline-flex items-center gap-1 text-rose-600 font-semibold text-[11px] cursor-help"
                                  title={item.errorMessage || item.statusResult?.error || item.groupsResult?.error || 'Penyiaran ke WhatsApp gagal'}
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Gagal</span>
                                </span>
                              );
                            }
                          })()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB CONTENT 2: WHATSAPP CONNECTION & OWNER SETTINGS */}
      {activeTab === 'koneksi' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Kolom Kiri: WhatsApp Bot Connection */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-5">
            <div className="border-b border-slate-100 pb-3">
              <h2 className="text-base font-bold text-slate-800">Koneksi Sesi WhatsApp</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Kelola sambungan WhatsApp Web (Baileys) untuk nomor bot toko Anda.
              </p>
            </div>

            {session?.status === 'CONNECTED' ? (
              <div className="space-y-4">
                <div className="p-4 bg-emerald-50/70 border border-emerald-200/80 rounded-xl flex items-start gap-3 text-xs text-emerald-900">
                  <CheckCircle weight="fill" className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold text-sm">WhatsApp Bot Terhubung</p>
                    <p>
                      Nomor aktif: <strong className="font-mono text-emerald-800">+{session.phoneNumber}</strong>
                    </p>
                    <p className="text-slate-600 mt-1 leading-relaxed">
                      Bot siap melayani chat dari pembeli, memberikan tagihan invoice, dan mengirimkan QRIS instan secara otomatis.
                    </p>
                  </div>
                </div>

                <button
                  onClick={handleLogoutSession}
                  disabled={isLoggingOut}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-semibold rounded-xl transition"
                >
                  <XCircle className="w-4 h-4" />
                  <span>{isLoggingOut ? 'Memutuskan...' : 'Putuskan Sambungan Bot'}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Switch Mode */}
                <div className="flex bg-slate-100 p-1 rounded-xl">
                  <button
                    onClick={() => setConnectMode('qr')}
                    className={cn(
                      'flex-1 py-1.5 text-xs font-semibold rounded-lg transition',
                      connectMode === 'qr'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    Scan QR Code
                  </button>
                  <button
                    onClick={() => setConnectMode('pairing')}
                    className={cn(
                      'flex-1 py-1.5 text-xs font-semibold rounded-lg transition',
                      connectMode === 'pairing'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    )}
                  >
                    Pairing Code 8-Digit
                  </button>
                </div>

                {connectMode === 'qr' && (
                  <div className="text-center py-4">
                    {session?.qr ? (
                      <div className="space-y-3">
                        <div className="inline-block p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
                          {session.qr.startsWith('data:image') || session.qr.startsWith('http') ? (
                            <img
                              src={session.qr}
                              alt="WhatsApp QR Code"
                              className="w-52 h-52 object-contain mx-auto"
                            />
                          ) : (
                            <QRCodeSVG value={session.qr} size={200} level="M" />
                          )}
                        </div>
                        <p className="text-xs text-slate-500">
                          Buka WhatsApp di HP &gt; Perangkat Tertaut &gt; Tautkan Perangkat.
                        </p>
                      </div>
                    ) : (
                      <div className="p-6 border border-slate-200 rounded-xl space-y-3 bg-slate-50/50">
                        <QrCode weight="light" className="w-10 h-10 mx-auto text-slate-400" />
                        <p className="text-xs text-slate-500">
                          Buat QR Code WhatsApp Web untuk ditautkan dengan nomor HP bot.
                        </p>
                        <button
                          onClick={() => handleStartSession('qr')}
                          disabled={isStartingSession}
                          className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold transition"
                        >
                          {isStartingSession ? 'Membuat QR Code...' : 'Buat QR Code'}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {connectMode === 'pairing' && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nomor WhatsApp Bot
                      </label>
                      <input
                        type="text"
                        placeholder="081234567890"
                        value={pairingPhoneInput}
                        onChange={(e) => setPairingPhoneInput(e.target.value)}
                        className="w-full px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800"
                      />
                    </div>

                    <button
                      onClick={() => handleStartSession('pairing')}
                      disabled={isStartingSession}
                      className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold transition"
                    >
                      {isStartingSession ? 'Meminta Kode...' : 'Dapatkan Kode Pairing'}
                    </button>

                    {session?.pairingCode && (
                      <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-center space-y-2">
                        <p className="text-xs text-slate-600">Kode Pairing WhatsApp:</p>
                        <div className="flex items-center justify-center gap-2">
                          <span className="font-mono text-xl font-bold tracking-widest text-slate-900 bg-white px-3 py-1 rounded-lg border border-slate-300">
                            {session.pairingCode}
                          </span>
                          <button
                            onClick={() => handleCopy(session.pairingCode!, 'Kode Pairing')}
                            className="p-1.5 text-slate-500 hover:text-slate-800 bg-white border border-slate-200 rounded-lg"
                            title="Salin"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Kolom Kanan: Pengaturan Nomor Owner & Identitas Bot */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-5">
            <div className="border-b border-slate-100 pb-3">
              <h2 className="text-base font-bold text-slate-800">Notifikasi WhatsApp Owner</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Pengaturan nomor pengelola untuk menerima detail order produk fisik &amp; jasa.
              </p>
            </div>

            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 leading-relaxed">
                <p>
                  <strong>Fungsi Nomor Owner:</strong> Setiap ada pelanggan yang membeli barang <strong>Fisik</strong> (dengan alamat pengiriman) atau <strong>Jasa</strong> (dengan catatan instruksi), bot akan otomatis mengirimkan pesan WhatsApp ke nomor ini dengan detail pemesanan dan tautan langsung untuk menghubungi pembeli.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nomor WhatsApp Owner / Admin <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="081219363321 atau 6281219363321"
                  value={ownerPhoneInput}
                  onChange={(e) => setOwnerPhoneInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800 font-mono"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Bot / Toko
                </label>
                <input
                  type="text"
                  placeholder="KitaOrder"
                  value={botNameInput}
                  onChange={(e) => setBotNameInput(e.target.value)}
                  className="w-full px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pesan Pembuka (Greeting)
                </label>
                <textarea
                  rows={2}
                  value={greetingInput}
                  onChange={(e) => setGreetingInput(e.target.value)}
                  placeholder="Selamat datang di toko kami! Ketik *!katalog* untuk melihat daftar produk."
                  className="w-full px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800"
                />
              </div>

              <button
                type="submit"
                disabled={isSavingSettings}
                className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold transition"
              >
                {isSavingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}
              </button>
            </form>
          </div>

          {/* Baris 2 (Full Width): Whitelist Grup WhatsApp */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-800">Izin Bot di Grup WhatsApp (Whitelist)</h2>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200">
                    Non-Teknis
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Secara default, bot WhatsApp 100% diam di grup agar tidak menyela obrolan. Aktifkan sakelar grup di bawah ini jika ingin bot melayani pesanan di grup tersebut.
                </p>
              </div>
              <button
                type="button"
                onClick={fetchGroups}
                disabled={loadingGroups}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition shadow-2xs shrink-0 cursor-pointer"
              >
                <ArrowsClockwise className={cn('w-3.5 h-3.5', loadingGroups && 'animate-spin')} />
                <span>Muat Ulang Grup</span>
              </button>
            </div>

            {/* Quick Chat Shortcut Info */}
            <div className="p-3.5 bg-gradient-to-r from-cyan-50/70 to-blue-50/70 border border-cyan-200/80 rounded-xl flex items-start gap-3 text-xs text-slate-700">
              <span className="text-lg">💡</span>
              <div className="space-y-1">
                <p className="font-semibold text-slate-900">Cara Cepat Tanpa Buka Web (Langsung di Chat WhatsApp):</p>
                <p className="text-slate-600 leading-relaxed">
                  Pemilik toko cukup mengetik <code className="px-1.5 py-0.5 bg-white rounded font-mono font-bold text-cyan-900">!bot on</code> di dalam grup mana saja untuk mengaktifkan bot, atau <code className="px-1.5 py-0.5 bg-white rounded font-mono font-bold text-rose-900">!bot off</code> untuk mematikan. Bot otomatis mengenali nomor owner!
                </p>
              </div>
            </div>

            {/* Search Group Filter */}
            {groups.length > 4 && (
              <div className="relative">
                <MagnifyingGlass className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Cari nama grup WhatsApp..."
                  value={searchGroup}
                  onChange={(e) => setSearchGroup(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-slate-800"
                />
              </div>
            )}

            {/* Group List Table / Cards */}
            {loadingGroups ? (
              <div className="py-8 text-center text-xs text-slate-400">
                <ArrowsClockwise className="w-5 h-5 animate-spin mx-auto mb-2 text-slate-400" />
                Memuat daftar grup WhatsApp dari bot...
              </div>
            ) : groups.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                <p className="font-semibold text-slate-700">Belum Ada Grup yang Ditemukan</p>
                <p className="mt-1 text-slate-400">Pastikan bot WhatsApp sudah terhubung dan telah bergabung ke dalam grup.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[380px] overflow-y-auto pr-1">
                {groups
                  .filter(g => !searchGroup || g.name.toLowerCase().includes(searchGroup.toLowerCase()))
                  .map((g) => (
                    <div
                      key={g.id}
                      className={cn(
                        'p-3.5 rounded-xl border transition-all flex items-center justify-between gap-3',
                        g.isWhitelisted
                          ? 'bg-emerald-50/40 border-emerald-300 shadow-2xs'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={cn(
                          'w-9 h-9 rounded-xl flex items-center justify-center shrink-0 font-bold text-xs',
                          g.isWhitelisted ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'
                        )}>
                          <UsersThree weight="bold" className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-xs text-slate-900 truncate" title={g.name}>
                            {g.name}
                          </p>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500">
                            <span>{g.participantCount} Anggota</span>
                            <span>•</span>
                            <span className={cn(
                              'font-semibold',
                              g.isWhitelisted ? 'text-emerald-700' : 'text-slate-400'
                            )}>
                              {g.isWhitelisted ? '🟢 Diizinkan (Aktif)' : '⚪ Dibisukan (Mute)'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleToggleGroup(g)}
                        disabled={togglingGroupId === g.id}
                        className={cn(
                          'px-3 py-1.5 rounded-xl text-xs font-semibold transition shrink-0 shadow-2xs cursor-pointer',
                          g.isWhitelisted
                            ? 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                            : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-emerald-500/20'
                        )}
                      >
                        {togglingGroupId === g.id
                          ? 'Memproses...'
                          : g.isWhitelisted
                            ? 'Nonaktifkan'
                            : 'Izinkan Bot'}
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB CONTENT: TIM & MULTI-ADMIN */}
      {activeTab === 'admins' && (
        <div className="space-y-6 animate-in fade-in duration-200">
          {/* > Header Ringkas Tim & Multi-Admin (Sesuai DESIGN.md, Tanpa Gradient Slop) */}
          <div className="bg-white rounded-2xl p-5 md:p-6 border border-slate-200 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-1.5 max-w-2xl">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                <UsersThree weight="duotone" className="w-4 h-4 text-[#00A8C6]" />
                <span>Multi-Admin &amp; Live Proxy Relay</span>
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                Satu Nomor WhatsApp Bot untuk Banyak Admin
              </h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Ketika pembeli membutuhkan bantuan manusia, bot membuka sesi relay langsung ke WhatsApp admin terkait tanpa menampilkan nomor pribadi admin.
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className="bg-slate-50 rounded-xl px-4 py-2.5 border border-slate-200 text-center min-w-[96px]">
                <p className="text-xl font-bold text-slate-900">{admins.length}</p>
                <p className="text-[11px] font-medium text-slate-500">Total Admin</p>
              </div>
              <div className="bg-emerald-50 rounded-xl px-4 py-2.5 border border-emerald-200 text-center min-w-[96px]">
                <p className="text-xl font-bold text-emerald-700">
                  {admins.filter(a => a.is_active).length}
                </p>
                <p className="text-[11px] font-medium text-emerald-700">Siaga</p>
              </div>
            </div>
          </div>

          {/* > Sesi Live Chat Aktif */}
          {liveSessions.length > 0 && (
            <div className="bg-white rounded-2xl p-5 border border-emerald-200 shadow-2xs space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <span>Sesi Live Chat Berlangsung</span>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                        {liveSessions.length} Aktif
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Bot sedang meneruskan pesan pembeli ke admin melalui 1 nomor bot.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={fetchLiveSessions}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 transition flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowsClockwise className="w-3.5 h-3.5" />
                  <span>Segarkan</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {liveSessions.map((sess) => (
                  <div
                    key={sess.id}
                    className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-900">{sess.customerName}</span>
                          <span className="text-[10px] font-mono text-slate-500">+{sess.customerPhone}</span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          Terhubung ke: <strong className="text-slate-900">{sess.adminName}</strong> ({sess.adminRoleLabel})
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold shrink-0">
                        Live
                      </span>
                    </div>

                    <div className="p-2.5 rounded-lg bg-white border border-slate-200 text-[11px] text-slate-600 space-y-1">
                      <p className="line-clamp-1">
                        <span className="text-slate-400">Topik:</span> {sess.reason || 'Bantuan Langsung'}
                      </p>
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>Pesan diteruskan: {sess.messageCount || 0}</span>
                        <span>Mulai: {new Date(sess.startedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCloseLiveSession(sess)}
                      disabled={closingSessionId === sess.id}
                      className="w-full py-1.5 px-3 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      {closingSessionId === sess.id && <CircleNotch className="w-3.5 h-3.5 animate-spin" />}
                      <span>{closingSessionId === sess.id ? 'Mengakhiri Sesi...' : 'Akhiri Sesi (Kembalikan ke AI)'}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* > Kontrol Filter Role, Pencarian, & Tambah Admin (Wrap Rapi Tanpa Terpotong) */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
            {/* Filter Role Badges */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilterAdminRole('all')}
                className={cn(
                  'px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition cursor-pointer',
                  filterAdminRole === 'all'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                )}
              >
                Semua Role ({admins.length})
              </button>
              {ROLE_OPTIONS.map((role) => {
                const count = admins.filter(a => a.role === role.id).length;
                return (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => setFilterAdminRole(role.id as 'sales' | 'service' | 'support' | 'general')}
                    className={cn(
                      'px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition cursor-pointer',
                      filterAdminRole === role.id
                        ? 'bg-slate-900 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    )}
                  >
                    {role.name} {count > 0 && `(${count})`}
                  </button>
                );
              })}
            </div>

            {/* Search & Actions */}
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="relative flex-1 sm:w-56">
                <MagnifyingGlass className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Cari nama / nomor WA admin..."
                  value={searchAdmin}
                  onChange={(e) => setSearchAdmin(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#00DDFD]/40 focus:border-[#00DDFD] text-slate-900 placeholder:text-slate-400"
                />
              </div>

              <button
                type="button"
                onClick={handleOpenAddAdmin}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#00DDFD] hover:bg-[#00c5e3] active:scale-95 text-slate-900 rounded-xl text-xs font-bold transition shadow-2xs cursor-pointer shrink-0"
              >
                <Plus weight="bold" className="w-3.5 h-3.5" />
                <span>Tambah Admin</span>
              </button>
            </div>
          </div>

          {/* Admin Cards Grid */}
          {loadingAdmins ? (
            <div className="py-16 text-center text-slate-500 bg-white rounded-2xl border border-slate-200">
              <CircleNotch className="w-7 h-7 animate-spin mx-auto text-cyan-600 mb-2" />
              <p className="text-xs font-semibold text-slate-700">Memuat data tim admin...</p>
            </div>
          ) : filteredAdmins.length === 0 ? (
            <div className="py-16 px-4 text-center bg-white rounded-2xl border border-dashed border-slate-300">
              <div className="w-14 h-14 rounded-2xl bg-cyan-50 text-cyan-600 flex items-center justify-center mx-auto mb-3 shadow-inner">
                <UsersThree className="w-7 h-7" />
              </div>
              <h3 className="text-sm font-bold text-slate-800 mb-1">
                {admins.length === 0 ? 'Belum Ada Admin Terdaftar' : 'Admin Tidak Ditemukan'}
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto mb-5 leading-relaxed">
                {admins.length === 0
                  ? 'Tambahkan anggota tim toko Anda (misal CS Penjualan, Desainer Jasa, atau Tim Komplain) agar WhatsApp Bot dapat mendelegasikan pelanggan secara otomatis.'
                  : 'Tidak ada admin yang sesuai dengan kriteria pencarian atau filter peran yang dipilih.'}
              </p>
              {admins.length === 0 ? (
                <button
                  type="button"
                  onClick={handleOpenAddAdmin}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition shadow-2xs cursor-pointer"
                >
                  <Plus weight="bold" className="w-4 h-4" />
                  <span>Daftarkan Admin Pertama</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => { setSearchAdmin(''); setFilterAdminRole('all'); }}
                  className="text-xs font-semibold text-cyan-700 hover:underline"
                >
                  Reset Filter &amp; Pencarian
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredAdmins.map((admin) => {
                const roleObj = ROLE_OPTIONS.find(r => r.id === admin.role);
                const roleLabel = roleObj ? roleObj.name : admin.role;

                // Color badges according to role
                const roleColorMap: Record<string, { bg: string, text: string, border: string }> = {
                  sales: { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200' },
                  service: { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200' },
                  support: { bg: 'bg-amber-50', text: 'text-amber-800', border: 'border-amber-200' },
                  general: { bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-300' }
                };
                const style = roleColorMap[admin.role] || roleColorMap.general;

                return (
                  <div
                    key={admin.id}
                    className={cn(
                      'bg-white rounded-2xl border p-5 transition flex flex-col justify-between shadow-2xs hover:shadow-md',
                      admin.is_active ? 'border-slate-200' : 'border-slate-200/60 opacity-75 bg-slate-50/50'
                    )}
                  >
                    <div className="space-y-4">
                      {/* Top Row: Avatar + Name + Toggle */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className={cn(
                            'w-11 h-11 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 border',
                            style.bg, style.text, style.border
                          )}>
                            {admin.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-slate-900 line-clamp-1">{admin.name}</h4>
                            <span className={cn(
                              'inline-block px-2 py-0.5 rounded-md text-[10px] font-bold border mt-0.5',
                              style.bg, style.text, style.border
                            )}>
                              {roleLabel}
                            </span>
                          </div>
                        </div>

                        {/* Switch Active Status */}
                        <button
                          type="button"
                          onClick={() => handleToggleAdminStatus(admin)}
                          title={admin.is_active ? 'Klik untuk istirahatkan admin' : 'Klik untuk mengaktifkan admin'}
                          className={cn(
                            'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border transition cursor-pointer',
                            admin.is_active
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                          )}
                        >
                          <span className={cn('w-1.5 h-1.5 rounded-full', admin.is_active ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400')} />
                          <span>{admin.is_active ? 'Siaga' : 'Istirahat'}</span>
                        </button>
                      </div>

                      {/* WhatsApp Phone Info */}
                      <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-500 text-[11px] font-medium flex items-center gap-1">
                            <Phone className="w-3.5 h-3.5 text-slate-400" />
                            WhatsApp:
                          </span>
                          <a
                            href={`https://wa.me/${admin.phone}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono font-bold text-slate-800 hover:text-emerald-600 inline-flex items-center gap-1"
                          >
                            <span>+{admin.phone}</span>
                            <ArrowSquareOut className="w-3 h-3 text-slate-400" />
                          </a>
                        </div>
                      </div>

                      {/* Description / Specialty */}
                      <div className="text-xs text-slate-600 leading-relaxed bg-white border border-slate-100 rounded-xl p-3 min-h-[56px]">
                        <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                          Spesialisasi / Deskripsi:
                        </p>
                        <p className="line-clamp-2 text-slate-700">
                          {admin.description || 'Menangani obrolan umum pelanggan seputar toko.'}
                        </p>
                      </div>
                    </div>

                    {/* Footer Actions */}
                    <div className="flex items-center justify-end gap-2 pt-4 mt-4 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => handleOpenEditAdmin(admin)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition cursor-pointer"
                      >
                        <PencilSimple className="w-3.5 h-3.5 text-slate-500" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteAdmin(admin)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-700 transition cursor-pointer"
                      >
                        <Trash className="w-3.5 h-3.5 text-rose-500" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT 3: RIWAYAT PESANAN WHATSAPP */}
      {activeTab === 'pesanan' && (
        selectedOrderForDetail ? (
          /* ========================================================= */
          /* BUILT-IN VIEW: RINCIAN LENGKAP PESANAN 1 HALAMAN          */
          /* ========================================================= */
          <div className="space-y-5 animate-in fade-in duration-200">
            {/* Top Bar / Breadcrumb Navigation */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setSelectedOrderForDetail(null)}
                className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-50 px-3.5 py-2 rounded-xl border border-slate-200 transition shadow-2xs cursor-pointer w-fit"
              >
                <ArrowLeft weight="bold" className="w-4 h-4 text-slate-500" />
                <span>Kembali ke Riwayat Pesanan</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold rounded-xl transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                >
                  <Printer className="w-4 h-4 text-slate-500" />
                  <span>Cetak Invoice</span>
                </button>
                <a
                  href={`https://wa.me/${selectedOrderForDetail.customer_phone}?text=Halo%20kak%20${encodeURIComponent(
                    selectedOrderForDetail.customer_name || 'Pelanggan'
                  )}%2C%20terima%20kasih%20telah%20order%20dengan%20nomor%20invoice%20${selectedOrderForDetail.invoice_code}.`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl transition flex items-center gap-1.5 shadow-2xs"
                >
                  <WhatsappLogo weight="fill" className="w-4 h-4" />
                  <span>Chat Pelanggan WhatsApp</span>
                </a>
              </div>
            </div>

            {/* Main Detail Container Card */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-2xs space-y-6">
              {/* Order Header Summary */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-slate-100">
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0 border border-slate-200">
                    <Receipt weight="bold" className="w-5 h-5 text-slate-700" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h2 className="font-extrabold text-slate-900 text-lg font-mono tracking-tight">
                        {selectedOrderForDetail.invoice_code}
                      </h2>
                      {(() => {
                        const effectiveStatus = getEffectiveOrderStatus(selectedOrderForDetail);
                        const isPaid = effectiveStatus === 'PAID';
                        const isPending = effectiveStatus === 'UNPAID';
                        return (
                          <span
                            className={cn(
                              'text-xs font-bold px-3 py-1 rounded-full inline-flex items-center gap-1.5 border',
                              isPaid
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : isPending
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : 'bg-slate-100 text-slate-500 border-slate-200'
                            )}
                          >
                            {isPaid ? (
                              <>
                                <CheckCircle weight="fill" className="w-3.5 h-3.5 text-emerald-600" />
                                <span>SELESAI (LUNAS)</span>
                              </>
                            ) : isPending ? (
                              <>
                                <Clock weight="fill" className="w-3.5 h-3.5 text-amber-600" />
                                <span>MENUNGGU PEMBAYARAN</span>
                              </>
                            ) : (
                              <>
                                <Clock weight="fill" className="w-3.5 h-3.5 text-slate-400" />
                                <span>KADALUWARSA (WAKTU HABIS)</span>
                              </>
                            )}
                          </span>
                        );
                      })()}
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Waktu Pemesanan:{' '}
                      <span className="font-medium text-slate-700">
                        {new Date(selectedOrderForDetail.created_at).toLocaleString('id-ID', {
                          dateStyle: 'full',
                          timeStyle: 'medium',
                        })}
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              {/* 2-Columns Grid: Pelanggan & Info Pengiriman */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Card 1: Data Pelanggan */}
                <div className="p-4 bg-slate-50/80 rounded-xl border border-slate-200/80 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                      Data Pelanggan
                    </span>
                    <a
                      href={`https://wa.me/${selectedOrderForDetail.customer_phone}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 transition"
                    >
                      <span>+{selectedOrderForDetail.customer_phone}</span>
                      <ArrowSquareOut className="w-3 h-3 text-slate-400" />
                    </a>
                  </div>
                  <div>
                    <p className="text-base font-bold text-slate-900">
                      {selectedOrderForDetail.customer_name || 'Pelanggan WA'}
                    </p>
                    <p className="text-xs text-slate-500 font-mono mt-0.5">
                      Nomor WhatsApp: +{selectedOrderForDetail.customer_phone}
                    </p>
                  </div>
                </div>

                {/* Card 2: Pengiriman / Tipe Layanan */}
                <div className="p-4 bg-slate-50/80 rounded-xl border border-slate-200/80 space-y-2">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                    {selectedOrderForDetail.shipping_address
                      ? 'Alamat Pengiriman (Produk Fisik)'
                      : selectedOrderForDetail.order_notes && !/^\d{4}-\d{2}-\d{2}T/.test(selectedOrderForDetail.order_notes)
                        ? 'Instruksi / Catatan Pelanggan'
                        : 'Alamat / Catatan Pesanan'}
                  </span>
                  <div className="text-xs text-slate-700 leading-relaxed">
                    {selectedOrderForDetail.shipping_address ? (
                      <p className="text-slate-900 font-medium whitespace-pre-wrap">{selectedOrderForDetail.shipping_address}</p>
                    ) : selectedOrderForDetail.order_notes && !/^\d{4}-\d{2}-\d{2}T/.test(selectedOrderForDetail.order_notes) ? (
                      <p className="text-slate-900 font-medium whitespace-pre-wrap">{selectedOrderForDetail.order_notes}</p>
                    ) : (
                      <div className="flex items-center gap-1.5 text-slate-500 py-1">
                        <Lightning weight="fill" className="w-4 h-4 text-slate-400 shrink-0" />
                        <span>Produk Digital — dikirimkan secara instan otomatis via chat WhatsApp.</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Rincian Produk & Item */}
              <div className="space-y-2.5">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                  Item yang Dipesan
                </span>
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  {/* > Item Pesanan Mobile Cards (< sm) */}
                  <div className="sm:hidden divide-y divide-slate-100">
                    {(selectedOrderForDetail.items || []).map((item, idx) => (
                      <div key={idx} className="p-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">{item.name}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            <span className="font-mono">{item.code}</span> · {item.type === 'digital' ? 'Digital' : item.type === 'physical' ? 'Fisik' : 'Jasa'} · {item.qty} × {formatRupiah(item.price)}
                          </p>
                        </div>
                        <span className="font-bold text-slate-900 font-mono shrink-0">
                          {formatRupiah(item.subtotal || item.price * item.qty)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Desktop Table (>= sm) */}
                  <table className="hidden sm:table w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Produk</th>
                        <th className="py-3 px-4 font-semibold text-center">Tipe</th>
                        <th className="py-3 px-4 font-semibold text-right">Harga</th>
                        <th className="py-3 px-4 font-semibold text-center">Qty</th>
                        <th className="py-3 px-4 font-semibold text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(selectedOrderForDetail.items || []).map((item, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/50">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900 text-sm">{item.name}</p>
                            <span className="font-mono text-[11px] text-slate-400">{item.code}</span>
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 capitalize">
                              {item.type === 'digital' ? 'Digital' : item.type === 'physical' ? 'Fisik' : 'Jasa'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right text-slate-600 font-mono text-xs">
                            {formatRupiah(item.price)}
                          </td>
                          <td className="py-3 px-4 text-center font-bold text-slate-900">
                            {item.qty}
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-slate-900 font-mono text-xs">
                            {formatRupiah(item.subtotal || item.price * item.qty)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {/* Subtotal & Total Breakdown */}
                  <div className="bg-slate-50/70 p-4 border-t border-slate-200 space-y-2 text-xs">
                    {(() => {
                      const itemsSum = (selectedOrderForDetail.items || []).reduce(
                        (acc, it) => acc + (it.subtotal || it.price * it.qty),
                        0
                      );
                      const feeMdr = selectedOrderForDetail.total_amount > itemsSum ? selectedOrderForDetail.total_amount - itemsSum : 0;
                      return (
                        <>
                          <div className="flex justify-between text-slate-600">
                            <span>Subtotal Produk</span>
                            <span className="font-mono text-slate-800">{formatRupiah(itemsSum)}</span>
                          </div>
                          {feeMdr > 0 && (
                            <div className="flex justify-between text-slate-600">
                              <span>Biaya Pemrosesan</span>
                              <span className="font-mono text-slate-800">{formatRupiah(feeMdr)}</span>
                            </div>
                          )}
                          <div className="flex justify-between items-center text-sm font-extrabold text-slate-900 pt-2 border-t border-slate-200">
                            <span>Total Tagihan</span>
                            <span className="text-lg text-slate-900 font-mono">
                              {formatRupiah(selectedOrderForDetail.total_amount)}
                            </span>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
              </div>

              {/* Payment & KitaPay Checkout URL Card (CLEAN LIGHT KITAPAY BRANDING) */}
              <div className="p-5 bg-slate-50/80 border border-slate-200 rounded-xl space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <QrCode weight="bold" className="w-5 h-5 text-slate-700" />
                    <span className="font-bold text-xs uppercase tracking-wider text-slate-800">
                      Pembayaran QRIS Resmi KitaPay
                    </span>
                  </div>
                  <span className="text-xs text-slate-500 font-mono px-2.5 py-0.5 bg-white border border-slate-200 rounded-md">
                    Metode: {selectedOrderForDetail.payment_method || 'QRIS'}
                  </span>
                </div>

                {selectedOrderForDetail.kitapay_transaction_id && (
                  <div className="space-y-1.5">
                    {(() => {
                      const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://kitapay.rinzgroup.web.id';
                      const checkoutUrl = `${baseUrl}/checkout/${selectedOrderForDetail.kitapay_transaction_id}`;
                      return (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs bg-white p-3 rounded-lg border border-slate-200">
                          <div className="min-w-0 pr-2">
                            <span className="text-slate-500 block text-[11px] font-medium mb-0.5">
                              Link Checkout Pembayaran Pelanggan:
                            </span>
                            <p className="font-mono text-slate-800 truncate text-xs select-all font-medium">
                              {checkoutUrl}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(checkoutUrl);
                                setCopiedCheckoutUrl(true);
                                setTimeout(() => setCopiedCheckoutUrl(false), 2000);
                                toast.success('Link checkout KitaPay disalin ke clipboard!');
                              }}
                              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-lg transition cursor-pointer flex items-center gap-1.5 font-medium"
                              title="Salin Link Checkout"
                            >
                              {copiedCheckoutUrl ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-slate-500" />}
                              <span>{copiedCheckoutUrl ? 'Tersalin' : 'Salin Link'}</span>
                            </button>
                            <a
                              href={checkoutUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg transition flex items-center gap-1.5 text-xs shadow-2xs"
                              title="Buka Link di Tab Baru"
                            >
                              <span>Buka Halaman</span>
                              <ArrowSquareOut className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {getEffectiveOrderStatus(selectedOrderForDetail) === 'UNPAID' && isSandbox ? (
                  <div className="pt-3 flex items-center justify-between border-t border-slate-200 text-xs flex-wrap gap-2">
                    <span className="text-slate-600 text-xs">
                      Ingin simulasikan pembeli membayar pesanan ini (test webhook otomatis lunas)?
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRunSimulation(selectedOrderForDetail.invoice_code)}
                      disabled={quickSimulatingId === selectedOrderForDetail.invoice_code}
                      className="px-3.5 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-semibold rounded-lg text-xs transition shadow-2xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Lightning weight="fill" className={cn('w-3.5 h-3.5 text-amber-500', quickSimulatingId === selectedOrderForDetail.invoice_code && 'animate-spin')} />
                      <span>{quickSimulatingId === selectedOrderForDetail.invoice_code ? 'Memproses...' : 'Simulasi Bayar Sekarang'}</span>
                    </button>
                  </div>
                ) : getEffectiveOrderStatus(selectedOrderForDetail) === 'EXPIRED' ? (
                  <div className="pt-3 flex items-center justify-between border-t border-slate-200 text-xs text-slate-500">
                    <span>Pesanan ini sudah kedaluwarsa (&gt; 60 menit). Batas waktu pembayaran telah lewat.</span>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        ) : (
          /* ========================================================= */
          /* TABLE VIEW: RIWAYAT PESANAN WHATSAPP                      */
          /* ========================================================= */
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div className="inline-flex bg-slate-100 p-1 rounded-xl flex-wrap gap-0.5">
                <button
                  onClick={() => setOrderFilter('active')}
                  className={cn(
                    'px-3 py-1 rounded-lg text-xs font-semibold transition',
                    orderFilter === 'active'
                      ? 'bg-white text-slate-800 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  )}
                  title="Menampilkan pesanan aktif (Menunggu Bayar & Selesai) tanpa yang kadaluwarsa"
                >
                  Aktif ({activeOrdersCount})
                </button>
                <button
                  onClick={() => setOrderFilter('all')}
                  className={cn(
                    'px-3 py-1 rounded-lg text-xs font-semibold transition',
                    orderFilter === 'all'
                      ? 'bg-white text-slate-800 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  )}
                >
                  Semua ({orders.length})
                </button>
                <button
                  onClick={() => setOrderFilter('UNPAID')}
                  className={cn(
                    'px-3 py-1 rounded-lg text-xs font-semibold transition',
                    orderFilter === 'UNPAID'
                      ? 'bg-white text-slate-800 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  )}
                >
                  Menunggu ({waitingOrdersCount})
                </button>
                <button
                  onClick={() => setOrderFilter('PAID')}
                  className={cn(
                    'px-3 py-1 rounded-lg text-xs font-semibold transition',
                    orderFilter === 'PAID'
                      ? 'bg-white text-slate-800 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  )}
                >
                  Selesai ({paidOrdersCount})
                </button>
                <button
                  onClick={() => setOrderFilter('EXPIRED')}
                  className={cn(
                    'px-3 py-1 rounded-lg text-xs font-semibold transition',
                    orderFilter === 'EXPIRED'
                      ? 'bg-white text-slate-800 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  )}
                  title="Pesanan yang sudah lewat waktu pembayaran (> 60 menit)"
                >
                  Kadaluwarsa ({expiredOrdersCount})
                </button>
              </div>

              <div className="relative w-full sm:w-64">
                <MagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  placeholder="Cari Invoice atau Nomor HP..."
                  value={searchOrder}
                  onChange={(e) => setSearchOrder(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800"
                />
              </div>
            </div>

            {/* > Riwayat Pesanan Mobile Card List (< md) */}
            <div className="md:hidden space-y-2.5">
              {filteredOrders.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200/90 p-8 text-center text-slate-400">
                  <p className="font-medium text-slate-600 text-sm">Belum ada pesanan via WhatsApp</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Pesanan dari obrolan pelanggan akan otomatis tercatat di sini.
                  </p>
                </div>
              ) : (
                filteredOrders.map((ord) => {
                  const status = getEffectiveOrderStatus(ord);
                  return (
                    <div key={ord.invoice_code} className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => setSelectedOrderForDetail(ord)}
                            className="font-mono font-bold text-xs text-sky-600 hover:underline text-left cursor-pointer"
                          >
                            {ord.invoice_code}
                          </button>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            {new Date(ord.created_at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'text-[11px] font-semibold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1.5 border shrink-0',
                            status === 'PAID'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : status === 'UNPAID'
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : 'bg-slate-100 text-slate-500 border-slate-200'
                          )}
                        >
                          <span className={cn('w-1.5 h-1.5 rounded-full', status === 'PAID' ? 'bg-emerald-500' : status === 'UNPAID' ? 'bg-amber-500' : 'bg-slate-400')} />
                          {status === 'PAID' ? 'Selesai' : status === 'UNPAID' ? 'Menunggu' : 'Kadaluwarsa'}
                        </span>
                      </div>

                      <div className="space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800 truncate">{ord.customer_name || 'Pelanggan WA'}</span>
                          <a
                            href={`https://wa.me/${ord.customer_phone}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 font-mono shrink-0"
                          >
                            +{ord.customer_phone}
                            <ArrowSquareOut className="w-3 h-3" />
                          </a>
                        </div>
                        <div className="text-slate-600 text-[11px]">
                          {(ord.items || []).map((it) => `${it.name} ×${it.qty}`).join(', ')}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                        <span className="font-bold text-slate-900 text-sm">{formatRupiah(ord.total_amount)}</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedOrderForDetail(ord)}
                            className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white text-xs font-semibold rounded-xl transition flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Detail</span>
                          </button>
                          {status === 'UNPAID' && isSandbox && (
                            <button
                              onClick={() => handleRunSimulation(ord.invoice_code)}
                              disabled={quickSimulatingId === ord.invoice_code}
                              className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-medium rounded-xl transition cursor-pointer"
                            >
                              {quickSimulatingId === ord.invoice_code ? '...' : 'Simulasi'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Table (>= md) */}
            <div className="hidden md:block bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50/75 text-slate-500 font-semibold text-xs border-b border-slate-200">
                  <tr>
                    <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px]">Invoice</th>
                    <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px]">Pelanggan</th>
                    <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px]">Rincian Item</th>
                    <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px]">Total</th>
                    <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px]">Alamat / Instruksi</th>
                    <th className="py-3.5 px-4 font-semibold uppercase tracking-wider text-[11px]">Status</th>
                    <th className="py-3.5 px-4 text-right font-semibold uppercase tracking-wider text-[11px]">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-slate-400">
                        <p className="font-medium text-slate-600 text-sm">Belum ada pesanan via WhatsApp</p>
                        <p className="text-xs text-slate-400 mt-1">
                          Pesanan dari obrolan pelanggan akan otomatis tercatat di sini.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((ord) => (
                      <tr key={ord.invoice_code} className="hover:bg-slate-50/60 transition-colors">
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() => setSelectedOrderForDetail(ord)}
                            className="font-mono font-semibold text-xs text-sky-600 hover:text-sky-800 hover:underline text-left block cursor-pointer"
                            title="Klik untuk membuka rincian pesanan"
                          >
                            {ord.invoice_code}
                          </button>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            {new Date(ord.created_at).toLocaleString('id-ID', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 text-xs">
                          <p
                            onClick={() => setSelectedOrderForDetail(ord)}
                            className="font-medium text-slate-800 hover:text-sky-600 cursor-pointer"
                            title="Klik untuk membuka rincian pesanan"
                          >
                            {ord.customer_name || 'Pelanggan WA'}
                          </p>
                          <a
                            href={`https://wa.me/${ord.customer_phone}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 font-mono mt-0.5"
                          >
                            +{ord.customer_phone}
                            <ArrowSquareOut className="w-3 h-3 text-slate-400" />
                          </a>
                        </td>

                        <td className="py-3.5 px-4 text-xs">
                          {ord.items &&
                            ord.items.map((it, idx) => (
                              <div key={idx} className="text-slate-600 flex items-center gap-1.5">
                                <span>{it.name}</span>
                                <span className="text-slate-400 font-mono text-[11px]">×{it.qty}</span>
                              </div>
                            ))}
                        </td>

                        <td className="py-3.5 px-4 font-semibold text-slate-900 text-xs">
                          {formatRupiah(ord.total_amount)}
                        </td>

                        <td className="py-3.5 px-4 max-w-xs text-xs text-slate-600">
                          {ord.shipping_address ? (
                            <p className="line-clamp-2 text-slate-600">{ord.shipping_address}</p>
                          ) : ord.order_notes && !/^\d{4}-\d{2}-\d{2}T/.test(ord.order_notes) ? (
                            <p className="line-clamp-2 text-slate-600">{ord.order_notes}</p>
                          ) : (
                            <span className="text-slate-400 italic">Produk Digital (Instan)</span>
                          )}
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {(() => {
                            const status = getEffectiveOrderStatus(ord);
                            if (status === 'PAID') {
                              return (
                                <span className="text-xs font-semibold px-2.5 py-1 rounded-full inline-flex items-center gap-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                  <span>Selesai</span>
                                </span>
                              );
                            }
                            if (status === 'UNPAID') {
                              return (
                                <span className="text-xs font-semibold px-2.5 py-1 rounded-full inline-flex items-center gap-1.5 bg-amber-50 text-amber-700 border border-amber-200">
                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                  <span>Menunggu</span>
                                </span>
                              );
                            }
                            return (
                              <span className="text-xs font-semibold px-2.5 py-1 rounded-full inline-flex items-center gap-1.5 bg-slate-100 text-slate-500 border border-slate-200" title="Pesanan telah melewati batas waktu 60 menit">
                                <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                                <span>Kadaluwarsa</span>
                              </span>
                            );
                          })()}
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedOrderForDetail(ord)}
                              className="px-2.5 py-1 bg-slate-900 hover:bg-black text-white text-xs font-semibold rounded-lg transition shadow-2xs flex items-center gap-1 cursor-pointer"
                              title="Buka 1 Halaman Full Rincian Pesanan"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Detail</span>
                            </button>
                            {getEffectiveOrderStatus(ord) === 'UNPAID' && isSandbox && (
                              <button
                                onClick={() => handleRunSimulation(ord.invoice_code)}
                                disabled={quickSimulatingId === ord.invoice_code}
                                className="px-2.5 py-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-medium rounded-lg transition shadow-2xs cursor-pointer"
                                title="Simulasikan Pelanggan Membayar QRIS ini (Kirim Webhook)"
                              >
                                {quickSimulatingId === ord.invoice_code ? 'Memproses...' : 'Simulasi'}
                              </button>
                            )}
                            <a
                              href={`https://wa.me/${ord.customer_phone}?text=Halo%20kak%2C%20terima%20kasih%20telah%20order%20di%20toko%20kami%20dengan%20nomor%20invoice%20${ord.invoice_code}.`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 border border-slate-200 text-xs font-medium rounded-lg transition"
                            >
                              Chat
                            </a>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {/* MODAL: TAMBAH / EDIT PRODUK */}
      {isProductModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          data-lenis-prevent="true"
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 text-slate-900 max-h-[90dvh] overflow-y-auto overscroll-contain"
            data-lenis-prevent="true"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900 text-base">
                {editingProduct ? 'Edit Produk' : 'Tambah Produk Baru'}
              </h3>
              <button
                onClick={() => setIsProductModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    Kode Produk <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Contoh: VP100"
                    value={productForm.code}
                    onChange={(e) => setProductForm({ ...productForm, code: e.target.value.toUpperCase() })}
                    disabled={!!editingProduct}
                    className="w-full px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800 font-mono uppercase font-bold"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    Tipe Produk <span className="text-rose-500">*</span>
                  </label>
                  {/* > Dropdown Kustom Headless UI Listbox untuk Tipe Produk */}
                  <Listbox
                    value={productForm.type}
                    onChange={(val: 'digital' | 'physical' | 'service') =>
                      setProductForm({ ...productForm, type: val })
                    }
                  >
                    <div className="relative">
                      <Listbox.Button className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800 font-medium flex items-center justify-between gap-2 cursor-pointer">
                        <span>
                          {productForm.type === 'digital'
                            ? 'Digital (Instan)'
                            : productForm.type === 'physical'
                              ? 'Fisik (Butuh Alamat)'
                              : 'Jasa (Butuh Instruksi)'}
                        </span>
                        <CaretDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </Listbox.Button>
                      <Listbox.Options anchor="bottom start" data-lenis-prevent="true" className="z-[10000] [--anchor-gap:4px] w-(--button-width) bg-white border border-slate-200 rounded-xl shadow-xl py-1 focus:outline-none">
                        {[
                          { id: 'digital' as const, label: 'Digital (Instan)' },
                          { id: 'physical' as const, label: 'Fisik (Butuh Alamat)' },
                          { id: 'service' as const, label: 'Jasa (Butuh Instruksi)' },
                        ].map((opt) => (
                          <Listbox.Option
                            key={opt.id}
                            value={opt.id}
                            className={({ active }) =>
                              cn(
                                'px-3 py-2 text-xs cursor-pointer flex items-center justify-between',
                                active ? 'bg-slate-100 text-slate-900' : 'text-slate-700'
                              )
                            }
                          >
                            {({ selected }) => (
                              <>
                                <span className={selected ? 'font-semibold' : ''}>{opt.label}</span>
                                {selected && <Check className="w-3.5 h-3.5 text-[#00A8C6]" weight="bold" />}
                              </>
                            )}
                          </Listbox.Option>
                        ))}
                      </Listbox.Options>
                    </div>
                  </Listbox>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">
                  Nama Produk <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="Contoh: Kaos Oversize / Voucher Game 100K"
                  value={productForm.name}
                  onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800 font-medium"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    Harga (Rp) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="Contoh: 95000"
                    value={productForm.price || ''}
                    onChange={(e) => setProductForm({ ...productForm, price: e.target.value as any })}
                    className="w-full px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800 font-medium"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    Stok <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="Contoh: 10"
                    value={productForm.stock || ''}
                    onChange={(e) => setProductForm({ ...productForm, stock: e.target.value as any })}
                    className="w-full px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800 font-medium"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">
                  Deskripsi Singkat
                </label>
                <textarea
                  rows={2}
                  placeholder="Keterangan singkat tentang produk..."
                  value={productForm.description}
                  onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                  className="w-full px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800"
                />
              </div>

              {productForm.type === 'digital' && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                  <label className="block text-xs font-semibold text-slate-800">
                    Payload / Kode Digital Otomatis
                  </label>
                  <textarea
                    rows={2}
                    placeholder="KODE-VOUCHER / LINK DOWNLOAD (dikirim otomatis saat QRIS lunas)..."
                    value={productForm.digital_payload || ''}
                    onChange={(e) => setProductForm({ ...productForm, digital_payload: e.target.value })}
                    className="w-full px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-slate-800 font-mono"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsProductModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingProduct}
                  className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl text-xs transition"
                >
                  {isSubmittingProduct ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL: SIMULATOR WEBHOOK & PEMBAYARAN SUKSES */}
      {isSandbox && isSimulatorOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
          data-lenis-prevent="true"
        >
          <div
            className="bg-white rounded-2xl max-w-xl w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90dvh] overflow-y-auto overscroll-contain text-slate-900"
            data-lenis-prevent="true"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                  <Lightning weight="fill" className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">Simulator Webhook Transaksi</h3>
                  <p className="text-xs text-slate-500">Uji alur bot dari pembayaran hingga auto-fulfillment</p>
                </div>
              </div>
              <button
                onClick={() => setIsSimulatorOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              {/* Info Box */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 leading-relaxed space-y-1">
                <p className="font-semibold text-slate-800">Bagaimana Cara Kerjanya?</p>
                <p>
                  Simulator ini mengirimkan event callback <code>payment.success</code> resmi dari KitaPay ke Bot Engine, memicu auto-fulfillment WhatsApp ke pembeli dan notifikasi alert ke WhatsApp Owner tanpa perlu membayar uang sungguhan.
                </p>
              </div>

              {/* Selector Invoice */}
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">
                  Pilih Pesanan Menunggu Bayar (UNPAID)
                </label>
                {orders.filter((o) => o.status === 'UNPAID').length > 0 ? (
                  /* > Dropdown Kustom Headless UI Listbox untuk Pilih Invoice UNPAID */
                  <Listbox
                    value={selectedInvoice}
                    onChange={(val: string) => {
                      setSelectedInvoice(val);
                      setCustomInvoiceInput('');
                    }}
                  >
                    <div className="relative">
                      <Listbox.Button className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800 flex items-center justify-between gap-2 cursor-pointer text-left">
                        <span className="truncate">
                          {selectedInvoice
                            ? (() => {
                                const ord = orders.find((o) => o.invoice_code === selectedInvoice);
                                return ord
                                  ? `${ord.invoice_code} · ${ord.items?.[0]?.name || 'Produk'} · ${formatRupiah(ord.total_amount)}`
                                  : selectedInvoice;
                              })()
                            : '-- Pilih Pesanan dari Daftar --'}
                        </span>
                        <CaretDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </Listbox.Button>
                      <Listbox.Options anchor="bottom start" data-lenis-prevent="true" className="z-[10000] [--anchor-gap:4px] w-(--button-width) max-h-52 overflow-y-auto overscroll-contain bg-white border border-slate-200 rounded-xl shadow-xl py-1 focus:outline-none">
                        {orders
                          .filter((o) => o.status === 'UNPAID')
                          .map((o) => (
                            <Listbox.Option
                              key={o.invoice_code}
                              value={o.invoice_code}
                              className={({ active }) =>
                                cn(
                                  'px-3 py-2 text-xs cursor-pointer flex items-center justify-between gap-2',
                                  active ? 'bg-slate-100 text-slate-900' : 'text-slate-700'
                                )
                              }
                            >
                              <span className="truncate">
                                {o.invoice_code} · {o.items?.[0]?.name || 'Produk'} (+{o.customer_phone})
                              </span>
                              <span className="font-mono font-semibold shrink-0">{formatRupiah(o.total_amount)}</span>
                            </Listbox.Option>
                          ))}
                      </Listbox.Options>
                    </div>
                  </Listbox>
                ) : (
                  <p className="text-xs text-slate-500 italic bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                    Tidak ada pesanan UNPAID yang aktif. Anda bisa mengetik kode invoice manual di bawah ini.
                  </p>
                )}
              </div>

              {/* Custom Input Fallback */}
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1">
                  Atau Ketik Kode Invoice Manual
                </label>
                <input
                  type="text"
                  placeholder="Contoh: INV-39918243"
                  value={customInvoiceInput}
                  onChange={(e) => {
                    setCustomInvoiceInput(e.target.value);
                    setSelectedInvoice('');
                  }}
                  className="w-full px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800 font-mono uppercase"
                />
              </div>

              {/* JSON Payload Preview */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Preview Payload Webhook yang Dikirimkan:
                </label>
                <div className="bg-slate-900 text-slate-200 p-3 rounded-xl font-mono text-[11px] overflow-x-auto">
                  <pre>
                    {JSON.stringify(
                      {
                        event: 'payment.success',
                        invoiceCode: (selectedInvoice || customInvoiceInput || 'INV-XXXXXXXX').toUpperCase(),
                        status: 'PAID',
                        merchantId: merchantId,
                        timestamp: new Date().toISOString(),
                      },
                      null,
                      2
                    )}
                  </pre>
                </div>
              </div>

              {/* Simulation Result */}
              {simulationResult && (
                <div
                  className={cn(
                    'p-3.5 rounded-xl border text-xs space-y-1.5',
                    simulationResult.success
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  )}
                >
                  <div className="flex items-center gap-1.5 font-bold">
                    {simulationResult.success ? (
                      <>
                        <CheckCircle weight="fill" className="w-4 h-4 text-emerald-600" />
                        <span>Simulasi Berhasil Dieksekusi (HTTP 200 OK)</span>
                      </>
                    ) : (
                      <>
                        <XCircle weight="fill" className="w-4 h-4 text-rose-600" />
                        <span>Simulasi Gagal</span>
                      </>
                    )}
                  </div>
                  <p>{simulationResult.message || simulationResult.error}</p>

                  {simulationResult.success && simulationResult.data && (
                    <div className="pt-2 border-t border-emerald-200/80 space-y-1 text-[11px]">
                      <p>
                        • <strong>Status Pesanan:</strong> {simulationResult.data.updatedOrder?.status || 'PAID'}
                      </p>
                      <p>
                        • <strong>Pembeli (WhatsApp):</strong> +{simulationResult.data.customerPhone}
                      </p>
                      <p>
                        • <strong>Auto-Fulfillment:</strong> Terkirim ke chat pembeli
                      </p>
                      {simulationResult.data.shippingAddress && (
                        <p>
                          • <strong>Alert Owner:</strong> Notifikasi pesanan fisik &amp; alamat dikirim ke Owner WhatsApp
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Trigger Button */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsSimulatorOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => handleRunSimulation()}
                  disabled={isSimulating || (!selectedInvoice && !customInvoiceInput)}
                  className="flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-600 active:scale-95 text-slate-900 font-bold rounded-xl text-xs transition shadow-2xs disabled:opacity-50"
                >
                  <Lightning weight="fill" className={cn('w-4 h-4', isSimulating && 'animate-spin')} />
                  <span>{isSimulating ? 'Mengirim Webhook...' : 'Kirim Webhook Pembayaran Sukses'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL: TAMBAH / EDIT ADMIN */}
      {isAdminModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-200"
          data-lenis-prevent="true"
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain shadow-2xl animate-in zoom-in-95 duration-150"
            data-lenis-prevent="true"
          >
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-cyan-100 text-cyan-700 flex items-center justify-center">
                  <UserCircle weight="bold" className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-800">
                    {editingAdmin ? 'Edit Data Admin' : 'Tambah Admin Baru'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Admin ini akan menerima delegasi pelanggan dari nomor WhatsApp bot.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAdminModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveAdmin} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Lengkap Admin <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="Contoh: Dafa (Desain Studio) atau Rina Sales"
                  value={adminForm.name}
                  onChange={(e) => setAdminForm(prev => ({ ...prev, name: e.target.value }))}
                  className="w-full px-3.5 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800 shadow-2xs"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nomor WhatsApp Admin <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="08123456789 atau 628123456789"
                  value={adminForm.phone}
                  onChange={(e) => setAdminForm(prev => ({ ...prev, phone: e.target.value }))}
                  className="w-full px-3.5 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800 shadow-2xs"
                  required
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Nomor ini akan dihubungi oleh pelanggan atau dikirimkan notifikasi langsung saat ada delegasi.
                </p>
              </div>

              {/* Headless UI Listbox for Role Selection - STRICT CUSTOM UI COMPONENT */}
              <div>
                <Listbox
                  value={adminForm.role}
                  onChange={(val) => setAdminForm(prev => ({ ...prev, role: val }))}
                >
                  {({ open }) => (
                    <div className="relative">
                      <Listbox.Label className="block text-xs font-semibold text-slate-700 mb-1">
                        Peran / Divisi Admin <span className="text-rose-500">*</span>
                      </Listbox.Label>
                      <Listbox.Button className="relative w-full cursor-pointer rounded-xl bg-white py-2.5 pl-3.5 pr-10 text-left border border-slate-300 text-xs focus:outline-none focus:border-slate-800 shadow-2xs">
                        <span className="block truncate font-semibold text-slate-900">
                          {ROLE_OPTIONS.find(r => r.id === adminForm.role)?.name || adminForm.role}
                        </span>
                        <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3">
                          <CaretDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
                        </span>
                      </Listbox.Button>
                      <Transition
                        show={open}
                        as={React.Fragment}
                        leave="transition ease-in duration-100"
                        leaveFrom="opacity-100"
                        leaveTo="opacity-0"
                      >
                        <Listbox.Options anchor="bottom start" data-lenis-prevent="true" className="z-[10000] [--anchor-gap:4px] max-h-60 w-(--button-width) overflow-auto overscroll-contain rounded-xl bg-white py-1 text-xs shadow-xl ring-1 ring-black/5 focus:outline-none">
                          {ROLE_OPTIONS.map((option) => (
                            <Listbox.Option
                              key={option.id}
                              value={option.id}
                              className={({ active, selected }) =>
                                `relative cursor-pointer select-none py-2.5 px-3.5 transition-colors ${active ? 'bg-cyan-50/70 text-cyan-900' : 'text-slate-900'
                                } ${selected ? 'font-bold bg-slate-50' : 'font-normal'}`
                              }
                            >
                              {({ selected }) => (
                                <div className="flex flex-col gap-0.5">
                                  <div className="flex items-center justify-between">
                                    <span className={`block truncate ${selected ? 'font-bold text-slate-900' : 'text-slate-800'}`}>
                                      {option.name}
                                    </span>
                                    {selected && (
                                      <Check className="h-4 w-4 text-cyan-600 shrink-0" aria-hidden="true" />
                                    )}
                                  </div>
                                  <span className="text-[11px] text-slate-500 font-normal">
                                    {option.desc}
                                  </span>
                                </div>
                              )}
                            </Listbox.Option>
                          ))}
                        </Listbox.Options>
                      </Transition>
                    </div>
                  )}
                </Listbox>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Deskripsi / Spesialisasi Penanganan
                </label>
                <textarea
                  rows={2}
                  placeholder="Contoh: Khusus order jasa desain logo, revisi mockup, dan portofolio..."
                  value={adminForm.description}
                  onChange={(e) => setAdminForm(prev => ({ ...prev, description: e.target.value }))}
                  className="w-full px-3.5 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-800 shadow-2xs resize-none"
                />
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Bot AI membaca deskripsi ini untuk memilih admin yang paling relevan saat pelanggan bertanya.
                </p>
              </div>

              <div className="pt-1">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={adminForm.is_active}
                    onChange={(e) => setAdminForm(prev => ({ ...prev, is_active: e.target.checked }))}
                    className="w-4 h-4 text-cyan-600 rounded border-slate-300 focus:ring-cyan-500 cursor-pointer"
                  />
                  <span className="text-xs font-semibold text-slate-700">
                    Status Siaga (Aktif Menerima Delegasi Chat)
                  </span>
                </label>
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAdminModalOpen(false)}
                  disabled={isSubmittingAdmin}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingAdmin}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 active:scale-95 text-white font-bold rounded-xl text-xs transition shadow-2xs disabled:opacity-50 cursor-pointer"
                >
                  {isSubmittingAdmin && <CircleNotch className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingAdmin ? 'Simpan Perubahan' : 'Tambahkan Admin'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* > Modal Simpan / Edit Preset Promosi */}
      {isPresetModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs"
          data-lenis-prevent="true"
          onClick={() => !savingPreset && setIsPresetModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden overscroll-contain max-h-[90vh] flex flex-col"
            data-lenis-prevent="true"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {editingPreset ? 'Edit Preset Promosi' : 'Simpan sebagai Preset'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Menyimpan poster, pesan, dan pengaturan saluran target saat ini.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !savingPreset && setIsPresetModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePreset} className="p-5 space-y-4 overflow-y-auto overscroll-contain" data-lenis-prevent="true">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Preset <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="Contoh: Promo Weekend Canva Pro"
                  value={presetNameInput}
                  onChange={(e) => setPresetNameInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-[#00DDFD]/40 placeholder:text-slate-400"
                  required
                  autoFocus
                />
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-2 text-[11px] text-slate-600">
                <p className="font-semibold text-slate-800">Ringkasan Pengaturan yang Disimpan:</p>
                <div className="flex items-center gap-2.5">
                  {posterUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={posterUrl} alt="Poster" className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0 bg-white" />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-slate-200/70 flex items-center justify-center text-slate-400 shrink-0">
                      <ImageIcon className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="truncate text-slate-800 font-medium">
                      {captionText.trim() || '(Tanpa teks pesan)'}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      Target: {[
                        targetStatus ? 'Status WA' : null,
                        targetGroups ? `${promoTargetGroupJids.length} Grup` : null,
                      ].filter(Boolean).join(' • ') || 'Belum dipilih'}
                    </p>
                  </div>
                </div>
                {editingPreset && (
                  <p className="text-[10px] text-slate-500 pt-1 border-t border-slate-200/70">
                    Tip: Anda juga bisa mengubah poster, teks, atau target di form utama lalu klik <strong>Simpan Perubahan Preset</strong>.
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsPresetModalOpen(false)}
                  disabled={savingPreset}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingPreset}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#00DDFD] hover:bg-[#00c5e3] active:scale-95 text-slate-950 font-bold rounded-xl text-xs transition shadow-2xs disabled:opacity-50 cursor-pointer"
                >
                  {savingPreset && <CircleNotch className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingPreset ? 'Simpan Perubahan' : 'Simpan Preset'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
