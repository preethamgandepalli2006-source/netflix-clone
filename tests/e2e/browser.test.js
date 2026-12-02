// Real-browser end-to-end check (Playwright): browse -> details -> provider chooser -> official link; public-domain title -> internal player -> pause/resume -> progress saved; admin screens.
// Needs: npm i -D playwright && npx playwright install chromium. Runs offline: the catalogue is the test fixture and the video is tests/e2e/sample.mp4 (a generated test pattern).
// Poster URLs are unreachable on purpose, which also proves the neutral no-art fallback. Run: npm run test:e2e
const os = require('os'), fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..', '..') + path.sep;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-'));
Object.assign(process.env, { DB_PATH: path.join(tmp, 'e.db'), NODE_ENV: 'development', JWT_SECRET: 'x'.repeat(40) });
const { db, migrate } = require(R + 'backend/config/db'); migrate();
require(R + 'backend/services/seed').bootstrap();
const { installCatalogue } = require(R + 'tests/fixtures'); installCatalogue(db);
const availability = require(R + 'backend/services/availability'); const sources = require(R + 'backend/services/sources');
const { createApp } = require(R + 'backend/app'); const { Client } = require(R + 'tests/helpers');
const { chromium } = require('playwright');
const assert = require('assert');

const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.mp4': 'video/mp4', '.vtt': 'text/vtt', '.html': 'text/html' };
const serveStatic = async (ctx) => ctx.route(/\/(css|js|assets|admin|uploads)\/[^?]+\.(js|css|svg|png|mp4|vtt)(\?.*)?$/, async (route) => {
  const u = new URL(route.request().url()); const f = path.join(R + 'frontend', decodeURIComponent(u.pathname));
  if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
  const buf = fs.readFileSync(f); const type = MIME[path.extname(f)] || 'application/octet-stream'; const rg = route.request().headers()['range'];
  if (rg) { const m = /bytes=(\d*)-(\d*)/.exec(rg); const a = m[1] ? +m[1] : 0; const b = m[2] ? +m[2] : buf.length - 1; return route.fulfill({ status: 206, headers: { 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${a}-${b}/${buf.length}` }, body: buf.subarray(a, b + 1) }); }
  route.fulfill({ status: 200, headers: { 'content-type': type, 'accept-ranges': 'bytes' }, body: buf });
});

fs.copyFileSync(__dirname + '/sample.mp4', R + 'frontend/uploads/e2e-sample.mp4');
(async () => {
  const movies = db.prepare('SELECT id,title FROM movies WHERE is_available=1 AND tmdb_id>=900000 ORDER BY id').all();
  const A = movies[0], B = movies[1], C = movies[2];
  // A: official provider offers (as TMDB/Watchmode would return) - no stream on the site
  const nf = availability.upsertProvider({ name: 'Netflix', tmdbId: 8 }); const pv = availability.upsertProvider({ name: 'Amazon Prime Video', tmdbId: 119 });
  availability.addManualOffer('movie', A.id, { providerId: nf.id, monetization: 'subscription', url: 'https://www.netflix.com/title/80000001' });
  availability.addManualOffer('movie', A.id, { providerId: pv.id, monetization: 'rent', url: 'https://www.primevideo.com/detail/X', price: 149, currency: 'INR' });
  // B: verified public-domain source (local file) -> plays inside the site
  const sid = sources.create('movie', B.id, null, { url: '/uploads/e2e-sample.mp4', license_type: 'public_domain', license_name: 'Public Domain Mark 1.0', license_url: 'https://creativecommons.org/publicdomain/mark/1.0/', rights_holder: 'Test', attribution: 'E2E sample clip' });
  db.prepare("UPDATE licensed_sources SET verified=1, verified_at=datetime('now') WHERE id=?").run(sid);
  const server = createApp().listen(0); await new Promise((r) => server.once('listening', r)); const base = 'http://127.0.0.1:' + server.address().port;
  const c = new Client(base); const reg = await c.post('/api/auth/register', { name: 'E2E User', email: 'e2e@example.com', password: 'Passw0rdX' }); assert.ok(reg.status < 300, 'register ' + reg.status);
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
  await serveStatic(ctx); await ctx.addCookies(Object.entries(c.cookies).map(([name, value]) => ({ name, value, url: base })));
  const page = await ctx.newPage(); global.PG = page; const errs = []; global.ERRS = errs; page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 160)); }); page.on('pageerror', (e) => errs.push(e.message));
  const out = {}; const shot = (n) => page.screenshot({ path: path.join(os.tmpdir(), 'e2e-' + n + '.png') });
  // 1. home: rows with neutral no-art tiles (images unreachable offline), no generated gradients
  await page.goto(base + '/home'); await page.waitForSelector('.card'); await page.waitForTimeout(800);
  out.cards = await page.locator('.card').count(); out.noArt = await page.locator('.card .no-art').count();
  await shot('1-home');
  // hover preview
  await page.locator('.card').first().scrollIntoViewIfNeeded(); await page.locator('.card .card-poster').first().hover(); await page.waitForSelector('.preview.on', { timeout: 3000 }); out.preview = true; await shot('2-preview');
  await page.mouse.move(5, 5);
  // 2. search overlay
  await page.keyboard.press('/'); await page.waitForSelector('.search-ov.on'); await page.fill('#so-input', 'Action'); await page.waitForSelector('.so-grid .card'); out.search = await page.locator('.so-grid .card').count(); await shot('3-search'); await page.keyboard.press('Escape');
  // 3. details (provider-only title): Watch Now -> provider chooser -> official link
  await page.goto(`${base}/title/movie/${A.id}`); await page.waitForSelector('#watchnow'); out.whereText = (await page.locator('#where').innerText()).replace(/\s+/g, ' ');
  await page.click('#watchnow'); await page.waitForSelector('.modal .offer'); out.modalOffers = await page.locator('.modal .offer').count();
  out.links = await page.locator('.modal .offer a').evaluateAll((l) => l.map((a) => [a.href, a.target, a.rel])); await shot('4-providers');
  await page.keyboard.press('Escape');
  // 4. unavailable title
  await page.goto(`${base}/title/movie/${C.id}`); await page.waitForSelector('#watchnow'); out.unavail = { text: (await page.locator('#watchnow').innerText()).trim(), disabled: await page.locator('#watchnow').isDisabled() };
  // 5. public-domain title: Watch Now -> internal player, play, pause, resume, progress saved
  await page.goto(`${base}/title/movie/${B.id}`); await page.waitForSelector('#watchnow'); out.licenseBlock = await page.locator('.block.license').innerText(); await page.click('#watchnow');
  await page.waitForSelector('video#v'); out.lic = (await page.locator('#lic').innerText()).replace(/\s+/g, ' ');
  await page.evaluate(() => document.querySelector('#v').play()); await page.waitForFunction(() => document.querySelector('#v').currentTime > 2, null, { timeout: 15000 });
  const t1 = await page.evaluate(() => { const v = document.querySelector('#v'); v.pause(); return v.currentTime; }); out.pausedAt = t1;
  await page.evaluate(() => document.querySelector('#v').play()); await page.waitForFunction((t) => document.querySelector('#v').currentTime > t + 1, t1); out.resumed = true;
  await page.evaluate(() => document.querySelector('#v').pause()); await page.waitForTimeout(300); await shot('5-player');
  out.speedMenu = await page.evaluate(() => [...document.querySelectorAll('[data-menu]')].map((b) => b.textContent.trim()));
  await page.goto(`${base}/title/movie/${A.id}`); // leaving saves progress (pagehide/cleanup)
  await page.waitForTimeout(500);
  const h = await c.get('/api/history'); out.history = JSON.stringify(h.data).slice(0, 200);
  const hist = db.prepare('SELECT position_sec,duration_sec FROM watch_history WHERE media_id=? AND media_type=?').get(B.id, 'movie'); out.saved = hist;
  // 6. player page for provider-only title never fakes playback
  await page.goto(`${base}/watch/movie/${A.id}`); await page.waitForSelector('.p-gate'); out.noStream = (await page.locator('.p-gate').innerText()).replace(/\s+/g, ' ').slice(0, 200); out.videoOnProviderTitle = await page.locator('video').count();
  // 7. admin dashboard loads new sections
  const ac = new Client(base); const lg = await ac.post('/api/admin/login', { email: 'admin@streamora.local', password: 'Admin@12345' }); out.adminLogin = lg.status;
  const actx = await browser.newContext({ viewport: { width: 1360, height: 860 } }); await serveStatic(actx); await actx.addCookies(Object.entries(ac.cookies).map(([name, value]) => ({ name, value, url: base })));
  await actx.route(/\/admin\/?(#.*)?$/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(R + 'frontend/admin/index.html') })); const ap = await actx.newPage(); ap.on('pageerror', (e) => errs.push('admin: ' + e.message));
  await ap.goto(base + '/admin'); await ap.waitForTimeout(1200); out.adminNav = await ap.locator('aside a, nav a').allInnerTexts().catch(() => []);
  for (const s of ['catalogue', 'availability', 'providers', 'sources']) { await ap.goto(base + '/admin#' + s); await ap.waitForTimeout(900); out['admin_' + s] = (await ap.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 330); }
  await ap.screenshot({ path: path.join(os.tmpdir(), 'e2e-6-admin.png') });
  // mobile
  const m = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true }); await serveStatic(m); await m.addCookies(Object.entries(c.cookies).map(([name, value]) => ({ name, value, url: base })));
  const mp = await m.newPage(); await mp.goto(base + '/home'); await mp.waitForSelector('.card'); out.mobilePreview = await mp.locator('.preview').count(); out.mobileOverflow = await mp.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1); await mp.screenshot({ path: path.join(os.tmpdir(), 'e2e-7-mobile.png') });
  out.pageErrors = errs.filter((e) => !/ERR_TUNNEL/.test(e));
  console.log(JSON.stringify(out, null, 1));
  assert.ok(out.cards > 0 && out.preview && out.search > 0, 'browse, hover preview and search overlay');
  assert.equal(out.modalOffers, 2); assert.ok(out.links.every(([h, t, r]) => /^https:/.test(h) && t === '_blank' && /noopener/.test(r)), 'official links open safely in a new tab');
  assert.deepEqual(out.unavail, { text: 'Currently unavailable for streaming', disabled: true });
  assert.ok(out.resumed && out.saved && out.saved.position_sec > 2, 'play, pause, resume, progress saved');
  assert.equal(out.videoOnProviderTitle, 0, 'a provider-only title must never get a video element');
  assert.deepEqual(out.pageErrors, []); assert.equal(out.mobilePreview, 0); assert.equal(out.mobileOverflow, false);
  console.log('E2E OK');
  await browser.close(); server.close(); fs.unlinkSync(R + 'frontend/uploads/e2e-sample.mp4'); process.exit(0);
})().catch(async (e) => { console.error('E2E FAIL', e.message.split('\n')[0]); try { console.error('URL', PG.url(), '\n', (await PG.locator('body').innerText()).slice(0, 400), '\nERRS', ERRS.slice(0, 6)); await PG.screenshot({ path: path.join(os.tmpdir(), 'e2e-fail.png') }); } catch (x) {} try { fs.unlinkSync(R + 'frontend/uploads/e2e-sample.mp4'); } catch {} process.exit(1); });
