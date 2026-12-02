// Catalogue, availability, licensed-source and Watch Now tests.
// These run against a real SQLite database and the real services, with the network replaced by an in-process fake of
// TMDB, Watchmode and the Internet Archive (so they are deterministic and use no API quota).
// They do not need Express. Run: node --test tests/catalogue.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'streamora-cat-'));
Object.assign(process.env, {
  DB_PATH: path.join(tmp, 'cat.db'), NODE_ENV: 'development', JWT_SECRET: 'test-secret-test-secret-test-secret', ADMIN_EMAIL: 'admin@test.local', ADMIN_PASSWORD: 'AdminPass123',
  TMDB_READ_TOKEN: 'fake-token', TMDB_BASE_URL: 'https://tmdb.test/3', TMDB_IMAGE_BASE: 'https://img.test/t/p', WATCHMODE_API_KEY: 'wm-key', WATCHMODE_BASE_URL: 'https://wm.test/v1',
  WATCHMODE_MONTHLY_LIMIT: '50', REGION: 'IN',
});

const config = require('../backend/config/env');
const { db, migrate } = require('../backend/config/db');
const http = require('../backend/services/http');

// ---------- fake network ----------
const calls = []; let failNext = []; // failNext: [{match, status, headers}] consumed in order
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const page = (results) => ({ page: 1, total_pages: 1, results });
const movieD = (id, o = {}) => ({ id, title: o.title || `Movie ${id}`, overview: `About ${id}`, release_date: o.date || '2025-05-01', runtime: 120, vote_average: 7.46, vote_count: 100, original_language: o.lang || 'hi', poster_path: `/p${id}.jpg`, backdrop_path: `/b${id}.jpg`, popularity: 50 + id, genres: [{ id: 28, name: 'Action' }], release_dates: { results: [{ iso_3166_1: 'IN', release_dates: [{ certification: 'UA' }] }] }, credits: { cast: [{ name: 'Actor A', character: 'Hero', profile_path: '/a.jpg' }] }, videos: { results: [{ site: 'YouTube', type: 'Trailer', official: true, key: `trailer${id}xx` }] }, recommendations: { results: o.recs || [] } });
const tvD = (id) => ({ id, name: `Show ${id}`, overview: 'A show', first_air_date: '2024-02-01', number_of_seasons: 1, status: 'Returning Series', vote_average: 8, vote_count: 10, original_language: 'ko', poster_path: '/s.jpg', backdrop_path: '/sb.jpg', popularity: 30, genres: [{ id: 18, name: 'Drama' }], content_ratings: { results: [{ iso_3166_1: 'IN', rating: 'A' }] }, credits: { cast: [] }, videos: { results: [] }, recommendations: { results: [] }, seasons: [{ season_number: 1 }] });
const FILMS = { 'Big Buck Bunny': { id: 5001, date: '2008-04-10' }, 'Elephants Dream': { id: 5002, date: '2006-03-24' }, Sintel: { id: 5003, date: '2010-09-30' }, 'Tears of Steel': { id: 5004, date: '2012-09-26' } };
const FILM_BY_ID = Object.fromEntries(Object.entries(FILMS).map(([t, f]) => [f.id, { title: t, date: f.date }]));
const PROVIDERS = {
  'movie/101': { US: { flatrate: [{ provider_id: 1, provider_name: 'Hulu' }] }, IN: { link: 'https://www.themoviedb.org/movie/101/watch?locale=IN', flatrate: [{ provider_id: 8, provider_name: 'Netflix', logo_path: '/nf.jpg' }], rent: [{ provider_id: 2, provider_name: 'Apple TV Store', logo_path: '/ap.jpg' }], ads: [{ provider_id: 515, provider_name: 'MX Player', logo_path: '/mx.jpg' }] } },
  'movie/102': { US: { flatrate: [{ provider_id: 1, provider_name: 'Hulu' }] } }, // nothing in India
  'movie/103': { IN: { link: 'https://www.themoviedb.org/movie/103/watch?locale=IN', buy: [{ provider_id: 3, provider_name: 'Google Play Movies', logo_path: '/gp.jpg' }] } },
  'tv/201': { IN: { link: 'https://www.themoviedb.org/tv/201/watch?locale=IN', flatrate: [{ provider_id: 122, provider_name: 'Disney+ Hotstar', logo_path: '/hs.jpg' }] } },
};
const WM_SOURCES = [
  { source_id: 203, name: 'Netflix', type: 'sub', region: 'IN', web_url: 'https://www.netflix.com/title/80000001', format: 'HD', price: null },
  { source_id: 24, name: 'Prime Video', type: 'rent', region: 'IN', web_url: 'https://www.primevideo.com/detail/X', format: '4K', price: 149 },
  { source_id: 24, name: 'Prime Video', type: 'rent', region: 'IN', web_url: 'https://www.primevideo.com/detail/X', format: 'HD', price: 99 }, // duplicate offer
  { source_id: 77, name: 'Shady', type: 'free', region: 'IN', web_url: 'javascript:alert(1)', format: 'HD' },
  { source_id: 203, name: 'Netflix', type: 'sub', region: 'US', web_url: 'https://www.netflix.com/us', format: 'HD' },
];
function route(url) {
  const u = new URL(url); const p = u.pathname.replace('/3', '');
  if (u.host === 'tmdb.test') {
    if (/^\/genre\/(movie|tv)\/list$/.test(p)) return json({ genres: [{ id: 28, name: 'Action' }, { id: 18, name: 'Drama' }] });
    if (p === '/movie/popular' || p === '/discover/movie') return json(page([{ id: 101 }, { id: 102 }]));
    if (p === '/trending/movie/week') return json(page([{ id: 102 }, { id: 103 }]));
    if (p === '/tv/popular') return json(page([{ id: 201 }]));
    if (/^\/(movie|tv)\/(top_rated|upcoming|now_playing|on_the_air)$|^\/trending\/tv|^\/discover\/tv/.test(p)) return json(page([]));
    let m = p.match(/^\/(movie|tv)\/(\d+)\/watch\/providers$/);
    if (m) return json({ id: Number(m[2]), results: PROVIDERS[`${m[1]}/${m[2]}`] || {} });
    if ((m = p.match(/^\/movie\/(\d+)$/))) { const id = Number(m[1]); if (id === 999) return json({}, 404); return json(movieD(id, FILM_BY_ID[id] ? FILM_BY_ID[id] : id === 102 ? { lang: 'te', recs: [{ id: 101 }, { id: 999 }] } : id === 101 ? { recs: [{ id: 102 }, { id: 103 }] } : {})); }
    if ((m = p.match(/^\/tv\/(\d+)$/))) return json(tvD(Number(m[1])));
    if (/^\/tv\/\d+\/season\/\d+$/.test(p)) return json({ episodes: [{ episode_number: 1, name: 'Pilot', runtime: 50 }] });
    if (p === '/search/movie') { const q = u.searchParams.get('query'); const f = FILMS[q]; return json({ results: f ? [{ id: f.id, title: q, release_date: f.date }] : [] }); }
  }
  if (u.host === 'wm.test') {
    if (u.pathname.endsWith('/search/')) return json({ title_results: u.searchParams.get('search_value') === '101' ? [{ id: 555 }] : [] });
    if (u.pathname === '/v1/title/555/sources/') return json(WM_SOURCES);
    if (u.pathname === '/v1/sources/') return json([{ id: 24, name: 'Prime Video', logo_100px: 'https://cdn.watchmode.com/provider_logos/prime_100px.png' }]);
  }
  if (u.host === 'archive.org' && u.pathname === '/metadata/bigfilm') return json({ metadata: { title: 'Big Film', year: '1931', licenseurl: 'https://creativecommons.org/publicdomain/mark/1.0/', mediatype: 'movies', description: '<p>Old</p>' }, files: [{ name: 'bigfilm.mp4', size: '1000' }, { name: 'bigfilm_thumb.mp4' }, { name: 'bigfilm.ogv' }] });
  if (u.host === 'archive.org' && u.pathname === '/metadata/unlicensed') return json({ metadata: { title: 'Mystery', mediatype: 'movies' }, files: [{ name: 'm.mp4' }] });
  if (u.host === 'video.test') return null; // handled by probe fake
  return json({ error: 'unrouted ' + url }, 500);
}
http.hooks.sleep = async () => {};
http.hooks.fetch = async (url, opts = {}) => {
  url = String(url); calls.push(url);
  const f = failNext.findIndex((x) => url.includes(x.match));
  if (f >= 0) { const x = failNext.splice(f, 1)[0]; if (x.throw) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }); return json({ err: 1 }, x.status, x.headers); }
  const u = new URL(url);
  if (u.host === 'video.test') {
    if (u.pathname.endsWith('/gone.mp4')) return new Response('', { status: 404 }); // a file that has been removed from the host
    if (u.pathname.endsWith('.mp4')) return new Response('x'.repeat(10), { status: 206, headers: { 'content-type': 'video/mp4' } });
    if (u.pathname.endsWith('.m3u8')) return new Response('#EXTM3U\n#EXT-X-VERSION:3\n', { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' } });
    if (u.pathname.endsWith('.html')) return new Response('<html>trailer page</html>', { status: 200, headers: { 'content-type': 'text/html' } });
    return new Response('', { status: 404 });
  }
  return route(url);
};
const callsTo = (s) => calls.filter((c) => c.includes(s)).length;

const seed = require('../backend/services/seed');
const tmdb = require('../backend/services/tmdb');
const availability = require('../backend/services/availability');
const watchmode = require('../backend/services/watchmode');
const sources = require('../backend/services/sources');
const watch = require('../backend/services/watch');
const content = require('../backend/models/content');
const catalog = require('../backend/controllers/catalog');
const adminCat = require('../backend/controllers/adminCatalogue');
const admin = require('../backend/controllers/admin');

const res = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
const call = async (fn, req) => { const r = res(); await fn({ params: {}, query: {}, body: {}, q: {}, ...req }, r); return r; };
const waitSync = async () => { while (tmdb.status.running) await new Promise((r) => setTimeout(r, 20)); };
let adminUser; let profile;

test('migration upgrades a legacy database: carries sources over, only marks bundled CC films verified, deletes fictional titles', () => {
  db.exec(fs.readFileSync(path.join(config.root, 'database', 'migrations', '001_init.sql'), 'utf8'));
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now'))); INSERT INTO schema_migrations (name) VALUES ('001_init.sql')");
  const BBB = 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';
  const ins = db.prepare("INSERT INTO movies (title,release_year,sources_json,is_demo) VALUES (?,?,?,?)");
  ins.run('Legacy Open', 2008, JSON.stringify([{ url: BBB, type: 'mp4' }]), 0);
  ins.run('Legacy Private', 2020, JSON.stringify([{ url: 'https://cdn.example.com/private.m3u8', type: 'hls', quality: '1080p' }]), 0);
  const demoId = Number(ins.run('Fake Demo Movie', 2019, '[]', 1).lastInsertRowid);
  db.prepare("INSERT INTO users (email,password_hash,name) VALUES ('u@x.com','h','U')").run();
  db.prepare("INSERT INTO profiles (user_id,name) VALUES (1,'P')").run();
  db.prepare("INSERT INTO watchlists (profile_id,media_type,media_id) VALUES (1,'movie',?)").run(demoId);
  const show = Number(db.prepare("INSERT INTO tv_shows (title) VALUES ('Legacy Show')").run().lastInsertRowid);
  db.prepare("INSERT INTO episodes (show_id,episode_no,title,sources_json) VALUES (?,1,'E1',?)").run(show, JSON.stringify([{ url: 'https://test-streams.mux.dev/x36xhztz/x36xhztz.m3u8', type: 'hls' }]));

  assert.deepEqual(migrate(), ['002_catalogue_availability.sql', '003_catalogue_flags.sql']);
  assert.deepEqual(migrate(), [], 'migrations are idempotent');
  const rows = db.prepare('SELECT * FROM licensed_sources ORDER BY id').all();
  assert.equal(rows.length, 3);
  const open = rows.find((r) => r.url === BBB); const priv = rows.find((r) => r.url.includes('cdn.example.com')); const ep = rows.find((r) => r.episode_id);
  assert.equal(open.verified, 1); assert.equal(open.license_type, 'open_license'); assert.match(open.license_url, /creativecommons/);
  assert.equal(priv.verified, 0, 'unknown legacy sources must be re-verified by an admin'); assert.equal(priv.format, 'hls'); assert.equal(priv.quality, '1080p');
  assert.equal(ep.media_type, 'tv'); assert.equal(ep.verified, 1);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM movies WHERE is_demo=1').get().c, 0);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM watchlists').get().c, 0, 'orphaned watchlist rows are removed');
  db.exec('DELETE FROM licensed_sources; DELETE FROM movies; DELETE FROM tv_shows; DELETE FROM profiles; DELETE FROM users');
  const s = seed.bootstrap();
  assert.equal(s.adminCreated, true);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM movies WHERE is_demo=1').get().c, 0, 'no fictional titles are seeded any more');
  adminUser = db.prepare("SELECT * FROM users WHERE role='admin'").get(); profile = db.prepare('SELECT * FROM profiles WHERE user_id=?').get(adminUser.id);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM streaming_providers WHERE key IN ('netflix','prime-video','jiohotstar','zee5','sonyliv')").get().c, 5);
});

