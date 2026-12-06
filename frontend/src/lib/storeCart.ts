export interface StoreCartItem {
  slug: string;
  title: string;
  price: number;
  chargeFeeToCustomer: boolean;
  thumbnailUrl?: string;
  stock?: number | null;
  maxQtyPerCheckout?: number | null;
  qty: number;
}

function cartKey(storeSlug: string): string {
  return `kitapay_cart_${storeSlug}`;
}

export function getStoreCart(storeSlug: string): StoreCartItem[] {
  if (typeof window === 'undefined' || !storeSlug) return [];
  try {
    const raw = localStorage.getItem(cartKey(storeSlug));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStoreCart(storeSlug: string, items: StoreCartItem[]): void {
  if (typeof window === 'undefined' || !storeSlug) return;
  localStorage.setItem(cartKey(storeSlug), JSON.stringify(items));
}

export function addToStoreCart(storeSlug: string, item: Omit<StoreCartItem, 'qty'>): StoreCartItem[] {
  const current = getStoreCart(storeSlug);
  const idx = current.findIndex((c) => c.slug === item.slug);
  const maxStock = item.stock !== null && item.stock !== undefined ? item.stock : Infinity;
  const maxPerCo = item.maxQtyPerCheckout !== null && item.maxQtyPerCheckout !== undefined ? item.maxQtyPerCheckout : Infinity;
  const maxAllowed = Math.min(maxStock, maxPerCo);
  if (maxAllowed <= 0) return current;
  if (idx >= 0) {
    current[idx].stock = item.stock;
    current[idx].maxQtyPerCheckout = item.maxQtyPerCheckout;
    current[idx].qty = Math.min(current[idx].qty + 1, maxAllowed);
  } else {
    current.push({ ...item, qty: 1 });
  }
  saveStoreCart(storeSlug, current);
  return current;
}

export function getStoreCartCount(storeSlug: string): number {
  return getStoreCart(storeSlug).reduce((sum, i) => sum + i.qty, 0);
}

