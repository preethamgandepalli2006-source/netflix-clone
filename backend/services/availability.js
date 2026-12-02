// Where-to-watch data for a title in the configured region (India by default).
// Sources: TMDB watch providers (JustWatch data) and Watchmode (optional), plus admin-managed manual offers/suppressions.
// Offers are cached in SQLite and refreshed when older than AVAILABILITY_TTL_HOURS. Nothing is assumed: a title only
// lists a provider when a source reported it (or an admin added it).
const config = require('../config/env');
const { db } = require('../config/db');
const { AppError } = require('../middleware/errors');
const content = require('../models/content');
const tmdb = require('./tmdb');
const watchmode = require('./watchmode');

const ORDER = { subscription: 0, free: 1, rent: 2, buy: 3 };
const SRC_RANK = { manual: 0, watchmode: 1, tmdb: 2 };
const TMDB_BUCKETS = { flatrate: 'subscription', free: 'free', ads: 'ads', rent: 'rent', buy: 'buy' };
const WM_TYPES = { sub: 'subscription', free: 'free', rent: 'rent', buy: 'buy' };

// ---------- provider identity ----------
const ALIASES = [
  [/^netflix/, 'netflix'],
  [/prime video|amazon prime|amazon video/, 'prime-video'],
  [/hotstar|jio ?cinema/, 'jiohotstar'],
  [/^zee ?5/, 'zee5'],
  [/^sony ?liv/, 'sonyliv'],
  [/^apple tv/, 'apple-tv'],
  [/^youtube( free)?$/, 'youtube'],
  [/^google play/, 'google-play'],
  [/^mx player/, 'mx-player'],
];
function canonKey(name) {
  const n = String(name || '').toLowerCase().replace(/\+/g, ' plus ').replace(/[^a-z0-9]+/g, ' ').trim();
  for (const [re, key] of ALIASES) if (re.test(n)) return key;
  return n.replace(/ /g, '-') || 'unknown';
}
const safeUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.toString() : null; } catch { return null; } };

function upsertProvider({ name, tmdbId, watchmodeId, logo }) {
  const key = canonKey(name);
  const find = (sql, v) => (v ? db.prepare(sql).get(v) : undefined);
  let p = find('SELECT * FROM streaming_providers WHERE tmdb_provider_id=?', tmdbId) || find('SELECT * FROM streaming_providers WHERE watchmode_source_id=?', watchmodeId) || db.prepare('SELECT * FROM streaming_providers WHERE key=?').get(key);
  if (p) {
    db.prepare('UPDATE streaming_providers SET tmdb_provider_id=COALESCE(tmdb_provider_id,?), watchmode_source_id=COALESCE(watchmode_source_id,?), logo_url=COALESCE(logo_url,?) WHERE id=?').run(tmdbId || null, watchmodeId || null, logo || null, p.id);
    return db.prepare('SELECT * FROM streaming_providers WHERE id=?').get(p.id);
  }
  const r = db.prepare('INSERT INTO streaming_providers (key,name,logo_url,tmdb_provider_id,watchmode_source_id) VALUES (?,?,?,?,?)').run(key, String(name).slice(0, 60), logo || null, tmdbId || null, watchmodeId || null);
  return db.prepare('SELECT * FROM streaming_providers WHERE id=?').get(r.lastInsertRowid);
}

// ---------- freshness ----------
const ttlMs = () => config.availabilityTtlHours * 3600e3;
const parseDb = (s) => new Date(String(s).replace(' ', 'T') + 'Z').getTime();
function check(type, id, source) { return db.prepare('SELECT * FROM availability_checks WHERE media_type=? AND media_id=? AND region=? AND source=?').get(type, id, config.region, source); }
function isFresh(type, id, source) {
  const c = check(type, id, source); if (!c) return false;
  const age = Date.now() - parseDb(c.checked_at);
  return c.status === 'error' ? age < 15 * 60e3 : age < ttlMs();
}
function recordCheck(type, id, source, status, error) {
  db.prepare(`INSERT INTO availability_checks (media_type,media_id,region,source,status,error,checked_at) VALUES (?,?,?,?,?,?,datetime('now'))
    ON CONFLICT(media_type,media_id,region,source) DO UPDATE SET status=excluded.status,error=excluded.error,checked_at=excluded.checked_at`).run(type, id, config.region, source, status, error ? String(error).slice(0, 300) : null);
}