test('API client: caching, retry with backoff, Retry-After, stale-if-error, no secrets in cache keys', async () => {
  const url = 'https://tmdb.test/3/genre/movie/list?language=en-US&api_key=SECRET';
  const a = await http.requestJson({ provider: 'tmdb', url }); assert.equal(a.cached, false);
  const n = calls.length; const b = await http.requestJson({ provider: 'tmdb', url }); assert.equal(b.cached, true); assert.equal(calls.length, n, 'second call served from the SQLite cache');
  assert.ok(!http.cacheKey('tmdb', url).includes('SECRET'));
  assert.equal(db.prepare('SELECT COUNT(*) c FROM api_cache WHERE key LIKE ?').get('tmdb:%').c >= 1, true);
  // 500 twice then success
  failNext = [{ match: '/retry-me', status: 500 }, { match: '/retry-me', status: 503 }];
  http.hooks.fetch = ((orig) => async (u, o) => (String(u).includes('/retry-me') && !failNext.length ? json({ ok: true }) : orig(u, o)))(http.hooks.fetch);
  const r = await http.requestJson({ provider: 'tmdb', url: 'https://tmdb.test/3/retry-me' }); assert.deepEqual(r.data, { ok: true });
  // 429 honoured, then success
  failNext = [{ match: '/rate-me', status: 429, headers: { 'retry-after': '1' } }];
  http.hooks.fetch = ((orig) => async (u, o) => (String(u).includes('/rate-me') && !failNext.length ? json({ ok: 'after-429' }) : orig(u, o)))(http.hooks.fetch);
  assert.equal((await http.requestJson({ provider: 'tmdb', url: 'https://tmdb.test/3/rate-me' })).data.ok, 'after-429');
  // network down: stale cache is served instead of an error; with no cache it fails cleanly
  const stale = await http.requestJson({ provider: 'tmdb', url, force: true });
  assert.equal(stale.cached, false);
  failNext = Array.from({ length: 6 }, () => ({ match: 'genre/movie/list', throw: true }));
  const s = await http.requestJson({ provider: 'tmdb', url, force: true }); assert.equal(s.stale, true);
  failNext = Array.from({ length: 6 }, () => ({ match: '/never-cached', throw: true }));
  await assert.rejects(http.requestJson({ provider: 'tmdb', url: 'https://tmdb.test/3/never-cached' }), /unreachable/);
  failNext = [{ match: '/forbidden', status: 401 }];
  await assert.rejects(http.requestJson({ provider: 'tmdb', url: 'https://tmdb.test/3/forbidden' }), (e) => e.status === 502 && e.upstream === 401);
  assert.ok(http.usage('tmdb') > 5, 'API calls are counted');
});

