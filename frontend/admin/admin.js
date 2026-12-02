import { html, raw, esc, api, qs, qsa, toast, fmt, cached, ic, debounce } from '/js/lib.js';
import { openModal, confirmDialog, options, pager } from '/js/ui.js';

const root = qs('#root'); let me = null; let meta = null;
const NAV = [['dashboard', 'Dashboard'], ['users', 'Users'], ['sep', 'Catalogue'], ['catalogue', 'Catalogue sync'], ['movies', 'Movies'], ['shows', 'TV Shows'], ['availability', 'Streaming availability'], ['providers', 'Providers'], ['sources', 'Licensed & public domain'], ['genres', 'Genres'], ['categories', 'Categories'], ['sep', 'Business'], ['plans', 'Subscription plans'], ['subscriptions', 'Subscriptions'], ['payments', 'Payments'], ['sep', 'Insights'], ['analytics', 'Analytics'], ['reports', 'Reports'], ['feedback', 'User feedback'], ['sep', 'System'], ['profile', 'Admin profile'], ['settings', 'Settings']];
const CERTS = [['U', 'U (all ages)'], ['7+', '7+'], ['13+', '13+'], ['16+', '16+'], ['A', 'A (adults)']];
const ACCESS = [['free', 'Free'], ['basic', 'Basic'], ['standard', 'Standard'], ['premium', 'Premium']];
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const pill = (s) => html`<span class="pill ${s}">${s}</span>`;
const sections = {};
let cleanup = null;

// ---------- boot / login ----------
async function boot() {
  try { const s = await api.get('/auth/me'); if (s.user.role === 'admin') me = s.user; } catch (_) { /* not signed in */ }
  if (!me) return loginView(); shell(); route();
}
function loginView() {
  root.innerHTML = html`<div class="a-login"><section class="auth-card"><img src="/assets/images/logo.svg" alt="Streamora" width="150" height="34" style="margin-bottom:18px"><h1>Admin sign in</h1><form id="lf" class="auth-form" novalidate><p class="form-err" role="alert" hidden></p><div class="field"><input id="e" name="email" type="email" placeholder=" " required autocomplete="username"><label for="e">Admin email</label></div><div class="field"><input id="p" name="password" type="password" placeholder=" " required autocomplete="current-password"><label for="p">Password</label></div><button class="btn primary block" type="submit">Sign in</button></form><div class="auth-foot"><a href="/home">Back to Streamora</a></div></section></div>`.s;
  const f = qs('#lf'); f.onsubmit = async (e) => { e.preventDefault(); const err = qs('.form-err', f); err.hidden = true; const d = Object.fromEntries(new FormData(f)); try { const s = await api.post('/admin/login', d); me = s.user; shell(); route(); } catch (ex) { err.textContent = ex.message; err.hidden = false; } };
}
function shell() {
  root.innerHTML = html`<div class="a-shell"><aside class="a-side" id="side"><div class="brand"><img src="/assets/images/logo.svg" alt="Streamora" width="120" height="28"><small>ADMIN</small></div>${NAV.map(([k, l]) => k === 'sep' ? html`<div class="sep">${l}</div>` : html`<a class="nav" href="#/${k}" data-k="${k}">${l}</a>`)}<div class="foot"><div>${me.name}</div><div class="small">${me.email}</div><p style="margin-top:8px"><a href="/home" style="text-decoration:underline">View site</a> \u2022 <button class="link" id="out">Sign out</button></p></div></aside><main class="a-main"><div class="a-top"><div style="display:flex;gap:10px;align-items:center"><button class="btn sm a-burger" id="ab" aria-label="Menu">Menu</button><h1 id="title"></h1></div><div id="topact"></div></div><div id="view"></div></main></div>`.s;
  qs('#ab').onclick = () => qs('#side').classList.toggle('open');
  qs('#out').onclick = async () => { await api.post('/auth/logout'); me = null; loginView(); };
  addEventListener('hashchange', route);
}
async function route() {
  cleanup?.(); cleanup = null;
  const k = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('?')[0];
  const key = sections[k] ? k : 'dashboard';
  qsa('[data-k]').forEach((a) => a.classList.toggle('on', a.dataset.k === key)); qs('#side').classList.remove('open');
  qs('#title').textContent = NAV.find((n) => n[0] === key)[1]; qs('#topact').innerHTML = '';
  const v = qs('#view'); v.innerHTML = '<div class="spinner-wrap"><div class="spinner"></div></div>';
  if (!meta) meta = await cached('/meta', 60000).catch(() => ({ genres: [], categories: [] }));
  try { await sections[key](v); } catch (e) { if (e.status === 401 || e.status === 403) { me = null; return loginView(); } v.innerHTML = `<div class="empty error"><h2>Could not load</h2><p>${esc(e.message)}</p></div>`; }
}

// ---------- shared helpers ----------
const table = (cols, rows) => html`<div class="table-wrap"><table class="tbl"><thead><tr>${cols.map((c) => html`<th>${c}</th>`)}</tr></thead><tbody>${rows.length ? rows : html`<tr><td colspan="${cols.length}" class="muted" style="text-align:center;padding:30px">Nothing here yet.</td></tr>`}</tbody></table></div>`;
const bars = (data, lk, vk, fmtv = (x) => x) => { const max = Math.max(1, ...data.map((d) => d[vk])); return html`<div class="bars">${data.length ? data.map((d) => html`<div class="b" title="${d[lk]}: ${d[vk]}"><em>${fmtv(d[vk])}</em><i style="height:${Math.max(2, (d[vk] / max) * 120)}px"></i><span>${String(d[lk]).slice(-5)}</span></div>`) : html`<p class="muted">No data yet.</p>`}</div>`; };
const hbars = (data, lk, vk) => { const max = Math.max(1, ...data.map((d) => d[vk])); return html`${data.length ? data.map((d) => html`<div class="hbar"><span class="t" title="${d[lk]}">${d[lk]}</span><span class="tr"><i style="width:${(d[vk] / max) * 100}%"></i></span><b>${d[vk]}</b></div>`) : html`<p class="muted">No data yet.</p>`}`; };
function paged(v, load) { let page = 1; let q = {}; const go = async () => { await load(page, q, (p) => { page = p; go(); }); }; return { go, set(nq) { q = nq; page = 1; go(); } }; }
function modal(content, label) { return openModal(content.s, { label }); }
const lines = (arr, f) => (arr || []).map(f).join('\n');
const parseLines = (t) => String(t || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => l.split('|').map((x) => x.trim()));
const err = (el, e) => { const x = qs('.form-err', el); x.textContent = e.message; x.hidden = false; };

// ---------- dashboard ----------
sections.dashboard = async (v) => {
  const s = await api.get('/admin/stats'); const t = s.totals;
  v.innerHTML = html`<div class="stats">
    <div class="stat"><p>Registered users</p><strong>${t.users}</strong><small>${t.blockedUsers} blocked</small></div>
    <div class="stat"><p>Active subscribers</p><strong>${t.activeSubscribers}</strong></div>
    <div class="stat"><p>Movies</p><strong>${t.movies}</strong></div>
    <div class="stat"><p>TV shows</p><strong>${t.shows}</strong><small>${t.episodes} episodes</small></div>
    <div class="stat"><p>Total revenue</p><strong>${fmt.money(t.revenue)}</strong><small>${fmt.money(t.revenueThisMonth)} this month</small></div>
    <div class="stat"><p>Open feedback</p><strong>${t.openFeedback}</strong></div>
    <div class="stat"><p>Titles with provider listings</p><strong>${t.titlesWithOffers ?? 0}</strong><small>region ${s.region || "IN"}</small></div>
    <div class="stat"><p>Verified playable sources</p><strong>${t.verifiedSources ?? 0}</strong><small>${t.pendingSources ?? 0} pending verification</small></div></div>
    <div class="cards2"><div class="chart"><h3>Revenue (last 6 months)</h3>${bars(s.revenueByMonth, 'month', 'amount', (x) => '\u20B9' + x)}</div><div class="chart"><h3>New sign-ups (14 days)</h3>${bars(s.signupsByDay, 'day', 'n')}</div></div>
    <div class="cards2"><div class="chart"><h3>Plan distribution</h3>${hbars(s.planDistribution, 'name', 'n')}</div><div class="chart"><h3>Top streaming providers (titles)</h3>${hbars(s.topProviders || [], 'name', 'titles')}</div><div class="chart"><h3>Recent payments</h3>${table(['User', 'Amount', 'Status'], s.recentPayments.map((p) => html`<tr><td>${p.email}</td><td>${fmt.money(p.amount)}</td><td>${pill(p.status)}</td></tr>`))}</div></div>`.s;
};

