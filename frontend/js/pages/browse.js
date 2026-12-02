import { html, raw, api, qs, qsa, fmt, cached } from '../lib.js';
import { grid, pager, options, skeletonGrid, empty, errorBox, row } from '../ui.js';
import { query, setQuery } from '../router.js';

const CONFIG = {
  '/movies': { title: 'Movies', sub: 'Blockbusters, indies and everything in between', base: { type: 'movie' } },
  '/tv-shows': { title: 'TV Shows', sub: 'Binge-worthy series from around the world', base: { type: 'tv' }, categories: true },
  '/series': { title: 'Web Series', sub: 'Original web series and streaming shows', base: { type: 'tv', category: 'web_series' } },
  '/anime': { title: 'Anime', sub: 'Anime series and films', base: { category: 'anime' } },
  '/trending': { title: 'Trending Now', sub: 'What everyone is watching this week', base: { flag: 'is_trending', sort: 'popularity' }, noSort: true },
  '/popular': { title: 'Popular Movies', sub: 'The most-watched movies right now', base: { type: 'movie', flag: 'is_popular' } },
  '/latest': { title: 'Latest Releases', sub: 'Fresh arrivals, newest first', base: { released: 'true', sort: 'newest' }, upcoming: true },
};
const SORTS = [['popularity', 'Most popular'], ['rating', 'Top rated'], ['newest', 'Newest'], ['year', 'Release year'], ['title', 'A-Z']];

export default async function ({ path }) {
  const cfg = CONFIG[path];
  const meta = await cached('/meta', 300000);
  const q0 = query();
  const val = (k) => q0[k] || '';
  const filters = html`<form class="filters" id="filters" aria-label="Filters">
    <label>Genre<select name="genre">${options(meta.genres.map((g) => [g.slug, g.name]), val('genre'), 'All genres')}</select></label>
    <label>Language<select name="language">${options(meta.languages.map((l) => [l.code, fmt.lang(l.code)]), val('language'), 'All languages')}</select></label>
    <label>Year<select name="year">${options(meta.years.map((y) => [y, y]), val('year'), 'Any year')}</select></label>
    <label>Min rating<select name="rating">${options([[5, '5+'], [6, '6+'], [7, '7+'], [8, '8+']], val('rating'), 'Any rating')}</select></label>
    ${cfg.noSort ? '' : html`<label>Sort by<select name="sort">${options(SORTS, val('sort') || cfg.base.sort || 'popularity')}</select></label>`}
    ${cfg.categories ? html`<label>Category<select name="category">${options(meta.categories.filter((c) => ['tv', 'web_series', 'kdrama', 'anime'].includes(c.slug)).map((c) => [c.slug, c.name]), val('category'), 'All TV')}</select></label>` : ''}
    <button type="button" class="btn sm" id="reset">Reset</button></form>`;
  return {
    title: cfg.title,
    view: html`<section class="page wide"><header class="page-head"><h1>${cfg.title}</h1><p class="muted">${cfg.sub}</p></header>${filters}<p class="count muted" id="count" aria-live="polite"></p><div id="results">${skeletonGrid()}</div><div id="pager"></div>${cfg.upcoming ? html`<div id="upcoming"></div>` : ''}</section>`,
    async mount(r) {
      const res = qs('#results', r); const pg = qs('#pager', r); const cnt = qs('#count', r);
      const load = async () => {
        const q = query(); const p = new URLSearchParams();
        for (const [k, v] of Object.entries(cfg.base)) p.set(k, v);
        for (const k of ['genre', 'language', 'year', 'rating', 'sort', 'category']) if (q[k]) p.set(k, q[k]);
        p.set('page', q.page || 1); p.set('limit', 24);
        res.innerHTML = skeletonGrid().s;
        try {
          const d = await api.get('/browse?' + p);
          cnt.textContent = d.total ? `${d.total} title${d.total === 1 ? '' : 's'}` : '';
          res.innerHTML = (d.items.length ? grid(d.items) : empty('No titles found', 'Try changing or resetting your filters.')).s;
          pg.innerHTML = pager(d.page, d.pages).s;
        } catch (e) { res.innerHTML = errorBox(e.message).s; qs('[data-retry]', res)?.addEventListener('click', load); }
      };
      qs('#filters', r).onchange = (e) => { setQuery({ [e.target.name]: e.target.value, page: '' }); load(); };
      qs('#reset', r).onclick = () => { qsa('#filters select', r).forEach((s) => { s.selectedIndex = cfg.base.sort && s.name === 'sort' ? s.selectedIndex : 0; }); history.replaceState({}, '', location.pathname); qsa('#filters select', r).forEach((s) => { if (s.name !== 'sort') s.value = ''; }); load(); };
      pg.onclick = (e) => { const b = e.target.closest('[data-page]'); if (!b || b.disabled) return; setQuery({ page: b.dataset.page }); load(); scrollTo({ top: 0, behavior: 'smooth' }); };
      await load();
      if (cfg.upcoming) { try { const u = await api.get('/browse?upcoming=true&limit=20&sort=newest'); if (u.items.length) qs('#upcoming', r).innerHTML = row({ title: 'Coming Soon', items: u.items }).s; } catch (_) { /* optional */ } }
    },
  };
}