test('TMDB sync: imports lists with pagination, no duplicates, trending/popular flags, recommendations, India availability', async () => {
  failNext = [];
  http.hooks.fetch = ((orig) => orig)(http.hooks.fetch);
  await tmdb.syncAll({ pages: 2, trigger: 'cli' });
  await assert.rejects(tmdb.syncAll({}), (e) => e.status === 409, 'only one sync at a time');
  await waitSync();
  const st = tmdb.status;
  assert.equal(st.errors.filter((e) => !/999/.test(e)).length, 0, JSON.stringify(st.errors));
  assert.equal(db.prepare('SELECT COUNT(*) c FROM movies WHERE tmdb_id IN (101,102,103)').get().c, 3, 'three distinct movies even though they appear in several lists');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM tv_shows WHERE tmdb_id=201').get().c, 1);
  const m101 = db.prepare('SELECT * FROM movies WHERE tmdb_id=101').get();
  assert.equal(m101.poster_url, 'https://img.test/t/p/w500/p101.jpg'); assert.equal(m101.backdrop_url, 'https://img.test/t/p/w1280/b101.jpg');
  assert.equal(m101.rating, 7.5); assert.equal(m101.runtime, 120); assert.equal(m101.certification, '13+'); assert.equal(m101.trailer_key, 'trailer101xx');
  assert.equal(JSON.parse(m101.cast_json)[0].name, 'Actor A');
  assert.equal(db.prepare('SELECT is_popular p, is_trending t FROM movies WHERE tmdb_id=101').get().p, 1);
  assert.equal(db.prepare('SELECT is_trending t FROM movies WHERE tmdb_id=103').get().t, 1);
  // a second sync updates rows rather than duplicating them
  const before = db.prepare('SELECT COUNT(*) c FROM movies').get().c;
  await tmdb.syncAll({ pages: 1, availability: false }); await waitSync();
  assert.equal(db.prepare('SELECT COUNT(*) c FROM movies').get().c, before);
  // recommendations stored (dead id 999 simply never resolves locally)
  assert.deepEqual(db.prepare("SELECT rec_tmdb_id FROM title_recommendations WHERE media_type='movie' AND media_id=? ORDER BY position").all(m101.id).map((r) => r.rec_tmdb_id), [102, 103]);
  // run history
  const run = db.prepare('SELECT * FROM sync_runs ORDER BY id').all();
  assert.equal(run.length, 2); assert.ok(['ok', 'partial'].includes(run[0].status)); assert.ok(run[0].movies >= 3);
  // availability fetched from TMDB for India only
  const offers = (id, t = 'movie') => availability.get(t, id).offers;
  const id = (tm) => db.prepare('SELECT id FROM movies WHERE tmdb_id=?').get(tm).id;
  const o101 = offers(id(101));
  assert.deepEqual(o101.map((o) => `${o.provider.key}:${o.type}`), ['netflix:subscription', 'mx-player:free', 'apple-tv:rent']);
  assert.equal(o101[1].withAds, true); assert.equal(o101[0].direct, false); assert.match(o101[0].url, /themoviedb\.org\/movie\/101\/watch/);
  assert.equal(o101[0].provider.logo, 'https://img.test/t/p/w92/nf.jpg');
  assert.equal(offers(id(102)).length, 0, 'a title only available in the US is NOT shown as available in India');
  assert.equal(offers(id(103))[0].type, 'buy');
  const hs = availability.get('tv', db.prepare('SELECT id FROM tv_shows WHERE tmdb_id=201').get().id).offers;
  assert.equal(hs[0].provider.key, 'jiohotstar', 'Disney+ Hotstar is folded into JioHotstar');
  assert.equal(db.prepare("SELECT name FROM streaming_providers WHERE key='netflix'").get().name, 'Netflix');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM streaming_providers WHERE key='netflix'").get().c, 1, 'seeded provider is reused, not duplicated');
});