// ---------- users ----------
sections.users = async (v) => {
  v.innerHTML = html`<div class="toolbar"><input type="search" id="q" placeholder="Search name or email"><select id="status">${options([['active', 'Active'], ['blocked', 'Blocked']], '', 'All statuses')}</select><select id="role">${options([['user', 'User'], ['premium', 'Premium'], ['admin', 'Admin']], '', 'All roles')}</select></div><div id="list"></div><div id="pg"></div>`.s;
  const load = async (page, q, setPage) => {
    const p = new URLSearchParams({ page, limit: 15, ...q }); const d = await api.get('/admin/users?' + p);
    qs('#list').innerHTML = table(['User', 'Role', 'Plan', 'Status', 'Joined', 'Last login', 'Actions'], d.users.map((u) => html`<tr><td><span class="t-title">${u.name}</span><br><small class="muted">${u.email}</small></td><td>${cap(u.role)}</td><td>${u.plan || 'Free'}</td><td>${pill(u.status)}</td><td>${fmt.date(u.createdAt)}</td><td>${u.lastLogin ? fmt.date(u.lastLogin) : '-'}</td><td><div class="acts">${u.id === me.id ? html`<small class="muted">You</small>` : html`<button class="btn sm" data-block="${u.id}" data-to="${u.status === 'active' ? 'blocked' : 'active'}">${u.status === 'active' ? 'Block' : 'Activate'}</button><button class="btn sm" data-grant="${u.id}">Grant plan</button><button class="btn sm" data-role="${u.id}" data-to="${u.role === 'admin' ? 'user' : 'admin'}">${u.role === 'admin' ? 'Remove admin' : 'Make admin'}</button><button class="btn sm danger" data-del="${u.id}">Delete</button>`}</div></td></tr>`)).s;
    qs('#pg').innerHTML = pager(d.page, d.pages).s; qs('#pg').onclick = (e) => { const b = e.target.closest('[data-page]'); if (b && !b.disabled) setPage(Number(b.dataset.page)); };
  };
  const P = paged(v, load); await P.go();
  const apply = () => P.set(Object.fromEntries(['q', 'status', 'role'].map((k) => [k, qs('#' + k).value]).filter(([, x]) => x)));
  qs('#q').oninput = debounce(apply); qs('#status').onchange = apply; qs('#role').onchange = apply;
  v.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    try {
      if (b.dataset.block) { if (b.dataset.to === 'blocked' && !await confirmDialog('Blocking signs the user out immediately and prevents login.', 'Block user')) return; await api.patch(`/admin/users/${b.dataset.block}`, { status: b.dataset.to }); toast('User updated', 'success'); P.go(); }
      else if (b.dataset.role) { if (!await confirmDialog(`Change this user's role to ${b.dataset.to}?`, 'Change role', false)) return; await api.patch(`/admin/users/${b.dataset.role}`, { role: b.dataset.to }); toast('Role updated', 'success'); P.go(); }
      else if (b.dataset.del) { if (!await confirmDialog('Permanently delete this user and all of their data?', 'Delete user')) return; await api.del(`/admin/users/${b.dataset.del}`); toast('User deleted', 'success'); P.go(); }
      else if (b.dataset.grant) {
        const { plans } = await api.get('/admin/plans'); const m = modal(html`<h2 class="mt0">Grant a plan</h2><p class="muted">Activates a plan without a payment (complimentary access).</p><form id="gf" class="fgrid"><p class="form-err full" hidden></p><label>Plan<select name="planCode">${options(plans.filter((p) => p.tier > 0).map((p) => [p.code, p.name]))}</select></label><label>Days<input name="days" type="number" min="1" max="3650" value="30"></label><div class="full row-btns"><button class="btn primary" type="submit">Grant</button></div></form>`, 'Grant plan');
        qs('#gf', m.el).onsubmit = async (ev) => { ev.preventDefault(); const d = Object.fromEntries(new FormData(ev.target)); try { await api.post(`/admin/users/${b.dataset.grant}/grant`, { planCode: d.planCode, days: Number(d.days) }); m.close(); toast('Plan granted', 'success'); P.go(); } catch (x) { err(m.el, x); } };
      }
    } catch (x) { toast(x.message, 'error'); }
  };
};

