import { decryptAES256, encryptAES256, isAES256Encrypted } from './aes256';

// > Daftar Field Data Pribadi KYC yang Wajib Dienkripsi Sebelum Disimpan ke Database
const KYC_SENSITIVE_FIELDS = [
  'nik',
  'fullName',
  'address',
  'npwp',
  'directorName',
  'ownerName',
  'phone',
  'whatsapp',
] as const;

// > Enkripsi Field Pribadi pada Payload KYC Menggunakan AES-256-GCM
export function encryptKycPayload<T extends Record<string, any>>(payload: T): T {
  if (!payload || typeof payload !== 'object' || !payload.data || typeof payload.data !== 'object') {
    return payload;
  }

  const nextData: Record<string, any> = { ...payload.data };
  for (const field of KYC_SENSITIVE_FIELDS) {
    const val = nextData[field];
    if (typeof val === 'string' && val.trim().length > 0 && !isAES256Encrypted(val)) {
      nextData[field] = encryptAES256(val).combined;
    }
  }

  return { ...payload, data: nextData };
}

// > Dekripsi Field Pribadi pada Payload KYC (Kompatibel dengan Data Lama Plaintext)
export function decryptKycPayload<T extends Record<string, any>>(payload: T): T {
  if (!payload || typeof payload !== 'object' || !payload.data || typeof payload.data !== 'object') {
    return payload;
  }

  const nextData: Record<string, any> = { ...payload.data };
  for (const field of KYC_SENSITIVE_FIELDS) {
    const val = nextData[field];
    if (typeof val === 'string' && isAES256Encrypted(val)) {
      try {
        nextData[field] = decryptAES256(val);
      } catch {
        // shortcut: pertahankan nilai terenkripsi jika key env berbeda agar endpoint tetap tidak crash
      }
    }
  }

  return { ...payload, data: nextData };
}

// > Dekripsi Payload Request Khusus Tipe KYC Secara Aman
export function decryptRequestPayload<T extends { request_type?: string; payload?: any }>(request: T): T {
  if (!request || request.request_type !== 'KYC' || !request.payload) {
    return request;
  }
  return {
    ...request,
    payload: decryptKycPayload(request.payload),
  };
}

