'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import useSWR from 'swr';
import {
  LinkSimple, Plus, Copy, ArrowSquareOut, Power, CircleNotch,
  Storefront, Image as ImageIcon, Palette, Sparkle, ShieldCheck,
  ShoppingBag, WhatsappLogo, TiktokLogo, InstagramLogo, TelegramLogo, ArrowsOutSimple, PencilSimple, X, Trash, Eye, ArrowLeft, Lightning, Ticket, BellRinging, EyeSlash, Globe
} from '@phosphor-icons/react';
import { API_BASE_URL, fetcher, getClientMerchantId } from '@/lib/api';
import { useAuth } from '@/components/AuthProvider';
import { useToast } from '@/components/ToastProvider';
import { useConfirm } from '@/components/ConfirmModalProvider';
import { ImageCropModal } from '@/components/ImageCropModal';

interface PaymentLinkItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  price: number;
  original_price?: number | null;
  stock?: number | null;
  per_unit_delivery?: boolean;
  digital_stock_items?: string[];
  flash_sale_enabled?: boolean;
  flash_sale_price?: number | null;
  flash_sale_start?: string | null;
  flash_sale_end?: string | null;
  max_qty_per_checkout?: number | null;
  charge_fee_to_customer: boolean;
  is_active: boolean;
  thumbnail_url?: string;
  digital_content?: string;
  created_at: string;
}

interface CustomLinkItem {
  id: string;
  title: string;
  url: string;
  icon?: 'globe' | 'youtube' | 'store' | 'link' | 'file';
}

interface VoucherItem {
  id: string;
  code: string;
  discount_type: 'PERCENT' | 'FIXED';
  discount_value: number;
  max_uses?: number | null;
  used_count: number;
  expires_at?: string | null;
  is_active: boolean;
}