// ---------- movies & shows ----------
function titleForm(kind, it = {}) {
  const isM = kind === 'movie'; const gsel = new Set(it.genres || []);
  const cert = it.certification || '13+';
  return html`<form id="tf" class="fgrid"><p class="form-err full" role="alert" hidden></p>
    <label class="full">Title *<input name="title" required maxlength="200" value="${it.title || ''}"></label>
    <label class="full">Overview<textarea name="overview" style="font-family:inherit;font-size:.92rem" maxlength="3000">${it.overview || ''}</textarea></label>
    <label>Release date<input name="release_date" type="date" value="${it.release_date || ''}"></label>
    ${isM ? html`<label>Runtime (minutes)<input name="runtime" type="number" min="1" max="600" value="${it.runtime || ''}"></label>` : html`<label>Seasons<input name="seasons_count" type="number" min="1" max="100" value="${it.seasons_count || 1}"></label>`}
    <label>Rating (0-10)<input name="rating" type="number" step="0.1" min="0" max="10" value="${it.rating ?? ''}"></label>
    <label>Age certification<select name="certification">${options(CERTS, cert)}</select></label>
    <label>Language code (e.g. en, hi, te, ta)<input name="language" maxlength="5" value="${it.language || 'en'}"></label>
    <label>Category<select name="category">${options(meta.categories.filter((c) => isM ? ['movie', 'anime'].includes(c.slug) : c.slug !== 'movie').map((c) => [c.slug, c.name]), it.category || (isM ? 'movie' : 'tv'))}</select></label>
    <label>Required plan<select name="access_level">${options(ACCESS, it.access_level || 'free')}</select></label>
    ${isM ? '' : html`<label>Status<input name="status" maxlength="40" value="${it.status || ''}" placeholder="Returning Series"></label>`}
    <label class="full">Poster URL<input name="poster_url" value="${it.poster_url || ''}" placeholder="https://... (normally filled automatically from TMDB)"></label>
    <label class="full">Backdrop URL<input name="backdrop_url" value="${it.backdrop_url || ''}"></label>
    <label>YouTube trailer ID<input name="trailer_key" maxlength="20" value="${it.trailer_key || ''}" placeholder="dQw4w9WgXcQ"></label>
    <div class="full"><label>Genres</label><div class="gchecks">${meta.genres.map((g) => html`<label><input type="checkbox" name="g" value="${g.name}" ${gsel.has(g.name) ? raw('checked') : ''}>${g.name}</label>`)}</div></div>
    <div class="full gchecks">${[['is_available', 'Available to viewers'], ['is_featured', 'Featured on home'], ['is_trending', 'Trending'], ['is_popular', 'Popular']].map(([k, l]) => html`<label><input type="checkbox" name="${k}" ${(it[k] ?? (k === 'is_available' ? 1 : 0)) ? raw('checked') : ''}>${l}</label>`)}</div>
    ${isM ? html`<p class="full notice subtle">Full-length video files are managed and licence-verified under <a href="#sources">Licensed &amp; public domain</a>. Titles without a verified source link out to official streaming providers.</p>
    <label class="full">Subtitles - one per line: <code>url | lang | label</code> (WebVTT .vtt files)<textarea name="subtitles">${lines(it.subtitles, (s) => `${s.url} | ${s.lang} | ${s.label}`)}</textarea></label>` : ''}
    <div class="full row-btns"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" data-x>Cancel</button></div></form>`;
}
function collect(form, kind) {
  const fd = new FormData(form); const o = {};
  for (const [k, v] of fd.entries()) if (k !== 'g') o[k] = v;
  for (const k of ['is_available', 'is_featured', 'is_trending', 'is_popular']) o[k] = fd.has(k);
  o.genres = fd.getAll('g');
  if (kind === 'movie') { o.subtitles = parseLines(fd.get('subtitles')).map(([url, lang, label]) => ({ url, lang, label })); }
  for (const k of ['runtime', 'rating', 'seasons_count']) if (o[k] === '') delete o[k]; else if (o[k] !== undefined) o[k] = Number(o[k]);
  for (const k of ['release_date', 'poster_url', 'backdrop_url', 'trailer_key', 'overview', 'status']) if (o[k] === '') delete o[k];
  return o;
}
function contentSection(kind) {
  const path = kind === 'movie' ? 'movies' : 'shows';
  return async (v) => {
    qs('#topact').innerHTML = html`<button class="btn" id="tmdb">Import from TMDB</button> <button class="btn primary" id="add">Add ${kind === 'movie' ? 'movie' : 'TV show'}</button>`.s;
    v.innerHTML = html`<div class="toolbar"><input type="search" id="q" placeholder="Search titles"><select id="cat">${options(meta.categories.map((c) => [c.slug, c.name]), '', 'All categories')}</select></div><div id="list"></div><div id="pg"></div>`.s;
    const load = async (page, q, setPage) => {
      const d = await api.get(`/admin/${path}?` + new URLSearchParams({ page, limit: 15, ...q }));
      qs('#list').innerHTML = table(['', 'Title', 'Year', 'Language', 'Category', 'Plan', kind === 'movie' ? 'Stream' : 'Episodes', 'Live', 'Actions'], d.items.map((i) => html`<tr><td>${i.poster_url ? html`<img class="thumb" src="${i.poster_url}" alt="" loading="lazy">` : html`<span class="thumb"></span>`}</td><td><span class="t-title">${i.title}</span>${i.tmdb_id ? html` <small class="muted">TMDB ${i.tmdb_id}</small>` : ''}</td><td>${i.release_year || '-'}</td><td>${fmt.lang(i.language)}</td><td>${i.category}</td><td>${cap(i.access_level)}</td><td>${kind === 'movie' ? (i.hasStream ? pill('active') : html`<span class="muted">none</span>`) : i.episodes}</td><td>${i.is_available ? pill('active') : pill('blocked')}</td><td><div class="acts"><button class="btn sm" data-edit="${i.id}">Edit</button>${i.tmdb_id ? html`<button class="btn sm" data-refresh="${i.id}" title="Re-fetch metadata and streaming availability">Refresh</button>` : ''}${kind === 'tv' ? html`<button class="btn sm" data-eps="${i.id}" data-t="${i.title}">Episodes</button>` : ''}<button class="btn sm" data-toggle="${i.id}" data-to="${i.is_available ? 0 : 1}">${i.is_available ? 'Hide' : 'Show'}</button><button class="btn sm danger" data-del="${i.id}">Delete</button></div></td></tr>`)).s;
      qs('#pg').innerHTML = pager(d.page, d.pages).s; qs('#pg').onclick = (e) => { const b = e.target.closest('[data-page]'); if (b && !b.disabled) setPage(Number(b.dataset.page)); };
    };
    const P = paged(v, load); await P.go();
    const apply = () => P.set(Object.fromEntries([['q', qs('#q').value], ['category', qs('#cat').value]].filter(([, x]) => x)));
    qs('#q').oninput = debounce(apply); qs('#cat').onchange = apply;
    const edit = async (id) => {
      const it = id ? (await api.get(`/admin/${path}/${id}`)).item : {};
      const m = modal(html`<h2 class="mt0">${id ? 'Edit' : 'Add'} ${kind === 'movie' ? 'movie' : 'TV show'}</h2>${titleForm(kind, it)}`, 'Edit title'); m.el.classList.add('a-modal');
      qs('[data-x]', m.el).onclick = () => m.close();
      qs('#tf', m.el).onsubmit = async (e) => { e.preventDefault(); const b = qs('button[type=submit]', e.target); b.disabled = true; try { const o = collect(e.target, kind); if (id) await api.put(`/admin/${path}/${id}`, o); else await api.post(`/admin/${path}`, o); m.close(); toast('Saved', 'success'); P.go(); } catch (x) { err(m.el, x); b.disabled = false; } };
    };
    qs('#add').onclick = () => edit(null);
    qs('#tmdb').onclick = () => tmdbSearch(kind, () => P.go());
    v.onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      try {
        if (b.dataset.edit) edit(b.dataset.edit);
        else if (b.dataset.toggle) { await api.put(`/admin/${path}/${b.dataset.toggle}`, { is_available: b.dataset.to === '1' }); P.go(); }
        else if (b.dataset.del) { if (await confirmDialog('Delete this record? Watchlists, history and reviews for it are removed too.', 'Delete')) { await api.del(`/admin/${path}/${b.dataset.del}`); toast('Deleted', 'success'); P.go(); } }
        else if (b.dataset.eps) episodes(b.dataset.eps, b.dataset.t);
        else if (b.dataset.refresh) { b.disabled = true; await api.post(`/admin/titles/${kind}/${b.dataset.refresh}/refresh`); toast('Metadata and availability refreshed', 'success'); P.go(); }
      } catch (x) { toast(x.message, 'error'); }
    };
  };
}
sections.movies = contentSection('movie'); sections.shows = contentSection('tv');

function tmdbSearch(kind, done) {
  const m = modal(html`<h2 class="mt0">Import from TMDB</h2><form id="sf" class="toolbar"><input type="search" name="q" placeholder="Search TMDB for a ${kind === 'movie' ? 'movie' : 'TV show'}" required minlength="2"><button class="btn primary">Search</button></form><div id="res"></div>`, 'TMDB import');
  qs('#sf', m.el).onsubmit = async (e) => {
    e.preventDefault(); const res = qs('#res', m.el); res.innerHTML = '<div class="spinner-wrap"><div class="spinner"></div></div>';
    try { const d = await api.get(`/admin/tmdb/search?type=${kind}&q=${encodeURIComponent(new FormData(e.target).get('q'))}`); res.innerHTML = d.results.length ? d.results.map((r) => html`<div class="tmdb-res"><img src="${r.poster || ''}" alt=""><div><strong>${r.title}</strong> <span class="muted">${r.year}</span><br><small class="muted">${r.overview}</small></div><button class="btn sm ${r.imported ? '' : 'primary'}" data-imp="${r.tmdb_id}">${r.imported ? 'Re-import' : 'Import'}</button></div>`).map((x) => x.s).join('') : '<p class="muted">No results.</p>'; } catch (x) { res.innerHTML = `<p class="form-err">${esc(x.message)}</p>`; }
  };
  m.el.onclick = async (e) => { const b = e.target.closest('[data-imp]'); if (!b) return; b.disabled = true; try { await api.post('/admin/tmdb/import', { type: kind, tmdbId: Number(b.dataset.imp) }); b.textContent = 'Imported'; toast('Imported from TMDB', 'success'); done(); } catch (x) { toast(x.message, 'error'); b.disabled = false; } };
}

async function episodes(showId, title) {
  const m = modal(html`<h2 class="mt0">Episodes - ${title}</h2><div id="eplist"></div><hr style="border-color:var(--line);margin:16px 0"><h3 id="eh">Add episode</h3><form id="ef" class="fgrid"><p class="form-err full" hidden></p><input type="hidden" name="id"><label>Season<input name="season_no" type="number" min="1" value="1" required></label><label>Episode #<input name="episode_no" type="number" min="1" required></label><label class="full">Title *<input name="title" required maxlength="200"></label><label class="full">Overview<textarea name="overview" style="font-family:inherit" maxlength="2000"></textarea></label><label>Runtime (min)<input name="runtime" type="number" min="1"></label><label>Still image URL<input name="still_url"></label><p class="full muted small">Episode video files are added under Licensed &amp; public domain.</p><div class="full row-btns"><button class="btn primary" type="submit">Save episode</button><button class="btn" type="button" id="reset">Clear</button></div></form>`, 'Episodes'); m.el.classList.add('a-modal');
  let list = [];
  const draw = async () => { list = (await api.get(`/admin/shows/${showId}/episodes`)).episodes; qs('#eplist', m.el).innerHTML = table(['S', 'E', 'Title', ''], list.map((e) => html`<tr><td>${e.season_no}</td><td>${e.episode_no}</td><td>${e.title}</td><td><div class="acts"><button class="btn sm" data-e="${e.id}">Edit</button><button class="btn sm danger" data-d="${e.id}">Delete</button></div></td></tr>`)).s; };
  await draw();
  const f = qs('#ef', m.el); const reset = () => { f.reset(); f.elements.id.value = ''; qs('#eh', m.el).textContent = 'Add episode'; };
  qs('#reset', m.el).onclick = reset;
  m.el.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.e) { const x = list.find((i) => i.id === Number(b.dataset.e)); f.elements.id.value = x.id; for (const k of ['season_no', 'episode_no', 'title', 'overview', 'runtime', 'still_url']) f.elements[k].value = x[k] ?? ''; qs('#eh', m.el).textContent = 'Edit episode'; }
    if (b.dataset.d && await confirmDialog('Delete this episode?', 'Delete')) { await api.del(`/admin/shows/${showId}/episodes/${b.dataset.d}`); draw(); }
  });
  f.onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(f)); const id = d.id;
    const body = { season_no: Number(d.season_no), episode_no: Number(d.episode_no), title: d.title, overview: d.overview || undefined, runtime: d.runtime ? Number(d.runtime) : undefined, still_url: d.still_url || undefined };
    try { if (id) await api.put(`/admin/shows/${showId}/episodes/${id}`, body); else await api.post(`/admin/shows/${showId}/episodes`, body); toast('Episode saved', 'success'); reset(); draw(); } catch (x) { err(m.el, x); }
  };
}

