import assert from 'node:assert/strict';
import {
  evaluateDefenseSignal,
  getActiveBan,
  hasJwtStructure,
  isHoneypotPath,
  isPublicBuyerPath,
  markTrustedAdminIp,
  resetActiveDefenseState,
  unbanIp,
} from '../src/utils/activeDefense';

// > Uji Self-Check Active Defense: Pastikan Penyerang Kena Ban & User Real 0% False Positive
async function run() {
  resetActiveDefenseState();

  // 1. User real dengan JWT kedaluwarsa menembak 8 endpoint sekaligus -> TIDAK BOLEH kena auto-ban
  const expiredJwt = 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwMTIzNDU2In0.dummysignature123456';
  assert.equal(hasJwtStructure(expiredJwt), true);
  for (let i = 1; i <= 8; i++) {
    const res = evaluateDefenseSignal({
      ip: '203.0.113.10',
      path: `/api/merchant/endpoint-${i}`,
      statusCode: 401,
      authHeader: expiredJwt,
    });
    assert.equal(res, null, 'Real user with expired JWT must never be auto-banned');
  }
  assert.equal(getActiveBan('203.0.113.10'), null);

  // 2. IP Admin terverifikasi -> TIDAK BOLEH pernah terkunci sendiri
  markTrustedAdminIp('203.0.113.20');
  assert.equal(
    evaluateDefenseSignal({ ip: '203.0.113.20', path: '/.env', statusCode: 404, event: 'HONEYPOT_TRIGGERED' }),
    null
  );
  assert.equal(getActiveBan('203.0.113.20'), null);

  // 3. Jalur publik pembeli selalu dibebaskan meski IP CGNAT kena ban
  assert.equal(isPublicBuyerPath('/health', 'GET'), true);
  assert.equal(isPublicBuyerPath('/api/public/store/toko-abc', 'GET'), true);
  assert.equal(isPublicBuyerPath('/api/public/pay/produk-1/checkout', 'POST'), true);
  assert.equal(isPublicBuyerPath('/api/payments/1a191778-415b-41e8-a532-b71ba0ce909b', 'GET'), true);
  assert.equal(isPublicBuyerPath('/api/payments/create', 'POST'), false);
  assert.equal(isPublicBuyerPath('/api/admin/security-logs', 'GET'), false);

  // 4. Scanner tanpa JWT probing 4 endpoint berbeda -> AUTO-BAN 30 menit (Tier 1)
  const scannerIp = '198.51.100.77';
  const paths = ['/api/upload', '/api/requests/submit', '/api/payouts/request', '/api/payments/create'];
  let ban = null;
  for (const p of paths) {
    ban = evaluateDefenseSignal({ ip: scannerIp, path: p, statusCode: 401 });
  }
  assert.ok(ban, 'Scanner hitting 4 distinct endpoints without JWT must be auto-banned');
  assert.equal(ban.reason, 'SCANNER_MULTI_ENDPOINT_PROBE');
  assert.equal(ban.offenses, 1);
  assert.ok(getActiveBan(scannerIp), 'Scanner IP must be in active ban map');

  // 5. Pelanggaran berulang -> naik ke Tier 2 (6 jam)
  const ban2 = evaluateDefenseSignal({ ip: scannerIp, path: '/.env', statusCode: 404, event: 'HONEYPOT_TRIGGERED' });
  assert.ok(ban2 && ban2.offenses === 2);
  assert.ok(ban2.expiresAt - ban2.bannedAt >= 6 * 60 * 60 * 1000 - 1000);

  // 6. Unban manual oleh admin langsung membebaskan IP
  assert.equal(await unbanIp(scannerIp), true);
  assert.equal(getActiveBan(scannerIp), null);

  // 7. Pemalsuan webhook 3x -> AUTO-BAN
  const webhookIp = '198.51.100.88';
  assert.equal(evaluateDefenseSignal({ ip: webhookIp, path: '/api/webhooks/doku', statusCode: 401 }), null);
  assert.equal(evaluateDefenseSignal({ ip: webhookIp, path: '/api/webhooks/doku', statusCode: 401 }), null);
  const wfBan = evaluateDefenseSignal({ ip: webhookIp, path: '/api/webhooks/doku', statusCode: 401 });
  assert.ok(wfBan && wfBan.reason === 'WEBHOOK_FORGERY_FLOOD');

  // 8. Honeypot paths terdeteksi
  assert.equal(isHoneypotPath('/.env'), true);
  assert.equal(isHoneypotPath('/api/admin/dump'), true);
  assert.equal(isHoneypotPath('/wp-login.php'), true);
  assert.equal(isHoneypotPath('/api/admin/security-logs'), false);

  console.log('OK: activeDefense passed all 8 assertions (attackers banned, real users 0% affected)');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