test('TMDB sync survives API failures and never wipes trending flags on an outage', async () => {
  const t = db.prepare('SELECT COUNT(*) c FROM movies WHERE is_trending=1').get().c; assert.ok(t > 0);
  const orig = http.hooks.fetch; http.hooks.fetch = async () => { throw new TypeError('fetch failed'); };
  db.exec('DELETE FROM api_cache');
  await tmdb.syncAll({ pages: 1 }); await waitSync();
  http.hooks.fetch = orig;
  assert.ok(tmdb.status.errors.length > 0); assert.match(tmdb.status.message, /Done|failed/);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM movies WHERE is_trending=1').get().c, t, 'flags are untouched when TMDB returned nothing');
  assert.equal(db.prepare('SELECT status FROM sync_runs ORDER BY id DESC LIMIT 1').get().status, 'failed');
});

test('hand-added titles are linked to their TMDB record instead of duplicated', async () => {
  const bbb = db.prepare("SELECT id FROM movies WHERE title='Sintel'").get().id;
  assert.equal(db.prepare('SELECT tmdb_id FROM movies WHERE id=?').get(bbb).tmdb_id, 5003, 'the catalogue sync already linked it');
  db.exec("UPDATE movies SET tmdb_id=NULL, poster_url=NULL WHERE tmdb_id BETWEEN 5001 AND 5004"); // un-link, then call the matcher directly
  assert.equal(await tmdb.matchManualTitles(), 4);
  assert.equal(db.prepare('SELECT tmdb_id FROM movies WHERE id=?').get(bbb).tmdb_id, 5003);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM movies WHERE tmdb_id BETWEEN 5001 AND 5004').get().c, 4, 'each hand-added film keeps its own row (no duplicates)');
  assert.equal(db.prepare("SELECT poster_url FROM movies WHERE id=?").get(bbb).poster_url, 'https://img.test/t/p/w500/p5003.jpg', 'real TMDB artwork replaces the placeholder');
  assert.equal(await tmdb.matchManualTitles(), 0, 'already linked titles are not matched again');
});

