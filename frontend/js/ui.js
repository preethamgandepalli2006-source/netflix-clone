import { html, raw, esc, api, toast, fmt, ic, qs, qsa, PLAN_LABEL } from './lib.js';
import { navigate, state } from './router.js';

const certClass = (c) => (c ? 'cert' : 'cert hide');

// ---- artwork: only real TMDB images. A title without artwork (or whose image fails) gets a plain neutral tile with its name. ----
export const art = (src, title, o = {}) => (src
  ? html`<img src="${src}" alt="${o.alt ?? ''}" data-art="${title}" ${o.eager ? raw('fetchpriority="high"') : raw('loading="lazy"')} decoding="async" width="${o.w || 300}" height="${o.h || 450}">`
  : html`<div class="no-art" role="img" aria-label="${title}"><span>${title}</span></div>`);
document.addEventListener('error', (e) => {
  const i = e.target; if (!(i instanceof HTMLImageElement) || !i.dataset.art) return;
  const d = document.createElement('div'); d.className = 'no-art'; d.setAttribute('role', 'img'); d.setAttribute('aria-label', i.dataset.art);
  const sp = document.createElement('span'); sp.textContent = i.dataset.art; d.appendChild(sp); i.replaceWith(d);
}, true);

// ---- streaming providers ----
export const providerLogo = (p, big) => (p.logo ? html`<img src="${p.logo}" alt="" loading="lazy" width="40" height="40">` : html`<span class="logo-txt ${big ? 'lg' : ''}" aria-hidden="true">${(p.name || '?').slice(0, 2)}</span>`);
export const TYPE_LABEL = { subscription: 'Stream (included with subscription)', free: 'Watch free', rent: 'Rent', buy: 'Buy' };
const money = (o) => (o.price ? ` \u2022 ${o.currency === 'INR' ? '\u20b9' : o.currency === 'USD' ? '$' : (o.currency || '') + ' '}${o.price}` : '');
// Each offer links out to the official service page (opens in a new tab). We never embed or proxy third-party players.
export function offersView(av, { compact } = {}) {
  const offers = av?.offers || [];
  if (!offers.length) return html`<p class="muted">No streaming services are listed for this title in ${av?.region || 'your region'} right now.</p>`;
  const groups = ['subscription', 'free', 'rent', 'buy'].map((k) => [k, offers.filter((o) => o.type === k)]).filter(([, l]) => l.length);
  return html`${groups.map(([k, l]) => html`<div class="offer-group"><h3>${TYPE_LABEL[k]}</h3><ul class="offers">${l.map((o) => html`<li class="offer">${providerLogo(o.provider, true)}<div><strong>${o.provider.name}</strong><small class="muted">${TYPE_LABEL[k]}${o.withAds ? ' (with ads)' : ''}${money(o)}${o.quality ? ' \u2022 ' + o.quality : ''}</small></div>${o.url ? html`<a class="btn sm primary" href="${o.url}" target="_blank" rel="noopener noreferrer" style="margin-left:auto" aria-label="Open ${o.provider.name} to watch (opens the official site)">Open ${o.provider.name}</a>` : html`<span class="muted small" style="margin-left:auto">No link</span>`}</li>`)}</ul></div>`)}
    ${compact ? '' : html`<p class="small muted attr">${av.attribution || ''}</p>`}`;
}
export function providerModal(title, av) {
  return openModal(html`<h2 class="mt0">Where to watch ${title}</h2><p class="muted">Choose an official service. You will be taken to that service's own page; you may need an account or subscription there.</p>${offersView(av, { compact: true })}<p class="small muted attr">${av?.attribution || ''}</p>`.s, { label: 'Where to watch' });
}
export const logoRow = (offers, max = 4) => { const seen = new Map(); for (const o of offers || []) if (!seen.has(o.provider.id)) seen.set(o.provider.id, o.provider); const l = [...seen.values()]; return l.length ? html`<span class="logos" title="${l.map((p) => p.name).join(', ')}">${l.slice(0, max).map((p) => p.logo ? html`<img src="${p.logo}" alt="${p.name}" loading="lazy">` : html`<span class="logo-txt" title="${p.name}">${p.name.slice(0, 2)}</span>`)}</span>` : ''; };

