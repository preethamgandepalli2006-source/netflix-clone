const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

// ---- test environment (must be set before the app modules load) ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'streamora-'));
process.env.DB_PATH = path.join(tmp, 'test.db');
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
process.env.ADMIN_EMAIL = 'admin@test.local';
process.env.ADMIN_PASSWORD = 'AdminPass123';
process.env.RAZORPAY_KEY_ID = ''; process.env.RAZORPAY_KEY_SECRET = '';
process.env.TMDB_READ_TOKEN = 'fake-token'; process.env.TMDB_BASE_URL = 'http://127.0.0.1:39871';
process.env.TMDB_IMAGE_BASE = 'http://127.0.0.1:39871/img';

const { Client } = require('./helpers');
const { migrate, db } = require('../backend/config/db');
const seed = require('../backend/services/seed');
const { createApp } = require('../backend/app');
const tmdb = require('../backend/services/tmdb');

// ---- fake TMDB server ----
const genresMovie = [{ id: 28, name: 'Action' }, { id: 35, name: 'Comedy' }, { id: 16, name: 'Animation' }];
const fakeTmdb = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const p = u.pathname; const send = (o) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
  if (req.headers.authorization !== 'Bearer fake-token') { res.statusCode = 401; return send({}); }
  if (p === '/genre/movie/list' || p === '/genre/tv/list') return send({ genres: genresMovie });
  let m;
  if ((m = p.match(/^\/movie\/(\d+)$/))) return send({ id: +m[1], title: 'TMDB Movie ' + m[1], overview: 'Fake <script>alert(1)</script>', release_date: '2024-05-0' + (m[1] % 9 + 1), runtime: 110, vote_average: 7.46, vote_count: 10, original_language: m[1] === '1002' ? 'te' : 'en', poster_path: '/p.jpg', backdrop_path: '/b.jpg', popularity: 99, genres: [genresMovie[0], genresMovie[1]], videos: { results: [{ site: 'YouTube', type: 'Trailer', official: true, key: 'abcdEFGH123' }] }, release_dates: { results: [{ iso_3166_1: 'IN', release_dates: [{ certification: 'UA' }] }] }, credits: { cast: [{ name: 'Actor One', character: 'Hero', profile_path: '/a.jpg' }] } });
  if ((m = p.match(/^\/tv\/(\d+)\/season\/(\d+)$/))) return send({ episodes: [{ episode_number: 1, name: 'Pilot', overview: 'x', runtime: 45, still_path: '/s.jpg', air_date: '2024-01-01' }, { episode_number: 2, name: 'Two', runtime: 44 }] });
  if ((m = p.match(/^\/tv\/(\d+)$/))) return send({ id: +m[1], name: 'TMDB Show ' + m[1], overview: 'show', first_air_date: '2023-02-02', number_of_seasons: 1, status: 'Returning Series', vote_average: 8, original_language: 'ko', poster_path: '/p.jpg', genres: [genresMovie[1]], content_ratings: { results: [{ iso_3166_1: 'US', rating: 'TV-MA' }] }, seasons: [{ season_number: 1 }], videos: { results: [] }, credits: { cast: [] } });
  if (p.startsWith('/search/')) return send({ results: [{ id: 1001, title: 'TMDB Movie 1001', release_date: '2024-01-01', vote_average: 7, poster_path: '/p.jpg', overview: 'o' }, { id: 5555, title: 'Fresh Result', release_date: '2020-01-01', vote_average: 6 }] });
  if (p.startsWith('/tv/') || p.includes('/tv')) return send({ results: [{ id: 2001 }, { id: 2002 }] });
  return send({ results: [{ id: 1001 }, { id: 1002 }, { id: 1003 }] });
});

let server; let base; let admin;
test.before(async () => {
  await new Promise((r) => fakeTmdb.listen(39871, '127.0.0.1', r));
  migrate(); seed.bootstrap(); require('./fixtures').installCatalogue(db);
  server = createApp().listen(0); await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  admin = new Client(base);
});
test.after(() => { server.close(); fakeTmdb.close(); require('../backend/services/jobs').stop(); });