// ---------- genres & categories ----------
function simpleCrud(key, plural, singular, cols, rowFn, fields) {
  return async (v) => {
    qs('#topact').innerHTML = `<button class="btn primary" id="add">Add ${singular}</button>`;
    const draw = async () => { const d = await api.get(`/admin/${key}`); const items = d[plural]; v.innerHTML = table(cols, items.map(rowFn)).s; v.dataset.items = JSON.stringify(items); };
    const form = (it = {}) => {
      const m = modal(html`<h2 class="mt0">${it.id ? 'Edit' : 'Add'} ${singular}</h2><form id="f" class="fgrid"><p class="form-err full" hidden></p>${fields(it)}<div class="full row-btns"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" data-x>Cancel</button></div></form>`, singular);
      qs('[data-x]', m.el).onclick = () => m.close();
      qs('#f', m.el).onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(e.target); const o = Object.fromEntries(fd); if ('active' in it || fields.hasActive) o.active = fd.has('active'); if (o.sort_order !== undefined) o.sort_order = Number(o.sort_order || 0); try { if (it.id) await api.put(`/admin/${key}/${it.id}`, o); else await api.post(`/admin/${key}`, o); m.close(); toast('Saved', 'success'); meta = null; draw(); } catch (x) { err(m.el, x); } };
    };
    qs('#add').onclick = () => form();
    v.onclick = async (e) => { const b = e.target.closest('button'); if (!b) return; const items = JSON.parse(v.dataset.items || '[]'); if (b.dataset.edit) form(items.find((i) => i.id === Number(b.dataset.edit))); if (b.dataset.del && await confirmDialog(`Delete this ${singular}?`, 'Delete')) { try { await api.del(`/admin/${key}/${b.dataset.del}`); toast('Deleted', 'success'); meta = null; draw(); } catch (x) { toast(x.message, 'error'); } } };
    await draw();
  };
}
const actionsCell = (i) => html`<td><div class="acts"><button class="btn sm" data-edit="${i.id}">Edit</button><button class="btn sm danger" data-del="${i.id}">Delete</button></div></td>`;
sections.genres = simpleCrud('genres', 'genres', 'genre', ['Name', 'Slug', 'Titles', ''], (g) => html`<tr><td>${g.name}</td><td><code>${g.slug}</code></td><td>${g.titles}</td>${actionsCell(g)}</tr>`, (g) => html`<label class="full">Name<input name="name" required maxlength="40" value="${g.name || ''}"></label>`);
const catFields = (c) => html`<label class="full">Name<input name="name" required maxlength="40" value="${c.name || ''}"></label><label>Sort order<input name="sort_order" type="number" min="0" value="${c.sort_order ?? 0}"></label><label class="gchecks"><span><input type="checkbox" name="active" ${c.active ?? 1 ? raw('checked') : ''}> Active</span></label>`; catFields.hasActive = true;
sections.categories = simpleCrud('categories', 'categories', 'category', ['Name', 'Key', 'Titles', 'Active', 'Order', ''], (c) => html`<tr><td>${c.name}</td><td><code>${c.slug}</code></td><td>${c.titles}</td><td>${c.active ? pill('active') : pill('blocked')}</td><td>${c.sort_order}</td>${actionsCell(c)}</tr>`, catFields);

// ---------- plans / subscriptions / payments ----------
sections.plans = async (v) => {
  const draw = async () => {
    const { plans } = await api.get('/admin/plans');
    v.innerHTML = table(['Plan', 'Monthly', 'Yearly', 'Quality', 'Screens', 'Subscribers', 'Active', ''], plans.map((p) => html`<tr><td><span class="t-title">${p.name}</span> <code>${p.code}</code></td><td>${fmt.money(p.price_monthly)}</td><td>${fmt.money(p.price_yearly)}</td><td>${p.max_quality}</td><td>${p.screens}</td><td>${p.subscribers}</td><td>${p.active ? pill('active') : pill('blocked')}</td><td><button class="btn sm" data-edit="${p.id}">Edit</button></td></tr>`)).s;
    v.onclick = (e) => {
      const b = e.target.closest('[data-edit]'); if (!b) return; const p = plans.find((x) => x.id === Number(b.dataset.edit)); const free = p.tier === 0;
      const m = modal(html`<h2 class="mt0">Edit ${p.name} plan</h2><form id="f" class="fgrid"><p class="form-err full" hidden></p><label class="full">Name<input name="name" value="${p.name}" required maxlength="30"></label><label>Monthly price (INR)<input name="price_monthly" type="number" min="0" value="${p.price_monthly}" ${free ? raw('readonly') : ''}></label><label>Yearly price (INR)<input name="price_yearly" type="number" min="0" value="${p.price_yearly}" ${free ? raw('readonly') : ''}></label><label>Max quality<select name="max_quality">${options([['480p', '480p'], ['720p', '720p'], ['1080p', '1080p'], ['4K', '4K']], p.max_quality)}</select></label><label>Screens<input name="screens" type="number" min="1" max="10" value="${p.screens}"></label><label class="full">Features (one per line)<textarea name="features" style="font-family:inherit">${p.features.join('\n')}</textarea></label><label class="gchecks"><span><input type="checkbox" name="active" ${p.active ? raw('checked') : ''}> Offered to customers</span></label><div class="full row-btns"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" data-x>Cancel</button></div></form>`, 'Edit plan');
      qs('[data-x]', m.el).onclick = () => m.close();
      qs('#f', m.el).onsubmit = async (ev) => { ev.preventDefault(); const fd = new FormData(ev.target); try { await api.put(`/admin/plans/${p.id}`, { name: fd.get('name'), price_monthly: Number(fd.get('price_monthly')), price_yearly: Number(fd.get('price_yearly')), max_quality: fd.get('max_quality'), screens: Number(fd.get('screens')), active: fd.has('active'), features: String(fd.get('features')).split('\n').map((x) => x.trim()).filter(Boolean) }); m.close(); toast('Plan updated', 'success'); draw(); } catch (x) { err(m.el, x); } };
    };
  };
  await draw();
};
sections.subscriptions = async (v) => {
  v.innerHTML = html`<div class="toolbar"><select id="st">${options([['active', 'Active'], ['cancelled', 'Cancelled'], ['expired', 'Expired']], '', 'All statuses')}</select></div><div id="list"></div><div id="pg"></div>`.s;
  const load = async (page, q, setPage) => { const d = await api.get('/admin/subscriptions?' + new URLSearchParams({ page, limit: 15, ...q })); qs('#list').innerHTML = table(['User', 'Plan', 'Billing', 'Status', 'Start', 'End', 'Reminders', 'Actions'], d.subscriptions.map((s) => html`<tr><td>${s.name}<br><small class="muted">${s.email}</small></td><td>${s.plan}</td><td>${cap(s.billingCycle)}</td><td>${pill(s.status)}</td><td>${fmt.date(s.startAt)}</td><td>${fmt.date(s.endAt)}</td><td>${s.autoRenew ? 'On' : 'Off'}</td><td><div class="acts">${s.status !== 'cancelled' && s.status !== 'expired' ? html`<button class="btn sm" data-s="${s.id}" data-to="cancelled">Cancel</button>` : ''}${s.status !== 'expired' ? html`<button class="btn sm danger" data-s="${s.id}" data-to="expired">Expire now</button>` : ''}${s.status === 'cancelled' ? html`<button class="btn sm" data-s="${s.id}" data-to="active">Reactivate</button>` : ''}</div></td></tr>`)).s; qs('#pg').innerHTML = pager(d.page, d.pages).s; qs('#pg').onclick = (e) => { const b = e.target.closest('[data-page]'); if (b && !b.disabled) setPage(Number(b.dataset.page)); }; };
  const P = paged(v, load); await P.go(); qs('#st').onchange = (e) => P.set(e.target.value ? { status: e.target.value } : {});
  v.onclick = async (e) => { const b = e.target.closest('[data-s]'); if (!b) return; try { await api.patch(`/admin/subscriptions/${b.dataset.s}`, { status: b.dataset.to }); toast('Subscription updated', 'success'); P.go(); } catch (x) { toast(x.message, 'error'); } };
};
sections.payments = async (v) => {
  v.innerHTML = html`<div class="toolbar"><select id="st">${options([['paid', 'Paid'], ['created', 'Created'], ['failed', 'Failed'], ['refunded', 'Refunded']], '', 'All statuses')}</select><a class="btn sm" href="/api/admin/reports/payments">Export CSV</a></div><div id="list"></div><div id="pg"></div>`.s;
  const load = async (page, q, setPage) => { const d = await api.get('/admin/payments?' + new URLSearchParams({ page, limit: 15, ...q })); qs('#list').innerHTML = table(['Date', 'User', 'Plan', 'Amount', 'Status', 'Provider', 'Order / Payment ID', ''], d.payments.map((p) => html`<tr><td>${fmt.dateTime(p.paidAt || p.createdAt)}</td><td>${p.email}</td><td>${p.plan} <small class="muted">${p.billingCycle}</small></td><td>${fmt.money(p.amount)}</td><td>${pill(p.status)}</td><td>${p.provider}${p.isTest ? html` <small class="muted">test</small>` : ''}</td><td><code>${p.orderId || '-'}</code><br><code>${p.paymentId || '-'}</code></td><td>${p.status === 'paid' ? html`<button class="btn sm danger" data-r="${p.id}">Mark refunded</button>` : ''}</td></tr>`)).s; qs('#pg').innerHTML = pager(d.page, d.pages).s; qs('#pg').onclick = (e) => { const b = e.target.closest('[data-page]'); if (b && !b.disabled) setPage(Number(b.dataset.page)); }; };
  const P = paged(v, load); await P.go(); qs('#st').onchange = (e) => P.set(e.target.value ? { status: e.target.value } : {});
  v.onclick = async (e) => { const b = e.target.closest('[data-r]'); if (!b) return; if (!await confirmDialog('Marks this payment refunded and ends the subscription it bought. Issue the actual refund from the Razorpay dashboard.', 'Mark refunded')) return; try { const r = await api.post(`/admin/payments/${b.dataset.r}/refund`); toast(r.note, 'success'); P.go(); } catch (x) { toast(x.message, 'error'); } };
};