test('availability: Watchmode merge, direct links, unsafe links dropped, quota guard, caching/TTL, error tolerance', async () => {
  const mid = db.prepare('SELECT id FROM movies WHERE tmdb_id=101').get().id;
  const r = await availability.refresh('movie', mid, { force: true, sources: ['watchmode'] });
  assert.equal(r.watchmode.offers, 3);
  const av = availability.get('movie', mid);
  const nf = av.offers.find((o) => o.provider.key === 'netflix' && o.type === 'subscription');
  assert.equal(nf.url, 'https://www.netflix.com/title/80000001', 'direct Watchmode link beats the JustWatch landing page'); assert.equal(nf.direct, true);
  const pv = av.offers.find((o) => o.provider.key === 'prime-video'); assert.equal(pv.type, 'rent'); assert.equal(pv.price, 149); assert.equal(pv.currency, 'INR');
  assert.equal(pv.provider.logo, 'https://cdn.watchmode.com/provider_logos/prime_100px.png', 'missing logo is filled from Watchmode');
  assert.ok(!av.offers.some((o) => /javascript:/.test(o.url || '')), 'javascript: links are never stored');
  assert.equal(av.offers.filter((o) => o.provider.key === 'prime-video').length, 1, 'duplicate offers collapse');
  assert.ok(av.offers.some((o) => o.provider.key === 'apple-tv'), 'TMDB-only offers stay');
  assert.match(av.attribution, /JustWatch.*Watchmode/);
  // TTL: fresh -> no new calls
  const n = calls.length; const again = await availability.refresh('movie', mid, { sources: ['tmdb', 'watchmode'] });
  assert.equal(again.tmdb.skipped, 'fresh'); assert.equal(calls.length, n);
  // failure keeps the old offers and records the error
  const before = availability.get('movie', mid).offers.length;
  const orig = http.hooks.fetch; http.hooks.fetch = async () => { throw new TypeError('fetch failed'); };
  db.exec('DELETE FROM api_cache');
  const bad = await availability.refresh('movie', mid, { force: true, sources: ['tmdb', 'watchmode'] });
  http.hooks.fetch = orig;
  assert.ok(bad.tmdb.error && bad.watchmode.error);
  assert.equal(availability.get('movie', mid).offers.length, before, 'cached offers survive an API outage');
  assert.equal(db.prepare("SELECT status FROM availability_checks WHERE media_id=? AND source='tmdb'").get(mid).status, 'error');
  // quota guard
  db.prepare("INSERT INTO api_usage (provider,period,calls) VALUES ('watchmode',?,50) ON CONFLICT(provider,period) DO UPDATE SET calls=50").run(new Date().toISOString().slice(0, 7));
  assert.equal(watchmode.remaining(), 0);
  const q = await availability.refresh('movie', mid, { force: true, sources: ['watchmode'] });
  assert.match(q.watchmode.error, /monthly request limit/);
  db.prepare("UPDATE api_usage SET calls=0 WHERE provider='watchmode'").run();
});

test('admin overrides: manual offers (https only), hiding a provider, disabling a provider', () => {
  const mid = db.prepare('SELECT id FROM movies WHERE tmdb_id=103').get().id;
  const zee = db.prepare("SELECT id FROM streaming_providers WHERE key='zee5'").get().id;
  assert.throws(() => availability.addManualOffer('movie', mid, { providerId: zee, monetization: 'subscription', url: 'http://insecure.example/x' }), /https/);
  assert.throws(() => availability.addManualOffer('movie', mid, { providerId: zee, monetization: 'subscription', url: 'javascript:alert(1)' }), /https/);
  availability.addManualOffer('movie', mid, { providerId: zee, monetization: 'subscription', url: 'https://www.zee5.com/movies/details/x/1' });
  let o = availability.get('movie', mid).offers; assert.equal(o[0].provider.key, 'zee5'); assert.equal(o[0].direct, true);
  const gp = db.prepare("SELECT id FROM streaming_providers WHERE key='google-play'").get().id;
  availability.suppress('movie', mid, gp, '*');
  o = availability.get('movie', mid).offers; assert.ok(!o.some((x) => x.provider.key === 'google-play'), 'hidden provider disappears');
  // a refresh must not undo the admin override
  db.prepare("DELETE FROM availability_checks WHERE media_id=?").run(mid);
  return availability.refresh('movie', mid, { force: true, sources: ['tmdb'] }).then(() => {
    const after = availability.get('movie', mid).offers;
    assert.ok(!after.some((x) => x.provider.key === 'google-play')); assert.ok(after.some((x) => x.provider.key === 'zee5'));
    db.prepare("UPDATE streaming_providers SET enabled=0 WHERE key='zee5'").run();
    assert.ok(!availability.get('movie', mid).offers.some((x) => x.provider.key === 'zee5'), 'disabled provider is not shown');
    db.prepare("UPDATE streaming_providers SET enabled=1 WHERE key='zee5'").run();
  });
});

const mk = (title, extra = {}) => Number(db.prepare("INSERT INTO movies (title,release_year,trailer_key,access_level) VALUES (?,?,?,?)").run(title, 2020, extra.trailer || null, extra.access || 'free').lastInsertRowid);
const src = (id, o = {}) => sources.create('movie', id, null, { url: 'https://video.test/film.mp4', license_type: 'licensed', license_name: 'Distribution agreement #44', rights_holder: 'Acme Films', ...o });

