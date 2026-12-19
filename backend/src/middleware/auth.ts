import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { supabaseAdmin } from '../supabase';
import { getClientIp, logSecurityEvent, trackSessionFingerprint } from '../utils/securityAudit';
import { evaluateDefenseSignal, markTrustedAdminIp } from '../utils/activeDefense';

export interface AuthenticatedRequest extends Request {
  authMerchantId?: string;
  authIsSandbox?: boolean;
  authAdmin?: { id: string; email: string; role: string };
}

// > Ambil Secret Signing Token Admin dari Environment (Wajib ADMIN_JWT_SECRET Terpisah)
function getAdminSigningSecret(): string {
  const secret = (process.env.ADMIN_JWT_SECRET || '').trim();
  if (!secret || secret.length < 32) {
    throw new Error('Missing or weak ADMIN_JWT_SECRET (minimum 32 characters required)');
  }
  return secret;
}

// > Hash Password Admin Menggunakan Scrypt + Salt Acak
export function hashAdminPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

// > Verifikasi Password Admin (Hanya Scrypt dengan Timing-Safe Comparison, Tanpa Fallback Plaintext)
export function verifyAdminPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const [, salt, expectedHex] = storedHash.split('$');
  if (!salt || !expectedHex) return false;
  const derivedHex = crypto.scryptSync(password, salt, 64).toString('hex');
  if (derivedHex.length !== expectedHex.length) return false;
  return crypto.timingSafeEqual(Buffer.from(derivedHex, 'hex'), Buffer.from(expectedHex, 'hex'));
}

// > Terbitkan Signed Token Sesi Admin (HMAC-SHA256, Berlaku 12 Jam)
export function signAdminToken(admin: { id: string; email: string; role: string }): string {
  const payload = {
    id: admin.id,
    email: admin.email,
    role: admin.role,
    exp: Date.now() + 12 * 60 * 60 * 1000
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getAdminSigningSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

// > Verifikasi Signed Token Sesi Admin
export function verifyAdminToken(token: string): { id: string; email: string; role: string } | null {
  try {
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', getAdminSigningSecret()).update(encoded).digest('base64url');
    if (sig.length !== expectedSig.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed?.id || !parsed?.email || !parsed?.exp || Date.now() > Number(parsed.exp)) {
      return null;
    }
    return { id: parsed.id, email: parsed.email, role: parsed.role || 'SUPER_ADMIN' };
  } catch {
    return null;
  }
}

// > Middleware Otorisasi Admin (Wajib Token Admin Valid atau Supabase JWT Terdaftar di admin_users)
export async function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<any> {
  try {
    const adminToken = String(req.headers['x-admin-token'] || '').trim();
    if (adminToken) {
      const verified = verifyAdminToken(adminToken);
      if (verified) {
        req.authAdmin = verified;
        markTrustedAdminIp(getClientIp(req));
        trackSessionFingerprint(req, 'ADMIN', verified.email);
        return next();
      }
    }

    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (bearer && !bearer.startsWith('sk_live_') && !bearer.startsWith('sk_test_')) {
      const { data: userData, error } = await supabaseAdmin.auth.getUser(bearer);
      const email = userData?.user?.email?.toLowerCase();
      if (!error && email) {
        const { data: adminRow } = await supabaseAdmin
          .from('admin_users')
          .select('id, email')
          .ilike('email', email)
          .maybeSingle();
        if (adminRow) {
          req.authAdmin = { id: adminRow.id, email: adminRow.email, role: 'SUPER_ADMIN' };
          markTrustedAdminIp(getClientIp(req));
          trackSessionFingerprint(req, 'ADMIN', adminRow.email);
          return next();
        }
      }
    }

    return res.status(401).json({ error: 'Unauthorized: Sesi Admin tidak valid atau kedaluwarsa.' });
  } catch {
    return res.status(401).json({ error: 'Unauthorized' });
  }
}

// > Middleware Autentikasi Merchant via Supabase JWT + Penegakan Scoping merchantId
export async function requireMerchantAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<any> {
  try {
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ error: 'Unauthorized: Token sesi merchant wajib disertakan.' });
    }

    const { data: userData, error } = await supabaseAdmin.auth.getUser(token);
    const userId = userData?.user?.id;
    if (error || !userId) {
      return res.status(401).json({ error: 'Unauthorized: Sesi tidak valid atau kedaluwarsa.' });
    }

    const requestedMerchantId = String(
      req.params?.merchantId || req.body?.merchantId || req.query?.merchantId || ''
    ).trim();

    if (requestedMerchantId && requestedMerchantId !== userId) {
      logSecurityEvent({
        req,
        severity: 'CRITICAL',
        category: 'AUTH_FAILURE',
        event: 'IDOR_ATTEMPT',
        actorType: 'MERCHANT',
        actorId: userId,
        statusCode: 403,
        details: { targetMerchantId: requestedMerchantId }
      });
      evaluateDefenseSignal({
        ip: getClientIp(req),
        path: req.originalUrl,
        statusCode: 403,
        event: 'IDOR_ATTEMPT',
        source: 'kitapay-core'
      });
      return res.status(403).json({ error: 'Forbidden: Akses ditolak untuk merchant lain.' });
    }

    req.authMerchantId = userId;
    trackSessionFingerprint(req, 'MERCHANT', userId);
    return next();
  } catch {
    return res.status(401).json({ error: 'Unauthorized' });
  }
}

