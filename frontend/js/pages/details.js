import { html, raw, api, qs, qsa, ic, fmt, toast, PLAN_LABEL, esc } from '../lib.js';
import { row, trailerModal, art, offersView, providerModal, logoRow } from '../ui.js';
import { navigate, state } from '../router.js';

export default async function ({ params }) {
  const { title: t } = await api.get(`/title/${params.type}/${params.id}`);
  const isTv = t.type === 'tv';
  const prog = t.progress && !t.completed ? t.progress : null;
  const epById = (id) => t.episodes?.find((e) => e.id === id);
  const resumeEp = isTv ? (epById(prog?.episodeId) || epById(t.progress?.episodeId) || t.episodes?.[0]) : null;
  const playLabel = t.locked ? `Unlock with ${PLAN_LABEL[Object.keys(PLAN_LABEL)[t.requiredTier]]}` : prog && (prog.positionSec > 5 || isTv) ? 'Resume' : 'Play';
  const w = t.watch || { mode: t.hasStream ? 'internal' : 'unavailable', providers: [] };
  const av = t.availability || { offers: [] };
  const lic = w.license;
  const licLabel = { licensed: 'Licensed to Streamora', public_domain: 'Public domain', open_license: 'Openly licensed' };
  const seasons = isTv ? [...new Set((t.episodes || []).map((e) => e.season))] : [];
  const epList = (s) => (t.episodes || []).filter((e) => e.season === s).map((e) => html`<li class="ep"><a class="ep-img" href="/watch/tv/${t.id}?episode=${e.id}" data-link><img src="${e.still}" alt="" loading="lazy" width="160" height="90"></a><div class="ep-body"><h3><span class="n">${e.number}.</span> ${e.title}</h3><p class="muted small">${[e.runtime ? fmt.runtime(e.runtime) : '', e.airDate ? fmt.date(e.airDate) : ''].filter(Boolean).join(' \u2022 ')}</p><p class="small">${e.overview}</p></div><a class="btn sm ${e.playable ? 'primary' : ''}" href="/watch/tv/${t.id}?episode=${e.id}" data-link aria-label="Play episode ${e.number}">${ic('play')} ${e.playable ? 'Play' : 'Trailer'}</a></li>`);
  return {
    title: t.title,
    view: html`<section class="detail"><div class="detail-hero">${t.backdrop ? html`<img class="hero-bg" src="${t.backdrop}" alt="" fetchpriority="high">` : ''}<div class="detail-in">
      <div class="detail-poster">${art(t.poster, t.title, { alt: `Poster for ${t.title}`, eager: true })}</div>
      <div class="detail-main"><p class="eyebrow">${isTv ? 'Series' : 'Film'}${t.category === 'anime' ? ' \u2022 Anime' : ''}${t.category === 'kdrama' ? ' \u2022 K-Drama' : ''}</p><h1>${t.title}</h1>
        <p class="meta">${t.rating ? html`<span class="rate">${ic('star')} ${Number(t.rating).toFixed(1)}</span>` : ''}${t.reviewSummary.count ? html`<span>${t.reviewSummary.average}/5 from ${t.reviewSummary.count} member${t.reviewSummary.count > 1 ? 's' : ''}</span>` : ''}<span>${t.year || ''}</span>${t.certification ? html`<span class="cert">${t.certification}</span>` : ''}<span>${isTv ? `${t.seasons || 1} Season${t.seasons > 1 ? 's' : ''}` : fmt.runtime(t.runtime)}</span><span>${fmt.lang(t.language)}</span></p>
        <p class="genres-line">${t.genres.map((g) => html`<a class="chip" href="/${isTv ? 'tv-shows' : 'movies'}?genre=${g.slug}" data-link>${g.name}</a>`)}</p>
        <p class="overview">${t.overview || 'No description available.'}</p>
        ${t.locked ? html`<p class="notice">${ic('lock')} This title is part of the <strong>${PLAN_LABEL[Object.keys(PLAN_LABEL)[t.requiredTier]]}</strong> plan or higher. You're on <strong>${PLAN_LABEL[state.plan?.code || 'free']}</strong>.</p>` : ''}
        ${w.mode === 'providers' ? html`<p class="on-line"><span>Available on</span>${logoRow(av.offers, 6)}<span class="muted small">${[...new Set(av.offers.map((o) => o.provider.name))].slice(0, 4).join(', ')}</span></p>` : ''}
        ${w.mode === 'unavailable' ? html`<p class="notice subtle">Currently unavailable for streaming in ${av.region || 'your region'}.${t.trailerKey ? ' You can still watch the official trailer.' : ''}</p>` : ''}
        <div class="hero-btns">${t.locked ? html`<a class="btn primary lg" href="/plans" data-link>${ic('lock')} ${playLabel}</a>`
          : w.mode === 'internal' ? html`<a class="btn primary lg" id="watchnow" href="/watch/${t.type}/${t.id}${isTv && resumeEp ? '?episode=' + resumeEp.id : ''}" data-link>${ic('play')} ${prog ? 'Resume' : 'Watch Now'}${isTv && resumeEp ? html` <small>S${resumeEp.season}:E${resumeEp.number}</small>` : ''}</a>`
          : w.mode === 'providers' ? html`<button class="btn primary lg" id="watchnow" type="button">${ic('play')} Watch Now</button>`
          : html`<button class="btn lg" id="watchnow" type="button" disabled aria-disabled="true">Currently unavailable for streaming</button>`}<button class="btn glass lg" data-act="list" data-type="${t.type}" data-id="${t.id}" aria-pressed="${String(t.inList)}">${ic(t.inList ? 'check' : 'plus')}<span class="lbl">${t.inList ? 'In My List' : 'My List'}</span></button>${t.trailerKey ? html`<button class="btn glass lg" id="trailer" title="Official trailer - not the full film">Watch Trailer</button>` : ''}</div>
        ${w.mode === 'providers' ? html`<p class="small muted">Streams on the official services below, not on this site.${w.alsoInternal ? ' A free version also plays here.' : ''}</p>` : ''}
        ${prog && prog.durationSec ? html`<div class="bar-wrap"><div class="bar"><i style="width:${Math.min(100, Math.round(prog.positionSec / prog.durationSec * 100))}%"></i></div><small class="muted">${fmt.time(prog.positionSec)} of ${fmt.time(prog.durationSec)}</small></div>` : ''}
      </div></div></div>
      <div class="detail-body">
        <section class="block where" id="where"><h2>Where to watch${av.region ? ' in ' + av.region : ''}</h2>${offersView(av)}${av.lastChecked ? html`<p class="small muted">Availability last checked ${fmt.ago(av.lastChecked)}.</p>` : ''}</section>
        ${w.mode === 'internal' && lic ? html`<section class="block license"><h2>Licence</h2><p><strong>${licLabel[lic.type] || 'Licence'}</strong>${lic.name ? ' - ' + lic.name : ''}${lic.holder ? ' \u2022 Rights holder: ' + lic.holder : ''}</p>${lic.attribution ? html`<p class="muted small">${lic.attribution}</p>` : ''}${lic.url ? html`<p class="small"><a href="${lic.url}" target="_blank" rel="noopener noreferrer">View licence terms</a></p>` : ''}</section>` : ''}
        ${isTv && t.episodes?.length ? html`<section class="block"><div class="block-head"><h2>Episodes</h2>${seasons.length > 1 ? html`<select id="season" aria-label="Season">${seasons.map((s) => html`<option value="${s}">Season ${s}</option>`)}</select>` : ''}</div><ul class="eps" id="eps">${epList(seasons[0])}</ul></section>` : ''}
        ${t.cast.length ? html`<section class="block"><h2>Cast</h2><div class="cast">${t.cast.map((c) => html`<div class="cast-i">${c.photo ? html`<img src="${c.photo}" alt="" loading="lazy" width="90" height="90">` : html`<span class="cast-ph">${(c.name || '?')[0]}</span>`}<strong>${c.name}</strong><small>${c.character}</small></div>`)}</div></section>` : ''}
        <section class="block"><h2>Rate &amp; review</h2><form id="rev" class="rev-form"><div class="stars" role="radiogroup" aria-label="Your rating">${[1, 2, 3, 4, 5].map((n) => html`<button type="button" class="star ${t.myReview && t.myReview.rating >= n ? 'on' : ''}" data-star="${n}" role="radio" aria-checked="${String(t.myReview?.rating === n)}" aria-label="${n} star${n > 1 ? 's' : ''}">${ic('star')}</button>`)}</div><textarea name="comment" rows="2" maxlength="1000" placeholder="Share your thoughts (optional)">${t.myReview?.comment || ''}</textarea><div class="row-btns"><button class="btn primary sm" type="submit">Save review</button>${t.myReview ? html`<button type="button" class="btn sm" id="delrev">Delete</button>` : ''}</div></form><div id="reviews"></div></section>
        ${t.similar.length ? html`<div class="rows">${row({ title: 'More like this', items: t.similar })}</div>` : ''}
      </div></section>`,
    async mount(r) {
      if (w.mode === 'providers') qs('#watchnow', r)?.addEventListener('click', () => providerModal(t.title, av));
      qs('#trailer', r)?.addEventListener('click', () => trailerModal(t.trailerKey, t.title));
      qs('#season', r)?.addEventListener('change', (e) => { qs('#eps', r).innerHTML = epList(Number(e.target.value)).s; });
      let rating = t.myReview?.rating || 0;
      qsa('.star', r).forEach((b) => b.onclick = () => { rating = Number(b.dataset.star); qsa('.star', r).forEach((s) => { s.classList.toggle('on', Number(s.dataset.star) <= rating); s.setAttribute('aria-checked', Number(s.dataset.star) === rating); }); });
      qs('#rev', r).onsubmit = async (e) => { e.preventDefault(); if (!rating) return toast('Pick a star rating first', 'error'); try { await api.post('/reviews', { type: t.type, id: t.id, rating, comment: new FormData(e.target).get('comment') }); toast('Review saved', 'success'); loadReviews(); } catch (ex) { toast(ex.message, 'error'); } };
      qs('#delrev', r)?.addEventListener('click', async () => { await api.del(`/reviews/${t.type}/${t.id}`); toast('Review deleted'); navigate(location.pathname, { replace: true }); });
      const loadReviews = async () => { try { const d = await api.get(`/reviews/${t.type}/${t.id}`); qs('#reviews', r).innerHTML = d.reviews.length ? html`<ul class="reviews">${d.reviews.map((v) => html`<li><strong>${v.name}</strong> <span class="rate">${ic('star')} ${v.rating}/5</span><small class="muted"> ${fmt.date(v.createdAt)}</small>${v.comment ? html`<p>${v.comment}</p>` : ''}</li>`)}</ul>`.s : '<p class="muted">No reviews yet - be the first.</p>'; } catch (_) { /* ignore */ } };
      loadReviews();
    },
  };
}