// ---------- analytics / reports / feedback ----------
sections.analytics = async (v) => {
  const s = await api.get('/admin/stats');
  v.innerHTML = html`<div class="cards2"><div class="chart"><h3>Most watched titles</h3>${hbars(s.topWatched.map((t) => ({ ...t, title: t.title || 'Unknown' })), 'title', 'views')}</div><div class="chart"><h3>Catalogue by category</h3>${hbars(s.categoryBreakdown.map((c) => ({ label: `${c.category} (${c.type})`, n: c.n })), 'label', 'n')}</div></div><div class="cards2"><div class="chart"><h3>Revenue by month</h3>${bars(s.revenueByMonth, 'month', 'amount', (x) => '\u20B9' + x)}</div><div class="chart"><h3>Sign-ups, last 14 days</h3>${bars(s.signupsByDay, 'day', 'n')}</div></div><div class="chart"><h3>Plan distribution</h3>${hbars(s.planDistribution, 'name', 'n')}</div>`.s;
};
sections.reports = async (v) => {
  const R = [['users', 'Users', 'All registered accounts with role, status and activity dates.'], ['payments', 'Payments', 'Every payment attempt with status and gateway IDs.'], ['subscriptions', 'Subscriptions', 'Subscription periods and their status.'], ['revenue', 'Revenue by month', 'Paid payments aggregated per month.'], ['content', 'Content catalogue', 'All movies and TV shows with metadata flags.']];
  v.innerHTML = html`<div class="cards2">${R.map(([k, t, d]) => html`<div class="panel" style="margin:0"><h2>${t}</h2><p class="muted">${d}</p><a class="btn primary" href="/api/admin/reports/${k}" download>Download CSV</a></div>`)}</div>`.s;
};
sections.feedback = async (v) => {
  const draw = async () => { const { items } = await api.get('/admin/feedback'); v.innerHTML = items.length ? items.map((f) => html`<div class="panel" style="margin:0 0 12px"><div class="pay-row"><div><strong>${f.subject}</strong> ${pill(f.status)}<br><small class="muted">${f.name} &lt;${f.email}&gt; \u2022 ${fmt.dateTime(f.created_at)}</small></div><div class="acts"><a class="btn sm" href="mailto:${f.email}?subject=Re: ${encodeURIComponent(f.subject)}">Reply</a><button class="btn sm" data-f="${f.id}" data-to="${f.status === 'open' ? 'resolved' : 'open'}">${f.status === 'open' ? 'Mark resolved' : 'Reopen'}</button><button class="btn sm danger" data-d="${f.id}">Delete</button></div></div><p style="margin-top:10px;white-space:pre-wrap">${f.message}</p></div>`).map((x) => x.s).join('') : '<div class="empty"><h2>No feedback yet</h2><p>Messages from the Contact page appear here.</p></div>'; };
  await draw();
  v.onclick = async (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.f) { await api.patch(`/admin/feedback/${b.dataset.f}`, { status: b.dataset.to }); draw(); } if (b.dataset.d && await confirmDialog('Delete this message?', 'Delete')) { await api.del(`/admin/feedback/${b.dataset.d}`); draw(); } };
};

// ---------- profile / settings ----------
sections.profile = async (v) => {
  const { profile: p } = await api.get('/admin/profile');
  v.innerHTML = html`<div class="panel" style="max-width:560px"><h2>Profile</h2><form id="pf" class="fgrid"><p class="form-err full" hidden></p><label class="full">Email<input value="${p.email}" disabled></label><label>Name<input name="name" value="${p.name}" required minlength="2" maxlength="60"></label><label>Phone<input name="phone" value="${p.phone}" maxlength="20"></label><div class="full"><button class="btn primary" type="submit">Save</button></div></form></div>
  <div class="panel" style="max-width:560px"><h2>Change password</h2><form id="pw" class="fgrid"><p class="form-err full" hidden></p><label class="full">Current password<input name="c" type="password" required autocomplete="current-password"></label><label class="full">New password (8+ chars, letters and numbers)<input name="n" type="password" required minlength="8" autocomplete="new-password"></label><div class="full"><button class="btn primary" type="submit">Update password</button></div></form></div>`.s;
  qs('#pf').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); try { await api.put('/admin/profile', d); toast('Profile saved', 'success'); } catch (x) { err(v, x); } };
  qs('#pw').onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); try { await api.post('/account/password', { currentPassword: d.c, newPassword: d.n }); e.target.reset(); toast('Password changed', 'success'); } catch (x) { const el = qs('.form-err', e.target); el.textContent = x.message; el.hidden = false; } };
};
sections.settings = async (v) => {
  const { settings: s } = await api.get('/admin/settings');
  v.innerHTML = html`<div class="panel" style="max-width:640px"><h2>Site settings</h2><form id="sf" class="fgrid"><p class="form-err full" hidden></p><label>Site name<input name="site_name" value="${s.site_name || ''}" maxlength="40"></label><label>Support email<input name="support_email" type="email" value="${s.support_email || ''}"></label><label class="full">Announcement banner (shown to all signed-in users; leave empty to hide)<input name="announcement" value="${s.announcement || ''}" maxlength="200"></label><label class="gchecks full"><span><input type="checkbox" name="allow_registration" ${s.allow_registration !== '0' ? raw('checked') : ''}> Allow new registrations</span></label><div class="full"><button class="btn primary" type="submit">Save settings</button></div></form></div>
  <div class="panel" style="max-width:640px"><h2>Catalogue &amp; streaming data</h2><p class="muted">TMDB sync, Watchmode quota and sync history are under <a href="#catalogue">Catalogue sync</a>.</p></div>`.s;
  qs('#sf').onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(e.target); try { await api.put('/admin/settings', { site_name: fd.get('site_name'), support_email: fd.get('support_email') || undefined, announcement: fd.get('announcement') || '', allow_registration: fd.has('allow_registration') }); meta = null; toast('Settings saved', 'success'); } catch (x) { err(v, x); } };
};


