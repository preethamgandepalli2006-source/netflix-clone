import { html, raw, api, qs, qsa, toast, debounce, avatar, ic, fmt, cached, esc } from './lib.js';
import { state, navigate, setHandler, match } from './router.js';
import { installGlobalHandlers, spinner, errorBox } from './ui.js';
import { openSearch } from './search-overlay.js';

// path pattern -> [module, layout, requiresAuth]
const ROUTES = [
  ['/login', 'auth', 'public', false], ['/signup', 'auth', 'public', false], ['/forgot-password', 'auth', 'public', false], ['/reset-password', 'auth', 'public', false],
  ['/help', 'info', 'public', false], ['/contact', 'info', 'public', false], ['/privacy', 'info', 'public', false], ['/terms', 'info', 'public', false],
  ['/profiles', 'account', 'bare', true],
  ['/home', 'home', 'app', true],
  ['/movies', 'browse', 'app', true], ['/tv-shows', 'browse', 'app', true], ['/series', 'browse', 'app', true], ['/anime', 'browse', 'app', true],
  ['/trending', 'browse', 'app', true], ['/popular', 'browse', 'app', true], ['/latest', 'browse', 'app', true],
  ['/title/:type/:id', 'details', 'app', true], ['/search', 'search', 'app', true],
  ['/my-list', 'library', 'app', true], ['/continue-watching', 'library', 'app', true],
  ['/watch/:type/:id', 'player', 'bare', true],
  ['/profile', 'account', 'app', true], ['/account', 'account', 'app', true],
  ['/plans', 'billing', 'app', true], ['/payment', 'billing', 'app', true], ['/payment-history', 'billing', 'app', true], ['/subscription', 'billing', 'app', true],
];
const NAV = [['Home', '/home'], ['Movies', '/movies'], ['TV Shows', '/tv-shows'], ['Series', '/series'], ['Anime', '/anime'], ['My List', '/my-list']];
const root = qs('#app');
let cleanup = null; let token = 0;

export async function loadSession() {
  try {
    const s = await api.get('/auth/me');
    state.user = s.user; state.profiles = s.profiles; state.plan = s.plan; state.unread = s.unreadNotifications;
    const saved = Number(localStorage.getItem('profileId'));
    state.profile = s.profiles.find((p) => p.id === saved) || null;
    if (!state.profile && s.profiles.length === 1) { state.profile = s.profiles[0]; localStorage.setItem('profileId', state.profile.id); }
    if (!state.profile && s.profiles.length) state.profile = s.profiles[0];
  } catch (e) { if (e.status !== 401) console.error(e); state.user = null; state.profiles = []; state.profile = null; state.plan = null; }
  return state.user;
}
export const setSession = (s) => { state.user = s.user; state.profiles = s.profiles; state.plan = s.plan; state.unread = s.unreadNotifications || 0; const saved = Number(localStorage.getItem('profileId')); state.profile = s.profiles.find((p) => p.id === saved) || s.profiles[0] || null; if (state.profile) localStorage.setItem('profileId', state.profile.id); };

function resolve(path) {
  for (const [pattern, mod, layout, auth] of ROUTES) { const params = match(pattern, path); if (params) return { mod, layout, auth, params }; }
  return null;
}

const logo = html`<a class="logo" href="/home" data-link aria-label="Streamora home"><img src="/assets/images/logo.svg" alt="Streamora" width="150" height="34"></a>`;