const toDatetimeLocal = (iso?: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const parseStockLines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

const calcDiscountPercent = (price: number, originalPrice?: number | null): number => {
  if (!originalPrice || originalPrice <= price || price <= 0) return 0;
  return Math.round(((originalPrice - price) / originalPrice) * 100);
};

export default function PaymentLinksPage() {
  const { user } = useAuth();
  const toast = useToast();
  const modal = useConfirm();
  const merchantId = user ? getClientMerchantId(user.id) : '';

  const { data, isLoading, mutate } = useSWR(
    merchantId ? `${API_BASE_URL}/payment-links/${merchantId}` : null,
    fetcher
  );

  const links: PaymentLinkItem[] = data?.paymentLinks || [];
  const vouchers: VoucherItem[] = data?.vouchers || [];
  const merchantName: string = data?.merchantName || 'Toko KitaPay';
  const isVerified: boolean = Boolean(data?.isVerified);
  const storeSlug: string = data?.storeSlug || merchantId;
  const storeUrl =
    typeof window !== 'undefined' && window.location.hostname === 'localhost'
      ? `${window.location.origin}/${storeSlug}`
      : `https://kitapay.rinzgroup.web.id/${storeSlug}`;

  const [editorTab, setEditorTab] = useState<'products' | 'vouchers' | 'appearance'>('products');
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);

  // Store profile states
  const [storeBannerUrl, setStoreBannerUrl] = useState('');
  const [storeAvatarUrl, setStoreAvatarUrl] = useState('');
  const [storeBio, setStoreBio] = useState('');
  const [storeTheme, setStoreTheme] = useState<'light' | 'dark' | 'gradient'>('light');
  const [showSocialProof, setShowSocialProof] = useState(false);
  const [hideWatermark, setHideWatermark] = useState(false);
  const [whatsapp, setWhatsapp] = useState('');
  const [tiktok, setTiktok] = useState('');
  const [instagram, setInstagram] = useState('');
  const [telegram, setTelegram] = useState('');
  const [customLinks, setCustomLinks] = useState<CustomLinkItem[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  // > State File Target untuk Modal Crop Banner & Foto Profil KitaLink
  const [cropTarget, setCropTarget] = useState<{ file: File; field: 'banner' | 'avatar' } | null>(null);

  useEffect(() => {
    if (data?.storeProfile) {
      const p = data.storeProfile;
      setStoreBannerUrl(p.storeBannerUrl || '');
      setStoreAvatarUrl(p.storeAvatarUrl || '');
      setStoreBio(p.storeBio || '');
      setStoreTheme((p.storeTheme as 'light' | 'dark' | 'gradient') || 'light');
      setShowSocialProof(Boolean(p.showSocialProof));
      setHideWatermark(Boolean(p.hideWatermark));
      setWhatsapp(p.storeSocials?.whatsapp || '');
      setTiktok(p.storeSocials?.tiktok || '');
      setInstagram(p.storeSocials?.instagram || '');
      setTelegram(p.storeSocials?.telegram || '');
      setCustomLinks(Array.isArray(p.storeSocials?.customLinks) ? p.storeSocials.customLinks : []);
    }
  }, [data]);

  // Product form states
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [originalPrice, setOriginalPrice] = useState('');
  const [stock, setStock] = useState('');
  const [perUnitDelivery, setPerUnitDelivery] = useState(false);
  const [digitalStockText, setDigitalStockText] = useState('');
  const [flashSaleEnabled, setFlashSaleEnabled] = useState(false);
  const [flashSalePrice, setFlashSalePrice] = useState('');
  const [flashSaleStart, setFlashSaleStart] = useState('');
  const [flashSaleEnd, setFlashSaleEnd] = useState('');
  const [maxQtyPerCheckout, setMaxQtyPerCheckout] = useState('');
  const [description, setDescription] = useState('');
  const [slug, setSlug] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [digitalContent, setDigitalContent] = useState('');
  const [chargeFeeToCustomer, setChargeFeeToCustomer] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [descModalOpen, setDescModalOpen] = useState(false);
  const [descModalTargetId, setDescModalTargetId] = useState<string | null>(null);
  const [descModalText, setDescModalText] = useState('');
  const [savingDescModal, setSavingDescModal] = useState(false);

  // Full Edit Product Modal states
  const [editItem, setEditItem] = useState<PaymentLinkItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editOriginalPrice, setEditOriginalPrice] = useState('');
  const [editStock, setEditStock] = useState('');
  const [editPerUnitDelivery, setEditPerUnitDelivery] = useState(false);
  const [editDigitalStockText, setEditDigitalStockText] = useState('');
  const [editFlashSaleEnabled, setEditFlashSaleEnabled] = useState(false);
  const [editFlashSalePrice, setEditFlashSalePrice] = useState('');
  const [editFlashSaleStart, setEditFlashSaleStart] = useState('');
  const [editFlashSaleEnd, setEditFlashSaleEnd] = useState('');
  const [editMaxQtyPerCheckout, setEditMaxQtyPerCheckout] = useState('');
  const [editThumbnail, setEditThumbnail] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editDigitalContent, setEditDigitalContent] = useState('');
  const [editChargeFee, setEditChargeFee] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Voucher states
  const [vCode, setVCode] = useState('');
  const [vType, setVType] = useState<'PERCENT' | 'FIXED'>('PERCENT');
  const [vValue, setVValue] = useState('');
  const [vMaxUses, setVMaxUses] = useState('');
  const [vExpiresAt, setVExpiresAt] = useState('');
  const [creatingVoucher, setCreatingVoucher] = useState(false);

  const handleImageUpload = async (
    file: File,
    field: 'banner' | 'avatar' | 'thumbnail',
    onSuccess: (url: string) => void
  ) => {
    setUploadingField(field);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('folder', 'kitapay_store');
      const res = await fetch(`${API_BASE_URL}/upload`, {
        method: 'POST',
        body: formData
      });
      const json = await res.json();
      if (!res.ok || !json.secure_url) throw new Error(json.error || 'Upload gagal');
      onSuccess(json.secure_url);
      toast.success('Gambar berhasil diunggah!');
    } catch (err: any) {
      toast.error(err.message || 'Gagal mengunggah gambar');
    } finally {
      setUploadingField(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!merchantId) return;
    setSavingProfile(true);
    try {
      const res = await fetch(`${API_BASE_URL}/payment-links/store-settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          merchantId,
          storeBannerUrl,
          storeAvatarUrl,
          storeBio,
          storeTheme,
          showSocialProof,
          hideWatermark,
          storeSocials: {
            whatsapp,
            tiktok,
            instagram,
            telegram,
            customLinks: customLinks.filter((l) => l.title.trim() && l.url.trim())
          }
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan pengaturan toko');
      toast.success('Tampilan toko berhasil disimpan!');
      mutate();
    } catch (err: any) {
      toast.error(err.message || 'Gagal menyimpan pengaturan toko');
    } finally {
      setSavingProfile(false);
    }
  };

  const getPublicUrl = (itemSlug: string) => {
    if (typeof window !== 'undefined' && window.location.hostname === 'localhost') {
      return `${window.location.origin}/pay/${itemSlug}`;
    }
    return `https://kitapay.rinzgroup.web.id/pay/${itemSlug}`;
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!merchantId) return;
    const stockLines = parseStockLines(digitalStockText);
    if (perUnitDelivery && stockLines.length === 0) {
      toast.error('Isi minimal 1 baris data digital untuk mode kirim berbeda per stok');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/payment-links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          merchantId,
          title,
          price: Number(price),
          originalPrice: originalPrice.trim() ? Number(originalPrice) : null,
          stock: perUnitDelivery ? stockLines.length : (stock.trim() !== '' ? Number(stock) : null),
          perUnitDelivery,
          digitalStockItems: perUnitDelivery ? stockLines : [],
          flashSaleEnabled,
          flashSalePrice: flashSaleEnabled && flashSalePrice ? Number(flashSalePrice) : null,
          flashSaleStart: flashSaleEnabled && flashSaleStart ? flashSaleStart : null,
          flashSaleEnd: flashSaleEnabled && flashSaleEnd ? flashSaleEnd : null,
          maxQtyPerCheckout: maxQtyPerCheckout.trim() ? Number(maxQtyPerCheckout) : null,
          description,
          slug: slug.trim() || undefined,
          thumbnailUrl: thumbnailUrl.trim() || undefined,
          digitalContent: perUnitDelivery ? undefined : (digitalContent.trim() || undefined),
          chargeFeeToCustomer
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal membuat KitaLink');
      toast.success('Produk berhasil ditambahkan ke toko!');
      setTitle('');
      setPrice('');
      setOriginalPrice('');
      setStock('');
      setPerUnitDelivery(false);
      setDigitalStockText('');
      setFlashSaleEnabled(false);
      setFlashSalePrice('');
      setFlashSaleStart('');
      setFlashSaleEnd('');
      setMaxQtyPerCheckout('');
      setDescription('');
      setSlug('');
      setThumbnailUrl('');
      setDigitalContent('');
      setShowCreateForm(false);
      mutate();
    } catch (err: any) {
      toast.error(err.message || 'Gagal membuat KitaLink');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (item: PaymentLinkItem) => {
    if (!merchantId) return;
    setTogglingId(item.id);
    try {
      const res = await fetch(`${API_BASE_URL}/payment-links/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ merchantId, isActive: !item.is_active })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal mengubah status');
      toast.success(!item.is_active ? 'Produk diaktifkan' : 'Produk dinonaktifkan');
      mutate();
    } catch (err: any) {
      toast.error(err.message || 'Gagal mengubah status');
    } finally {
      setTogglingId(null);
    }
  };

  const handleCopy = (itemSlug: string) => {
    navigator.clipboard.writeText(getPublicUrl(itemSlug));
    toast.success('Link pembayaran berhasil disalin!');
  };

  const openEditModal = (item: PaymentLinkItem) => {
    setEditItem(item);
    setEditTitle(item.title);
    setEditPrice(String(item.price));
    setEditOriginalPrice(item.original_price ? String(item.original_price) : '');
    setEditStock(item.stock !== null && item.stock !== undefined ? String(item.stock) : '');
    setEditPerUnitDelivery(Boolean(item.per_unit_delivery));
    setEditDigitalStockText(Array.isArray(item.digital_stock_items) ? item.digital_stock_items.join('\n') : '');
    setEditFlashSaleEnabled(Boolean(item.flash_sale_enabled));
    setEditFlashSalePrice(item.flash_sale_price ? String(item.flash_sale_price) : '');
    setEditFlashSaleStart(toDatetimeLocal(item.flash_sale_start));
    setEditFlashSaleEnd(toDatetimeLocal(item.flash_sale_end));
    setEditMaxQtyPerCheckout(item.max_qty_per_checkout ? String(item.max_qty_per_checkout) : '');
    setEditThumbnail(item.thumbnail_url || '');
    setEditDescription(item.description || '');
    setEditDigitalContent(item.digital_content || '');
    setEditChargeFee(Boolean(item.charge_fee_to_customer));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItem || !merchantId) return;
    const stockLines = parseStockLines(editDigitalStockText);
    if (editPerUnitDelivery && stockLines.length === 0) {
      toast.error('Isi minimal 1 baris data digital untuk mode kirim berbeda per stok');
      return;
    }
    setSavingEdit(true);
    try {
      const res = await fetch(`${API_BASE_URL}/payment-links/${editItem.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          merchantId,
          title: editTitle,
          price: Number(editPrice),
          originalPrice: editOriginalPrice.trim() ? Number(editOriginalPrice) : null,
          stock: editPerUnitDelivery ? stockLines.length : (editStock.trim() !== '' ? Number(editStock) : null),
          perUnitDelivery: editPerUnitDelivery,
          digitalStockItems: editPerUnitDelivery ? stockLines : [],
          flashSaleEnabled: editFlashSaleEnabled,
          flashSalePrice: editFlashSaleEnabled && editFlashSalePrice ? Number(editFlashSalePrice) : null,
          flashSaleStart: editFlashSaleEnabled && editFlashSaleStart ? editFlashSaleStart : null,
          flashSaleEnd: editFlashSaleEnabled && editFlashSaleEnd ? editFlashSaleEnd : null,
          maxQtyPerCheckout: editMaxQtyPerCheckout.trim() ? Number(editMaxQtyPerCheckout) : null,
          thumbnailUrl: editThumbnail,
          description: editDescription,
          digitalContent: editPerUnitDelivery ? '' : editDigitalContent,
          chargeFeeToCustomer: editChargeFee
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan perubahan produk');
      toast.success('Produk berhasil diperbarui!');
      setEditItem(null);
      mutate();
    } catch (err: any) {
      toast.error(err.message || 'Gagal menyimpan perubahan produk');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (item: PaymentLinkItem) => {
    if (!merchantId) return;
    const confirmed = await modal.confirm(
      `Yakin ingin menghapus produk "${item.title}"? Link /pay/${item.slug} tidak akan bisa diakses lagi.`
    );
    if (!confirmed) return;
    setDeletingId(item.id);
    try {
      const res = await fetch(`${API_BASE_URL}/payment-links/${item.id}?merchantId=${merchantId}`, {
        method: 'DELETE'
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menghapus produk');
      toast.success('Produk berhasil dihapus');
      mutate();
    } catch (err: any) {
      toast.error(err.message || 'Gagal menghapus produk');
    } finally {
      setDeletingId(null);
    }
  };

  const handleCreateVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!merchantId) return;
    setCreatingVoucher(true);
    try {
      const res = await fetch(`${API_BASE_URL}/payment-links/vouchers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          merchantId,
          code: vCode,
          discountType: vType,
          discountValue: Number(vValue),
          maxUses: vMaxUses.trim() ? Number(vMaxUses) : null,
          expiresAt: vExpiresAt || null
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal membuat voucher');
      toast.success(`Voucher ${json.voucher.code} berhasil dibuat!`);
      setVCode('');
      setVValue('');
      setVMaxUses('');
      setVExpiresAt('');
      mutate();
    } catch (err: any) {
      toast.error(err.message || 'Gagal membuat voucher');
    } finally {
      setCreatingVoucher(false);
    }
  };

  const handleToggleVoucher = async (v: VoucherItem) => {
    if (!merchantId) return;
    try {
      const res = await fetch(`${API_BASE_URL}/payment-links/vouchers/${v.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ merchantId, isActive: !v.is_active })
      });
      if (!res.ok) throw new Error('Gagal mengubah status voucher');
      toast.success(!v.is_active ? 'Voucher diaktifkan' : 'Voucher dinonaktifkan');
      mutate();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleDeleteVoucher = async (v: VoucherItem) => {
    if (!merchantId) return;
    try {
      await fetch(`${API_BASE_URL}/payment-links/vouchers/${v.id}?merchantId=${merchantId}`, { method: 'DELETE' });
      toast.success('Voucher dihapus');
      mutate();
    } catch {
      toast.error('Gagal menghapus voucher');
    }
  };

  const openDescModalForDraft = () => {
    setDescModalTargetId(null);
    setDescModalText(description);
    setDescModalOpen(true);
  };

  const openDescModalForItem = (item: PaymentLinkItem) => {
    setDescModalTargetId(item.id);
    setDescModalText(item.description || '');
    setDescModalOpen(true);
  };

  const handleSaveDescModal = async () => {
    if (!descModalTargetId) {
      setDescription(descModalText);
      setDescModalOpen(false);
      return;
    }
    if (!merchantId) return;
    setSavingDescModal(true);
    try {
      const res = await fetch(`${API_BASE_URL}/payment-links/${descModalTargetId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ merchantId, description: descModalText })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan deskripsi');
      toast.success('Deskripsi produk diperbarui!');
      setDescModalOpen(false);
      mutate();
    } catch (err: any) {
      toast.error(err.message || 'Gagal menyimpan deskripsi');
    } finally {
      setSavingDescModal(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6 max-w-7xl mx-auto animate-pulse">
        {/* Header + Store URL Bar Skeleton */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-2">
            <div className="h-7 w-56 bg-slate-200 rounded-lg" />
            <div className="h-4 w-64 bg-slate-100 rounded-md" />
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2.5 w-full lg:w-auto">
            <div className="h-4 w-52 bg-slate-100 rounded" />
            <div className="flex items-center gap-1.5">
              <div className="h-7 flex-1 sm:w-16 bg-slate-200 rounded-xl" />
              <div className="h-7 flex-1 sm:w-16 bg-slate-100 rounded-xl" />
              <div className="h-7 flex-1 sm:hidden bg-slate-200 rounded-xl" />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column Skeleton */}
          <div className="lg:col-span-7 space-y-5 sm:space-y-6">
            <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto bg-slate-100 p-1 rounded-xl gap-1">
              <div className="h-8 sm:w-28 bg-white rounded-lg" />
              <div className="h-8 sm:w-32 bg-slate-200/60 rounded-lg" />
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-4 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
                <div className="h-4 w-32 bg-slate-200 rounded" />
                <div className="h-8 w-28 bg-slate-200 rounded-xl" />
              </div>
              <div className="divide-y divide-slate-100">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-xl bg-slate-200 shrink-0" />
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <div className="h-4 w-32 bg-slate-200 rounded" />
                          <div className="h-4 w-12 bg-slate-100 rounded-full" />
                        </div>
                        <div className="h-3.5 w-20 bg-slate-100 rounded" />
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="h-7 w-14 bg-slate-100 rounded-lg" />
                      <div className="h-7 w-14 bg-slate-100 rounded-lg" />
                      <div className="h-7 w-8 bg-slate-100 rounded-lg" />
                      <div className="h-7 w-8 bg-slate-100 rounded-lg" />
                      <div className="h-7 w-8 bg-slate-100 rounded-lg" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column Live Preview Skeleton (Desktop Only) */}
          <div className="hidden lg:block lg:col-span-5 space-y-2.5">
            <div className="flex items-center justify-between max-w-[360px] mx-auto px-1">
              <div className="h-3 w-20 bg-slate-200 rounded" />
              <div className="h-3 w-24 bg-slate-100 rounded" />
            </div>
            <div className="max-w-[360px] mx-auto rounded-3xl border border-slate-200 bg-white p-4 space-y-4">
              <div className="flex justify-end">
                <div className="h-3 w-24 bg-slate-100 rounded" />
              </div>
              <div>
                <div className="w-full aspect-[2.3/1] rounded-2xl bg-slate-200" />
                <div className="-mt-8 flex justify-center">
                  <div className="w-16 h-16 rounded-full border-4 border-white bg-slate-200" />
                </div>
              </div>
              <div className="flex flex-col items-center space-y-2">
                <div className="h-4 w-32 bg-slate-200 rounded" />
                <div className="h-3 w-44 bg-slate-100 rounded" />
              </div>
              <div className="space-y-2.5 pt-1">
                {[1, 2].map((n) => (
                  <div key={n} className="rounded-2xl border border-slate-200 p-3 flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-xl bg-slate-200" />
                      <div className="space-y-1.5">
                        <div className="h-3 w-28 bg-slate-200 rounded" />
                        <div className="h-3 w-16 bg-slate-100 rounded" />
                      </div>
                    </div>
                    <div className="h-6 w-12 bg-slate-200 rounded-xl" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const previewBg =
    storeTheme === 'dark'
      ? 'bg-slate-950 text-white'
      : storeTheme === 'gradient'
        ? 'bg-linear-to-b from-sky-50 via-white to-white text-slate-900'
        : 'bg-white text-slate-900';

  const previewCardBg =
    storeTheme === 'dark'
      ? 'bg-slate-900 border-slate-800 text-white'
      : 'bg-white border-slate-200/90 text-slate-900 shadow-2xs';

  const previewSubText = storeTheme === 'dark' ? 'text-slate-400' : 'text-slate-500';
  const activeLinks = links.filter((l) => l.is_active);
  const initial = merchantName.trim().charAt(0).toUpperCase() || 'K';

  const storePreviewInner = (
    <div className="space-y-4">
      <div className="flex items-center justify-end text-[11px] font-semibold opacity-75">
        <span>@{storeSlug}</span>
      </div>

      {/* Banner + Avatar */}
      <div>
        {storeBannerUrl ? (
          <div className="w-full aspect-[2/1] rounded-2xl overflow-hidden border border-slate-200/40">
            <img src={storeBannerUrl} alt="Banner" className="w-full h-full object-cover" />
          </div>
        ) : (
          <div className="w-full aspect-[2.3/1] rounded-2xl bg-slate-100 border border-dashed border-slate-300 flex flex-col items-center justify-center px-3 text-center">
            <ImageIcon className="w-6 h-6 text-slate-400 mb-1" />
            <span className="text-[11px] font-medium text-slate-500">Banner toko belum dipasang</span>
          </div>
        )}

        <div className="-mt-8 flex justify-center relative z-10">
          {storeAvatarUrl ? (
            <img
              src={storeAvatarUrl}
              alt="Avatar"
              className="w-16 h-16 rounded-full object-cover border-4 border-white shadow-sm bg-white"
            />
          ) : (
            <div className="w-16 h-16 rounded-full border-4 border-white shadow-sm bg-[#00DDFD]/15 text-slate-900 font-bold text-lg flex items-center justify-center">
              {initial}
            </div>
          )}
        </div>
      </div>

      {/* Name, Bio, Socials */}
      <div className="text-center space-y-1.5">
        <div className="inline-flex items-center gap-1">
          <span className="text-sm font-bold">{merchantName}</span>
          {isVerified && <ShieldCheck weight="fill" className="w-4 h-4 text-[#00DDFD]" />}
        </div>
        {storeBio && <p className={`text-[11px] leading-snug ${previewSubText}`}>{storeBio}</p>}

        {(whatsapp || tiktok || instagram || telegram) && (
          <div className="flex items-center justify-center gap-2.5 pt-1">
            {whatsapp && <WhatsappLogo weight="fill" className="w-4 h-4 opacity-80" />}
            {tiktok && <TiktokLogo weight="fill" className="w-4 h-4 opacity-80" />}
            {instagram && <InstagramLogo weight="fill" className="w-4 h-4 opacity-80" />}
            {telegram && <TelegramLogo weight="fill" className="w-4 h-4 opacity-80" />}
          </div>
        )}

        {customLinks.some((l) => l.title.trim() && l.url.trim()) && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
            {customLinks
              .filter((l) => l.title.trim() && l.url.trim())
              .map((l, idx) => (
                <span
                  key={l.id || idx}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold border ${
                    storeTheme === 'dark' ? 'bg-slate-900 border-slate-700 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <Globe className="w-3 h-3 text-[#00A8C6]" />
                  <span className="truncate max-w-[120px]">{l.title}</span>
                </span>
              ))}
          </div>
        )}
      </div>

      {/* Product Cards Preview */}
      <div className="space-y-2.5">
        {title.trim() && (
          <div className={`rounded-2xl border p-3 flex items-center justify-between gap-2.5 ring-1 ring-[#00DDFD] ${previewCardBg}`}>
            <div className="flex items-center gap-2.5 min-w-0">
              {thumbnailUrl ? (
                <img src={thumbnailUrl} alt={title} className="w-10 h-10 rounded-xl object-cover shrink-0" />
              ) : (
                <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                  <ShoppingBag className="w-4 h-4" />
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">{title} <span className="text-[10px] text-[#00A8C6]">(Draft)</span></p>
                <p className="text-[11px] font-bold text-[#00A8C6]">
                  Rp {(Number(price) || 0).toLocaleString('id-ID')}
                </p>
              </div>
            </div>
          </div>
        )}

        {activeLinks.length === 0 && !title.trim() ? (
          <div className={`rounded-2xl border p-5 text-center text-[11px] ${previewSubText} ${previewCardBg}`}>
            Produk aktif Anda akan muncul di sini.
          </div>
        ) : (
          activeLinks.map((item) => {
            const disc = calcDiscountPercent(Number(item.price), item.original_price);
            const soldOut = item.stock === 0;
            return (
              <div key={item.id} className={`rounded-2xl border p-3 flex items-center justify-between gap-2.5 ${previewCardBg} ${soldOut ? 'opacity-60' : ''}`}>
                <div className="flex items-center gap-2.5 min-w-0">
                  {item.thumbnail_url ? (
                    <img src={item.thumbnail_url} alt={item.title} className="w-10 h-10 rounded-xl object-cover shrink-0" />
                  ) : (
                    <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                      <ShoppingBag className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{item.title}</p>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-[11px] font-bold text-[#00A8C6]">
                        Rp {Number(item.price).toLocaleString('id-ID')}
                      </p>
                      {disc > 0 && (
                        <>
                          <span className="text-[10px] text-slate-400 line-through">
                            Rp {Number(item.original_price).toLocaleString('id-ID')}
                          </span>
                          <span className="text-[9px] font-bold px-1 rounded bg-rose-50 text-rose-600">
                            -{disc}%
                          </span>
                        </>
                      )}
                    </div>
                    {item.stock !== null && item.stock !== undefined && (
                      <p className={`text-[10px] font-semibold ${soldOut ? 'text-rose-500' : 'text-slate-400'}`}>
                        {soldOut ? 'Stok Habis' : `Sisa ${item.stock}`}
                      </p>
                    )}
                  </div>
                </div>
                <span className={`shrink-0 px-2.5 py-1 rounded-xl text-[10px] font-bold ${soldOut ? 'bg-slate-200 text-slate-500' : 'bg-slate-900 text-white'}`}>
                  {soldOut ? 'Habis' : 'Beli'}
                </span>
              </div>
            );
          })
        )}
      </div>

      {!(isVerified && hideWatermark) && (
        <div className={`text-center pt-2 space-y-0.5 ${previewSubText}`}>
          <p className="text-[10px]">
            Powered by <strong>KitaLink</strong>
          </p>
          <p className="text-[10px] font-bold italic">
            #TanpaMinimum #TransaksiBeres
          </p>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Page Header + Store URL Bar (Clean KitaPay White Card) */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-800">KitaLink &amp; Katalog Toko</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Kelola produk, banner, dan profil toko.<span className="hidden lg:inline"> Pantau preview langsung di sebelah kanan.</span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2.5 shadow-2xs w-full lg:w-auto">
          <div className="flex items-center gap-2 min-w-0">
            <Storefront weight="duotone" className="w-4 h-4 text-[#00DDFD] shrink-0" />
            <span className="text-xs font-mono text-slate-700 truncate flex-1 sm:max-w-[240px]">{storeUrl}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(storeUrl);
                toast.success('Link Toko berhasil disalin!');
              }}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 text-xs font-bold transition-colors"
            >
              <Copy weight="bold" className="w-3.5 h-3.5" />
              <span>Salin</span>
            </button>
            <a
              href={`/${storeSlug}`}
              target="_blank"
              rel="noreferrer"
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors"
            >
              <ArrowSquareOut className="w-3.5 h-3.5" />
              <span>Buka</span>
            </a>
            <button
              type="button"
              onClick={() => setMobilePreviewOpen(true)}
              className="lg:hidden flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
            >
              <Eye weight="bold" className="w-3.5 h-3.5" />
              <span>Preview</span>
            </button>
          </div>
        </div>
      </div>

      {/* Split Layout: Editor (Left) + Live Mobile Preview (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start pb-16 lg:pb-0">
        {/* Left Column */}
        <div className="lg:col-span-7 space-y-5 sm:space-y-6">
          {/* Clean Tab Switcher */}
          <div className="grid grid-cols-3 sm:inline-flex w-full sm:w-auto bg-slate-100 p-1 rounded-xl gap-1 sm:gap-0">
            <button
              type="button"
              onClick={() => setEditorTab('products')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
                editorTab === 'products' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LinkSimple weight="bold" className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Produk ({links.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setEditorTab('vouchers')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
                editorTab === 'vouchers' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Ticket weight="bold" className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Voucher ({vouchers.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setEditorTab('appearance')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
                editorTab === 'appearance' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Palette weight="bold" className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Tampilan</span>
            </button>
          </div>

          {editorTab === 'vouchers' ? (
            <div className="space-y-5">
              <form onSubmit={handleCreateVoucher} className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 space-y-4 shadow-2xs">
                <div className="flex items-center gap-2 text-slate-800 font-bold text-base">
                  <Ticket weight="duotone" className="w-5 h-5 text-[#00DDFD]" />
                  <span>Buat Kode Voucher Promo</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Kode Voucher</label>
                    <input
                      type="text"
                      required
                      value={vCode}
                      onChange={(e) => setVCode(e.target.value.toUpperCase())}
                      placeholder="Contoh: HEMAT10"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Tipe Diskon</label>
                    <div className="grid grid-cols-2 gap-2">
                      {(['PERCENT', 'FIXED'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setVType(t)}
                          className={`py-2.5 rounded-xl border text-xs font-bold ${
                            vType === t ? 'border-[#00DDFD] bg-[#00DDFD]/10 text-slate-900' : 'border-slate-200 text-slate-600'
                          }`}
                        >
                          {t === 'PERCENT' ? 'Persen (%)' : 'Nominal (Rp)'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Nilai Diskon {vType === 'PERCENT' ? '(%)' : '(Rp)'}
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={vType === 'PERCENT' ? 99 : undefined}
                      value={vValue}
                      onChange={(e) => setVValue(e.target.value)}
                      placeholder={vType === 'PERCENT' ? '10' : '5000'}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Kuota Pakai (Opsional)</label>
                    <input
                      type="number"
                      min={1}
                      value={vMaxUses}
                      onChange={(e) => setVMaxUses(e.target.value)}
                      placeholder="Kosongkan = Unlimited"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Berlaku Sampai (Opsional)</label>
                    <input
                      type="datetime-local"
                      value={vExpiresAt}
                      onChange={(e) => setVExpiresAt(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={creatingVoucher}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 text-xs font-bold disabled:opacity-50"
                >
                  {creatingVoucher && <CircleNotch className="w-4 h-4 animate-spin" />}
                  <span>Buat Voucher</span>
                </button>
              </form>

              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                <div className="px-4 sm:px-6 py-4 border-b border-slate-100">
                  <h3 className="font-bold text-slate-800 text-sm">Daftar Voucher ({vouchers.length})</h3>
                </div>
                {vouchers.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">Belum ada voucher promo.</div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {vouchers.map((v) => (
                      <div key={v.id} className="p-4 flex items-center justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-sm text-slate-900">{v.code}</span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-50 text-[#00A8C6]">
                              {v.discount_type === 'PERCENT' ? `${v.discount_value}%` : `Rp ${Number(v.discount_value).toLocaleString('id-ID')}`}
                            </span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${v.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                              {v.is_active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500">
                            Terpakai: {v.used_count}{v.max_uses ? ` / ${v.max_uses}` : ' (Unlimited)'}
                            {v.expires_at ? ` · Exp: ${new Date(v.expires_at).toLocaleDateString('id-ID')}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleVoucher(v)}
                            className={`p-2 rounded-lg text-xs font-semibold ${v.is_active ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}
                            title={v.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteVoucher(v)}
                            className="p-2 rounded-lg bg-slate-100 text-slate-600 hover:bg-rose-50 hover:text-rose-600"
                            title="Hapus Voucher"
                          >
                            <Trash className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : editorTab === 'appearance' ? (
            <form onSubmit={handleSaveProfile} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-2xs">
              <h2 className="font-bold text-slate-800 text-base">Pengaturan Tampilan Toko</h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Banner Toko (Rasio 2:1)</label>
                  <div className="flex items-center gap-2 min-w-0">
                    <input
                      type="text"
                      value={storeBannerUrl}
                      onChange={(e) => setStoreBannerUrl(e.target.value)}
                      placeholder="https://... atau upload"
                      className="min-w-0 flex-1 px-3 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                    />
                    <label className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer shrink-0">
                      {uploadingField === 'banner' ? <CircleNotch className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                      <span>Upload</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) setCropTarget({ file: f, field: 'banner' });
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Foto Profil Toko (1:1)</label>
                  <div className="flex items-center gap-2 min-w-0">
                    <input
                      type="text"
                      value={storeAvatarUrl}
                      onChange={(e) => setStoreAvatarUrl(e.target.value)}
                      placeholder="https://... atau upload"
                      className="min-w-0 flex-1 px-3 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                    />
                    <label className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer shrink-0">
                      {uploadingField === 'avatar' ? <CircleNotch className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                      <span>Upload</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) setCropTarget({ file: f, field: 'avatar' });
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Bio Singkat Toko</label>
                <input
                  type="text"
                  value={storeBio}
                  onChange={(e) => setStoreBio(e.target.value)}
                  placeholder="Akun Premium & Layanan Digital Terpercaya • Proses Instan"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Tema Halaman</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'light', label: 'Clean Light' },
                    { id: 'dark', label: 'Dark Mode' },
                    { id: 'gradient', label: 'Soft Cyan' }
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setStoreTheme(t.id as 'light' | 'dark' | 'gradient')}
                      className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition-colors ${
                        storeTheme === t.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Tautan Sosial Media (Opsional)</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="WhatsApp (62812xxx)"
                    className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs text-slate-900"
                  />
                  <input
                    type="text"
                    value={tiktok}
                    onChange={(e) => setTiktok(e.target.value)}
                    placeholder="TikTok (@username atau URL)"
                    className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs text-slate-900"
                  />
                  <input
                    type="text"
                    value={instagram}
                    onChange={(e) => setInstagram(e.target.value)}
                    placeholder="Instagram (@username atau URL)"
                    className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs text-slate-900"
                  />
                  <input
                    type="text"
                    value={telegram}
                    onChange={(e) => setTelegram(e.target.value)}
                    placeholder="Telegram (@username atau URL)"
                    className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-slate-600">
                    Tautan Eksternal / Lainnya (Opsional)
                  </label>
                  {customLinks.length < 10 && (
                    <button
                      type="button"
                      onClick={() =>
                        setCustomLinks((prev) => [
                          ...prev,
                          { id: `cl-${Date.now()}`, title: '', url: '', icon: 'globe' }
                        ])
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold"
                    >
                      <Plus weight="bold" className="w-3 h-3" />
                      <span>Tambah Tautan</span>
                    </button>
                  )}
                </div>

                {customLinks.length === 0 ? (
                  <p className="text-[11px] text-slate-400">
                    Tambahkan link website, YouTube, grup komunitas, portofolio, atau toko lain (tampil sebagai pill chips di profil).
                  </p>
                ) : (
                  <div className="space-y-2">
                    {customLinks.map((cl, idx) => (
                      <div key={cl.id || idx} className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={cl.title}
                            maxLength={60}
                            onChange={(e) =>
                              setCustomLinks((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item))
                              )
                            }
                            placeholder="Judul tombol (misal: Website Resmi)"
                            className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                          />
                          <div className="flex items-center gap-1.5">
                            <input
                              type="url"
                              value={cl.url}
                              onChange={(e) =>
                                setCustomLinks((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, url: e.target.value } : item))
                                )
                              }
                              placeholder="https://..."
                              className="min-w-0 flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                            />
                            <button
                              type="button"
                              onClick={() => setCustomLinks((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-2 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 shrink-0"
                              title="Hapus Tautan"
                            >
                              <Trash className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-100">
                <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50/70">
                  <input
                    type="checkbox"
                    checked={showSocialProof}
                    onChange={(e) => setShowSocialProof(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#00DDFD] focus:ring-[#00DDFD]"
                  />
                  <div>
                    <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <BellRinging weight="duotone" className="w-4 h-4 text-[#00A8C6]" />
                      <span>Aktifkan Notifikasi Social Proof</span>
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Tampilkan popup pembelian terbaru secara berkala di halaman katalog toko untuk meningkatkan kepercayaan pembeli.
                    </p>
                  </div>
                </label>

                <label className={`flex items-start gap-3 p-3 rounded-xl border border-slate-200 ${isVerified ? 'cursor-pointer hover:bg-slate-50/70' : 'bg-slate-50/70 opacity-75 cursor-not-allowed'}`}>
                  <input
                    type="checkbox"
                    disabled={!isVerified}
                    checked={isVerified && hideWatermark}
                    onChange={(e) => setHideWatermark(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#00DDFD] focus:ring-[#00DDFD] disabled:opacity-50"
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <EyeSlash weight="duotone" className="w-4 h-4 text-slate-600" />
                        <span>Sembunyikan Watermark KitaLink</span>
                      </p>
                      {!isVerified && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                          Wajib Verifikasi KYC
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Menghilangkan teks &ldquo;Powered by KitaLink&rdquo; dan tagar di bagian bawah halaman katalog toko.
                    </p>
                    {!isVerified && (
                      <a href="/dashboard/kyc" className="inline-block text-[11px] font-bold text-[#00A8C6] hover:underline mt-1">
                        Verifikasi KYC sekarang →
                      </a>
                    )}
                  </div>
                </label>
              </div>

              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 text-xs font-bold disabled:opacity-50"
              >
                {savingProfile && <CircleNotch className="w-4 h-4 animate-spin" />}
                <span>Simpan Tampilan Toko</span>
              </button>
            </form>
          ) : showCreateForm ? (
            <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 space-y-4 shadow-2xs">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2 text-slate-800 font-bold text-base">
                  <Plus className="w-5 h-5 text-[#00DDFD]" />
                  <span>Tambah Produk / KitaLink</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                >
                  <ArrowLeft weight="bold" className="w-3.5 h-3.5" />
                  <span>Kembali</span>
                </button>
              </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="min-w-0">
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Nama Produk / Jasa</label>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Contoh: GEMINI PRO 3 BULAN"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                    />
                  </div>

                  <div className="min-w-0">
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Harga (Rp)</label>
                    <input
                      type="number"
                      required
                      min={1000}
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      placeholder="30000"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                    />
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold text-slate-600">Harga Coret / Asli (Opsional)</label>
                      {calcDiscountPercent(Number(price), Number(originalPrice)) > 0 && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-600">
                          Diskon {calcDiscountPercent(Number(price), Number(originalPrice))}%
                        </span>
                      )}
                    </div>
                    <input
                      type="number"
                      min={0}
                      value={originalPrice}
                      onChange={(e) => setOriginalPrice(e.target.value)}
                      placeholder="Contoh: 50000"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                    />
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold text-slate-600">Stok Produk</label>
                      {perUnitDelivery && (
                        <span className="text-[10px] font-bold text-[#00A8C6]">Auto dari daftar baris</span>
                      )}
                    </div>
                    <input
                      type="number"
                      min={0}
                      disabled={perUnitDelivery}
                      value={perUnitDelivery ? String(parseStockLines(digitalStockText).length) : stock}
                      onChange={(e) => setStock(e.target.value)}
                      placeholder="Kosongkan = Unlimited"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40 disabled:bg-slate-50 disabled:text-slate-500"
                    />
                  </div>

                  <div className="min-w-0">
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Thumbnail Produk (Opsional)</label>
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="text"
                        value={thumbnailUrl}
                        onChange={(e) => setThumbnailUrl(e.target.value)}
                        placeholder="https://... atau upload"
                        className="min-w-0 flex-1 px-3 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                      />
                      <label className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer shrink-0">
                        {uploadingField === 'thumbnail' ? <CircleNotch className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                        <span>Upload</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleImageUpload(f, 'thumbnail', setThumbnailUrl);
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  <div className="min-w-0">
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Custom Slug (Opsional)</label>
                    <input
                      type="text"
                      value={slug}
                      onChange={(e) => setSlug(e.target.value)}
                      placeholder="gemini-pro-3-bulan"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-semibold text-slate-600">Deskripsi Produk (Opsional)</label>
                      <button
                        type="button"
                        onClick={openDescModalForDraft}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#00A8C6] hover:underline"
                      >
                        <ArrowsOutSimple weight="bold" className="w-3.5 h-3.5" />
                        <span>Buka Editor Luas (Modal)</span>
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Tulis detail, keunggulan, atau klik 'Buka Editor Luas (Modal)' agar lebih leluasa..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                    />
                  </div>

                  <div className="md:col-span-2 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                        <Sparkle weight="fill" className="w-3.5 h-3.5 text-[#00DDFD]" />
                        <span>Auto-Delivery Produk Digital</span>
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={perUnitDelivery}
                          onChange={(e) => setPerUnitDelivery(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 text-[#00DDFD] focus:ring-[#00DDFD]"
                        />
                        <span>Kirim data berbeda tiap stok (1 baris = 1 stok)</span>
                      </label>
                    </div>

                    {perUnitDelivery ? (
                      <div className="space-y-1.5">
                        <textarea
                          rows={4}
                          value={digitalStockText}
                          onChange={(e) => setDigitalStockText(e.target.value)}
                          placeholder={"Masukkan 1 data/akun/voucher per baris:\nemail1@gmail.com | pass123\nemail2@gmail.com | pass456"}
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                        />
                        <p className="text-[11px] text-slate-500">
                          Terdeteksi <strong className="text-[#00A8C6]">{parseStockLines(digitalStockText).length} stok</strong> unik. Tiap unit terjual akan otomatis dikirim &amp; dihapus dari daftar.
                        </p>
                      </div>
                    ) : (
                      <textarea
                        rows={2}
                        value={digitalContent}
                        onChange={(e) => setDigitalContent(e.target.value)}
                        placeholder="Link download / voucher / instruksi klaim setelah bayar (sama untuk semua pembeli)"
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/40"
                      />
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={flashSaleEnabled}
                        onChange={(e) => setFlashSaleEnabled(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-amber-500 focus:ring-amber-400"
                      />
                      <Lightning weight="fill" className="w-4 h-4 text-amber-500" />
                      <span>Aktifkan Flash Sale (Harga Promo Berbatas Waktu)</span>
                    </label>
                  </div>

                  {flashSaleEnabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Harga Flash Sale (Rp)</label>
                        <input
                          type="number"
                          required
                          min={1000}
                          value={flashSalePrice}
                          onChange={(e) => setFlashSalePrice(e.target.value)}
                          placeholder="Contoh: 19000"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Maks. Qty / Checkout (Opsional)</label>
                        <input
                          type="number"
                          min={1}
                          value={maxQtyPerCheckout}
                          onChange={(e) => setMaxQtyPerCheckout(e.target.value)}
                          placeholder="Kosong = bebas"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Mulai (Opsional)</label>
                        <input
                          type="datetime-local"
                          value={flashSaleStart}
                          onChange={(e) => setFlashSaleStart(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Berakhir</label>
                        <input
                          type="datetime-local"
                          required
                          value={flashSaleEnd}
                          onChange={(e) => setFlashSaleEnd(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-slate-400">
                  Biaya layanan mengikuti pengaturan toggle umum di halaman Dashboard.
                </p>

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 text-xs font-bold disabled:opacity-50"
                  >
                    {submitting && <CircleNotch className="w-4 h-4 animate-spin" />}
                    <span>Tambah ke Toko</span>
                  </button>
                </div>
              </form>
          ) : (
            <>
              {/* Daftar Produk */}
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                <div className="px-4 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
                  <h2 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                    <LinkSimple className="w-4 h-4 text-[#00DDFD]" />
                    <span>Daftar Produk ({links.length})</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 text-xs font-bold transition-colors shrink-0"
                  >
                    <Plus weight="bold" className="w-3.5 h-3.5" />
                    <span>Tambah Produk</span>
                  </button>
                </div>

                {links.length === 0 ? (
                  <div className="p-8 text-center space-y-3">
                    <p className="text-sm text-slate-500">
                      Belum ada produk. Klik tombol di bawah untuk menambahkan produk pertama Anda.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowCreateForm(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 text-xs font-bold"
                    >
                      <Plus weight="bold" className="w-4 h-4" />
                      <span>Tambah Produk Pertama</span>
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {links.map((item) => (
                      <div key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {item.thumbnail_url ? (
                            <img src={item.thumbnail_url} alt={item.title} className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0" />
                          ) : (
                            <div className="w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                              <ImageIcon className="w-5 h-5" />
                            </div>
                          )}
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-sm text-slate-900 truncate">{item.title}</span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  item.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {item.is_active ? 'Aktif' : 'Nonaktif'}
                              </span>
                              {item.stock === 0 ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-600">
                                  Stok Habis
                                </span>
                              ) : item.stock !== null && item.stock !== undefined ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">
                                  Stok: {item.stock}
                                </span>
                              ) : (
                                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                                  Unlimited
                                </span>
                              )}
                              {item.per_unit_delivery && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-50 text-[#00A8C6]">
                                  Unik/Stok
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-xs font-bold text-slate-700">
                                Rp {Number(item.price).toLocaleString('id-ID')}
                              </p>
                              {calcDiscountPercent(Number(item.price), item.original_price) > 0 && (
                                <>
                                  <span className="text-[11px] text-slate-400 line-through">
                                    Rp {Number(item.original_price).toLocaleString('id-ID')}
                                  </span>
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-600">
                                    -{calcDiscountPercent(Number(item.price), item.original_price)}%
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            title="Edit Produk"
                          >
                            <PencilSimple className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopy(item.slug)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Salin</span>
                          </button>
                          <a
                            href={`/pay/${item.slug}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <ArrowSquareOut className="w-3.5 h-3.5" />
                          </a>
                          <button
                            type="button"
                            disabled={togglingId === item.id}
                            onClick={() => handleToggle(item)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                              item.is_active
                                ? 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                            title={item.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === item.id}
                            onClick={() => handleDelete(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-rose-50 hover:text-rose-600 text-xs font-semibold"
                            title="Hapus Produk"
                          >
                            <Trash className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Right Column: Clean Sticky Mobile Preview (Desktop Only) */}
        <div className="hidden lg:block lg:col-span-5 lg:sticky lg:top-6 space-y-2.5">
          <div className="flex items-center justify-between max-w-[360px] mx-auto px-1">
            <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">Live Preview</span>
            <span className="text-[11px] text-slate-400">Tampilan Pembeli</span>
          </div>

          <div className="max-w-[360px] mx-auto rounded-3xl border border-slate-200 shadow-lg overflow-hidden bg-white">
            <div className={`min-h-[540px] max-h-[660px] overflow-y-auto px-4 py-4 ${previewBg}`}>
              {storePreviewInner}
            </div>
          </div>
        </div>
      </div>

      {/* Minimalist Floating Preview Button (Mobile Only, hidden when creating product) */}
      {!showCreateForm && (
        <button
          type="button"
          onClick={() => setMobilePreviewOpen(true)}
          aria-label="Preview Toko"
          title="Preview Toko"
          className="lg:hidden fixed bottom-5 right-4 z-40 w-11 h-11 rounded-full bg-slate-900/90 backdrop-blur-xs text-white shadow-lg border border-slate-700/80 hover:bg-slate-800 active:scale-95 transition-all flex items-center justify-center"
        >
          <Eye weight="bold" className="w-5 h-5 text-[#00DDFD]" />
        </button>
      )}

      {/* Full-Screen Mobile Preview Modal */}
      {mobilePreviewOpen && typeof document !== 'undefined' && createPortal(
        <div
          data-lenis-prevent="true"
          className="lg:hidden fixed inset-0 z-[9999] bg-white flex flex-col overscroll-contain"
        >
          <div className="px-4 py-3 border-b border-slate-200 bg-white flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <Eye weight="duotone" className="w-5 h-5 text-[#00DDFD]" />
              <div>
                <p className="text-sm font-bold text-slate-900 leading-tight">Live Preview Toko</p>
                <p className="text-[11px] text-slate-400">Tampilan Pembeli (Full)</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobilePreviewOpen(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
            >
              <X weight="bold" className="w-4 h-4" />
              <span>Tutup</span>
            </button>
          </div>
          <div
            data-lenis-prevent="true"
            className={`flex-1 overflow-y-auto overscroll-contain px-4 py-5 ${previewBg}`}
          >
            <div className="max-w-md mx-auto">
              {storePreviewInner}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal Edit Produk Lengkap */}
      {editItem && typeof document !== 'undefined' && createPortal(
        <div
          data-lenis-prevent="true"
          className="fixed inset-0 z-[9999] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overscroll-contain"
          onClick={() => setEditItem(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            data-lenis-prevent="true"
            className="max-w-2xl w-full bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Edit Produk</h3>
                <p className="text-xs font-mono text-slate-400 mt-0.5">/{editItem.slug}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditItem(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div data-lenis-prevent="true" className="p-6 space-y-4 overflow-y-auto overscroll-contain flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Nama Produk / Jasa</label>
                  <input
                    type="text"
                    required
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Harga (Rp)</label>
                  <input
                    type="number"
                    required
                    min={1000}
                    value={editPrice}
                    onChange={(e) => setEditPrice(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-slate-600">Harga Coret / Asli (Opsional)</label>
                    {calcDiscountPercent(Number(editPrice), Number(editOriginalPrice)) > 0 && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-600">
                        Diskon {calcDiscountPercent(Number(editPrice), Number(editOriginalPrice))}%
                      </span>
                    )}
                  </div>
                  <input
                    type="number"
                    min={0}
                    value={editOriginalPrice}
                    onChange={(e) => setEditOriginalPrice(e.target.value)}
                    placeholder="Kosongkan jika tidak diskon"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-slate-600">Stok Produk</label>
                    {editPerUnitDelivery && (
                      <span className="text-[10px] font-bold text-[#00A8C6]">Auto dari baris</span>
                    )}
                  </div>
                  <input
                    type="number"
                    min={0}
                    disabled={editPerUnitDelivery}
                    value={editPerUnitDelivery ? String(parseStockLines(editDigitalStockText).length) : editStock}
                    onChange={(e) => setEditStock(e.target.value)}
                    placeholder="Kosongkan = Unlimited"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Thumbnail Produk</label>
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="text"
                    value={editThumbnail}
                    onChange={(e) => setEditThumbnail(e.target.value)}
                    placeholder="https://... atau upload"
                    className="min-w-0 flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-900"
                  />
                  <label className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer shrink-0">
                    {uploadingField === 'thumbnail' ? <CircleNotch className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                    <span>Upload</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleImageUpload(f, 'thumbnail', setEditThumbnail);
                      }}
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Deskripsi Produk</label>
                <textarea
                  rows={8}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 leading-relaxed resize-y"
                />
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <label className="block text-xs font-semibold text-slate-600">Auto-Delivery Produk Digital</label>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editPerUnitDelivery}
                      onChange={(e) => setEditPerUnitDelivery(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-[#00DDFD] focus:ring-[#00DDFD]"
                    />
                    <span>Kirim data berbeda tiap stok (1 baris = 1 stok)</span>
                  </label>
                </div>

                {editPerUnitDelivery ? (
                  <div className="space-y-1.5">
                    <textarea
                      rows={5}
                      value={editDigitalStockText}
                      onChange={(e) => setEditDigitalStockText(e.target.value)}
                      placeholder={"Masukkan 1 data/akun/voucher per baris:\nemail1@gmail.com | pass123\nemail2@gmail.com | pass456"}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono text-slate-900"
                    />
                    <p className="text-[11px] text-slate-500">
                      Sisa <strong className="text-[#00A8C6]">{parseStockLines(editDigitalStockText).length} stok</strong> unik.
                    </p>
                  </div>
                ) : (
                  <textarea
                    rows={3}
                    value={editDigitalContent}
                    onChange={(e) => setEditDigitalContent(e.target.value)}
                    placeholder="Link download / akun / voucher setelah bayar lunas"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs text-slate-900"
                  />
                )}
              </div>

              <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5 space-y-3">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={editFlashSaleEnabled}
                    onChange={(e) => setEditFlashSaleEnabled(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-amber-500 focus:ring-amber-400"
                  />
                  <Lightning weight="fill" className="w-4 h-4 text-amber-500" />
                  <span>Aktifkan Flash Sale</span>
                </label>
                {editFlashSaleEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Harga Flash Sale (Rp)</label>
                      <input
                        type="number"
                        required
                        min={1000}
                        value={editFlashSalePrice}
                        onChange={(e) => setEditFlashSalePrice(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Maks. Qty / Checkout</label>
                      <input
                        type="number"
                        min={1}
                        value={editMaxQtyPerCheckout}
                        onChange={(e) => setEditMaxQtyPerCheckout(e.target.value)}
                        placeholder="Kosong = bebas"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Mulai (Opsional)</label>
                      <input
                        type="datetime-local"
                        value={editFlashSaleStart}
                        onChange={(e) => setEditFlashSaleStart(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Berakhir</label>
                      <input
                        type="datetime-local"
                        required
                        value={editFlashSaleEnd}
                        onChange={(e) => setEditFlashSaleEnd(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900"
                      />
                    </div>
                  </div>
                )}
              </div>

              <p className="text-[11px] text-slate-400">
                Biaya layanan mengikuti pengaturan toggle umum di halaman Dashboard.
              </p>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditItem(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-5 py-2 rounded-xl bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {savingEdit && <CircleNotch className="w-3.5 h-3.5 animate-spin" />}
                <span>Simpan Perubahan</span>
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* Modal Khusus Editor Deskripsi Produk */}
      {descModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          data-lenis-prevent="true"
          className="fixed inset-0 z-[9999] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overscroll-contain"
          onClick={() => setDescModalOpen(false)}
        >
          <div
            className="max-w-2xl w-full bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Editor Deskripsi Produk</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tekan Enter untuk membuat baris baru agar tampilan deskripsi rapi ke bawah.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDescModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-3">
              <textarea
                rows={14}
                autoFocus
                value={descModalText}
                onChange={(e) => setDescModalText(e.target.value)}
                placeholder={"Contoh:\n✨ KEUNGGULAN\n- Akses penuh 3 bulan\n- Support all region\n\n📦 CARA PEMBELIAN\n1. Klik Buy Now\n2. Scan QRIS"}
                className="w-full px-4 py-3 rounded-2xl border border-slate-200 text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#00DDFD]/50 resize-y"
              />
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>{descModalText.length} / 5.000 karakter</span>
                <span>Mendukung enter / spasi ke bawah &amp; emoji</span>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDescModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingDescModal}
                onClick={handleSaveDescModal}
                className="px-5 py-2 rounded-xl bg-[#00DDFD] hover:bg-[#00c5e3] text-slate-900 text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {savingDescModal && <CircleNotch className="w-3.5 h-3.5 animate-spin" />}
                <span>{descModalTargetId ? 'Simpan Deskripsi' : 'Terapkan ke Form'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* > Modal Crop Gambar Banner (2:1) & Foto Profil (1:1) KitaLink */}
      <ImageCropModal
        file={cropTarget?.file || null}
        field={cropTarget?.field || 'avatar'}
        onCancel={() => setCropTarget(null)}
        onConfirm={(croppedFile) => {
          const targetField = cropTarget?.field || 'avatar';
          setCropTarget(null);
          handleImageUpload(
            croppedFile,
            targetField,
            targetField === 'banner' ? setStoreBannerUrl : setStoreAvatarUrl
          );
        }}
      />
    </div>
  );
}
