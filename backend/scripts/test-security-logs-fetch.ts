import assert from 'node:assert/strict';
import { fetchAllSecurityLogs } from '../src/routes/admin';

// > Uji Self-Check Pengambilan Seluruh Log Audit Keamanan Bertahap
async function run() {
  // 1. Dataset > 1000 baris dengan batas PostgREST server (misal 500/request)
  const rows = Array.from({ length: 2350 }, (_, i) => ({ id: `log-${i + 1}` }));
  let calls = 0;
  const full = await fetchAllSecurityLogs(async (from, to, includeCount) => {
    calls++;
    const end = Math.min(to + 1, from + 500);
    return {
      data: rows.slice(from, end),
      count: includeCount ? rows.length : null,
      error: null,
    };
  });
  assert.equal(full.tableMissing, false);
  assert.equal(full.logs.length, 2350);
  assert.equal(calls, 5);

  // 2. Deduplikasi jika terjadi pergeseran offset karena insert paralel
  let pageIdx = 0;
  const deduped = await fetchAllSecurityLogs(
    async (_from, _to, includeCount) => {
      pageIdx++;
      if (pageIdx === 1) {
        return { data: [{ id: 'a' }, { id: 'b' }], count: includeCount ? 3 : null, error: null };
      }
      if (pageIdx === 2) {
        return { data: [{ id: 'b' }, { id: 'c' }], count: null, error: null };
      }
      return { data: [], count: null, error: null };
    },
    undefined,
    2
  );
  assert.deepEqual(
    deduped.logs.map((r) => r.id),
    ['a', 'b', 'c']
  );

  // 3. Hormati query limit opsional jika dikirim eksplisit
  const limited = await fetchAllSecurityLogs(async (from, to, includeCount) => ({
    data: rows.slice(from, to + 1),
    count: includeCount ? rows.length : null,
    error: null,
  }), 150);
  assert.equal(limited.logs.length, 150);

  // 4. Tangani tabel belum tersedia (42P01)
  const missing = await fetchAllSecurityLogs(async () => ({
    data: null,
    error: { code: '42P01' },
  }));
  assert.deepEqual(missing, { logs: [], tableMissing: true });

  console.log('OK: fetchAllSecurityLogs passed all 4 assertions');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
