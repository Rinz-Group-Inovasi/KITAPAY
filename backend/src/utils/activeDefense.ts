import { Request, Response, NextFunction } from 'express';
import { getClientIp, logSecurityEvent, notifyCriticalAlert } from './securityAudit';

// > Daftar Jalur Honeypot (Tidak Pernah Dipanggil Frontend/Integrasi Resmi — 0% False Positive)
const HONEYPOT_PATHS = new Set([
  '/.env',
  '/.env.local',
  '/.env.production',
  '/.git/config',
  '/wp-login.php',
  '/wp-admin',
  '/xmlrpc.php',
  '/phpmyadmin',
  '/api/admin/dump',
  '/api/admin/export-db',
  '/api/internal/keys',
  '/api/debug/env',
  '/api/bot/debug',
  '/api/bot/dump',
]);

// > Jalur Publik Buyer yang Tidak Pernah Diblokir oleh Auto-Ban IP (Aman untuk CGNAT Indonesia)
const UUID_PAYMENT_PATH_RE = /^\/(?:api|v1)\/payments\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface BanRecord {
  ip: string;
  reason: string;
  offenses: number;
  bannedAt: number;
  expiresAt: number;
  source: string;
  cfRuleId?: string | null;
}

// > Durasi Blokir Berjenjang (Singkat di Pelanggaran Awal agar Aman untuk Shared IP / CGNAT)
const BAN_DURATIONS_MS = [
  30 * 60 * 1000,       // Pelanggaran ke-1: 30 menit
  6 * 60 * 60 * 1000,   // Pelanggaran ke-2 (dalam 24 jam): 6 jam
  24 * 60 * 60 * 1000,  // Pelanggaran ke-3+: 24 jam
];
const OFFENSE_MEMORY_MS = 24 * 60 * 60 * 1000;
const PROBE_WINDOW_MS = 5 * 60 * 1000;
const PROBE_DISTINCT_THRESHOLD = 4;
const WEBHOOK_FORGERY_WINDOW_MS = 10 * 60 * 1000;
const WEBHOOK_FORGERY_THRESHOLD = 3;
const TRUSTED_ADMIN_TTL_MS = 60 * 60 * 1000;

// > Batas Konkurensi Tarpit agar Tidak Dapat Dimanfaatkan untuk Slowloris / Exhaustion
const MAX_CONCURRENT_TARPITS = 20;
const TARPIT_DELAY_MS = 3000;

// shortcut: in-memory defense maps cukup untuk single-instance PM2 VPS; pindah ke Redis jika multi-node
const activeBans = new Map<string, BanRecord>();
const offenseHistory = new Map<string, { count: number; lastAt: number }>();
const probeTracker = new Map<string, { firstAt: number; paths: Set<string> }>();
const webhookFailTracker = new Map<string, { firstAt: number; count: number }>();
const trustedAdminIps = new Map<string, number>();
let activeTarpitSlots = 0;