// ---------- refreshing from the APIs ----------
function replaceOffers(type, id, source, offers) {
  db.transaction(() => {
    db.prepare('DELETE FROM streaming_availability WHERE media_type=? AND media_id=? AND region=? AND source=?').run(type, id, config.region, source);
    const ins = db.prepare('INSERT OR IGNORE INTO streaming_availability (media_type,media_id,region,provider_id,monetization,web_url,price,currency,quality,source) VALUES (?,?,?,?,?,?,?,?,?,?)');
    for (const o of offers) ins.run(type, id, config.region, o.providerId, o.monetization, o.url, o.price ?? null, o.currency ?? null, o.quality ?? null, source);
  })();
}

async function refreshTmdb(type, raw, force) {
  const d = await tmdb.watchProviders(type, raw.tmdb_id, { force });
  const offers = [];
  if (d) {
    for (const [bucket, monetization] of Object.entries(TMDB_BUCKETS)) {
      for (const p of d[bucket] || []) {
        const prov = upsertProvider({ name: p.provider_name, tmdbId: p.provider_id, logo: tmdb.imgUrl(p.logo_path, 'w92') });
        offers.push({ providerId: prov.id, monetization, url: safeUrl(d.link) });
      }
    }
  }
  replaceOffers(type, raw.id, 'tmdb', offers);
  recordCheck(type, raw.id, 'tmdb', offers.length ? 'ok' : 'empty');
  return offers.length;
}

async function fillWatchmodeLogos() {
  const missing = db.prepare('SELECT id, watchmode_source_id FROM streaming_providers WHERE logo_url IS NULL AND watchmode_source_id IS NOT NULL').all();
  if (!missing.length) return;
  const list = await watchmode.listSources(config.region).catch(() => []);
  for (const m of missing) { const s = list.find((x) => x.id === m.watchmode_source_id); if (s?.logo_100px) db.prepare('UPDATE streaming_providers SET logo_url=? WHERE id=?').run(safeUrl(s.logo_100px), m.id); }
}

async function refreshWatchmode(type, raw, force) {
  let ext = db.prepare('SELECT * FROM title_external_ids WHERE media_type=? AND media_id=?').get(type, raw.id);
  const staleExt = ext && ext.watchmode_id === null && Date.now() - parseDb(ext.checked_at) > 7 * 86400e3;
  if (!ext || staleExt) {
    const wmId = await watchmode.findTitleId(type, raw.tmdb_id, { force });
    db.prepare("INSERT INTO title_external_ids (media_type,media_id,watchmode_id,checked_at) VALUES (?,?,?,datetime('now')) ON CONFLICT(media_type,media_id) DO UPDATE SET watchmode_id=excluded.watchmode_id, checked_at=excluded.checked_at").run(type, raw.id, wmId);
    ext = { watchmode_id: wmId };
  }
  const offers = [];
  if (ext.watchmode_id) {
    const seen = new Set();
    for (const s of await watchmode.titleSources(ext.watchmode_id, config.region, { force })) {
      const monetization = WM_TYPES[s.type]; if (!monetization) continue;
      const prov = upsertProvider({ name: s.name, watchmodeId: s.source_id });
      const k = prov.id + ':' + monetization; if (seen.has(k)) continue; seen.add(k);
      offers.push({ providerId: prov.id, monetization, url: safeUrl(s.web_url), price: s.price ?? null, currency: s.price ? (config.region === 'IN' ? 'INR' : 'USD') : null, quality: s.format || null });
    }
    if (offers.length) await fillWatchmodeLogos();
  }
  replaceOffers(type, raw.id, 'watchmode', offers);
  recordCheck(type, raw.id, 'watchmode', offers.length ? 'ok' : 'empty');
  return offers.length;
}