// ---------- catalogue sync (TMDB + streaming availability) ----------
sections.catalogue = async (v) => {
  let t = await api.get('/admin/tmdb/status');
  const draw = () => {
    const wm = t.watchmode;
    v.innerHTML = html`<div class="panel" style="max-width:780px"><h2>Automatic catalogue (TMDB)</h2>
      <p class="muted">${t.configured ? html`TMDB is configured. A sync imports trending, popular, top-rated, now-playing and upcoming movies, popular/trending/top-rated TV, web series, K-dramas, anime and regional languages, then fetches where each title streams in <strong>${t.region}</strong>. Titles are de-duplicated by TMDB id and existing records are updated in place.` : html`TMDB is <strong>not configured</strong>. Add <code>TMDB_READ_TOKEN</code> (or <code>TMDB_API_KEY</code>) to <code>.env</code> and restart the server. No placeholder titles are shown while the catalogue is empty.`}</p>
      <p class="small muted">In the catalogue: <strong>${t.counts.movies}</strong> TMDB movies, <strong>${t.counts.shows}</strong> TMDB shows${t.counts.manual ? `, ${t.counts.manual} added manually` : ''}.</p>
      <div id="syncstat">${t.running || t.finishedAt ? html`<p class="small">${t.message}${t.total ? ` (${t.done}/${t.total})` : ''}</p>` : ''}</div>
      <div class="progress-line" id="pl" ${t.running ? '' : raw('hidden')}><i style="width:0"></i></div>
      <form id="syncf" class="row-btns" style="align-items:flex-end">
        <label class="sel">Pages per list<select id="pages">${options([[1, '1 (about 20 per list)'], [2, '2'], [3, '3']], 1)}</select></label>
        <label class="chk"><input type="checkbox" id="avail" checked> Fetch streaming availability</label>
        <label class="chk"><input type="checkbox" id="match"> Link manually added titles to TMDB</label>
        <button class="btn primary" id="sync" ${!t.configured || t.running ? raw('disabled') : ''}>Sync catalogue now</button>
      </form></div>
    <div class="panel" style="max-width:780px"><h2>Streaming availability sources</h2>
      <p class="small"><span class="pill ${t.configured ? 'active' : 'blocked'}">${t.configured ? 'on' : 'off'}</span> <strong>TMDB watch providers</strong> (JustWatch data) - free, used for subscription / rent / buy / free listings and provider logos.</p>
      <p class="small"><span class="pill ${wm.configured ? 'active' : 'blocked'}">${wm.configured ? 'on' : 'off'}</span> <strong>Watchmode</strong> - ${wm.configured ? `direct provider links. Used ${wm.used} of ${wm.limit} requests this month (${wm.remaining} left; the cap is enforced locally so a free plan cannot be exhausted).` : html`optional. Add <code>WATCHMODE_API_KEY</code> to <code>.env</code> for direct provider links. Respect your Watchmode plan limits and terms.`}</p>
      <p class="small muted">Provider data is cached for ${t.availabilityTtlHours} hours and refreshed automatically when a title page is opened. Use <a href="#availability">Streaming availability</a> to refresh or override individual titles.</p></div>
    <div class="panel"><h2>Sync history</h2>${table(['Started', 'Type', 'Trigger', 'Result', 'Movies', 'Shows', 'Offers checked', 'Message'], t.runs.map((r) => html`<tr><td>${fmt.dateTime(r.startedAt)}</td><td>${r.kind}</td><td>${r.trigger}</td><td>${pill(r.status === 'ok' ? 'active' : r.status === 'running' ? 'created' : r.status === 'partial' ? 'created' : 'blocked')} ${r.status}</td><td>${r.movies}</td><td>${r.shows}</td><td>${r.offersChecked}</td><td class="small">${r.message || ''}${r.errors?.length ? html`<br><span class="muted">${r.errors.length} warning(s): ${r.errors.slice(0, 2).join('; ')}</span>` : ''}</td></tr>`))}</div>`.s;
    qs('#syncf').onsubmit = async (e) => {
      e.preventDefault(); qs('#sync').disabled = true;
      try { await api.post('/admin/tmdb/sync', { pages: Number(qs('#pages').value), availability: qs('#avail').checked, matchManual: qs('#match').checked }); poll(); } catch (x) { toast(x.message, 'error'); qs('#sync').disabled = false; }
    };
  };
  let timer; cleanup = () => clearTimeout(timer);
  const poll = async () => {
    t = await api.get('/admin/tmdb/status'); const pl = qs('#pl');
    if (!pl) return; pl.hidden = false; qs('i', pl).style.width = (t.total ? (t.done / t.total) * 100 : 5) + '%';
    qs('#syncstat').innerHTML = `<p class="small">${esc(t.message)} ${t.total ? `(${t.done}/${t.total})` : ''}</p>` + (t.errors?.length ? `<p class="small muted">${t.errors.length} warning(s)</p>` : '');
    if (t.running) timer = setTimeout(poll, 1500); else { toast(t.message, t.errors?.length ? 'info' : 'success'); draw(); }
  };
  draw(); if (t.running) poll();
};

// ---------- streaming availability (per title) ----------
const MONET = { subscription: 'Subscription', free: 'Free', ads: 'Free with ads', rent: 'Rent', buy: 'Buy', '*': 'All types' };
sections.availability = async (v) => {
  v.innerHTML = html`<div class="toolbar"><form id="af" class="filters"><input name="q" placeholder="Search titles" aria-label="Search titles"><select name="type" aria-label="Type">${options([['movie', 'Movies'], ['tv', 'TV shows']], '', 'All types')}</select><select name="state" aria-label="Availability">${options([['some', 'Has provider listings'], ['none', 'No provider listings']], '', 'Any availability')}</select></form><div class="row-btns"><label class="chk"><input type="checkbox" id="wm"> include Watchmode</label><button class="btn" id="bulk" title="Refresh the 100 stalest, most popular titles">Refresh stale titles</button></div></div><div id="list"></div><div id="pg"></div>`;
  const P = paged(v, async (page, q, setPage) => {
    const d = await api.get('/admin/availability?' + new URLSearchParams({ page, limit: 20, ...q }));
    qs('#list').innerHTML = table(['Title', 'Type', 'Provider listings', 'Plays here', 'Last checked', ''], d.items.map((i) => html`<tr><td><span class="t-title">${i.title}</span> <small class="muted">${i.year || ''}</small></td><td>${i.type === 'tv' ? 'TV' : 'Movie'}</td><td>${i.offers ? html`<strong>${i.offers}</strong>` : html`<span class="muted">none</span>`}</td><td>${i.verified_sources ? pill('active') : html`<span class="muted">no</span>`}</td><td class="small">${i.checked ? fmt.ago(i.checked) : html`<span class="muted">never</span>`}</td><td><button class="btn sm" data-m="${i.type}:${i.id}" data-t="${i.title}">Manage</button></td></tr>`)).s;
    qs('#pg').innerHTML = pager(d.page, d.pages).s; qs('#pg').onclick = (e) => { const b = e.target.closest('[data-page]'); if (b && !b.disabled) setPage(Number(b.dataset.page)); };
  });
  const f = qs('#af'); f.oninput = debounce(() => P.set(Object.fromEntries([...new FormData(f)].filter(([, x]) => x))), 300); f.onsubmit = (e) => e.preventDefault();
  qs('#bulk').onclick = async (e) => { e.target.disabled = true; try { const r = await api.post('/admin/availability/refresh-stale', { limit: 100, watchmode: qs('#wm').checked }); toast(`Checked ${r.checked ?? r.refreshed ?? 0} titles`, 'success'); P.go(); } catch (x) { toast(x.message, 'error'); } e.target.disabled = false; };
  v.onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) { const [type, id] = b.dataset.m.split(':'); manageAvailability(type, Number(id), b.dataset.t, () => P.go()); } };
  P.go();
};
async function manageAvailability(type, id, title, done) {
  const m = modal(html`<h2 class="mt0">Streaming availability - ${title}</h2><div id="ab"><div class="spinner-wrap"><div class="spinner"></div></div></div>`, 'Availability'); m.el.classList.add('a-modal');
  const { providers } = await api.get('/admin/providers');
  const draw = (d) => {
    const eff = d.effective;
    qs('#ab', m.el).innerHTML = html`<p class="muted small">Region <strong>${eff.region}</strong>. API listings are refreshed automatically; use <em>Hide</em> to suppress a wrong listing, or add a manual offer with an official link. Nothing is shown to viewers unless a source reports it or you add it.</p>
      <div class="row-btns"><button class="btn sm primary" data-r="tmdb,watchmode">Refresh now</button><button class="btn sm" data-r="tmdb">TMDB only</button>${d.watchmode.configured ? html`<button class="btn sm" data-r="watchmode">Watchmode only (${d.watchmode.remaining} left)</button>` : ''}</div>
      <h3>Listings</h3>${table(['Provider', 'Type', 'Source', 'Link', 'Status', ''], d.rows.map((r) => html`<tr><td>${r.provider}</td><td>${MONET[r.monetization] || r.monetization}${r.price ? ` ${fmt.money(r.price)}` : ''}</td><td>${r.source}</td><td class="small">${r.url ? html`<a href="${r.url}" target="_blank" rel="noopener noreferrer">open ↗</a>` : '-'}</td><td>${r.hidden ? pill('blocked') : pill('active')} ${r.hidden ? 'hidden' : 'shown'}</td><td>${r.source === 'manual' ? html`<button class="btn sm danger" data-del="${r.id}">Remove</button>` : html`<button class="btn sm" data-hide="${r.providerId}" data-mon="${r.monetization}">Hide</button>`}</td></tr>`))}
      <h3>Add a manual offer</h3><form id="mo" class="fgrid"><p class="form-err full" hidden></p><label>Provider<select name="providerId" required>${options(providers.map((p) => [p.id, p.name]), '')}</select></label><label>Type<select name="monetization">${options([['subscription', 'Subscription'], ['free', 'Free'], ['rent', 'Rent'], ['buy', 'Buy']], 'subscription')}</select></label><label class="full">Official watch link (https)<input name="url" type="url" required placeholder="https://www.example.com/watch/..."></label><label>Price (INR, optional)<input name="price" type="number" min="0" step="1"></label><label>Note<input name="note" maxlength="200"></label><div class="full row-btns"><button class="btn primary" type="submit">Add offer</button></div></form>
      <h3>Last checks</h3>${d.checks.length ? table(['Source', 'Result', 'When', 'Detail'], d.checks.map((c) => html`<tr><td>${c.source}</td><td>${pill(c.status === 'ok' ? 'active' : c.status === 'error' ? 'blocked' : 'created')} ${c.status}</td><td class="small">${fmt.ago(c.checkedAt)}</td><td class="small muted">${c.error || ''}</td></tr>`)) : '<p class="muted small">Not checked yet.</p>'}`.s;
  };
  const load = async () => draw(await api.get(`/admin/availability/${type}/${id}`));
  try { await load(); } catch (x) { qs('#ab', m.el).innerHTML = `<p class="form-err">${esc(x.message)}</p>`; return; }
  m.el.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    try {
      if (b.dataset.r) { b.disabled = true; draw(await api.post(`/admin/availability/${type}/${id}/refresh`, { sources: b.dataset.r })); toast('Availability refreshed', 'success'); done(); }
      else if (b.dataset.hide) { draw(await api.post(`/admin/availability/${type}/${id}/suppress`, { providerId: Number(b.dataset.hide), monetization: b.dataset.mon })); done(); }
      else if (b.dataset.del) { await api.del(`/admin/availability/rows/${b.dataset.del}`); await load(); done(); }
    } catch (x) { toast(x.message, 'error'); }
  };
  m.el.addEventListener('submit', async (e) => {
    if (e.target.id !== 'mo') return; e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    try { draw(await api.post(`/admin/availability/${type}/${id}/offers`, { providerId: Number(d.providerId), monetization: d.monetization, url: d.url, price: d.price ? Number(d.price) : undefined, note: d.note || undefined })); toast('Offer added', 'success'); done(); } catch (x) { err(e.target, x); }
  });
}