// > Cek Apakah IP Termasuk Loopback / Whitelist / Admin Aktif (Tidak Boleh Pernah Dibanned)
export function isExemptIp(ip: string): boolean {
  const clean = String(ip || '').trim();
  if (!clean || clean === 'unknown') return true;
  if (clean === '127.0.0.1' || clean === '::1' || clean === '::ffff:127.0.0.1') return true;

  const envWhitelist = String(process.env.SECURITY_IP_WHITELIST || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (envWhitelist.includes(clean)) return true;

  const trustedUntil = trustedAdminIps.get(clean);
  if (trustedUntil && trustedUntil > Date.now()) return true;
  if (trustedUntil) trustedAdminIps.delete(clean);

  return false;
}

// > Tandai IP Admin Terverifikasi agar Admin Tidak Pernah Terkunci Sendiri
export function markTrustedAdminIp(ip: string): void {
  const clean = String(ip || '').trim();
  if (!clean || clean === 'unknown') return;
  if (trustedAdminIps.size > 200) trustedAdminIps.clear();
  trustedAdminIps.set(clean, Date.now() + TRUSTED_ADMIN_TTL_MS);
  activeBans.delete(clean);
}

// > Cek Apakah Path Termasuk Endpoint Publik Pembeli (Selalu Diizinkan Meski IP CGNAT Kena Ban)
export function isPublicBuyerPath(reqPath: string, method: string): boolean {
  const cleanPath = String(reqPath || '').split('?')[0];
  if (cleanPath === '/health' || cleanPath === '/api/security/aes-status') return true;
  if (cleanPath.startsWith('/api/public/')) return true;
  if (method.toUpperCase() === 'GET' && UUID_PAYMENT_PATH_RE.test(cleanPath)) return true;
  return false;
}

// > Cek Apakah Request Membawa Struktur JWT Bearer Valid (Indikasi Sesi User Real Kedaluwarsa, Bukan Scanner)
export function hasJwtStructure(authHeader?: string): boolean {
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  return parts.length === 3 && parts[0].startsWith('eyJ') && parts[1].length >= 16 && parts[2].length >= 16;
}

// > Cek Apakah Path Adalah Honeypot
export function isHoneypotPath(reqPath: string): boolean {
  const normalized = String(reqPath || '').split('?')[0].toLowerCase().replace(/\/+$/, '') || '/';
  return HONEYPOT_PATHS.has(normalized);
}

// > Sinkron Opsional ke Cloudflare Access Rules Mode managed_challenge (Blokir Bot, User Real Lolos)
async function syncCloudflareChallenge(ip: string, reason: string): Promise<string | null> {
  const token = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
  const zoneId = (process.env.CLOUDFLARE_ZONE_ID || '').trim();
  if (!token || !zoneId) return null;

  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${zoneId}/firewall/access_rules/rules`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        mode: 'managed_challenge',
        configuration: { target: 'ip', value: ip },
        notes: `KitaPay ActiveDefense (${reason})`,
      }),
      signal: AbortSignal.timeout(5000),
    });
    const json: any = await res.json().catch(() => null);
    return json?.result?.id ? String(json.result.id) : null;
  } catch {
    return null;
  }
}

// > Hapus Rule Cloudflare Jika Admin Melakukan Unban Manual
async function removeCloudflareRule(ruleId?: string | null): Promise<void> {
  const token = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
  const zoneId = (process.env.CLOUDFLARE_ZONE_ID || '').trim();
  if (!token || !zoneId || !ruleId) return;
  try {
    await fetch(`https://api.cloudflare.com/client/v4/zones/${zoneId}/firewall/access_rules/rules/${encodeURIComponent(ruleId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    });
  } catch {}
}

// > Ambil Status Ban Aktif untuk Sebuah IP
export function getActiveBan(ip: string): BanRecord | null {
  const clean = String(ip || '').trim();
  if (!clean || isExemptIp(clean)) return null;
  const record = activeBans.get(clean);
  if (!record) return null;
  if (Date.now() >= record.expiresAt) {
    activeBans.delete(clean);
    return null;
  }
  return record;
}

// > Daftarkan Auto-Ban Berjenjang untuk IP Penyerang
export function banAttackerIp(ip: string, reason: string, source = 'kitapay-core'): BanRecord | null {
  const clean = String(ip || '').trim();
  if (!clean || isExemptIp(clean)) return null;

  const now = Date.now();
  const prevOffense = offenseHistory.get(clean);
  const offenses = prevOffense && now - prevOffense.lastAt < OFFENSE_MEMORY_MS ? prevOffense.count + 1 : 1;
  if (offenseHistory.size > 3000) offenseHistory.clear();
  offenseHistory.set(clean, { count: offenses, lastAt: now });

  const duration = BAN_DURATIONS_MS[Math.min(offenses - 1, BAN_DURATIONS_MS.length - 1)];
  const existing = activeBans.get(clean);
  const record: BanRecord = {
    ip: clean,
    reason,
    offenses,
    bannedAt: now,
    expiresAt: now + duration,
    source,
    cfRuleId: existing?.cfRuleId || null,
  };

  if (activeBans.size > 3000) activeBans.clear();
  activeBans.set(clean, record);

  if (!record.cfRuleId) {
    void syncCloudflareChallenge(clean, reason).then((ruleId) => {
      if (ruleId) record.cfRuleId = ruleId;
    });
  }

  return record;
}