// Refresh one title. A failing source never throws: the error is recorded and the previously cached offers stay in place.
async function refresh(type, id, { force = false, sources = ['tmdb', 'watchmode'] } = {}) {
  const raw = content.getRaw(type, id);
  if (!raw) throw new AppError(404, 'Title not found');
  const out = {};
  const run = async (name, enabled, fn) => {
    if (!sources.includes(name)) return;
    if (!enabled) { out[name] = { skipped: 'not configured' }; return; }
    if (!raw.tmdb_id) { out[name] = { skipped: 'title has no TMDB id' }; return; }
    if (!force && isFresh(type, id, name)) { out[name] = { skipped: 'fresh' }; return; }
    try { out[name] = { offers: await fn(type, raw, force) }; } catch (e) { recordCheck(type, id, name, 'error', e.message); out[name] = { error: e.message }; }
  };
  await run('tmdb', tmdb.enabled(), refreshTmdb);
  await run('watchmode', watchmode.enabled(), refreshWatchmode);
  return out;
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.max(1, n) }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); } }));
}
async function refreshMany(items, { concurrency = 4, sources = ['tmdb'], force = false, onProgress } = {}) {
  let done = 0; let errors = 0;
  await pool(items, concurrency, async (it) => {
    const r = await refresh(it.type, it.id, { force, sources }).catch((e) => ({ error: e.message }));
    if (Object.values(r).some((x) => x && x.error)) errors++;
    done++; onProgress?.(done, items.length);
  });
  return { checked: done, errors };
}

// Titles whose availability is missing or older than the TTL, most popular first.
function staleTitles(limit = 100, source = 'tmdb') {
  const cutoff = new Date(Date.now() - ttlMs()).toISOString().slice(0, 19).replace('T', ' ');
  return db.prepare(`SELECT media_type type, id FROM catalog_view v WHERE is_available=1 AND (
      (media_type='movie' AND EXISTS (SELECT 1 FROM movies m WHERE m.id=v.id AND m.tmdb_id IS NOT NULL)) OR (media_type='tv' AND EXISTS (SELECT 1 FROM tv_shows t WHERE t.id=v.id AND t.tmdb_id IS NOT NULL)))
    AND NOT EXISTS (SELECT 1 FROM availability_checks c WHERE c.media_type=v.media_type AND c.media_id=v.id AND c.region=? AND c.source=? AND c.checked_at>?)
    ORDER BY popularity DESC LIMIT ?`).all(config.region, source, cutoff, limit);
}
async function refreshStale({ limit = 100, sources = ['tmdb'], concurrency = 4 } = {}) {
  const items = [];
  for (const s of sources) for (const t of staleTitles(limit, s)) if (!items.some((i) => i.type === t.type && i.id === t.id)) items.push(t);
  const n = sources.includes('watchmode') ? Math.min(items.length, watchmode.remaining()) : items.length;
  return refreshMany(items.slice(0, Math.min(n, limit)), { sources, concurrency });
}

// Called when a details page is opened: refresh in the background when stale; wait briefly only if we have no data at all.
async function ensureFresh(type, id) {
  const sources = ['tmdb', 'watchmode'].filter((s) => (s === 'tmdb' ? tmdb.enabled() : watchmode.enabled()) && !isFresh(type, id, s));
  if (!sources.length) return;
  const never = !db.prepare('SELECT 1 FROM availability_checks WHERE media_type=? AND media_id=? AND region=? LIMIT 1').get(type, id, config.region);
  const p = refresh(type, id, { sources }).catch(() => {});
  if (never) await Promise.race([p, new Promise((r) => setTimeout(r, 4000).unref?.())]);
}

// ---------- reading ----------
function rowsFor(type, id) {
  return db.prepare(`SELECT a.*, p.key, p.name AS provider_name, p.logo_url, p.website_url, p.enabled, p.priority
    FROM streaming_availability a JOIN streaming_providers p ON p.id=a.provider_id
    WHERE a.media_type=? AND a.media_id=? AND a.region=?`).all(type, id, config.region);
}