function navbar(path) {
  const p = state.profile;
  return html`<header class="nav" id="nav">
    <div class="nav-in">
      <button class="nav-burger" id="burger" aria-label="Menu" aria-expanded="false" aria-controls="navlinks"><span></span><span></span><span></span></button>
      ${logo}
      <nav class="nav-links" id="navlinks" aria-label="Primary">${NAV.map(([l, h]) => html`<a href="${h}" data-link class="${path === h ? 'on' : ''}" ${path === h ? raw('aria-current="page"') : ''}>${l}</a>`)}</nav>
      <div class="nav-right">
        <div class="nav-search" id="navsearch">
          <button class="icon-btn" id="searchbtn" aria-label="Search" aria-expanded="false">${ic('search')}</button>
        </div>
        <div class="dd" id="notifdd">
          <button class="icon-btn" id="notifbtn" aria-label="Notifications" aria-expanded="false">${ic('bell')}${state.unread ? html`<span class="dot">${state.unread > 9 ? '9+' : state.unread}</span>` : ''}</button>
          <div class="dd-menu notif" id="notifmenu" hidden></div>
        </div>
        <div class="dd" id="userdd">
          <button class="user-btn" id="userbtn" aria-label="Account menu" aria-expanded="false">${p ? avatar(p.avatar, p.name, 'sm') : ''}<span class="caret"></span></button>
          <div class="dd-menu" id="usermenu" hidden>
            <div class="dd-sec">${state.profiles.map((x) => html`<button class="dd-item" data-switch="${x.id}">${avatar(x.avatar, x.name, 'xs')}<span>${x.name}</span>${x.id === p?.id ? html`<small>Current</small>` : ''}</button>`)}<a class="dd-item" href="/profiles" data-link>Manage profiles</a></div>
            <div class="dd-sec"><a class="dd-item" href="/profile" data-link>Profile</a><a class="dd-item" href="/account" data-link>Account settings</a><a class="dd-item" href="/subscription" data-link>Subscription <small>${state.plan?.code ? state.plan.code[0].toUpperCase() + state.plan.code.slice(1) : ''}</small></a><a class="dd-item" href="/payment-history" data-link>Payment history</a><a class="dd-item" href="/continue-watching" data-link>Continue watching</a><a class="dd-item" href="/help" data-link>Help center</a>${state.user?.role === 'admin' ? html`<a class="dd-item" href="/admin">Admin dashboard</a>` : ''}</div>
            <div class="dd-sec"><button class="dd-item" id="logout">Sign out of Streamora</button></div>
          </div>
        </div>
      </div>
    </div>
  </header>`;
}

export const footer = html`<footer class="footer"><div class="footer-in">
  <div class="foot-brand"><img src="/assets/images/logo.svg" alt="Streamora" width="140" height="32"><p>Movies, shows, series and anime - anywhere you are.</p></div>
  <div class="foot-cols">
    <div><h4>Browse</h4><a href="/movies" data-link>Movies</a><a href="/tv-shows" data-link>TV Shows</a><a href="/series" data-link>Web Series</a><a href="/anime" data-link>Anime</a></div>
    <div><h4>Account</h4><a href="/profile" data-link>Profile</a><a href="/account" data-link>Settings</a><a href="/plans" data-link>Plans</a><a href="/payment-history" data-link>Payments</a></div>
    <div><h4>Support</h4><a href="/help" data-link>Help Center</a><a href="/contact" data-link>Contact Us</a><a href="/privacy" data-link>Privacy Policy</a><a href="/terms" data-link>Terms &amp; Conditions</a></div>
  </div>
  <p class="copy">&copy; ${new Date().getFullYear()} Streamora. Metadata and artwork provided by TMDB where available. This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
</div></footer>`;

function publicHeader() {
  return html`<header class="pub-head">${html`<a class="logo" href="${state.user ? '/home' : '/'}" ${state.user ? raw('data-link') : ''}><img src="/assets/images/logo.svg" alt="Streamora" width="150" height="34"></a>`}<div>${state.user ? html`<a class="btn sm primary" href="/home" data-link>Go to app</a>` : html`<a class="btn sm primary" href="/login" data-link>Sign In</a>`}</div></header>`;
}

