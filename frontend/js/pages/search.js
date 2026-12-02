import { html, raw, api, qs, qsa, fmt, cached, debounce } from '../lib.js';
import { grid, pager, options, skeletonGrid, empty, errorBox } from '../ui.js';
import { query, setQuery } from '../router.js';

export default async function () {
  const meta = await cached('/meta', 300000); const q0 = query(); const val = (k) => q0[k] || '';
  const hist = await api.get('/search/history').catch(() => ({ items: [] }));
  return {
    title: val('q') ? `Search: ${val('q')}` : 'Search',
    view: html`<section class="page wide"><form id="sform" class="big-search" role="search"><input id="sq" name="q" type="search" value="${val('q')}" placeholder="Search movies, TV shows, anime..." aria-label="Search" maxlength="100" autocomplete="off" autofocus><button class="btn primary">Search</button></form>
      <form class="filters" id="filters"><label>Type<select name="type">${options([['movie', 'Movies'], ['tv', 'TV shows']], val('type'), 'All')}</select></label><label>Genre<select name="genre">${options(meta.genres.map((g) => [g.slug, g.name]), val('genre'), 'All genres')}</select></label><label>Language<select name="language">${options(meta.languages.map((l) => [l.code, fmt.lang(l.code)]), val('language'), 'All languages')}</select></label><label>Year<select name="year">${options(meta.years.map((y) => [y, y]), val('year'), 'Any year')}</select></label><label>Min rating<select name="rating">${options([[5, '5+'], [6, '6+'], [7, '7+'], [8, '8+']], val('rating'), 'Any')}</select></label></form>
      <div id="recent">${hist.items.length ? html`<div class="chips"><span class="muted">Recent searches</span>${hist.items.map((h) => html`<button class="chip" data-q="${h}">${h}</button>`)}<button class="link" id="clearhist">Clear</button></div>` : ''}</div>
      <p class="count muted" id="count" aria-live="polite"></p><div id="results"></div><div id="pager"></div></section>`,
    mount(r) {
      const res = qs('#results', r); const pg = qs('#pager', r); const cnt = qs('#count', r); const input = qs('#sq', r);
      const run = async (save) => {
        const q = query(); const text = (q.q || '').trim();
        if (text.length < 1) { cnt.textContent = ''; pg.innerHTML = ''; res.innerHTML = empty('Search the catalogue', 'Type a title, then narrow results with filters.').s; return; }
        const p = new URLSearchParams({ q: text, page: q.page || 1, limit: 24 }); for (const k of ['type', 'genre', 'language', 'year', 'rating']) if (q[k]) p.set(k, q[k]); if (save) p.set('save', 'true');
        res.innerHTML = skeletonGrid(8).s;
        try { const d = await api.get('/search?' + p); cnt.textContent = d.total ? `${d.total} result${d.total === 1 ? '' : 's'} for "${text}"` : ''; res.innerHTML = (d.items.length ? grid(d.items) : empty(`No results for "${text}"`, 'Check the spelling or try a different filter.')).s; pg.innerHTML = pager(d.page, d.pages).s; document.title = `Search: ${text} - Streamora`; } catch (e) { res.innerHTML = errorBox(e.message).s; }
      };
      qs('#sform', r).onsubmit = (e) => { e.preventDefault(); setQuery({ q: input.value.trim(), page: '' }); run(true); };
      input.addEventListener('input', debounce(() => { setQuery({ q: input.value.trim(), page: '' }); run(false); }, 350));
      qs('#filters', r).onchange = (e) => { setQuery({ [e.target.name]: e.target.value, page: '' }); run(false); };
      pg.onclick = (e) => { const b = e.target.closest('[data-page]'); if (!b || b.disabled) return; setQuery({ page: b.dataset.page }); run(false); scrollTo({ top: 0 }); };
      qs('#recent', r).onclick = async (e) => {
        const c = e.target.closest('[data-q]'); if (c) { input.value = c.dataset.q; setQuery({ q: c.dataset.q, page: '' }); run(true); }
        if (e.target.id === 'clearhist') { await api.del('/search/history'); qs('#recent', r).innerHTML = ''; }
      };
      run(false);
    },
  };
}