const REG = new Map();
export const itemOf = (type, id) => REG.get(type + ':' + id);
export function card(it, o = {}) {
  REG.set(it.type + ':' + it.id, it);
  const href = `/title/${it.type}/${it.id}`;
  const lock = it.access && it.access !== 'free';
  return html`<article class="card" data-type="${it.type}" data-id="${it.id}">
    <a class="card-poster" href="${href}" data-link aria-label="${it.title}">
      ${art(it.poster, it.title)}
      ${o.rank ? html`<span class="rank" aria-hidden="true">${o.rank}</span>` : ''}
      ${lock ? html`<span class="badge lock" title="Requires ${PLAN_LABEL[it.access]} plan or higher">${ic('lock')} ${PLAN_LABEL[it.access]}</span>` : ''}
      ${o.progress !== undefined ? html`<div class="progress" role="progressbar" aria-valuenow="${Math.round(o.progress * 100)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${Math.max(3, Math.round(o.progress * 100))}%"></i></div>` : ''}
      <div class="card-over">
        <div class="actions">
          <button type="button" class="round primary" data-act="play" data-type="${it.type}" data-id="${it.id}" aria-label="Play ${it.title}">${ic('play')}</button>
          <button type="button" class="round" data-act="list" data-type="${it.type}" data-id="${it.id}" aria-pressed="${String(it.inList)}" aria-label="${it.inList ? 'Remove from' : 'Add to'} My List">${ic(it.inList ? 'check' : 'plus')}</button>
          <span class="round" data-act="info" data-href="${href}" role="link" tabindex="0" aria-label="More information about ${it.title}">${ic('info')}</span>
          ${o.remove ? html`<button type="button" class="round" data-act="remove" data-type="${it.type}" data-id="${it.id}" aria-label="Remove ${it.title}">${ic('x')}</button>` : ''}
        </div>
        <p class="meta">${it.rating ? html`<span class="rate">${ic('star')} ${Number(it.rating).toFixed(1)}</span>` : ''}<span>${it.year || ''}</span>${it.certification ? html`<span class="cert">${it.certification}</span>` : ''}</p>
        <p class="genres">${(it.genres || []).slice(0, 3).map((g) => g.name).join(' \u2022 ')}</p>
      </div>
    </a>
    <div class="card-cap"><span class="t">${it.title}</span><span class="y">${it.year || ''}</span></div>
  </article>`;
}

export function row(r) {
  return html`<section class="row" data-row="${r.key || ''}" aria-label="${r.title}">
    <div class="row-head"><h2>${r.href ? html`<a href="${r.href}" data-link>${r.title}<span class="explore"> Explore all ${ic('right')}</span></a>` : r.title}</h2></div>
    <div class="row-wrap">
      <button type="button" class="row-btn left" data-scroll="-1" aria-label="Scroll left">${ic('left')}</button>
      <div class="row-track">${r.items.map((it, i) => card(it, { rank: r.ranked ? i + 1 : 0, progress: r.key === 'continue' ? it.progress : undefined }))}</div>
      <button type="button" class="row-btn right" data-scroll="1" aria-label="Scroll right">${ic('right')}</button>
    </div>
  </section>`;
}
export const grid = (items, o = {}) => html`<div class="grid">${items.map((it) => card(it, { progress: o.progress ? it.progress : undefined, remove: o.remove }))}</div>`;
export const skeletonRows = (n = 3) => html`${Array.from({ length: n }, () => html`<section class="row"><div class="row-head"><div class="sk sk-title"></div></div><div class="row-track">${Array.from({ length: 8 }, () => html`<div class="sk sk-card"></div>`)}</div></section>`)}`;
export const skeletonGrid = (n = 12) => html`<div class="grid">${Array.from({ length: n }, () => html`<div class="sk sk-card"></div>`)}</div>`;
export const spinner = (label = 'Loading') => html`<div class="spinner-wrap" role="status"><div class="spinner"></div><span class="sr">${label}</span></div>`;
export const empty = (title, text, cta) => html`<div class="empty"><h2>${title}</h2><p>${text}</p>${cta ? html`<a class="btn primary" href="${cta[1]}" data-link>${cta[0]}</a>` : ''}</div>`;
export const errorBox = (msg) => html`<div class="empty error"><h2>Something went wrong</h2><p>${msg}</p><button class="btn" data-retry>Try again</button></div>`;
export function pager(page, pages) {
  if (pages <= 1) return '';
  const nums = []; for (let i = Math.max(1, page - 2); i <= Math.min(pages, page + 2); i++) nums.push(i);
  return html`<nav class="pager" aria-label="Pagination"><button class="btn sm" data-page="${page - 1}" ${page <= 1 ? raw('disabled') : ''}>Previous</button>${nums.map((n) => html`<button class="btn sm ${n === page ? 'primary' : ''}" data-page="${n}" ${n === page ? raw('aria-current="page"') : ''}>${n}</button>`)}<button class="btn sm" data-page="${page + 1}" ${page >= pages ? raw('disabled') : ''}>Next</button></nav>`;
}
export const options = (list, value, any) => html`${any ? html`<option value="">${any}</option>` : ''}${list.map(([v, l]) => html`<option value="${v}" ${String(v) === String(value ?? '') ? raw('selected') : ''}>${l}</option>`)}`;