// ---------- streaming providers ----------
sections.providers = async (v) => {
  const draw = async () => {
    const { providers, region } = await api.get('/admin/providers');
    qs('#topact').innerHTML = html`<button class="btn primary" id="addp">Add provider</button>`.s;
    v.innerHTML = html`<p class="muted small">Providers are created automatically from TMDB / Watchmode data (region ${region}). Edit names, logos, official website, listing order (lower = first) or disable a provider to hide it everywhere.</p>${table(['', 'Provider', 'Order', 'Titles', 'Source IDs', 'Enabled', ''], providers.map((p) => html`<tr><td>${p.logo_url ? html`<img class="thumb" src="${p.logo_url}" alt="" loading="lazy" style="width:36px;height:36px;object-fit:cover;border-radius:8px">` : ''}</td><td><span class="t-title">${p.name}</span><br><small class="muted">${p.key}</small></td><td>${p.priority}</td><td>${p.titles}</td><td class="small muted">${p.tmdb_provider_id ? 'TMDB ' + p.tmdb_provider_id : ''} ${p.watchmode_source_id ? 'WM ' + p.watchmode_source_id : ''}</td><td>${p.enabled ? pill('active') : pill('blocked')}</td><td><div class="acts"><button class="btn sm" data-e="${p.id}">Edit</button><button class="btn sm danger" data-d="${p.id}" data-n="${p.name}">Delete</button></div></td></tr>`))}`.s;
    const form = (p = {}) => {
      const m = modal(html`<h2 class="mt0">${p.id ? 'Edit' : 'Add'} provider</h2><form id="pf2" class="fgrid"><p class="form-err full" hidden></p><label class="full">Name *<input name="name" required maxlength="60" value="${p.name || ''}"></label><label class="full">Logo URL (https)<input name="logo_url" value="${p.logo_url || ''}"></label><label class="full">Official website (https)<input name="website_url" value="${p.website_url || ''}"></label><label>Order (1 = first)<input name="priority" type="number" min="1" max="999" value="${p.priority || 100}"></label><label class="chk"><input type="checkbox" name="enabled" ${p.id && !p.enabled ? '' : raw('checked')}> Enabled</label><div class="full row-btns"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" data-x>Cancel</button></div></form>`, 'Provider');
      m.el.querySelector('[data-x]').onclick = m.close;
      qs('#pf2', m.el).onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(e.target); const body = { name: fd.get('name'), priority: Number(fd.get('priority')) || 100, enabled: fd.has('enabled') }; for (const k of ['logo_url', 'website_url']) if (fd.get(k)) body[k] = fd.get(k); try { await (p.id ? api.put(`/admin/providers/${p.id}`, body) : api.post('/admin/providers', body)); m.close(); toast('Provider saved', 'success'); draw(); } catch (x) { err(e.target, x); } };
    };
    qs('#addp').onclick = () => form();
    v.onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.e) form(providers.find((p) => p.id === Number(b.dataset.e)));
      if (b.dataset.d && await confirmDialog(`Delete ${b.dataset.n}? Its listings are removed (they return on the next refresh unless you disable it instead).`, 'Delete')) { try { await api.del(`/admin/providers/${b.dataset.d}`); toast('Deleted'); draw(); } catch (x) { toast(x.message, 'error'); } }
    };
  };
  await draw();
};