test('licensed sources: validation, verification requirements, re-verification on edit, probe', async () => {
  const id = mk('Rights Test');
  assert.throws(() => src(id, { url: 'http://insecure.test/a.mp4' }), /https/);
  assert.throws(() => src(id, { url: 'https://video.test/a.mp4', license_type: 'pirated' }), /license_type/);
  assert.throws(() => src(id, { url: 'https://video.test/a.mp4', territories: 'India' }), /territories/);
  assert.throws(() => sources.create('tv', 1, null, { url: 'https://video.test/a.mp4', license_type: 'licensed' }), /Title not found|episode/);
  const s1 = src(id);
  assert.throws(() => src(id), /already attached/);
  assert.equal(sources.playable('movie', id).length, 0, 'unverified sources never play');
  const noHolder = src(id, { url: 'https://video.test/noholder.mp4', rights_holder: '' });
  await assert.rejects(sources.verify(noHolder, adminUser.id), /rights holder/);
  assert.equal((await sources.verify(s1, adminUser.id)).ok, true);
  // an open/PD source must name its licence document
  const s2 = src(id, { url: 'https://video.test/pd.mp4', license_type: 'public_domain', license_name: 'Public Domain Mark 1.0', license_url: '' });
  await assert.rejects(sources.verify(s2, adminUser.id), /link to the licence/);
  sources.update(s2, { license_url: 'https://creativecommons.org/publicdomain/mark/1.0/' });
  const pr = await sources.verify(s2, adminUser.id); assert.equal(pr.ok, true);
  assert.equal(sources.playable('movie', id).length, 1);
  // a URL that returns HTML (e.g. a trailer/watch page) is refused
  const s3 = src(id, { url: 'https://video.test/watch.html' });
  await assert.rejects(sources.verify(s3, adminUser.id), /not video/);
  assert.equal(db.prepare('SELECT verified FROM licensed_sources WHERE id=?').get(s3).verified, 0);
  // missing file
  const s4 = src(id, { url: 'https://video.test/gone.mp4' });
  await assert.rejects(sources.verify(s4, adminUser.id), /404/);
  // HLS playlist check
  const s5 = src(id, { url: 'https://video.test/master.m3u8' });
  assert.equal(db.prepare('SELECT format FROM licensed_sources WHERE id=?').get(s5).format, 'hls');
  await sources.verify(s5, adminUser.id);
  // editing the video or licence invalidates verification
  const r = sources.update(s2, { url: 'https://video.test/pd2.mp4' }); assert.equal(r.reverify, true);
  assert.equal(db.prepare('SELECT verified FROM licensed_sources WHERE id=?').get(s2).verified, 0);
  // quality label is cosmetic: no re-verify
  await sources.verify(s2, adminUser.id); assert.equal(sources.update(s2, { quality: '720p' }).reverify, false);
  // expiry and territory
  db.prepare("UPDATE licensed_sources SET expires_at=datetime('now','-1 day') WHERE id=?").run(s2);
  assert.equal(sources.playable('movie', id).some((x) => x.id === s2), false, 'expired licence stops playing');
  db.prepare("UPDATE licensed_sources SET expires_at=NULL, territories='US' WHERE id=?").run(s2);
  assert.equal(sources.playable('movie', id).some((x) => x.id === s2), false, 'not valid in India');
  db.prepare("UPDATE licensed_sources SET territories='IN,US' WHERE id=?").run(s2);
  assert.equal(sources.playable('movie', id).some((x) => x.id === s2), true);
  // forced override is possible but explicit
  await sources.verify(s4, adminUser.id, { force: true }); assert.equal(db.prepare('SELECT verified FROM licensed_sources WHERE id=?').get(s4).verified, 1);
});

test('Internet Archive lookup suggests a licence but flags unlicensed items', async () => {
  const a = await sources.archiveLookup('bigfilm');
  assert.equal(a.suggestedLicenseType, 'public_domain'); assert.equal(a.files.length, 1); assert.equal(a.files[0].url, 'https://archive.org/download/bigfilm/bigfilm.mp4'); assert.equal(a.description, 'Old');
  const b = await sources.archiveLookup('unlicensed'); assert.equal(b.suggestedLicenseType, null); assert.match(b.note, /Do not publish/);
  await assert.rejects(sources.archiveLookup('../etc/passwd'), /valid Internet Archive/);
});

test('Watch Now decision: licensed -> providers -> public domain -> unavailable (and trailers never count)', async () => {
  const sv = async (id, o) => { const s = src(id, { url: `https://video.test/${Math.random().toString(36).slice(2)}.mp4`, ...o }); await sources.verify(s, adminUser.id); return s; };
  const addOffer = (id) => availability.addManualOffer('movie', id, { providerId: db.prepare("SELECT id FROM streaming_providers WHERE key='netflix'").get().id, monetization: 'subscription', url: 'https://www.netflix.com/title/1' });
  const raw = (id) => content.getRaw('movie', id);

  const none = mk('Trailer Only', { trailer: 'abcdefghijk' });
  let d = watch.decide('movie', none, raw(none)); assert.equal(d.mode, 'unavailable'); assert.equal(d.message, 'Currently unavailable for streaming'); assert.equal(d.trailerKey, 'abcdefghijk');

  const prov = mk('Provider Only'); addOffer(prov);
  d = watch.decide('movie', prov, raw(prov)); assert.equal(d.mode, 'providers'); assert.equal(d.providers[0].provider.key, 'netflix');

  const pd = mk('Public Domain Only'); await sv(pd, { license_type: 'public_domain', license_name: 'Public Domain Mark', license_url: 'https://creativecommons.org/publicdomain/mark/1.0/' });
  d = watch.decide('movie', pd, raw(pd)); assert.equal(d.mode, 'internal'); assert.equal(d.via, 'public_domain'); assert.equal(d.license.name, 'Public Domain Mark');

  const lic = mk('Licensed'); await sv(lic); addOffer(lic);
  d = watch.decide('movie', lic, raw(lic)); assert.equal(d.mode, 'internal'); assert.equal(d.via, 'licensed', 'licensed internal source wins over providers');

  const both = mk('PD plus provider'); await sv(both, { license_type: 'open_license', license_name: 'CC BY 3.0', license_url: 'https://creativecommons.org/licenses/by/3.0/' }); addOffer(both);
  d = watch.decide('movie', both, raw(both)); assert.equal(d.mode, 'providers', 'official provider is preferred over an open-licence copy, as specified');

  const unverified = mk('Unverified'); src(unverified);
  d = watch.decide('movie', unverified, raw(unverified)); assert.equal(d.mode, 'unavailable', 'an unverified source is never played');
});

