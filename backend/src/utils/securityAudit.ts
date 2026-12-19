import { Request, Response, NextFunction } from 'express';
import { supabaseAdmin } from '../supabase';
import { sendWhatsAppNotification } from '../services/whatsappNotifier';

export type SecuritySeverity = 'INFO' | 'WARN' | 'HIGH' | 'CRITICAL';
export type SecurityCategory =
  | 'AUTH_FAILURE'
  | 'SESSION_ANOMALY'
  | 'ADMIN_ACTION'
  | 'PAYOUT_EVENT'
  | 'API_KEY_EVENT'
  | 'WEBHOOK_CHANGE'
  | 'RATE_LIMIT'
  | 'SUSPICIOUS_REQUEST';

export interface SecurityEventInput {
  req?: Request;
  severity: SecuritySeverity;
  category: SecurityCategory;
  event: string;
  actorType?: 'ANONYMOUS' | 'MERCHANT' | 'ADMIN' | 'API_KEY' | 'WEBHOOK';
  actorId?: string | null;
  statusCode?: number;
  details?: Record<string, unknown>;
}

// > Ambil IP Asli Pengunjung (Mendukung Cloudflare & Reverse Proxy Nginx)
export function getClientIp(req?: Request): string {
  if (!req) return 'unknown';
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

// > Bersihkan Field Sensitif Agar Secret/Token/Password Tidak Pernah Masuk Log
const SENSITIVE_KEY_RE = /(password|token|secret|apikey|api_key|authorization|cookie|nik|ktp)/i;

function sanitizeDetails(details?: Record<string, unknown>): Record<string, unknown> {
  if (!details || typeof details !== 'object') return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(details)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      clean[k] = '[REDACTED]';
    } else if (typeof v === 'string' && v.length > 300) {
      clean[k] = v.slice(0, 300) + '...';
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

// > Cooldown Notifikasi WhatsApp untuk Event CRITICAL (5 Menit per Event + IP)
const waAlertCooldown = new Map<string, number>();
const WA_COOLDOWN_MS = 5 * 60 * 1000;

export async function notifyCriticalAlert(row: {
  severity: SecuritySeverity;
  category: string;
  event: string;
  actor_type: string;
  actor_id: string | null;
  ip_address: string;
  method: string | null;
  path: string | null;
}) {
  if (row.severity !== 'CRITICAL') return;
  const adminWa = process.env.ADMIN_WA_NUMBER;
  if (!adminWa) return;

  const key = `${row.event}:${row.ip_address}`;
  const now = Date.now();
  const lastSent = waAlertCooldown.get(key) || 0;
  if (now - lastSent < WA_COOLDOWN_MS) return;
  waAlertCooldown.set(key, now);
  if (waAlertCooldown.size > 500) waAlertCooldown.clear();

  const text =
    `🛡️ *SECURITY ALERT [CRITICAL] — KITAPAY*\n\n` +
    `• *Event:* ${row.event} (${row.category})\n` +
    `• *Actor:* ${row.actor_type} ${row.actor_id || '-'}\n` +
    `• *IP:* ${row.ip_address}\n` +
    `• *Endpoint:* ${row.method || '-'} ${row.path || '-'}\n\n` +
    `Segera cek Log Keamanan di Panel Admin:\nhttps://kitapay.rinzgroup.web.id/admin/security-logs`;

  await sendWhatsAppNotification(adminWa, text).catch(() => {});
}

// > Catat Event Keamanan ke Console/Winston dan Tabel Supabase security_audit_logs
export function logSecurityEvent(input: SecurityEventInput): void {
  const req = input.req as (Request & { _securityLogged?: boolean; authAdmin?: { id: string; email: string }; authMerchantId?: string }) | undefined;
  if (req) req._securityLogged = true;

  const ip = getClientIp(req);
  const ua = typeof req?.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 250) : null;
  const actorType = input.actorType || (req?.authAdmin ? 'ADMIN' : req?.authMerchantId ? 'MERCHANT' : 'ANONYMOUS');
  const actorId = input.actorId ?? req?.authAdmin?.email ?? req?.authMerchantId ?? null;

  const row = {
    severity: input.severity,
    category: input.category,
    event: input.event,
    actor_type: actorType,
    actor_id: actorId,
    ip_address: ip,
    user_agent: ua,
    method: req?.method || null,
    path: req?.originalUrl?.split('?')[0] || req?.path || null,
    status_code: input.statusCode ?? null,
    details: sanitizeDetails(input.details),
  };

  console.warn(`[SECURITY_AUDIT] ${row.severity} ${row.category}/${row.event}`, JSON.stringify(row));

  void (async () => {
    try {
      const { error } = await supabaseAdmin.from('security_audit_logs').insert(row);
      if (error && error.code !== '42P01') {
        console.error('[SECURITY_AUDIT] Insert failed:', error.message);
      }
      await notifyCriticalAlert(row);
    } catch {
      // Jangan pernah memutus alur request utama jika logging gagal
    }
  })();
}

// > Deteksi Anomali Sesi (Perubahan IP atau User-Agent Mendadak dalam 30 Menit)
const sessionFingerprints = new Map<string, { ip: string; ua: string; seenAt: number }>();
const SESSION_WINDOW_MS = 30 * 60 * 1000;

export function trackSessionFingerprint(req: Request, actorType: 'ADMIN' | 'MERCHANT', actorId: string): void {
  if (!actorId) return;
  const ip = getClientIp(req);
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 180) : '';
  const now = Date.now();
  const key = `${actorType}:${actorId}`;
  const prev = sessionFingerprints.get(key);

  if (prev && now - prev.seenAt < SESSION_WINDOW_MS) {
    const ipChanged = prev.ip !== ip && prev.ip !== 'unknown' && ip !== 'unknown';
    const uaChanged = prev.ua !== ua && prev.ua !== '' && ua !== '';
    if (ipChanged || uaChanged) {
      logSecurityEvent({
        req,
        severity: actorType === 'ADMIN' ? 'CRITICAL' : 'HIGH',
        category: 'SESSION_ANOMALY',
        event: ipChanged && uaChanged ? 'SESSION_HIJACK_SUSPECTED' : ipChanged ? 'SESSION_IP_DRIFT' : 'SESSION_UA_DRIFT',
        actorType,
        actorId,
        details: { prevIp: prev.ip, newIp: ip, prevUa: prev.ua, newUa: ua },
      });
    }
  }

  // shortcut: in-memory fingerprint map cukup untuk single-instance PM2; pindah ke Redis jika scale multi-node
  if (sessionFingerprints.size > 2000) sessionFingerprints.clear();
  sessionFingerprints.set(key, { ip, ua, seenAt: now });
}

// > Middleware Global: Otomatis Rekam Semua Respon 401, 403, dan 429 pada Endpoint /api/*
export function securityRequestMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.on('finish', () => {
    const taggedReq = req as Request & { _securityLogged?: boolean };
    if (taggedReq._securityLogged) return;
    if (!req.originalUrl.startsWith('/api/') && !req.originalUrl.startsWith('/v1/')) return;

    const status = res.statusCode;
    if (status === 429) {
      logSecurityEvent({
        req,
        severity: 'HIGH',
        category: 'RATE_LIMIT',
        event: 'RATE_LIMIT_EXCEEDED',
        statusCode: status,
      });
    } else if (status === 401 || status === 403) {
      const isAdminPath = req.originalUrl.startsWith('/api/admin');
      logSecurityEvent({
        req,
        severity: isAdminPath ? 'HIGH' : 'WARN',
        category: 'AUTH_FAILURE',
        event: status === 401 ? 'UNAUTHORIZED_REQUEST' : 'FORBIDDEN_REQUEST',
        statusCode: status,
      });
    }
  });
  next();
}

