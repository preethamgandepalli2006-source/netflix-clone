import { html, api, qs, toast, fmt } from '../lib.js';
import { grid, empty, confirmDialog } from '../ui.js';

export default async function ({ path }) {
  if (path === '/my-list') {
    const d = await api.get('/watchlist');
    return {
      title: 'My List',
      view: html`<section class="page wide"><header class="page-head"><h1>My List</h1><p class="muted">Titles you've saved to watch later.</p></header><div id="content">${d.items.length ? grid(d.items) : empty('Your list is empty', 'Tap + on any title to save it here.', ['Browse titles', '/home'])}</div></section>`,
      mount(r) { const h = (e) => { if (!e.detail.inList) { qs(`.card[data-type="${e.detail.type}"][data-id="${e.detail.id}"]`, r)?.remove(); if (!qs('.card', r)) qs('#content', r).innerHTML = empty('Your list is empty', 'Tap + on any title to save it here.', ['Browse titles', '/home']).s; } }; document.addEventListener('listchange', h); },
    };
  }
  const [cont, hist] = await Promise.all([api.get('/history/continue'), api.get('/history')]);
  const rest = hist.items;
  return {
    title: 'Continue Watching',
    view: html`<section class="page wide"><header class="page-head split"><div><h1>Continue Watching</h1><p class="muted">Pick up right where you left off.</p></div>${rest.length ? html`<button class="btn danger sm" id="clear">Clear viewing history</button>` : ''}</header>
      <div id="cont">${cont.items.length ? grid(cont.items, { progress: true }) : empty('Nothing in progress', 'Start watching something and it will show up here.', ['Browse titles', '/home'])}</div>
      ${rest.length ? html`<h2 class="sec">Recently watched</h2><div id="hist" class="hist">${rest.map((i) => html`<div class="hist-row"><a href="/title/${i.type}/${i.id}" data-link><img src="${i.poster}" alt="" width="60" height="90" loading="lazy"></a><div><a href="/title/${i.type}/${i.id}" data-link><strong>${i.title}</strong></a><p class="muted small">${i.completed ? 'Finished' : Math.round((i.progress || 0) * 100) + '% watched'} \u2022 ${fmt.ago(i.watchedAt)}</p></div><button class="btn sm" data-act="play" data-type="${i.type}" data-id="${i.id}">${i.completed ? 'Watch again' : 'Resume'}</button><button class="btn sm" data-rm="${i.type}:${i.id}" aria-label="Remove ${i.title} from history">Remove</button></div>`)}</div>` : ''}</section>`,
    mount(r) {
      qs('#clear', r)?.addEventListener('click', async () => { if (await confirmDialog('This clears the viewing history and Continue Watching for the current profile.', 'Clear history')) { await api.del('/history'); toast('Viewing history cleared', 'success'); location.reload(); } });
      r.addEventListener('click', async (e) => { const b = e.target.closest('[data-rm]'); if (!b) return; const [t, id] = b.dataset.rm.split(':'); await api.del(`/history/${t}/${id}`); b.closest('.hist-row').remove(); qs(`#cont .card[data-type="${t}"][data-id="${id}"]`)?.remove(); });
    },
  };
}