// > Daftar Semua IP yang Sedang Diblokir (Untuk Panel Admin)
export function listActiveBans(): BanRecord[] {
  const now = Date.now();
  const result: BanRecord[] = [];
  for (const [ip, rec] of activeBans.entries()) {
    if (now >= rec.expiresAt) {
      activeBans.delete(ip);
    } else {
      result.push(rec);
    }
  }
  return result.sort((a, b) => b.bannedAt - a.bannedAt);
}

// > Cabut Blokir IP Secara Manual oleh Admin
export async function unbanIp(ip: string): Promise<boolean> {
  const clean = String(ip || '').trim();
  const existing = activeBans.get(clean);
  activeBans.delete(clean);
  offenseHistory.delete(clean);
  probeTracker.delete(clean);
  webhookFailTracker.delete(clean);
  if (existing?.cfRuleId) {
    await removeCloudflareRule(existing.cfRuleId);
  }
  return Boolean(existing);
}

// > Reset State Uji (Khusus Script Self-Check)
export function resetActiveDefenseState(): void {
  activeBans.clear();
  offenseHistory.clear();
  probeTracker.clear();
  webhookFailTracker.clear();
  trustedAdminIps.clear();
  activeTarpitSlots = 0;
}

// > Rekam Kegagalan Auth / Webhook dan Picu Auto-Ban Hanya Jika Pola Serangan Valid
export function evaluateDefenseSignal(params: {
  ip: string;
  path: string;
  statusCode: number;
  authHeader?: string;
  event?: string;
  source?: string;
}): BanRecord | null {
  const { ip, path, statusCode, authHeader, event, source = 'kitapay-core' } = params;
  if (isExemptIp(ip)) return null;
  const cleanPath = String(path || '').split('?')[0].toLowerCase();
  const now = Date.now();

  // 1. Event Serangan Berkeyakinan Tinggi (0% False Positive) -> Ban Instan
  if (
    event === 'HONEYPOT_TRIGGERED' ||
    event === 'BOT_HONEYPOT_TRIGGERED' ||
    event === 'IDOR_ATTEMPT' ||
    event === 'BOT_IDOR_ATTEMPT' ||
    event === 'BOT_WEBHOOK_STATUS_MISMATCH'
  ) {
    return banAttackerIp(ip, event, source);
  }

  // 2. Pemalsuan Signature Webhook Berulang (>= 3x dalam 10 Menit) -> Ban
  const isWebhookPath =
    cleanPath === '/api/webhooks/doku' ||
    cleanPath === '/api/webhooks/kitapay' ||
    cleanPath === '/api/bot/webhook/kitapay';
  if (isWebhookPath && (statusCode === 401 || statusCode === 403)) {
    let wf = webhookFailTracker.get(ip);
    if (!wf || now - wf.firstAt >= WEBHOOK_FORGERY_WINDOW_MS) {
      if (webhookFailTracker.size > 2000) webhookFailTracker.clear();
      wf = { firstAt: now, count: 0 };
    }
    wf.count += 1;
    webhookFailTracker.set(ip, wf);
    if (wf.count >= WEBHOOK_FORGERY_THRESHOLD) {
      webhookFailTracker.delete(ip);
      return banAttackerIp(ip, 'WEBHOOK_FORGERY_FLOOD', source);
    }
    return null;
  }

  // 3. Probing Multi-Endpoint Tanpa JWT Valid (>= 4 Endpoint Berbeda dalam 5 Menit)
  // User real dengan token sesi kedaluwarsa tetap membawa struktur Bearer eyJ... sehingga TIDAK terkena auto-ban
  if ((statusCode === 401 || statusCode === 403) && !hasJwtStructure(authHeader)) {
    let pt = probeTracker.get(ip);
    if (!pt || now - pt.firstAt >= PROBE_WINDOW_MS) {
      if (probeTracker.size > 2000) probeTracker.clear();
      pt = { firstAt: now, paths: new Set<string>() };
    }
    pt.paths.add(cleanPath);
    probeTracker.set(ip, pt);
    if (pt.paths.size >= PROBE_DISTINCT_THRESHOLD) {
      probeTracker.delete(ip);
      return banAttackerIp(ip, 'SCANNER_MULTI_ENDPOINT_PROBE', source);
    }
  }

  return null;
}

