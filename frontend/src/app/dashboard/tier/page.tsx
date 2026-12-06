'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// > Halaman Level Merchant Dinonaktifkan karena Penarikan Instan Sudah Gratis (Rp 0)
export default function TierPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/dashboard/withdraw');
  }, [router]);

  return null;
}
