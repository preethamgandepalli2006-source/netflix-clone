// Shared JSON-over-HTTP client for third-party APIs (TMDB, Watchmode, Internet Archive).
// - persistent SQLite response cache (survives restarts, saves API quota)
// - per-provider request spacing and Retry-After handling (rate limits)
// - retries with exponential backoff for network errors / 429 / 5xx
// - stale-if-error: when the API is down, a cached copy (even expired) is served instead of failing
const crypto = require('crypto');
const { db } = require('../config/db');
const { AppError } = require('../middleware/errors');

const hooks = {
  fetch: (...a) => fetch(...a),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => Date.now(),
};

class Gate {
  constructor(gapMs) { this.gap = gapMs; this.next = 0; this.pausedUntil = 0; }
  async wait() {
    const now = hooks.now();
    const at = Math.max(now, this.next, this.pausedUntil);
    this.next = at + this.gap;
    if (at > now) await hooks.sleep(at - now);
  }
  pause(ms) { this.pausedUntil = Math.max(this.pausedUntil, hooks.now() + ms); }
}
const gates = new Map();
const gateFor = (name, gap) => { if (!gates.has(name)) gates.set(name, new Gate(gap)); return gates.get(name); };

const period = () => new Date(hooks.now()).toISOString().slice(0, 7);
function countCall(provider) {
  db.prepare('INSERT INTO api_usage (provider,period,calls) VALUES (?,?,1) ON CONFLICT(provider,period) DO UPDATE SET calls=calls+1').run(provider, period());
}
const usage = (provider) => db.prepare('SELECT calls FROM api_usage WHERE provider=? AND period=?').get(provider, period())?.calls || 0;

// Never store secrets in cache keys.
function cacheKey(provider, url) {
  const u = new URL(url);
  for (const k of ['api_key', 'apiKey', 'apikey']) u.searchParams.delete(k);
  u.searchParams.sort();
  return provider + ':' + crypto.createHash('sha1').update(u.toString()).digest('hex');
}

async function requestJson({ provider, url, headers = {}, ttlMs = 6 * 3600e3, force = false, retries = 3, minGapMs = 30, timeoutMs = 15000 }) {
  const key = cacheKey(provider, url);
  const row = db.prepare('SELECT body, expires_at FROM api_cache WHERE key=?').get(key);
  if (row && !force && row.expires_at > hooks.now()) return { data: JSON.parse(row.body), cached: true };
  const gate = gateFor(provider, minGapMs);
  let last = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await gate.wait();
    let res;
    try {
      res = await hooks.fetch(url, { headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      last = new AppError(502, `${provider} is unreachable (${e.cause?.code || e.name || 'network error'})`);
      if (attempt < retries) await hooks.sleep(400 * 2 ** attempt);
      continue;
    }
    countCall(provider);
    if (res.status === 429) {
      const wait = Math.min((Number(res.headers.get('retry-after')) || 2 ** attempt) * 1000, 30000);
      gate.pause(wait);
      last = new AppError(429, `${provider} rate limit reached`); last.upstream = 429;
      continue;
    }
    if (res.status >= 500) {
      last = new AppError(502, `${provider} returned ${res.status}`); last.upstream = res.status;
      if (attempt < retries) await hooks.sleep(400 * 2 ** attempt);
      continue;
    }
    if (res.status === 404) { const e = new AppError(404, `${provider}: not found`); e.upstream = 404; throw e; }
    if (!res.ok) { const e = new AppError(502, `${provider} request failed (${res.status})`); e.upstream = res.status; throw e; }
    let data;
    try { data = await res.json(); } catch { last = new AppError(502, `${provider} returned invalid JSON`); continue; }
    const now = hooks.now();
    db.prepare('INSERT INTO api_cache (key,provider,body,fetched_at,expires_at) VALUES (?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET body=excluded.body, fetched_at=excluded.fetched_at, expires_at=excluded.expires_at')
      .run(key, provider, JSON.stringify(data), now, now + ttlMs);
    return { data, cached: false };
  }
  if (row) return { data: JSON.parse(row.body), cached: true, stale: true };
  throw last || new AppError(502, `${provider} request failed`);
}

function pruneCache() {
  return db.prepare('DELETE FROM api_cache WHERE expires_at < ?').run(hooks.now() - 7 * 86400e3).changes;
}

module.exports = { requestJson, usage, pruneCache, hooks, cacheKey };