// ---------- licensed & public-domain sources ----------
const LIC = { licensed: 'Licensed', public_domain: 'Public domain', open_license: 'Open licence' };
sections.sources = async (v) => {
  qs('#topact').innerHTML = html`<button class="btn primary" id="adds">Add video source</button>`.s;
  v.innerHTML = html`<div class="notice subtle">${ic('info')} <span>A video plays inside Streamora <strong>only</strong> when it is on this list, <strong>verified</strong>, not expired and valid in the viewer's region. Record the rights holder and licence, then verify - the server checks that the URL really serves video. Never add pirated, scraped or unofficial streams, and never use a trailer as a film.</span></div>
    <div class="toolbar"><form id="sf2" class="filters"><input name="q" placeholder="Search titles" aria-label="Search titles"><select name="license" aria-label="Licence type">${options([['licensed', 'Licensed'], ['open', 'Public domain / open'], ['public_domain', 'Public domain only'], ['open_license', 'Open licence only']], '', 'All licence types')}</select><select name="verified" aria-label="Status">${options([['1', 'Verified'], ['0', 'Not verified']], '', 'Any status')}</select></form></div><div id="list"></div><div id="pg"></div>`;
  const P = paged(v, async (page, q, setPage) => {
    const d = await api.get('/admin/sources?' + new URLSearchParams({ page, limit: 15, ...q }));
    qs('#list').innerHTML = table(['Title', 'Video', 'Licence', 'Rights holder', 'Regions / expiry', 'Status', ''], d.items.map((s) => html`<tr><td><span class="t-title">${s.title || '(deleted)'}</span>${s.season ? html`<br><small class="muted">S${s.season}:E${s.episode}</small>` : ''}</td><td class="small"><code>${s.format}</code> ${s.quality || ''}<br><span class="muted" title="${s.url}">${s.url.replace(/^https?:\/\//, '').slice(0, 34)}${s.url.length > 40 ? '...' : ''}</span></td><td>${LIC[s.licenseType]}<br><small class="muted">${s.licenseName || '<missing>'}</small></td><td class="small">${s.rightsHolder || html`<span class="muted">&lt;missing&gt;</span>`}</td><td class="small">${s.territories}${s.expiresAt ? html`<br>until ${s.expiresAt.slice(0, 10)}` : ''}</td><td>${s.verified ? pill('active') : pill('created')} ${s.verified ? 'verified' : 'pending'}${s.probeStatus ? html`<br><small class="${s.probeStatus === 'ok' ? 'muted' : 'form-err'}">${s.probeDetail}</small>` : ''}</td><td><div class="acts">${s.verified ? html`<button class="btn sm" data-un="${s.id}">Unverify</button>` : html`<button class="btn sm primary" data-v="${s.id}">Verify</button>`}<button class="btn sm" data-e="${s.id}">Edit</button><button class="btn sm danger" data-d="${s.id}">Delete</button></div></td></tr>`)).s;
    qs('#pg').innerHTML = pager(d.page, d.pages).s; qs('#pg').onclick = (e) => { const b = e.target.closest('[data-page]'); if (b && !b.disabled) setPage(Number(b.dataset.page)); };
    P.items = d.items;
  });
  const f = qs('#sf2'); f.oninput = debounce(() => P.set(Object.fromEntries([...new FormData(f)].filter(([, x]) => x))), 300); f.onsubmit = (e) => e.preventDefault();
  qs('#adds').onclick = () => sourceForm(null, () => P.go());
  v.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    try {
      if (b.dataset.v) {
        const id = b.dataset.v;
        try { await api.post(`/admin/sources/${id}/verify`, {}); toast('Verified - this source can now be played', 'success'); }
        catch (x) { if (x.status === 422 && x.data?.probe && await confirmDialog(`${x.message} Verify anyway? Only do this if you are certain the URL serves the licensed film.`, 'Verify anyway', false)) { await api.post(`/admin/sources/${id}/verify`, { force: true }); toast('Verified manually', 'success'); } else if (x.status !== 422 || !x.data?.probe) throw x; }
        P.go();
      } else if (b.dataset.un) { await api.post(`/admin/sources/${b.dataset.un}/unverify`); toast('Unverified - no longer playable'); P.go(); }
      else if (b.dataset.e) sourceForm(P.items.find((s) => s.id === Number(b.dataset.e)), () => P.go());
      else if (b.dataset.d && await confirmDialog('Delete this video source?', 'Delete')) { await api.del(`/admin/sources/${b.dataset.d}`); toast('Deleted'); P.go(); }
    } catch (x) { toast(x.message, 'error'); P.go(); }
  };
  P.go();
};
function sourceForm(s, done) {
  const edit = !!s;
  const m = modal(html`<h2 class="mt0">${edit ? 'Edit' : 'Add'} video source</h2><form id="srcf" class="fgrid"><p class="form-err full" hidden></p>
    ${edit ? html`<p class="full"><strong>${s.title}</strong>${s.season ? ` - S${s.season}:E${s.episode}` : ''}<br><small class="muted">Changing the URL, licence, regions or format sends the source back to "pending" until you verify it again.</small></p>` : html`
    <label>Type<select name="type" id="stype">${options([['movie', 'Movie'], ['tv', 'TV episode']], 'movie')}</select></label>
    <label>Find title<input id="sfind" placeholder="Type a title and pick it below" autocomplete="off"></label>
    <label class="full">Title *<select name="mediaId" id="smedia" required><option value="">Search first...</option></select></label>
    <label class="full" id="sepwrap" hidden>Episode *<select name="episodeId" id="sep"></select></label>
    <div class="full panel" style="margin:0;padding:12px"><strong class="small">Internet Archive helper</strong><p class="muted small" style="margin:4px 0 8px">Paste an archive.org item identifier to pre-fill the video URL and licence lead. The licence there is uploader-supplied - confirm it yourself.</p><div class="row-btns"><input id="arc" placeholder="e.g. Nosferatu_1922" style="flex:1;min-width:160px"><button class="btn sm" type="button" id="arcgo">Look up</button></div><div id="arcres" class="small" style="margin-top:8px"></div></div>`}
    <label class="full">Video URL (https, .mp4 or .m3u8 HLS) *<input name="url" id="surl" required value="${s?.url || ''}" placeholder="https://..."></label>
    <label>Quality<select name="quality">${options([['480p', '480p'], ['720p', '720p'], ['1080p', '1080p'], ['4K', '4K']], s?.quality || '', 'Unspecified')}</select></label>
    <label>Licence type *<select name="license_type" id="slt">${options([['licensed', 'Licensed (I hold distribution rights)'], ['public_domain', 'Public domain'], ['open_license', 'Open licence (e.g. Creative Commons)']], s?.licenseType || 'licensed')}</select></label>
    <label class="full">Licence name / contract reference *<input name="license_name" id="sln" maxlength="150" value="${s?.licenseName || ''}" placeholder="e.g. CC BY 3.0, or Distribution agreement #123"></label>
    <label class="full">Licence / public-domain link (required for public domain & open licences)<input name="license_url" id="slu" value="${s?.licenseUrl || ''}" placeholder="https://creativecommons.org/..."></label>
    <label class="full">Rights holder / licensor *<input name="rights_holder" id="srh" maxlength="150" value="${s?.rightsHolder || ''}"></label>
    <label class="full">Attribution shown in the player<input name="attribution" maxlength="300" value="${s?.attribution || ''}"></label>
    <label>Regions (WW or e.g. IN,US)<input name="territories" value="${s?.territories || 'WW'}"></label><label>Licence expires (YYYY-MM-DD)<input name="expires_at" value="${s?.expiresAt ? s.expiresAt.slice(0, 10) : ''}" placeholder="optional"></label>
    <label class="full">Internal notes<textarea name="notes" maxlength="500">${s?.notes || ''}</textarea></label>
    <div class="full row-btns"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" data-x>Cancel</button></div></form>`, 'Video source'); m.el.classList.add('a-modal');
  m.el.querySelector('[data-x]').onclick = m.close;
  const F = (id) => qs('#' + id, m.el);
  if (!edit) {
    const find = debounce(async () => {
      const q = F('sfind').value.trim(); if (q.length < 2) return;
      const d = await api.get(`/admin/${F('stype').value === 'tv' ? 'shows' : 'movies'}?` + new URLSearchParams({ q, limit: 15 }));
      F('smedia').innerHTML = d.items.length ? d.items.map((i) => `<option value="${i.id}">${esc(i.title)} (${i.release_year || '?'})</option>`).join('') : '<option value="">No matches</option>'; F('smedia').dispatchEvent(new Event('change'));
    }, 300);
    F('sfind').oninput = find; F('stype').onchange = () => { F('sepwrap').hidden = F('stype').value !== 'tv'; F('smedia').innerHTML = '<option value="">Search first...</option>'; find(); };
    F('smedia').onchange = async () => { if (F('stype').value !== 'tv' || !F('smedia').value) return; const { episodes } = await api.get(`/admin/shows/${F('smedia').value}/episodes`); F('sep').innerHTML = episodes.map((e) => `<option value="${e.id}">S${e.season_no}:E${e.episode_no} ${esc(e.title)}</option>`).join('') || '<option value="">No episodes</option>'; };
    F('arcgo').onclick = async () => {
      const out = F('arcres'); out.textContent = 'Looking up...';
      try {
        const r = await api.get('/admin/archive/lookup?identifier=' + encodeURIComponent(F('arc').value.trim()));
        out.innerHTML = `<strong>${esc(r.title || r.identifier)}</strong> ${esc(r.year || '')}<br>${esc(r.note)}<br>${r.files.length ? `<select id="arcf">${r.files.map((f, i) => `<option value="${i}">${esc(f.name)}</option>`).join('')}</select> <button type="button" class="btn sm" id="arcuse">Use this file</button>` : 'No MP4 files found.'}`;
        F('arcuse')?.addEventListener('click', () => { F('surl').value = r.files[Number(F('arcf').value)].url; if (r.suggestedLicenseType) F('slt').value = r.suggestedLicenseType; if (r.licenseUrl) F('slu').value = r.licenseUrl; if (r.rights && !F('srh').value) F('srh').value = r.rights.slice(0, 150); });
      } catch (x) { out.textContent = x.message; }
    };
  }
  qs('#srcf', m.el).onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); const body = { ...d }; for (const k of Object.keys(body)) if (body[k] === '') delete body[k];
    try {
      if (edit) { const r = await api.put(`/admin/sources/${s.id}`, body); toast(r.reverify ? 'Saved - verify it again before it plays' : 'Saved', 'success'); }
      else { if (!body.mediaId) return err(e.target, new Error('Pick a title first')); body.mediaId = Number(body.mediaId); if (body.episodeId) body.episodeId = Number(body.episodeId); await api.post('/admin/sources', body); toast('Added - verify it to make it playable', 'success'); }
      m.close(); done();
    } catch (x) { err(e.target, x); }
  };
}

boot();