// ---- modal ----
export function openModal(content, { onClose, wide, label = 'Dialog' } = {}) {
  const prev = document.activeElement;
  const el = document.createElement('div'); el.className = 'modal-back';
  el.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(label)}"><button class="modal-x" aria-label="Close">${icons_x()}</button><div class="modal-body">${content}</div></div>`;
  document.body.appendChild(el); document.body.classList.add('noscroll');
  const close = () => { document.removeEventListener('keydown', key); el.remove(); document.body.classList.remove('noscroll'); prev?.focus?.(); onClose?.(); };
  const key = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('.modal-x')) close(); });
  el.querySelector('button, a, input, select, textarea')?.focus();
  return { el, close };
}
const icons_x = () => ic('x').s;
export const confirmDialog = (message, ok = 'Confirm', danger = true) => new Promise((resolve) => {
  const m = openModal(html`<h2 class="mt0">Are you sure?</h2><p class="muted">${message}</p><div class="row-btns"><button class="btn" data-no>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${ok}</button></div>`.s, { label: 'Confirm', onClose: () => resolve(false) });
  m.el.querySelector('[data-no]').onclick = () => m.close();
  m.el.querySelector('[data-yes]').onclick = () => { resolve(true); m.el.remove(); document.body.classList.remove('noscroll'); };
});
export function trailerModal(key, title) {
  if (!/^[\w-]{6,20}$/.test(key || '')) return toast('No trailer available', 'error');
  openModal(`<div class="trailer"><iframe src="https://www.youtube-nocookie.com/embed/${key}?autoplay=1&rel=0" title="${esc(title)} trailer" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`, { wide: true, label: title + ' trailer' });
}

// ---- global delegated actions: play / add to list / info / row scrolling / link clicks ----
export async function toggleList(type, id, btn) {
  const on = btn.getAttribute('aria-pressed') === 'true';
  try {
    if (on) await api.del(`/watchlist/${type}/${id}`); else await api.post('/watchlist', { type, id: Number(id) });
    for (const b of qsa(`[data-act="list"][data-type="${type}"][data-id="${id}"]`)) { b.setAttribute('aria-pressed', String(!on)); const t = b.querySelector('.lbl'); b.innerHTML = (ic(on ? 'plus' : 'check').s) + (t ? `<span class="lbl">${on ? 'My List' : 'In My List'}</span>` : ''); b.setAttribute('aria-label', (on ? 'Add to' : 'Remove from') + ' My List'); }
    toast(on ? 'Removed from My List' : 'Added to My List', 'success');
    document.dispatchEvent(new CustomEvent('listchange', { detail: { type, id, inList: !on } }));
  } catch (e) { toast(e.message, 'error'); }
}
export function installGlobalHandlers() {
  installPreview();
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b) {
      e.preventDefault(); e.stopPropagation();
      const { act, type, id } = b.dataset;
      if (act === 'play') navigate(`/watch/${type}/${id}`);
      else if (act === 'info') navigate(b.dataset.href);
      else if (act === 'list') toggleList(type, id, b);
      return;
    }
    const a = e.target.closest('a[data-link], a[href^="/"]');
    if (a && !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !a.target && !a.hasAttribute('download') && a.origin === location.origin && !a.getAttribute('href').startsWith('/api/') && !a.pathname.startsWith('/admin') && !a.getAttribute('href').startsWith('/#') && a.pathname !== '/') {
      e.preventDefault(); navigate(a.pathname + a.search + a.hash); return;
    }
    const s = e.target.closest('[data-scroll]');
    if (s) { const t = s.parentElement.querySelector('.row-track'); t.scrollBy({ left: Number(s.dataset.scroll) * t.clientWidth * 0.85, behavior: 'smooth' }); }
  });
  document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-act="info"]')) { e.preventDefault(); navigate(e.target.dataset.href); } });
}