// > Middleware Autentikasi API Key (SHA-256) atau Supabase JWT untuk Pembayaran & Penarikan
export async function requireMerchantOrApiKey(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<any> {
  try {
    const authHeader = String(req.headers.authorization || '');
    const apiKeyHeader = String(req.headers['x-api-key'] || '').trim();
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const providedKey = (bearer.startsWith('sk_live_') || bearer.startsWith('sk_test_')) ? bearer : apiKeyHeader;

    if (providedKey) {
      const isLiveKey = providedKey.startsWith('sk_live_');
      const isTestKey = providedKey.startsWith('sk_test_');
      if (!isLiveKey && !isTestKey) {
        return res.status(401).json({ error: 'Invalid API Key format' });
      }
      const searchColumn = isLiveKey ? 'live_secret_key' : 'sandbox_secret_key';
      const hashedKey = crypto.createHash('sha256').update(providedKey).digest('hex');
      const { data: authMerchant } = await supabaseAdmin
        .from('merchants')
        .select('id, verification_status')
        .eq(searchColumn, hashedKey)
        .maybeSingle();

      if (!authMerchant) {
        return res.status(401).json({ error: 'Invalid API Key' });
      }
      // > Wajib Terverifikasi KYC untuk Menggunakan API Key
      if (authMerchant.verification_status !== 'VERIFIED') {
        return res.status(403).json({
          error: 'API Key hanya dapat digunakan setelah akun Anda terverifikasi KYC.'
        });
      }
      req.authMerchantId = authMerchant.id;
      req.authIsSandbox = isTestKey;
      return next();
    }

    if (!bearer) {
      return res.status(401).json({ error: 'Unauthorized: Sertakan API Key atau Bearer token sesi.' });
    }

    const { data: userData, error } = await supabaseAdmin.auth.getUser(bearer);
    const userId = userData?.user?.id;
    if (error || !userId) {
      return res.status(401).json({ error: 'Unauthorized: Token tidak valid.' });
    }

    const bodyMerchantId = String(req.body?.merchantId || '').trim();
    if (bodyMerchantId && bodyMerchantId !== userId) {
      logSecurityEvent({
        req,
        severity: 'CRITICAL',
        category: 'AUTH_FAILURE',
        event: 'IDOR_ATTEMPT',
        actorType: 'MERCHANT',
        actorId: userId,
        statusCode: 403,
        details: { targetMerchantId: bodyMerchantId }
      });
      evaluateDefenseSignal({
        ip: getClientIp(req),
        path: req.originalUrl,
        statusCode: 403,
        event: 'IDOR_ATTEMPT',
        source: 'kitapay-core'
      });
      return res.status(403).json({ error: 'Forbidden: Tidak dapat bertindak atas nama merchant lain.' });
    }

    req.authMerchantId = userId;
    trackSessionFingerprint(req, 'MERCHANT', userId);
    return next();
  } catch {
    return res.status(401).json({ error: 'Unauthorized' });
  }
}

// > Middleware Autentikasi Gabungan (Merchant Supabase JWT atau Sesi Admin) untuk Upload File
export async function requireMerchantOrAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<any> {
  try {
    const adminToken = String(req.headers['x-admin-token'] || '').trim();
    if (adminToken) {
      const verified = verifyAdminToken(adminToken);
      if (verified) {
        req.authAdmin = verified;
        markTrustedAdminIp(getClientIp(req));
        trackSessionFingerprint(req, 'ADMIN', verified.email);
        return next();
      }
    }

    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (bearer && !bearer.startsWith('sk_live_') && !bearer.startsWith('sk_test_')) {
      const { data: userData, error } = await supabaseAdmin.auth.getUser(bearer);
      const userId = userData?.user?.id;
      if (!error && userId) {
        req.authMerchantId = userId;
        return next();
      }
    }

    return res.status(401).json({ error: 'Unauthorized: Wajib login merchant atau admin.' });
  } catch {
    return res.status(401).json({ error: 'Unauthorized' });
  }
}

// > Ambil Shared Secret Internal KitaPay <-> Bot (Wajib dari Env, Tanpa Fallback Hardcoded)
let warnedWeakInternalSecret = false;
export function getInternalSecret(): string {
  const secret = (process.env.KITAPAY_INTERNAL_SECRET || '').trim();
  if (!secret || secret.length < 16) return '';
  if (secret === 'kitapay-bot-internal-secret' && !warnedWeakInternalSecret) {
    warnedWeakInternalSecret = true;
    console.warn('[SECURITY] KITAPAY_INTERNAL_SECRET masih menggunakan nilai default. Segera rotasi dengan secret acak >= 32 karakter!');
  }
  return secret;
}

// > Verifikasi Timing-Safe Header x-internal-secret untuk Komunikasi Server-to-Server
export function isValidInternalSecret(provided: unknown): boolean {
  const expected = getInternalSecret();
  if (!expected || typeof provided !== 'string' || !provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// > Middleware Otorisasi Endpoint Internal Antar-Layanan KitaPay
export function requireInternalSecret(req: Request, res: Response, next: NextFunction): any {
  const expected = getInternalSecret();
  if (!expected) {
    return res.status(503).json({ error: 'Internal secret belum dikonfigurasi di server.' });
  }
  const provided = String(req.headers['x-internal-secret'] || '').trim();
  if (!isValidInternalSecret(provided)) {
    return res.status(401).json({ error: 'Unauthorized: Internal secret tidak valid.' });
  }
  return next();
}

