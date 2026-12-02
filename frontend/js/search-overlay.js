// Full-screen search overlay: live results from the local (TMDB-synced) catalogue, recent searches, genre shortcuts.
import { html, api, qs, qsa, debounce, ic, esc } from './lib.js';
import { card } from './ui.js';
import { navigate } from './router.js';

let open = null;

export function openSearch(initial = '') {
  if (open) { qs('#so-input')?.focus(); return; }
  const prev = document.activeElement;
  const el = document.createElement('div');
  el.className = 'search-ov'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Search');
  el.innerHTML = html`<div class="so-in">
    <form class="so-bar" id="so-form" role="search" autocomplete="off">${ic('search')}<input id="so-input" type="search" placeholder="Search movies, TV shows, anime..." aria-label="Search titles" maxlength="100" value="${initial}"><button type="button" class="so-x" id="so-close" aria-label="Close search">${ic('x')}</button></form>
    <div id="so-body"></div></div>`.s;
  document.body.appendChild(el); document.body.classList.add('noscroll');
  requestAnimationFrame(() => el.classList.add('on'));
  const input = qs('#so-input', el); const body = qs('#so-body', el); let seq = 0; let meta = null; let hist = [];

  const close = () => {
    if (!open) return; open = null; document.removeEventListener('keydown', onKey);
    el.classList.remove('on'); document.body.classList.remove('noscroll'); setTimeout(() => el.remove(), 180); prev?.focus?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  open = { close };

  const idle = () => {
    const genres = (meta?.genres || []).slice(0, 14);
    body.innerHTML = html`${hist.length ? html`<p class="so-hint">Recent searches</p><div class="so-chips">${hist.map((h) => html`<button class="chip" data-q="${h}">${h}</button>`)}</div>` : ''}
      ${genres.length ? html`<p class="so-hint">Browse by genre</p><div class="so-chips">${genres.map((g) => html`<a class="chip" href="/movies?genre=${g.slug}" data-go>${g.name}</a>`)}</div>` : ''}
      <p class="so-hint">Type to search the catalogue by title, genre or language.</p>`.s;
  };
  const run = debounce(async () => {
    const q = input.value.trim(); const my = ++seq;
    if (!q) return idle();
    try {
      const r = await api.get('/search?' + new URLSearchParams({ q, limit: 18, sort: 'popularity' }));
      if (my !== seq) return;
      body.innerHTML = r.items.length
        ? html`<p class="so-hint" aria-live="polite">${r.total} result${r.total === 1 ? '' : 's'} for "${q}"</p><div class="so-grid">${r.items.map((it) => card(it))}</div>${r.total > r.items.length ? html`<div class="so-more"><a class="btn" href="/search?q=${encodeURIComponent(q)}" data-go>See all ${r.total} results</a></div>` : ''}`.s
        : html`<p class="so-hint" aria-live="polite">No results for "${q}". Check the spelling or try a different title.</p>`.s;
    } catch (e) { if (my === seq) body.innerHTML = `<p class="so-hint">${esc(e.message)}</p>`; }
  }, 240);

  input.addEventListener('input', run);
  qs('#so-close', el).onclick = close;
  qs('#so-form', el).onsubmit = (e) => { e.preventDefault(); const q = input.value.trim(); if (q) { close(); navigate('/search?q=' + encodeURIComponent(q)); } };
  el.addEventListener('click', (e) => {
    if (e.target.closest('.preview')) return;
    const c = e.target.closest('[data-q]'); if (c) { input.value = c.dataset.q; run(); return; }
    const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); close(); navigate(g.getAttribute('href')); return; }
    if (e.target.closest('.card a[data-link], [data-act]')) setTimeout(close, 0); // navigating from a result closes the overlay
  });
  (async () => {
    try { [meta, hist] = await Promise.all([api.get('/meta'), api.get('/search/history').then((d) => d.items).catch(() => [])]); } catch (_) { meta = null; }
    if (!input.value.trim()) idle(); else run();
  })();
  input.focus(); input.setSelectionRange(input.value.length, input.value.length);
  if (initial) run();
}