// > Tahan Respon Secara Aman untuk IP Terblokir (Dibatasi MAX_CONCURRENT_TARPITS agar Anti-Slowloris)
function respondWithSafeTarpit(req: Request, res: Response, statusCode: number, body: Record<string, unknown>, delayMs = TARPIT_DELAY_MS): void {
  if (activeTarpitSlots >= MAX_CONCURRENT_TARPITS) {
    res.status(429).json({ error: 'Terlalu banyak permintaan tidak sah.' });
    return;
  }
  activeTarpitSlots += 1;
  let finished = false;
  const release = () => {
    if (finished) return;
    finished = true;
    activeTarpitSlots = Math.max(0, activeTarpitSlots - 1);
  };
  const timer = setTimeout(() => {
    release();
    if (!res.headersSent) {
      res.status(statusCode).json(body);
    }
  }, delayMs);

  req.on('close', () => {
    clearTimeout(timer);
    release();
  });
}

// > Middleware Global Active Defense: Honeypot + Auto-Ban + Safe Tarpit + Evaluasi Sinyal Serangan
export function activeDefenseMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'OPTIONS') return next();

  const ip = getClientIp(req);
  const reqPath = String(req.originalUrl || req.path || '').split('?')[0];

  // 1. Cek Jalur Honeypot (Langsung Ban + Alert CRITICAL + Tarpit)
  if (isHoneypotPath(reqPath)) {
    const ban = banAttackerIp(ip, 'HONEYPOT_TRIGGERED', 'kitapay-core');
    logSecurityEvent({
      req,
      severity: 'CRITICAL',
      category: 'SUSPICIOUS_REQUEST',
      event: 'HONEYPOT_TRIGGERED',
      statusCode: 404,
      details: { bannedUntil: ban ? new Date(ban.expiresAt).toISOString() : null, offenses: ban?.offenses || 0 },
    });
    respondWithSafeTarpit(req, res, 404, { error: 'Not Found' });
    return;
  }

  // 2. Cek Auto-Ban Aktif (Lewati Jalur Publik Pembeli agar CGNAT User Real Tetap Bisa Bayar)
  if (!isPublicBuyerPath(reqPath, req.method)) {
    const existingBan = getActiveBan(ip);
    if (existingBan) {
      const taggedReq = req as Request & { _securityLogged?: boolean };
      taggedReq._securityLogged = true;
      respondWithSafeTarpit(req, res, 403, {
        error: 'Akses diblokir sementara oleh sistem keamanan KitaPay.',
        retryAfterSeconds: Math.max(1, Math.ceil((existingBan.expiresAt - Date.now()) / 1000)),
      });
      return;
    }
  }

  // 3. Evaluasi Respon 401/403 Setelah Handler Selesai
  res.on('finish', () => {
    if (res.statusCode !== 401 && res.statusCode !== 403) return;
    const ban = evaluateDefenseSignal({
      ip,
      path: reqPath,
      statusCode: res.statusCode,
      authHeader: typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
      source: 'kitapay-core',
    });
    if (ban) {
      void notifyCriticalAlert({
        severity: 'CRITICAL',
        category: 'RATE_LIMIT',
        event: `AUTO_BAN_${ban.reason}`,
        actor_type: 'ANONYMOUS',
        actor_id: null,
        ip_address: ip,
        method: req.method,
        path: reqPath,
      });
    }
  });

  next();
}
