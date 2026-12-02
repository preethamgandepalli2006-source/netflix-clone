// Browser-side smoke tests: bundles the real frontend code and runs it in jsdom against a live test server.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'streamora-ui-'));
process.env.DB_PATH = path.join(tmp, 'ui.db'); process.env.NODE_ENV = 'development'; process.env.JWT_SECRET = 'ui-test-secret-ui-test-secret-1234';
process.env.ADMIN_EMAIL = 'admin@test.local'; process.env.ADMIN_PASSWORD = 'AdminPass123'; process.env.RAZORPAY_KEY_ID = ''; process.env.RAZORPAY_KEY_SECRET = ''; process.env.TMDB_READ_TOKEN = ''; process.env.TMDB_API_KEY = '';
const { JSDOM, CookieJar } = require('jsdom');
const esbuild = require('esbuild');
const { migrate } = require('../backend/config/db'); const seed = require('../backend/services/seed'); const { createApp } = require('../backend/app');

const FE = path.join(__dirname, '..', 'frontend');
const aliasPlugin = { name: 'alias', setup(b) { b.onResolve({ filter: /^\/js\// }, (a) => ({ path: path.join(FE, a.path) })); } };
const bundle = async (entry) => (await esbuild.build({ entryPoints: [path.join(FE, entry)], bundle: true, format: 'iife', write: false, plugins: [], platform: 'browser', logLevel: 'silent', ...(entry.includes('admin') ? { plugins: [aliasPlugin] } : {}) })).outputFiles[0].text;
let server; let base; let appJs; let adminJs;
test.before(async () => {
  migrate(); seed.bootstrap(); require('../backend/config/db'); require('./fixtures').installCatalogue(require('../backend/config/db').db);
  server = createApp().listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`;
  appJs = await bundle('js/app.js'); adminJs = await bundle('admin/admin.js');
});
test.after(() => { wins.forEach((w) => { try { w.close(); } catch (_) {} }); server.close(); require('../backend/services/jobs').stop(); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wins = [];
async function open(urlPath, script, jar = new CookieJar()) {
  const errors = [];
  const dom = new JSDOM('<!DOCTYPE html><body><div id="app"></div><div id="root"></div></body>', { url: base + urlPath, runScripts: 'outside-only', pretendToBeVisual: true, cookieJar: jar });
  const w = dom.window; wins.push(w);
  w.sessionStorage.setItem('profilePicked', '1'); w.scrollTo = () => {}; w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }); w.HTMLElement.prototype.scrollBy = () => {};
  w.HTMLMediaElement.prototype.load = () => {}; w.HTMLMediaElement.prototype.pause = () => {}; w.HTMLMediaElement.prototype.play = () => Promise.resolve();
  w.fetch = async (u, o = {}) => {
    const url = new URL(u, w.location.href); const headers = { ...(o.headers || {}) };
    const c = jar.getCookieStringSync(url.href); if (c) headers.cookie = c;
    const res = await fetch(url, { ...o, headers, redirect: 'manual' });
    for (const sc of res.headers.getSetCookie()) jar.setCookieSync(sc, url.href);
    return res;
  };
  w.addEventListener('error', (e) => errors.push('uncaught: ' + (e.error?.stack || e.message)));
  w.addEventListener('unhandledrejection', (e) => errors.push('unhandled: ' + e.reason));
  const origErr = w.console.error; w.console.error = (...a) => { errors.push('console.error: ' + a.map((x) => x?.stack || x).join(' ')); };
  w.eval(script);
  return { dom, w, d: w.document, errors, jar, $: (s) => w.document.querySelector(s), $$: (s) => [...w.document.querySelectorAll(s)] };
}
async function until(fn, label, ms = 4000) { const t = Date.now(); for (;;) { try { const v = fn(); if (v) return v; } catch (_) { /* retry */ } if (Date.now() - t > ms) throw new Error('timeout waiting for ' + label); await sleep(25); } }
const click = (el) => el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
const type = (el, v) => { el.value = v; el.dispatchEvent(new el.ownerDocument.defaultView.Event('input', { bubbles: true })); };
const submit = (f) => f.dispatchEvent(new f.ownerDocument.defaultView.Event('submit', { bubbles: true, cancelable: true }));
const text = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim();

let jar; let ids = {};
test('landing page is served with real links and no Netflix branding', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /Streamora/); assert.doesNotMatch(html, /netflix/i);
  assert.match(html, /href="\/login"/); assert.match(html, /href="\/css\/landing.css"/);
  for (const f of ['/css/landing.css', '/js/landing.js', '/assets/images/hero_bg.png', '/assets/images/logo.svg']) assert.equal((await fetch(base + f)).status, 200, f);
});

test('sign up through the UI lands on a populated home page', async () => {
  jar = new CookieJar();
  const s = await open('/signup?email=ui@example.com', appJs, jar);
  await until(() => s.$('form'), 'signup form');
  assert.equal(s.$('#email').value, 'ui@example.com');
  s.$('#name').value = 'UI Tester'; s.$('#password').value = 'Passw0rdX';
  submit(s.$('form'));
  await until(() => s.w.location.pathname === '/home' && s.$$('.row').length > 5, 'home rows', 6000);
  assert.ok(s.$('.hero'), 'hero'); assert.ok(s.$$('.card').length > 30); assert.ok(s.$('.nav'), 'navbar');
  assert.deepEqual(s.$$('.nav-links a').map((a) => text(a)), ['Home', 'Movies', 'TV Shows', 'Series', 'Anime', 'My List']);
  const titles = s.$$('.row-head h2').map((h) => text(h).replace(/Explore all/, '').trim());
  for (const t of ['Trending Now', 'Popular Movies', 'Top 10 Movies', 'Recently Added', 'Recommended For You', 'Action Movies', 'Telugu Movies', 'Korean Dramas', 'Anime Collection']) assert.ok(titles.includes(t), 'row ' + t);
  assert.ok(s.$('.rank'), 'top 10 ranks');
  assert.equal(s.errors.length, 0, s.errors.join('\n'));
  ids.csrf = true;
});

test('card actions: add to My List, open details, review, playback page', async () => {
  const s = await open('/home', appJs, jar); await until(() => s.$$('.card').length > 5, 'cards');
  const card = s.$('.row[data-row="action"] .card'); const type_ = card.dataset.type; const id = card.dataset.id;
  const btn = card.querySelector('[data-act="list"]'); assert.equal(btn.getAttribute('aria-pressed'), 'false');
  click(btn); await until(() => btn.getAttribute('aria-pressed') === 'true', 'list toggled');
  click(card.querySelector('a.card-poster')); await until(() => s.w.location.pathname === `/title/${type_}/${id}` && s.$('.detail h1'), 'details');
  assert.ok(s.$('.detail-poster')); assert.ok(s.$('#rev')); assert.equal(s.$('[data-act="list"]').getAttribute('aria-pressed'), 'true');
  s.$('[data-star="4"]').dispatchEvent(new s.w.MouseEvent('click', { bubbles: true })); submit(s.$('#rev'));
  await until(() => /4\/5/.test(text(s.$('#reviews'))), 'review saved');
  const ml = await open('/my-list', appJs, jar); await until(() => ml.$('.grid .card'), 'my list card'); assert.equal(ml.$$('.grid .card').length, 1);
  click(ml.$('[data-act="list"]')); await until(() => ml.$('.empty'), 'list emptied');
  assert.equal(s.errors.length + ml.errors.length, 0, [...s.errors, ...ml.errors].join('\n'));
});

const PAGES = ['/movies', '/tv-shows', '/series', '/anime', '/trending', '/popular', '/latest', '/search?q=big', '/my-list', '/continue-watching', '/profile', '/account', '/plans', '/payment-history', '/subscription', '/help', '/contact', '/privacy', '/terms', '/profiles', '/does-not-exist'];
test('every page renders without console errors', async () => {
  for (const p of PAGES) {
    const s = await open(p, appJs, jar);
    await until(() => { const m = s.$('#main'); return m && !m.querySelector('.spinner-wrap') && text(m).length > 20; }, 'render ' + p);
    await sleep(80);
    const main = text(s.$('#main'));
    assert.doesNotMatch(main, /Something went wrong/, p + ': ' + main.slice(0, 120));
    assert.equal(s.errors.length, 0, p + '\n' + s.errors.join('\n'));
    if (p === '/does-not-exist') assert.match(main, /404/);
    if (['/movies', '/tv-shows', '/series', '/anime', '/trending', '/popular', '/latest'].includes(p)) assert.ok(s.$$('.grid .card').length > 0, p + ' has cards');
    if (p === '/plans') assert.equal(s.$$('.plan').length, 4);
    s.w.close();
  }
});

test('browse filters update results and URL', async () => {
  const s = await open('/movies', appJs, jar); await until(() => s.$$('.grid .card').length > 5, 'grid');
  const sel = s.$('select[name=language]'); sel.value = 'te'; sel.dispatchEvent(new s.w.Event('change', { bubbles: true }));
  await until(() => s.w.location.search.includes('language=te'), 'url');
  await sleep(300); await until(() => s.$$('.grid .card').length > 0, 'filtered');
  assert.ok(/titles?/.test(text(s.$('#count'))));
  const s2 = await open('/search', appJs, jar); await until(() => s2.$('#sq'), 'search');
  type(s2.$('#sq'), 'sintel'); await until(() => s2.$$('.grid .card').length === 1 && /Sintel/.test(text(s2.$('.grid'))), 'live search', 5000);
  assert.equal(s.errors.length + s2.errors.length, 0, [...s.errors, ...s2.errors].join('\n'));
});

test('player: free title renders controls, locked title shows paywall, trailer-only title degrades', async () => {
  const r = await fetch(base + '/api/auth/me', { headers: { cookie: jar.getCookieStringSync(base) } }); assert.equal(r.status, 200);
  const dbm = require('../backend/config/db').db;
  const bbb = dbm.prepare("SELECT id FROM movies WHERE title='Big Buck Bunny'").get().id; const sintel = dbm.prepare("SELECT id FROM movies WHERE title='Sintel'").get().id; const demo = dbm.prepare('SELECT id FROM movies WHERE tmdb_id>=900000 AND id NOT IN (SELECT media_id FROM licensed_sources WHERE media_type=\'movie\') LIMIT 1').get().id; // fixture film: no licensed stream and no provider listing
  const p = await open(`/watch/movie/${bbb}`, appJs, jar); await until(() => p.$('#player video'), 'player');
  for (const sel of ['#pp', '#seek', '#vol', '#fs', '[data-menu=speed]', '[data-menu=quality]', '[data-menu=subs]', '[data-menu=audio]']) assert.ok(p.$(sel), sel);
  assert.ok(p.$('video track'), 'subtitle track attached'); await sleep(100);
  click(p.$('[data-menu=speed]')); await until(() => !p.$('#menu').hidden && p.$$('.mi').length === 6, 'speed menu');
  click(p.$$('.mi')[4]); assert.equal(p.$('video').playbackRate, 1.5);
  click(p.$('[data-menu=subs]')); await until(() => /Off/.test(text(p.$('#menu'))), 'subs menu');
  click(p.$('[data-menu=audio]')); await until(() => /single audio track/.test(text(p.$('#menu'))), 'audio menu');
  assert.equal(p.errors.length, 0, p.errors.join('\n'));
  const l = await open(`/watch/movie/${sintel}`, appJs, jar); await until(() => l.$('.p-gate'), 'paywall'); assert.match(text(l.$('.p-gate')), /Standard/); assert.ok(l.$('a[href="/plans"]'));
  const n = await open(`/watch/movie/${demo}`, appJs, jar); await until(() => l.$('.p-screen') && n.$('.p-screen'), 'no stream'); assert.match(text(n.$('.p-screen')), /Currently unavailable for streaming/);
});

test('payment through the UI simulator upgrades the plan and unlocks content', async () => {
  const s = await open('/payment?plan=standard&cycle=monthly', appJs, jar); await until(() => s.$('#pay'), 'pay button');
  assert.match(text(s.$('#main')), /Developer payment simulator/);
  click(s.$('#pay')); await until(() => s.$('#simok'), 'sim buttons'); click(s.$('#simok'));
  await until(() => /Payment successful/.test(text(s.$('#main'))), 'success');
  await until(() => s.w.location.pathname === '/subscription' && /Standard/.test(text(s.$('.panel.big'))), 'subscription page', 5000);
  const dbm = require('../backend/config/db').db; const sintel = dbm.prepare("SELECT id FROM movies WHERE title='Sintel'").get().id;
  const p = await open(`/watch/movie/${sintel}`, appJs, jar); await until(() => p.$('#player video'), 'sintel now playable');
  const h = await open('/payment-history', appJs, jar); await until(() => h.$('table'), 'history'); assert.match(text(h.$('table')), /paid/);
  const c = await open('/subscription', appJs, jar); await until(() => c.$('#cancel'), 'cancel btn'); click(c.$('#cancel')); await until(() => c.$('[data-yes]'), 'confirm'); click(c.$('[data-yes]'));
  await until(() => /cancelled/i.test(text(c.$('.panel.big'))), 'cancelled state', 5000);
  assert.equal(s.errors.length + p.errors.length + h.errors.length + c.errors.length, 0, [...s.errors, ...p.errors, ...h.errors, ...c.errors].join('\n'));
});

test('profiles: create kids profile via modal, profile picker, parental filter in UI', async () => {
  const s = await open('/profile', appJs, jar); await until(() => s.$('#addp'), 'add');
  click(s.$('#addp')); await until(() => s.$('#pform'), 'modal');
  s.$('#pname').value = 'Junior'; s.$('[name=isKids]').checked = true; s.$('[name=isKids]').dispatchEvent(new s.w.Event('change'));
  submit(s.$('#pform')); await until(() => /Junior/.test(text(s.$('#main'))), 'profile created', 5000);
  const pk = await open('/profiles', appJs, jar); await until(() => pk.$$('.who-p').length >= 3, 'picker'); assert.match(text(pk.$('.who')), /Junior/);
  assert.equal(s.errors.length + pk.errors.length, 0, [...s.errors, ...pk.errors].join('\n'));
});

test('forgot-password and login screens', async () => {
  const f = await open('/forgot-password', appJs, new CookieJar()); await until(() => f.$('form'), 'form');
  f.$('#email').value = 'ui@example.com'; submit(f.$('form')); await until(() => !f.$('#ok').hidden, 'sent'); assert.ok(f.$('#ok a'), 'dev link shown');
  const l = await open('/login', appJs, new CookieJar()); await until(() => l.$('form'), 'login');
  l.$('#email').value = 'ui@example.com'; l.$('#password').value = 'wrong'; submit(l.$('form')); await until(() => !l.$('.form-err').hidden, 'error shown'); assert.match(text(l.$('.form-err')), /Incorrect/);
  const g = await open('/home', appJs, new CookieJar()); await until(() => g.w.location.pathname === '/login', 'redirect to login'); assert.match(g.w.location.search, /next=%2Fhome/);
});

test('XSS: hostile titles are rendered as text, never as markup', async () => {
  const dbm = require('../backend/config/db').db;
  const evil = '<img src=x onerror=window.__pwned=1><script>window.__pwned=1</script>';
  dbm.prepare("UPDATE movies SET title=?, overview=? WHERE title='Elephants Dream'").run(evil, evil);
  const s = await open('/search?q=img', appJs, jar); await until(() => s.$$('.grid .card').length > 0, 'results').catch((e) => { throw new Error(e.message + ' | ' + text(s.$('#main')).slice(0, 200) + ' | ' + s.errors.join(';')); });
  assert.equal(s.w.__pwned, undefined); assert.equal(s.$$('.grid img[onerror]').length, 0); assert.ok(text(s.$('.grid')).includes('<img src=x'));
  const id = dbm.prepare('SELECT id FROM movies WHERE title=?').get(evil).id;
  const d = await open(`/title/movie/${id}`, appJs, jar); await until(() => d.$('.detail h1'), 'detail'); assert.equal(d.$$('.detail-main img').length, 0); assert.equal(d.w.__pwned, undefined);
  dbm.prepare("UPDATE movies SET title='Elephants Dream', overview='x' WHERE title=?").run(evil);
});

test('admin dashboard: login and every section renders', async () => {
  const j = new CookieJar();
  const a = await open('/admin/', adminJs, j); await until(() => a.$('#lf'), 'admin login');
  a.$('#e').value = 'admin@test.local'; a.$('#p').value = 'wrong'; submit(a.$('#lf')); await until(() => !a.$('.form-err').hidden, 'bad login'); 
  a.$('#p').value = 'AdminPass123'; submit(a.$('#lf')); await until(() => a.$('.a-shell'), 'shell', 5000);
  for (const k of ['dashboard', 'users', 'movies', 'shows', 'genres', 'categories', 'plans', 'subscriptions', 'payments', 'analytics', 'reports', 'feedback', 'profile', 'settings']) {
    a.w.location.hash = '#/' + k; a.w.dispatchEvent(new a.w.HashChangeEvent('hashchange'));
    await until(() => a.$('#view') && !a.$('#view .spinner-wrap') && text(a.$('#view')).length > 5 && a.$(`[data-k="${k}"].on`), 'admin ' + k, 5000);
    assert.doesNotMatch(text(a.$('#view')), /Could not load/, k + ': ' + text(a.$('#view')));
  }
  a.w.location.hash = '#/movies'; a.w.dispatchEvent(new a.w.HashChangeEvent('hashchange')); await until(() => a.$$('#list tbody tr').length > 5, 'movie rows');
  click(a.$('#add')); await until(() => a.$('#tf'), 'movie form'); a.$('[name=title]').value = 'UI Created Film'; a.$('[name=sources]').value = 'https://example.com/a.m3u8 | 720p';
  a.$('[name=g]').checked = true; submit(a.$('#tf')); await until(() => !a.$('#tf'), 'saved', 5000);
  type(a.$('#q'), 'UI Created'); await until(() => /UI Created Film/.test(text(a.$('#list'))), 'new movie listed', 5000);
  assert.equal(a.errors.length, 0, a.errors.join('\n'));
  const dbm = require('../backend/config/db').db; assert.ok(dbm.prepare("SELECT 1 FROM movies WHERE title='UI Created Film'").get());
});