function bindNav() {
  const nav = qs('#nav'); if (!nav) return;
  const onScroll = () => nav.classList.toggle('solid', scrollY > 20);
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  const prevClean = cleanup; cleanup = () => { removeEventListener('scroll', onScroll); prevClean?.(); };
  const burger = qs('#burger'); burger.onclick = () => { const o = nav.classList.toggle('open'); burger.setAttribute('aria-expanded', o); };
  const dd = (btnId, menuId) => { const b = qs(btnId); const m = qs(menuId); b.onclick = (e) => { e.stopPropagation(); const open = m.hidden; closeMenus(); m.hidden = !open; b.setAttribute('aria-expanded', open); if (open) b.dispatchEvent(new CustomEvent('opened')); }; return b; };
  const closeMenus = () => { qsa('.dd-menu').forEach((m) => { m.hidden = true; }); qsa('.dd > button').forEach((b) => b.setAttribute('aria-expanded', 'false')); };
  document.addEventListener('click', closeMenus, { once: false }); const rm = () => document.removeEventListener('click', closeMenus); const c2 = cleanup; cleanup = () => { rm(); c2?.(); };
  dd('#userbtn', '#usermenu'); const nb = dd('#notifbtn', '#notifmenu');
  qs('#usermenu').onclick = (e) => e.stopPropagation(); qs('#notifmenu').onclick = (e) => e.stopPropagation();
  qs('#logout').onclick = async () => { try { await api.post('/auth/logout'); } catch (_) {} state.user = null; localStorage.removeItem('profileId'); sessionStorage.removeItem('profilePicked'); navigate('/login'); };
  qsa('[data-switch]').forEach((b) => { b.onclick = () => { localStorage.setItem('profileId', b.dataset.switch); sessionStorage.setItem('profilePicked', '1'); state.profile = state.profiles.find((p) => p.id === Number(b.dataset.switch)); navigate('/home'); }; });
  nb.addEventListener('opened', async () => {
    const m = qs('#notifmenu'); m.innerHTML = '<p class="muted pad">Loading...</p>';
    try {
      const r = await api.get('/notifications');
      m.innerHTML = html`<div class="dd-head"><strong>Notifications</strong>${r.unread ? html`<button class="link" id="readall">Mark all read</button>` : ''}</div>${r.items.length ? r.items.map((n) => html`<a class="notif-item ${n.isRead ? '' : 'unread'}" href="${n.link || '#'}" data-link data-nid="${n.id}"><strong>${n.title}</strong><span>${n.body}</span><small>${fmt.ago(n.createdAt)}</small></a>`) : html`<p class="muted pad">You're all caught up.</p>`}`.s;
      qs('#readall')?.addEventListener('click', async () => { await api.post('/notifications/read-all'); state.unread = 0; qs('.dot', nb)?.remove(); qsa('.notif-item').forEach((n) => n.classList.remove('unread')); qs('#readall').remove(); });
      qsa('[data-nid]', m).forEach((a) => a.addEventListener('click', () => { api.post(`/notifications/${a.dataset.nid}/read`).catch(() => {}); closeMenus(); }));
    } catch (e) { m.innerHTML = `<p class="muted pad">${esc(e.message)}</p>`; }
  });
  // search: full-screen overlay (button, "/" shortcut)
  qs('#searchbtn').onclick = (e) => { e.stopPropagation(); openSearch(); };
  document.addEventListener('keydown', (e) => { if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !e.target.isContentEditable) { e.preventDefault(); openSearch(); } });
}

async function render() {
  const my = ++token;
  cleanup?.(); cleanup = null;
  const path = location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/') { location.replace('/'); return; }
  if (!state.ready) { await loadSession(); state.ready = true; }
  const r = resolve(path);
  if (r?.auth && !state.user) { navigate('/login?next=' + encodeURIComponent(location.pathname + location.search), { replace: true }); return; }
  if (r?.layout === 'public' && r.mod === 'auth' && state.user && path !== '/reset-password') { navigate('/home', { replace: true }); return; }
  if (state.user && r?.layout === 'app' && state.profiles.length > 1 && !sessionStorage.getItem('profilePicked')) { navigate('/profiles?next=' + encodeURIComponent(location.pathname + location.search), { replace: true }); return; }
  if (!state.meta) { try { state.meta = await cached('/meta', 300000); } catch (_) { state.meta = { genres: [], languages: [], years: [], categories: [] }; } }
  const layout = r ? r.layout : (state.user ? 'app' : 'public');
  const shell = layout === 'app' ? html`${navbar(path)}${state.meta?.announcement ? html`<div class="announce" role="note">${state.meta.announcement}</div>` : ''}<main id="main" tabindex="-1">${spinner()}</main>${footer}` : layout === 'bare' ? html`<main id="main" tabindex="-1">${spinner()}</main>` : html`${publicHeader()}<main id="main" class="pub" tabindex="-1">${spinner()}</main>${footer}`;
  root.innerHTML = shell.s; document.body.className = 'layout-' + layout;
  if (layout === 'app') bindNav();
  const main = qs('#main');
  try {
    if (!r) { const m = await import('./pages/info.js'); return await mountPage(m.notFound(), main, my); }
    const mod = await import(`./pages/${r.mod}.js`);
    const ctx = { path, params: r.params, state, navigate, load: render, onCleanup: (fn) => { const p = cleanup; cleanup = () => { fn(); p?.(); }; } };
    const page = await mod.default(ctx);
    if (my !== token) return;
    await mountPage(page, main, my);
  } catch (e) {
    if (my !== token) return;
    console.error(e);
    if (e.status === 401) { state.user = null; navigate('/login', { replace: true }); return; }
    main.innerHTML = errorBox(e.status === 403 || e.status === 404 ? e.message : 'We could not load this page. Please try again.').s;
    qs('[data-retry]', main)?.addEventListener('click', render);
  }
}
async function mountPage(page, main, my) {
  if (my !== token) return;
  document.title = (page.title ? page.title + ' - ' : '') + 'Streamora';
  main.innerHTML = page.view.s;
  main.focus({ preventScroll: true }); if (!page.keepScroll) scrollTo(0, 0);
  await page.mount?.(main);
}

installGlobalHandlers();
setHandler(render);
addEventListener('popstate', render);
render();