// ---- hover preview (desktop pointer devices): backdrop, quick actions and a short synopsis, anchored to the hovered card ----
export function installPreview() {
  if (!matchMedia('(hover:hover) and (min-width:901px)').matches) return;
  let pv = null; let timer = null; let hideT = null; let cur = null;
  const kill = (now) => { clearTimeout(timer); if (!pv) return; const el = pv; pv = null; cur = null; el.classList.remove('on'); setTimeout(() => el.remove(), now ? 0 : 160); };
  const show = (c) => {
    const type = c.dataset.type; const id = c.dataset.id; const it = c._item; if (!it) return;
    const r = c.querySelector('.card-poster').getBoundingClientRect();
    const w = Math.max(r.width * 1.7, 300); const el = document.createElement('div'); el.className = 'preview'; el.style.width = w + 'px'; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = html`<div class="pv-media">${art(it.backdrop || it.poster, it.title, { w: 480, h: 270 })}<span class="pv-title">${it.title}</span></div>
      <div class="pv-body"><div class="actions"><button type="button" class="round primary" data-act="play" data-type="${type}" data-id="${id}" tabindex="-1" aria-label="Watch ${it.title}">${ic('play')}</button><button type="button" class="round" data-act="list" data-type="${type}" data-id="${id}" tabindex="-1" aria-pressed="${String(it.inList)}" aria-label="My List">${ic(it.inList ? 'check' : 'plus')}</button><span class="round" data-act="info" data-href="/title/${type}/${id}" tabindex="-1" aria-label="Details">${ic('info')}</span></div>
      <p class="meta">${it.rating ? html`<span class="rate">${ic('star')} ${Number(it.rating).toFixed(1)}</span>` : ''}<span>${it.year || ''}</span>${it.certification ? html`<span class="cert">${it.certification}</span>` : ''}<span>${it.type === 'tv' ? (it.seasons || 1) + ' Season' + (it.seasons > 1 ? 's' : '') : fmt.runtime(it.runtime)}</span></p>
      <p class="genres">${(it.genres || []).slice(0, 3).map((g) => g.name).join(' \u2022 ')}</p>${it.overview ? html`<p class="pv-ov">${it.overview}</p>` : ''}</div>`.s;
    document.body.appendChild(el);
    const h = el.offsetHeight; let left = r.left + r.width / 2 - w / 2; left = Math.max(12, Math.min(innerWidth - w - 12, left));
    let top = r.top + r.height / 2 - h / 2; top = Math.max(72, Math.min(innerHeight - h - 12, top));
    el.style.left = left + 'px'; el.style.top = top + 'px'; pv = el; cur = c;
    requestAnimationFrame(() => el.classList.add('on'));
    el.addEventListener('mouseenter', () => clearTimeout(hideT)); el.addEventListener('mouseleave', () => kill());
    el.addEventListener('click', () => kill(true));
  };
  document.addEventListener('mouseover', (e) => {
    const c = e.target.closest?.('.card'); if (!c || c === cur) return; c._item ||= itemOf(c.dataset.type, Number(c.dataset.id)); if (!c._item) return;
    clearTimeout(timer); clearTimeout(hideT); if (pv) kill(true);
    timer = setTimeout(() => show(c), 450);
  });
  document.addEventListener('mouseout', (e) => {
    const c = e.target.closest?.('.card'); if (!c) return;
    if (e.relatedTarget && (c.contains(e.relatedTarget) || e.relatedTarget.closest?.('.preview'))) return;
    clearTimeout(timer); hideT = setTimeout(() => { if (!pv?.matches(':hover')) kill(); }, 120);
  });
  addEventListener('scroll', () => kill(true), { passive: true, capture: true });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') kill(true); });
}