test('details endpoint exposes availability + watch decision, recommendations and no generated artwork', async () => {
  const id = db.prepare('SELECT id FROM movies WHERE tmdb_id=101').get().id;
  const req = { params: { type: 'movie', id }, user: adminUser, profile, q: {} };
  const r = await call(catalog.details, req); const t = r.body.title;
  assert.equal(t.watch.mode, 'providers'); assert.ok(t.watch.providers.length >= 3);
  assert.equal(t.availability.region, 'IN'); assert.equal(t.poster, 'https://img.test/t/p/w500/p101.jpg');
  assert.equal(t.hasStream, false); assert.equal(t.cast[0].name, 'Actor A');
  assert.deepEqual(t.similar.map((s) => s.title).slice(0, 2), ['Movie 102', 'Movie 103'], 'TMDB recommendations come first');
  const noArt = mk('No Artwork'); const r2 = await call(catalog.details, { params: { type: 'movie', id: noArt }, user: adminUser, profile, q: {} });
  assert.equal(r2.body.title.poster, null); assert.equal(r2.body.title.backdrop, null, 'missing artwork is null - never a generated gradient');
  assert.equal(r2.body.title.watch.mode, 'unavailable');
  assert.ok(!JSON.stringify(r.body).includes('/api/art/'));
});

test('playback endpoint: serves verified sources with licence info, gates by plan, never plays a trailer as the film', async () => {
  const id = mk('Playable', { access: 'premium' });
  const s = src(id, { url: 'https://video.test/play.mp4', quality: '720p' }); await sources.verify(s, adminUser.id);
  let r = await call(catalog.playback, { params: { type: 'movie', id }, user: adminUser, profile, q: {} });
  assert.equal(r.body.streamAvailable, true); assert.equal(r.body.sources[0].url, 'https://video.test/play.mp4'); assert.equal(r.body.license.holder, 'Acme Films'); assert.equal(r.body.license.type, 'licensed');
  const free = { id: 999, role: 'user' };
  r = await call(catalog.playback, { params: { type: 'movie', id }, user: free, profile, q: {} });
  assert.equal(r.code, 402); assert.equal(r.body.locked, true);
  const tr = mk('Only A Trailer', { trailer: 'zzzzzzzzzzz' });
  r = await call(catalog.playback, { params: { type: 'movie', id: tr }, user: adminUser, profile, q: {} });
  assert.equal(r.body.streamAvailable, false); assert.equal(r.body.sources, undefined); assert.equal(r.body.watch.mode, 'unavailable');
  const pv = db.prepare('SELECT id FROM movies WHERE tmdb_id=101').get().id;
  r = await call(catalog.playback, { params: { type: 'movie', id: pv }, user: adminUser, profile, q: {} });
  assert.equal(r.body.streamAvailable, false); assert.equal(r.body.watch.mode, 'providers'); assert.ok(r.body.watch.providers.length);
});

test('bundled open movies play inside the site with CC attribution (MP4 + HLS); TV episodes play from their own licensed sources', async () => {
  const bbb = db.prepare("SELECT id FROM movies WHERE title='Big Buck Bunny'").get().id;
  let r = await call(catalog.playback, { params: { type: 'movie', id: bbb }, user: adminUser, profile, q: {} });
  assert.equal(r.body.streamAvailable, true); assert.ok(r.body.sources.some((s) => s.type === 'mp4' && /BigBuckBunny\.mp4$/.test(s.url))); assert.ok(r.body.sources.some((s) => s.type === 'hls'), 'adaptive HLS rendition is offered too');
  assert.equal(r.body.license.type, 'open_license'); assert.match(r.body.license.attribution, /Blender Foundation/); assert.match(r.body.license.url, /creativecommons\.org/);
  assert.equal((await call(catalog.details, { params: { type: 'movie', id: bbb }, user: adminUser, profile, q: {} })).body.title.watch.mode, 'internal');
  const ed = db.prepare("SELECT id FROM movies WHERE title='Elephants Dream'").get().id;
  assert.match((await call(catalog.playback, { params: { type: 'movie', id: ed }, user: adminUser, profile, q: {} })).body.license.name, /2\.5/, 'Elephants Dream is CC BY 2.5');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM tv_shows WHERE title='Open Movie Shorts'").get().c, 0, 'no invented show is seeded');
  // a TV show with licensed episodes
  const show = Number(db.prepare("INSERT INTO tv_shows (title,release_year,access_level) VALUES ('Licensed Series',2021,'free')").run().lastInsertRowid);
  const eps = [1, 2, 3].map((n) => Number(db.prepare("INSERT INTO episodes (show_id,season_no,episode_no,title) VALUES (?,1,?,?)").run(show, n, 'Ep ' + n).lastInsertRowid));
  for (const [i, e] of [[0, eps[0]], [1, eps[1]]]) {
    const sid = sources.create('tv', show, e, { url: `https://video.test/ep${i}.${i ? 'm3u8' : 'mp4'}`, license_type: 'licensed', license_name: 'Series licence', rights_holder: 'Acme TV' });
    await sources.verify(sid, adminUser.id);
  }
  assert.throws(() => sources.create('tv', show, null, { url: 'https://video.test/x.mp4', license_type: 'licensed' }), /episode/);
  const d = (await call(catalog.details, { params: { type: 'tv', id: show }, user: adminUser, profile, q: {} })).body.title;
  assert.deepEqual(d.episodes.map((e) => e.playable), [true, true, false]); assert.equal(d.watch.mode, 'internal'); assert.equal(d.hasStream, true);
  r = await call(catalog.playback, { params: { type: 'tv', id: show }, user: adminUser, profile, q: { episode: eps[1] } });
  assert.equal(r.body.sources[0].type, 'hls'); assert.equal(r.body.episode.number, 2); assert.equal(r.body.episode.prev.number, 1);
  r = await call(catalog.playback, { params: { type: 'tv', id: show }, user: adminUser, profile, q: { episode: eps[2] } });
  assert.equal(r.body.streamAvailable, false, 'an episode with no verified source does not play');
});