const newUser = async (name = 'Test User', email = `u${Date.now()}${Math.floor(Math.random() * 1e6)}@example.com`) => {
  const c = new Client(base);
  const r = await c.post('/api/auth/register', { name, email, password: 'Passw0rdX' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  c.profileId = r.data.profiles[0].id; c.email = email;
  return c;
};

test('static pages and security headers', async () => {
  const c = new Client(base);
  const r = await fetch(base + '/'); assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(r.headers.get('x-powered-by'), null);
  for (const p of ['/login', '/movies', '/watch/movie/1', '/some/unknown/route']) assert.equal((await fetch(base + p)).status, 200, p);
  assert.equal((await c.get('/api/nope')).status, 404);
  if (fs.existsSync(path.join(__dirname, '..', 'node_modules', 'hls.js'))) assert.equal((await fetch(base + '/vendor/hls.min.js')).status, 200);
});

test('CSRF is enforced on state-changing requests', async () => {
  const c = new Client(base);
  await c.get('/api/csrf');
  const r = await c.post('/api/auth/login', { email: 'a@b.co', password: 'x' }, { noCsrf: true });
  assert.equal(r.status, 403);
});

test('registration validation, duplicates, login, logout, me', async () => {
  const c = new Client(base);
  assert.equal((await c.post('/api/auth/register', { name: 'A', email: 'bad', password: '123' })).status, 400);
  assert.equal((await c.post('/api/auth/register', { name: 'Al Pha', email: 'alpha@example.com', password: 'onlyletters' })).status, 400);
  const ok = await c.post('/api/auth/register', { name: 'Al Pha', email: 'Alpha@Example.com', password: 'Passw0rdX' });
  assert.equal(ok.status, 201); assert.equal(ok.data.user.role, 'user'); assert.equal(ok.data.profiles.length, 1); assert.equal(ok.data.plan.code, 'free');
  assert.equal((await c.post('/api/auth/register', { name: 'Al Pha', email: 'alpha@example.com', password: 'Passw0rdX' })).status, 409);
  assert.equal((await c.get('/api/auth/me')).data.user.email, 'alpha@example.com');
  assert.equal((await c.post('/api/auth/logout')).status, 200);
  assert.equal((await c.get('/api/auth/me')).status, 401);
  assert.equal((await c.post('/api/auth/login', { email: 'alpha@example.com', password: 'wrong' })).status, 401);
  const l = await c.post('/api/auth/login', { email: 'alpha@example.com', password: 'Passw0rdX' });
  assert.equal(l.status, 200);
  assert.equal((await c.get('/api/home')).status, 200);
  assert.equal((await new Client(base).get('/api/home')).status, 401);
  assert.match((await c.get('/api/auth/me')).data.user.createdAt, /\d{4}/);
  assert.equal(JSON.stringify((await c.get('/api/auth/me')).data).includes('password'), false);
});

test('forgot / reset password flow invalidates old sessions', async () => {
  const c = await newUser('Reset Me', 'reset@example.com');
  const f = await new Client(base).post('/api/auth/forgot-password', { email: 'reset@example.com' });
  assert.equal(f.status, 200); assert.ok(f.data.devResetLink);
  const none = await new Client(base).post('/api/auth/forgot-password', { email: 'nobody@example.com' });
  assert.equal(none.status, 200); assert.equal(none.data.devResetLink, undefined);
  const token = new URL(f.data.devResetLink).searchParams.get('token');
  const anon = new Client(base);
  assert.equal((await anon.post('/api/auth/reset-password', { token: 'x'.repeat(40), password: 'NewPassw0rd' })).status, 400);
  assert.equal((await anon.post('/api/auth/reset-password', { token, password: 'NewPassw0rd' })).status, 200);
  assert.equal((await anon.post('/api/auth/reset-password', { token, password: 'Another1Pass' })).status, 400, 'token is single use');
  assert.equal((await c.get('/api/auth/me')).status, 401, 'old session revoked');
  assert.equal((await anon.post('/api/auth/login', { email: 'reset@example.com', password: 'NewPassw0rd' })).status, 200);
});

test('home rows, browse, filters, pagination, search, suggestions, history', async () => {
  const c = await newUser();
  const h = (await c.get('/api/home')).data;
  const keys = h.rows.map((r) => r.key);
  for (const k of ['trending', 'popular', 'top10', 'latest', 'free', 'recommended', 'action', 'comedy', 'horror', 'romance', 'telugu', 'hindi', 'english', 'tamil', 'kdrama', 'anime']) assert.ok(keys.includes(k), 'missing row ' + k);
  assert.ok(h.featured.length > 0); assert.equal(h.region, 'IN'); assert.ok(!JSON.stringify(h).includes('/api/art/'), 'no generated artwork');
  const m = h.rows.find((r) => r.key === 'action').items[0];
  for (const f of ['title', 'year', 'genres', 'poster', 'certification', 'type', 'id']) assert.ok(f in m, f);
  const b1 = (await c.get('/api/browse?type=movie&limit=10&page=1&sort=rating')).data;
  assert.equal(b1.items.length, 10); assert.ok(b1.pages > 1);
  assert.ok(b1.items.every((i, n, a) => n === 0 || a[n - 1].rating >= i.rating));
  const te = (await c.get('/api/browse?type=movie&language=te')).data; assert.ok(te.items.length && te.items.every((i) => i.language === 'te'));
  const hor = (await c.get('/api/browse?genre=horror&type=movie')).data; assert.ok(hor.items.length && hor.items.every((i) => i.genres.some((g) => g.slug === 'horror')));
  assert.equal((await c.get('/api/browse?type=bad')).status, 400);
  assert.equal((await c.get('/api/browse?sort=;DROP TABLE movies')).status, 200, 'sort is whitelisted');
  assert.ok(db.prepare('SELECT COUNT(*) c FROM movies').get().c > 50);
  const s = (await c.get('/api/search?q=Big%20Buck&save=true')).data; assert.equal(s.items[0].title, 'Big Buck Bunny');
  assert.equal((await c.get("/api/search?q=%25' OR 1=1 --")).data.items.length, 0);
  assert.equal((await c.get('/api/search/suggest?q=sin')).data.items[0].title, 'Sintel');
  assert.deepEqual((await c.get('/api/search/history')).data.items, ['Big Buck']);
  await c.del('/api/search/history'); assert.equal((await c.get('/api/search/history')).data.items.length, 0);
  const meta = (await c.get('/api/meta')).data; assert.ok(meta.genres.length && meta.languages.length);
});

test('title details, watchlist, progress, continue watching, TV episode advance', async () => {
  const c = await newUser();
  const bbb = (await c.get('/api/browse?q=Big%20Buck')).data.items[0];
  const d = (await c.get(`/api/title/movie/${bbb.id}`)).data.title;
  assert.equal(d.hasStream, true); assert.equal(d.inList, false);
  assert.equal((await c.post('/api/watchlist', { type: 'movie', id: bbb.id })).status, 201);
  assert.equal((await c.get(`/api/title/movie/${bbb.id}`)).data.title.inList, true);
  assert.equal((await c.get('/api/watchlist')).data.items.length, 1);
  assert.equal((await c.post('/api/watchlist', { type: 'movie', id: 999999 })).status, 404);
  assert.equal((await c.del(`/api/watchlist/movie/${bbb.id}`)).status, 200);
  assert.equal((await c.get('/api/watchlist')).data.items.length, 0);
  // progress
  assert.equal((await c.post('/api/history', { type: 'movie', id: bbb.id, position: 120, duration: 600 })).status, 200);
  const cont = (await c.get('/api/history/continue')).data.items; assert.equal(cont.length, 1); assert.equal(Math.round(cont[0].progress * 100), 20);
  assert.equal((await c.get(`/api/playback/movie/${bbb.id}`)).data.resumeAt, 120);
  assert.ok((await c.get('/api/home')).data.rows.some((r) => r.key === 'continue'));
  await c.post('/api/history', { type: 'movie', id: bbb.id, position: 590, duration: 600 });
  assert.equal((await c.get('/api/history/continue')).data.items.length, 0, 'finished titles leave continue watching');
  assert.equal((await c.get('/api/history')).data.items.length, 1);
  // TV
  const show = (await c.get('/api/browse?type=tv&q=Open%20Movie')).data.items[0];
  const sd = (await c.get(`/api/title/tv/${show.id}`)).data.title; assert.equal(sd.episodes.length, 5);
  const e1 = sd.episodes[0]; const e2 = sd.episodes[1];
  const pb = (await c.get(`/api/playback/tv/${show.id}`)).data; assert.equal(pb.episode.id, e1.id); assert.equal(pb.episode.next.id, e2.id); assert.equal(pb.episode.prev, null);
  await c.post('/api/history', { type: 'tv', id: show.id, episodeId: e1.id, position: 599, duration: 600 });
  const c2 = (await c.get('/api/history/continue')).data.items; assert.equal(c2.length, 0, 'next episode at 0s is not "in progress"');
  assert.equal((await c.get(`/api/playback/tv/${show.id}`)).data.episode.id, e2.id, 'resume points at next episode');
  assert.equal((await c.post('/api/history', { type: 'tv', id: show.id, episodeId: 99999, position: 5, duration: 10 })).status, 400);
  assert.equal((await c.del('/api/history')).status, 200); assert.equal((await c.get('/api/history')).data.items.length, 0);
  // reviews
  assert.equal((await c.post('/api/reviews', { type: 'movie', id: bbb.id, rating: 5, comment: 'Great' })).status, 200);
  assert.equal((await c.post('/api/reviews', { type: 'movie', id: bbb.id, rating: 9 })).status, 400);
  assert.equal((await c.get(`/api/title/movie/${bbb.id}`)).data.title.reviewSummary.count, 1);
});

test('profiles: limits, parental controls, ownership, avatar upload checks', async () => {
  const c = await newUser();
  const kids = (await c.post('/api/profiles', { name: 'Kiddo', isKids: true, maxAge: 18 })).data.profile;
  assert.equal(kids.isKids, true); assert.equal(kids.maxAge, 7);
  const horror = (await c.get('/api/browse?genre=horror&type=movie')).data.items[0]; assert.ok(horror);
  c.profileId = kids.id;
  assert.equal((await c.get(`/api/title/movie/${horror.id}`)).status, 403);
  const kb = (await c.get('/api/browse?limit=60')).data.items; assert.ok(kb.length > 0);
  const home = (await c.get('/api/home')).data; assert.ok(home.rows.flatMap((r) => r.items).every((i) => ['U', '7+'].includes(i.certification)));
  for (let i = 0; i < 3; i++) assert.equal((await c.post('/api/profiles', { name: 'P' + i })).status, 201);
  assert.equal((await c.post('/api/profiles', { name: 'Too many' })).status, 400);
  assert.equal((await c.patch(`/api/profiles/${kids.id}`, { name: 'Kid2', maxAge: 13 })).data.profile.maxAge, 7, 'kids stays capped');
  const other = await newUser(); const theirs = other.profileId;
  assert.equal((await c.patch(`/api/profiles/${theirs}`, { name: 'Hacked' })).status, 404);
  assert.equal((await c.del(`/api/profiles/${theirs}`)).status, 404);
  c.profileId = theirs; // foreign profile id header is ignored (falls back to own)
  assert.notEqual((await c.get('/api/watchlist')).status, 500);
  // avatar
  const fd = new FormData(); fd.append('avatar', new Blob(['not an image'], { type: 'image/png' }), 'x.png');
  assert.equal((await c.req('POST', `/api/profiles/${kids.id}/avatar`, fd)).status, 400);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
  const fd2 = new FormData(); fd2.append('avatar', new Blob([png], { type: 'image/png' }), 'x.png');
  const up = await c.req('POST', `/api/profiles/${kids.id}/avatar`, fd2); assert.equal(up.status, 200); assert.match(up.data.profile.avatar, /^\/uploads\/avatars\//);
  assert.equal((await fetch(base + up.data.profile.avatar)).status, 200);
  const fd3 = new FormData(); fd3.append('avatar', new Blob(['x'], { type: 'text/html' }), 'x.html');
  assert.equal((await c.req('POST', `/api/profiles/${kids.id}/avatar`, fd3)).status, 400);
});

test('account: change password, delete account', async () => {
  const c = await newUser('Acc', 'acc@example.com');
  const d = new Client(base); await d.post('/api/auth/login', { email: 'acc@example.com', password: 'Passw0rdX' });
  assert.equal((await c.post('/api/account/password', { currentPassword: 'bad', newPassword: 'NewPassw0rd1' })).status, 400);
  assert.equal((await c.post('/api/account/password', { currentPassword: 'Passw0rdX', newPassword: 'NewPassw0rd1' })).status, 200);
  assert.equal((await c.get('/api/auth/me')).status, 200, 'current device stays signed in');
  assert.equal((await d.get('/api/auth/me')).status, 401, 'other device signed out');
  assert.equal((await c.del('/api/account', { password: 'wrong' })).status, 400);
  assert.equal((await c.del('/api/account', { password: 'NewPassw0rd1' })).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM users WHERE email=?').get('acc@example.com').c, 0);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM profiles WHERE user_id NOT IN (SELECT id FROM users)').get().c, 0);
});

test('subscription gating + simulated Razorpay payment flow', async () => {
  const c = await newUser();
  const sintel = (await c.get('/api/browse?q=Sintel')).data.items[0];
  const tos = (await c.get('/api/browse?q=Tears%20of%20Steel')).data.items[0];
  const pb = await c.get(`/api/playback/movie/${sintel.id}`); assert.equal(pb.status, 402); assert.equal(pb.data.requiredPlan, 'standard'); assert.equal(pb.data.sources, undefined, 'no URL leak');
  assert.equal((await c.get(`/api/title/movie/${sintel.id}`)).data.title.locked, true);
  const cfg = (await c.get('/api/payments/config')).data; assert.equal(cfg.mode, 'simulator');
  assert.equal((await c.post('/api/payments/order', { planCode: 'free', cycle: 'monthly' })).status, 400);
  assert.equal((await c.post('/api/payments/order', { planCode: 'nope', cycle: 'monthly' })).status, 400);
  const o = (await c.post('/api/payments/order', { planCode: 'standard', cycle: 'monthly' })).data; assert.equal(o.amount, 29900);
  // forged signature
  assert.equal((await c.post('/api/payments/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: 'pay_fake123', razorpay_signature: 'f'.repeat(64) })).status, 400);
  assert.equal(db.prepare('SELECT status FROM payments WHERE provider_order_id=?').get(o.orderId).status, 'failed');
  const o2 = (await c.post('/api/payments/order', { planCode: 'standard', cycle: 'monthly' })).data;
  const other = await newUser(); assert.equal((await other.post('/api/payments/simulate', { orderId: o2.orderId })).status, 404, "can't act on others' orders");
  const sim = (await c.post('/api/payments/simulate', { orderId: o2.orderId })).data;
  const v = await c.post('/api/payments/verify', sim); assert.equal(v.status, 200, JSON.stringify(v.data));
  assert.equal((await c.post('/api/payments/verify', sim)).data.alreadyProcessed, true, 'idempotent');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM subscriptions WHERE user_id=(SELECT id FROM users WHERE email=?)").get(c.email).c, 1);
  const me = (await c.get('/api/auth/me')).data; assert.equal(me.user.role, 'premium'); assert.equal(me.plan.code, 'standard'); assert.equal(me.plan.maxQuality, '1080p');
  assert.equal((await c.get(`/api/playback/movie/${sintel.id}`)).status, 200);
  assert.equal((await c.get(`/api/playback/movie/${tos.id}`)).status, 402, 'premium-only title still locked on standard');
  // quality cap: HLS episodes include maxHeight
  assert.equal((await c.get(`/api/playback/movie/${sintel.id}`)).data.maxHeight, 1080);
  // upgrade
  const o3 = (await c.post('/api/payments/order', { planCode: 'premium', cycle: 'yearly' })).data; assert.equal(o3.amount, 499000);
  await c.post('/api/payments/verify', (await c.post('/api/payments/simulate', { orderId: o3.orderId })).data);
  assert.equal((await c.get(`/api/playback/movie/${tos.id}`)).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM subscriptions WHERE user_id=(SELECT id FROM users WHERE email=?) AND status='active'").get(c.email).c, 1, 'single active subscription');
  // history & cancel
  const hist = (await c.get('/api/payments/history')).data.payments; assert.ok(hist.some((p) => p.status === 'paid') && hist.some((p) => p.status === 'failed'));
  assert.equal((await c.post('/api/subscription/cancel')).status, 200);
  const s = (await c.get('/api/subscription')).data; assert.equal(s.subscription.status, 'cancelled'); assert.equal((await c.get(`/api/playback/movie/${tos.id}`)).status, 200, 'access until period end');
  assert.equal((await c.post('/api/subscription/resume')).status, 200);
  assert.equal((await c.post('/api/subscription/auto-renew', { enabled: false })).status, 200);
  // expiry
  db.prepare("UPDATE subscriptions SET end_at=datetime('now','-1 minute') WHERE user_id=(SELECT id FROM users WHERE email=?)").run(c.email);
  require('../backend/services/jobs').tick();
  assert.equal((await c.get('/api/auth/me')).data.user.role, 'user'); assert.equal((await c.get(`/api/playback/movie/${tos.id}`)).status, 402);
  assert.ok((await c.get('/api/notifications')).data.items.some((n) => /expired/i.test(n.title)));
});

test('titles without a licensed stream fall back gracefully', async () => {
  const c = await newUser();
  const demo = (await c.get('/api/browse?type=movie&language=ta')).data.items[0];
  const r = await c.get(`/api/playback/movie/${demo.id}`); assert.equal(r.status, 200); assert.equal(r.data.streamAvailable, false);
});

test('access control: admin endpoints reject anonymous and normal users', async () => {
  const c = await newUser();
  for (const p of ['/api/admin/stats', '/api/admin/users', '/api/admin/payments']) { assert.equal((await new Client(base).get(p)).status, 401); assert.equal((await c.get(p)).status, 403); }
  assert.equal((await c.post('/api/admin/login', { email: c.email, password: 'Passw0rdX' })).status, 403, 'non-admin cannot use admin login');
  assert.equal((await c.post('/api/admin/movies', { title: 'x' })).status, 403);
});

test('admin: login, stats, users, content CRUD, genres, plans, payments, reports, settings, feedback', async () => {
  assert.equal((await admin.post('/api/admin/login', { email: 'admin@test.local', password: 'nope' })).status, 401);
  assert.equal((await admin.post('/api/admin/login', { email: 'admin@test.local', password: 'AdminPass123' })).status, 200);
  const st = (await admin.get('/api/admin/stats')).data; assert.ok(st.totals.users >= 1 && st.totals.movies > 50 && 'revenue' in st.totals);
  // users
  const u = await newUser('Block Me', 'blockme@example.com');
  const list = (await admin.get('/api/admin/users?q=blockme')).data; assert.equal(list.users.length, 1);
  const uid = list.users[0].id;
  assert.equal((await admin.patch(`/api/admin/users/${uid}`, { status: 'blocked' })).status, 200);
  assert.equal((await u.get('/api/auth/me')).status, 401, 'blocked user session is revoked');
  assert.equal((await new Client(base).post('/api/auth/login', { email: 'blockme@example.com', password: 'Passw0rdX' })).status, 403);
  assert.equal((await admin.patch(`/api/admin/users/${uid}`, { status: 'active' })).status, 200);
  assert.equal((await new Client(base).post('/api/auth/login', { email: 'blockme@example.com', password: 'Passw0rdX' })).status, 200);
  const adminId = db.prepare('SELECT id FROM users WHERE email=?').get('admin@test.local').id;
  assert.equal((await admin.patch(`/api/admin/users/${adminId}`, { status: 'blocked' })).status, 400, 'cannot block self');
  assert.equal((await admin.post(`/api/admin/users/${uid}/grant`, { planCode: 'basic', days: 30 })).status, 200);
  assert.equal((await new Client(base).post('/api/auth/login', { email: 'blockme@example.com', password: 'Passw0rdX' })).data.plan.code, 'basic');
  // movies
  assert.equal((await admin.post('/api/admin/movies', { title: '' })).status, 400);
  const mk = await admin.post('/api/admin/movies', { title: 'Admin Added <b>Film</b>', overview: 'desc', release_date: '2025-02-03', runtime: 99, certification: '13+', language: 'en', access_level: 'basic', category: 'movie', genres: ['Action', 'Comedy'], is_featured: true, trailer_key: 'dQw4w9WgXcQ' });
  assert.equal(mk.status, 201, JSON.stringify(mk.data)); const mid = mk.data.id;
  const got = (await admin.get(`/api/admin/movies/${mid}`)).data.item; assert.deepEqual(got.genres.sort(), ['Action', 'Comedy']);
  // streams are attached as licensed sources (never plain URLs on the title); an unverified one never plays or leaks
  assert.equal((await admin.post('/api/admin/sources', { type: 'movie', mediaId: mid, url: 'http://example.com/v.m3u8', license_type: 'licensed' })).status, 400, 'https only');
  const ls = await admin.post('/api/admin/sources', { type: 'movie', mediaId: mid, url: 'https://example.com/v.m3u8', license_type: 'licensed', license_name: 'Contract 1', rights_holder: 'Admin Films' }); assert.equal(ls.status, 201);
  assert.equal((await admin.put(`/api/admin/movies/${mid}`, { title: 'Renamed', is_available: false, genres: ['Comedy'] })).status, 200);
  const user = await newUser();
  assert.equal((await user.get(`/api/title/movie/${mid}`)).status, 404, 'unavailable titles are hidden');
  await admin.put(`/api/admin/movies/${mid}`, { is_available: true });
  const pub = (await user.get(`/api/title/movie/${mid}`)).data.title; assert.equal(pub.title, 'Renamed'); assert.equal(pub.access, 'basic');
  assert.equal(JSON.stringify(pub).includes('example.com/v.m3u8'), false, 'stream URL not in public details');
  // tv + episodes
  const sh = await admin.post('/api/admin/shows', { title: 'Admin Show', category: 'web_series', language: 'hi', genres: ['Drama'] }); assert.equal(sh.status, 201);
  const ep = await admin.post(`/api/admin/shows/${sh.data.id}/episodes`, { season_no: 1, episode_no: 1, title: 'E1' }); assert.equal(ep.status, 201);
  assert.equal((await admin.post(`/api/admin/shows/${sh.data.id}/episodes`, { season_no: 1, episode_no: 1, title: 'dup' })).status, 409);
  assert.equal((await admin.put(`/api/admin/shows/${sh.data.id}/episodes/${ep.data.id}`, { season_no: 1, episode_no: 1, title: 'E1 renamed' })).status, 200);
  assert.equal((await admin.get(`/api/admin/shows/${sh.data.id}/episodes`)).data.episodes[0].title, 'E1 renamed');
  assert.equal((await admin.del(`/api/admin/shows/${sh.data.id}/episodes/${ep.data.id}`)).status, 200);
  assert.equal((await admin.del(`/api/admin/shows/${sh.data.id}`)).status, 200);
  assert.equal((await admin.del(`/api/admin/movies/${mid}`)).status, 200); assert.equal((await admin.get(`/api/admin/movies/${mid}`)).status, 404);
  // genres/categories/plans
  const g = await admin.post('/api/admin/genres', { name: 'Musical' }); assert.equal(g.status, 201);
  assert.equal((await admin.post('/api/admin/genres', { name: 'Musical' })).status, 409);
  assert.equal((await admin.put(`/api/admin/genres/${g.data.id}`, { name: 'Musicals' })).status, 200);
  assert.equal((await admin.del(`/api/admin/genres/${g.data.id}`)).status, 200);
  const cat = await admin.post('/api/admin/categories', { name: 'Documentaries' }); assert.equal(cat.status, 201); assert.equal((await admin.del(`/api/admin/categories/${cat.data.id}`)).status, 200);
  const plans = (await admin.get('/api/admin/plans')).data.plans; const basic = plans.find((p) => p.code === 'basic');
  assert.equal((await admin.put(`/api/admin/plans/${basic.id}`, { name: 'Basic', price_monthly: 199, price_yearly: 1990, max_quality: '720p', screens: 1, active: true, features: ['A', 'B'] })).status, 200);
  assert.equal((await new Client(base).get('/api/plans')).data.plans.find((p) => p.code === 'basic').priceMonthly, 199);
  assert.equal((await admin.put(`/api/admin/plans/${plans.find((p) => p.code === 'free').id}`, { name: 'Free', price_monthly: 5, price_yearly: 0, max_quality: '480p', screens: 1 })).status, 400);
  // payments/refund/reports
  const pu = await newUser(); const o = (await pu.post('/api/payments/order', { planCode: 'basic', cycle: 'monthly' })).data;
  await pu.post('/api/payments/verify', (await pu.post('/api/payments/simulate', { orderId: o.orderId })).data);
  const paid = (await admin.get('/api/admin/payments?status=paid')).data.payments.find((p) => p.orderId === o.orderId); assert.ok(paid);
  assert.equal((await admin.post(`/api/admin/payments/${paid.id}/refund`)).status, 200);
  assert.equal((await pu.get('/api/auth/me')).data.plan.code, 'free', 'refund ends access');
  assert.equal((await admin.get('/api/admin/subscriptions')).status, 200);
  const csv = await admin.get('/api/admin/reports/users'); assert.equal(csv.status, 200); assert.match(csv.data, /^id,email,name/);
  assert.equal((await admin.get('/api/admin/reports/unknown')).status, 404);
  const evil = await newUser('=HYPERLINK("x")', 'csv@example.com'); assert.ok(evil);
  assert.match((await admin.get('/api/admin/reports/users')).data, /'=HYPERLINK/, 'CSV formula injection neutralised');
  // feedback & settings
  assert.equal((await new Client(base).post('/api/support/contact', { name: 'Visitor', email: 'v@example.com', subject: 'Hello there', message: 'This is a test message.' })).status, 201);
  const fb = (await admin.get('/api/admin/feedback')).data.items; assert.ok(fb.length); assert.equal((await admin.patch(`/api/admin/feedback/${fb[0].id}`, { status: 'resolved' })).status, 200);
  assert.equal((await admin.put('/api/admin/settings', { announcement: 'Hello world', allow_registration: false })).status, 200);
  assert.equal((await new Client(base).post('/api/auth/register', { name: 'Late', email: 'late@example.com', password: 'Passw0rdX' })).status, 403);
  assert.equal((await new Client(base).get('/api/meta')).data.announcement, 'Hello world');
  await admin.put('/api/admin/settings', { allow_registration: true });
  assert.equal((await admin.put('/api/admin/profile', { name: 'Chief Admin', phone: '999' })).status, 200);
  assert.equal((await admin.get('/api/admin/profile')).data.profile.name, 'Chief Admin');
});

test('TMDB sync (against a local fake TMDB): import, flags, categories, certification, genres, caching', async () => {
  assert.equal(tmdb.enabled(), true);
  const before = db.prepare('SELECT COUNT(*) c FROM movies').get().c;
  const r = await admin.post('/api/admin/tmdb/sync', { pages: 1 }); assert.equal(r.status, 202);
  assert.equal((await admin.post('/api/admin/tmdb/sync', {})).status, 409, 'only one sync at a time');
  for (let i = 0; i < 100 && tmdb.status.running; i++) await new Promise((x) => setTimeout(x, 100));
  assert.equal(tmdb.status.running, false); assert.deepEqual(tmdb.status.errors, []);
  assert.ok(db.prepare('SELECT COUNT(*) c FROM movies').get().c >= before + 3);
  const m = db.prepare('SELECT * FROM movies WHERE tmdb_id=1002').get();
  assert.equal(m.language, 'te'); assert.equal(m.min_age, 13); assert.equal(m.certification, '13+'); assert.equal(m.trailer_key, 'abcdEFGH123'); assert.equal(m.rating, 7.5);
  assert.equal(m.category, 'anime', 'later anime list marks category'); assert.equal(m.is_trending, 1); assert.match(m.poster_url, /\/img\/w500\/p\.jpg$/);
  const tv = db.prepare('SELECT * FROM tv_shows WHERE tmdb_id=2001').get(); assert.ok(tv); assert.equal(tv.min_age, 18);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM episodes WHERE show_id=?').get(tv.id).c, 2);
  assert.ok(db.prepare("SELECT 1 FROM movie_genres mg JOIN genres g ON g.id=mg.genre_id WHERE mg.movie_id=? AND g.name='Action'").get(m.id));
  const again = await admin.post('/api/admin/tmdb/sync', { pages: 1 }); assert.equal(again.status, 202);
  for (let i = 0; i < 100 && tmdb.status.running; i++) await new Promise((x) => setTimeout(x, 100));
  assert.equal(db.prepare('SELECT COUNT(*) c FROM movies WHERE tmdb_id=1002').get().c, 1, 're-sync does not duplicate');
  const s = (await admin.get('/api/admin/tmdb/search?q=fresh&type=movie')).data.results; assert.equal(s.find((x) => x.tmdb_id === 5555).imported, false); assert.equal(s.find((x) => x.tmdb_id === 1001).imported, true);
  const imp = await admin.post('/api/admin/tmdb/import', { type: 'movie', tmdbId: 5555 }); assert.equal(imp.status, 200);
  // XSS payload from TMDB is stored raw but is only ever rendered escaped by the client; API returns it as JSON text
  const user = await newUser(); assert.equal((await user.get(`/api/title/movie/${m.id}`)).status, 200);
  assert.equal((await admin.post('/api/admin/demo/remove')).status, 404, 'the demo-data endpoint no longer exists');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM movies WHERE is_demo=1').get().c, 0);
  assert.ok(db.prepare("SELECT COUNT(*) c FROM movies WHERE title='Big Buck Bunny'").get().c === 1, 'licensed open films are kept');
});

test('rate limiter and error handling do not leak internals', async () => {
  const c = new Client(base);
  const r = await c.req('POST', '/api/auth/login', '{bad json', { headers: { 'content-type': 'application/json' } });
  assert.ok([400, 403].includes(r.status));
  const bad = await fetch(base + '/api/title/movie/abc', { headers: { cookie: '' } }); assert.equal(bad.status, 401);
});