function get(type, id) {
  const rows = rowsFor(type, id);
  const suppressed = rows.filter((r) => r.hidden);
  const isSuppressed = (r) => suppressed.some((s) => s.provider_id === r.provider_id && (s.monetization === '*' || s.monetization === r.monetization || (s.monetization === 'free' && r.monetization === 'ads')));
  const merged = new Map();
  for (const r of rows.filter((x) => !x.hidden && x.enabled && !isSuppressed(x))) {
    const withAds = r.monetization === 'ads';
    const type_ = withAds ? 'free' : r.monetization;
    const k = r.provider_id + ':' + type_;
    const cur = merged.get(k);
    const direct = r.source !== 'tmdb';
    const cand = { provider: { id: r.provider_id, key: r.key, name: r.provider_name, logo: r.logo_url, website: r.website_url }, type: type_, withAds, url: r.web_url || null, direct, price: r.price, currency: r.currency, quality: r.quality, source: r.source, priority: r.priority };
    if (!cur) { merged.set(k, cand); continue; }
    const better = SRC_RANK[cand.source] < SRC_RANK[cur.source];
    const out = better ? { ...cand } : cur;
    out.price = out.price ?? cand.price ?? cur.price; out.currency = out.currency ?? cand.currency ?? cur.currency; out.quality = out.quality ?? cand.quality ?? cur.quality;
    out.url = out.url || cand.url || cur.url;
    out.withAds = cur.withAds && cand.withAds;
    merged.set(k, out);
  }
  const offers = [...merged.values()].sort((a, b) => ORDER[a.type] - ORDER[b.type] || a.priority - b.priority || a.provider.name.localeCompare(b.provider.name))
    .map(({ priority, ...o }) => ({ ...o, url: o.url || o.provider.website || null }));
  const checks = db.prepare('SELECT source,status,checked_at,error FROM availability_checks WHERE media_type=? AND media_id=? AND region=?').all(type, id, config.region);
  const last = checks.map((c) => c.checked_at).sort().pop() || null;
  return { region: config.region, offers, lastChecked: last, sources: { tmdb: tmdb.enabled(), watchmode: watchmode.enabled() }, attribution: 'Streaming availability data provided by JustWatch (via TMDB)' + (watchmode.enabled() ? ' and Watchmode' : '') + '. Availability and prices can change.' };
}

// ---------- admin overrides ----------
function addManualOffer(type, id, { providerId, monetization, url, price, currency, quality, note }) {
  if (!content.getRaw(type, id)) throw new AppError(404, 'Title not found');
  if (!db.prepare('SELECT 1 FROM streaming_providers WHERE id=?').get(providerId)) throw new AppError(404, 'Provider not found');
  if (!['subscription', 'free', 'rent', 'buy'].includes(monetization)) throw new AppError(400, 'monetization must be subscription, free, rent or buy');
  const u = safeUrl(url); if (!u || !/^https:\/\//.test(u)) throw new AppError(400, 'The official watch link must be an https URL');
  db.prepare(`INSERT INTO streaming_availability (media_type,media_id,region,provider_id,monetization,web_url,price,currency,quality,source,hidden,note) VALUES (?,?,?,?,?,?,?,?,?,'manual',0,?)
    ON CONFLICT(media_type,media_id,region,provider_id,monetization,source) DO UPDATE SET web_url=excluded.web_url,price=excluded.price,currency=excluded.currency,quality=excluded.quality,note=excluded.note,hidden=0,fetched_at=datetime('now')`)
    .run(type, id, config.region, providerId, monetization, u, price ?? null, currency ?? null, quality ?? null, note ?? null);
}
function suppress(type, id, providerId, monetization = '*') {
  if (!db.prepare('SELECT 1 FROM streaming_providers WHERE id=?').get(providerId)) throw new AppError(404, 'Provider not found');
  db.prepare(`INSERT INTO streaming_availability (media_type,media_id,region,provider_id,monetization,source,hidden) VALUES (?,?,?,?,?,'manual',1)
    ON CONFLICT(media_type,media_id,region,provider_id,monetization,source) DO UPDATE SET hidden=1`).run(type, id, config.region, providerId, monetization);
}
function adminDetail(type, id) {
  return {
    rows: rowsFor(type, id).map((r) => ({ id: r.id, provider: r.provider_name, providerId: r.provider_id, monetization: r.monetization, url: r.web_url, price: r.price, source: r.source, hidden: !!r.hidden, fetchedAt: r.fetched_at, note: r.note })),
    checks: db.prepare('SELECT source,status,error,checked_at checkedAt FROM availability_checks WHERE media_type=? AND media_id=? AND region=?').all(type, id, config.region),
    effective: get(type, id),
  };
}

module.exports = { canonKey, upsertProvider, refresh, refreshMany, refreshStale, staleTitles, ensureFresh, get, addManualOffer, suppress, adminDetail, isFresh, safeUrl };