test('home rows: India-first rows, free-on-Streamora row, provider rows; browse filters by provider and playable', async () => {
  const h = (await call(catalog.home, { user: adminUser, profile, q: {} })).body;
  const keys = h.rows.map((r) => r.key);
  assert.ok(keys.includes('trending') && keys.includes('free') && keys.includes('hindi'), keys.join());
  assert.ok(h.rows.find((r) => r.key === 'free').items.some((i) => i.title === 'Big Buck Bunny'));
  assert.ok(!JSON.stringify(h).includes('/api/art/'));
  const nf = (await call(catalog.browse, { user: adminUser, profile, q: { provider: 'netflix' } })).body;
  assert.ok(nf.items.some((i) => i.title === 'Movie 101') && !nf.items.some((i) => i.title === 'Movie 102'), 'only titles actually on Netflix India');
  const pl = (await call(catalog.browse, { user: adminUser, profile, q: { playable: true } })).body;
  assert.ok(pl.items.length >= 4 && pl.items.every((i) => i.poster !== undefined));
});

test('admin endpoints: availability list/refresh/offers, providers CRUD, source verification flow, stats', async () => {
  const id = db.prepare('SELECT id FROM movies WHERE tmdb_id=101').get().id;
  const list = await call(adminCat.availabilityList, { query: { q: 'Movie 101' } }); assert.equal(list.body.items.length, 1); assert.ok(list.body.items[0].offers >= 3);
  const none = await call(adminCat.availabilityList, { query: { state: 'none', type: 'movie' } }); assert.ok(none.body.items.every((i) => i.offers === 0));
  const det = await call(adminCat.availabilityGet, { params: { type: 'movie', id } }); assert.ok(det.body.rows.length >= 3); assert.ok(det.body.effective.offers.length);
  const rf = await call(adminCat.availabilityRefresh, { params: { type: 'movie', id }, body: { sources: 'tmdb' } }); assert.equal(rf.body.ok, true);
  const bad = await call(adminCat.addOffer, { params: { type: 'movie', id }, body: { providerId: 1, monetization: 'subscription', url: 'ftp://x' } }).catch((e) => e); assert.ok(bad instanceof Error || bad.code >= 400);
  const created = await call(adminCat.saveProvider, { body: { name: 'Aha', website_url: 'https://www.aha.video/', priority: 10 } }); assert.equal(created.code, 201);
  await assert.rejects(call(adminCat.saveProvider, { body: { name: 'Aha' } }), /already exists/);
  await assert.rejects(call(adminCat.saveProvider, { body: { name: 'Bad Logo', logo_url: 'javascript:1' } }), /invalid format/);
  const pid = created.body.id; assert.equal((await call(adminCat.saveProvider, { params: { id: pid }, body: { name: 'Aha', enabled: false } })).body.ok, true);
  assert.equal((await call(adminCat.deleteProvider, { params: { id: pid } })).body.ok, true);
  // verification flow through the controller
  const mid = mk('Admin Flow'); const created2 = await call(adminCat.sourcesCreate, { body: { type: 'movie', mediaId: mid, url: 'https://video.test/flow.mp4', license_type: 'licensed', license_name: 'Contract 9', rights_holder: 'Studio' } });
  assert.equal(created2.code, 201);
  const v = await call(adminCat.sourcesVerify, { params: { id: created2.body.id }, user: adminUser, body: {} }); assert.equal(v.body.probe.ok, true);
  assert.equal((await call(adminCat.sourcesList, { query: { type: 'movie', id: String(mid) } })).body.items[0].verified, true);
  assert.equal((await call(adminCat.sourcesUnverify, { params: { id: created2.body.id } })).body.ok, true);
  assert.equal(sources.playable('movie', mid).length, 0);
  const pending = await call(adminCat.sourcesList, { query: { verified: '0' } }); assert.ok(pending.body.items.length >= 1);
  const stats = await call(admin.stats, {}); assert.ok(stats.body.totals.verifiedSources >= 1); assert.ok(stats.body.totals.titlesWithOffers >= 3); assert.ok(stats.body.topProviders.length);
  const status = await call(admin.tmdbStatus, {}); assert.equal(status.body.region, 'IN'); assert.equal(status.body.watchmode.configured, true); assert.ok(status.body.runs.length >= 2);
  // refresh one title end to end
  assert.equal((await call(adminCat.refreshTitle, { params: { type: 'movie', id } })).body.ok, true);
  await assert.rejects(call(adminCat.refreshTitle, { params: { type: 'movie', id: mk('Manual only') } }), /no TMDB id/);
});

test('bulk refresh picks stale titles most popular first and respects the Watchmode quota', async () => {
  db.exec('DELETE FROM availability_checks');
  const stale = availability.staleTitles(10, 'tmdb'); assert.ok(stale.length >= 3);
  const r = await availability.refreshStale({ limit: 2, sources: ['tmdb'] }); assert.equal(r.checked, 2);
  db.prepare("INSERT INTO api_usage (provider,period,calls) VALUES ('watchmode',?,49) ON CONFLICT(provider,period) DO UPDATE SET calls=49").run(new Date().toISOString().slice(0, 7));
  db.exec("DELETE FROM availability_checks WHERE source='watchmode'");
  const w = await availability.refreshStale({ limit: 50, sources: ['watchmode'] }); assert.ok(w.checked <= 1, 'cannot exceed the remaining quota');
});
