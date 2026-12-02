import { html, raw, api, qs, qsa, ic, fmt, PLAN_LABEL } from '../lib.js';
import { row, skeletonRows, empty, trailerModal, logoRow } from '../ui.js';
import { navigate, state } from '../router.js';

const slide = (f, i) => html`<div class="slide ${i === 0 ? 'on' : ''}" data-i="${i}" aria-hidden="${String(i !== 0)}">
  ${f.backdrop ? html`<img class="hero-bg" src="${f.backdrop}" alt="" ${i === 0 ? raw('fetchpriority="high"') : raw('loading="lazy"')}>` : ''}
  <div class="hero-in"><p class="eyebrow">${f.type === 'tv' ? 'Series' : 'Film'}${f.category === 'anime' ? ' \u2022 Anime' : ''}</p>
    <h1>${f.title}</h1>
    <p class="meta">${f.rating ? html`<span class="rate">${ic('star')} ${Number(f.rating).toFixed(1)}</span>` : ''}<span>${f.year || ''}</span>${f.certification ? html`<span class="cert">${f.certification}</span>` : ''}<span>${f.type === 'tv' ? `${f.seasons || 1} Season${f.seasons > 1 ? 's' : ''}` : fmt.runtime(f.runtime)}</span><span>${fmt.lang(f.language)}</span>${f.access !== 'free' ? html`<span class="badge lock">${ic('lock')} ${PLAN_LABEL[f.access]}</span>` : ''}</p>
    ${f.watch?.providers?.length ? html`<p class="hero-on"><span>Available on</span>${logoRow(f.watch.providers, 3)}</p>` : ''}
    <p class="overview">${f.overview}</p>
    <div class="hero-btns">${f.watch?.mode === 'unavailable' ? '' : html`<button class="btn primary lg" data-act="play" data-type="${f.type}" data-id="${f.id}">${ic('play')} ${f.watch?.mode === 'providers' ? 'Watch Now' : 'Play'}</button>`}<a class="btn glass lg" href="/title/${f.type}/${f.id}" data-link>${ic('info')} More Info</a><button class="btn glass lg" data-act="list" data-type="${f.type}" data-id="${f.id}" aria-pressed="${String(f.inList)}">${ic(f.inList ? 'check' : 'plus')}<span class="lbl">${f.inList ? 'In My List' : 'My List'}</span></button>${f.trailerKey ? html`<button class="btn glass lg" data-trailer="${f.trailerKey}" data-title="${f.title}">Trailer</button>` : ''}</div>
  </div></div>`;

export default async function ({ onCleanup }) {
  const data = await api.get('/home');
  if (!data.rows.length && !data.featured.length) return { title: 'Home', view: empty('Your catalogue is empty', 'Ask an admin to import titles from TMDB or add titles manually.', state.user.role === 'admin' ? ['Open admin', '/admin'] : null) };
  const f = data.featured.slice(0, 5);
  return {
    title: 'Home',
    view: html`${f.length ? html`<section class="hero" aria-roledescription="carousel" aria-label="Featured titles">${f.map(slide)}${f.length > 1 ? html`<div class="dots">${f.map((_, i) => html`<button class="${i === 0 ? 'on' : ''}" data-dot="${i}" aria-label="Show featured title ${i + 1}"></button>`)}</div>` : ''}</section>` : html`<div class="hero-spacer"></div>`}
      <div class="rows ${f.length ? 'overlap' : ''}">${data.rows.map(row)}</div>`,
    mount(r) {
      qsa('[data-trailer]', r).forEach((b) => b.onclick = () => trailerModal(b.dataset.trailer, b.dataset.title));
      if (f.length < 2) return;
      let cur = 0; let paused = false;
      const show = (n) => { cur = (n + f.length) % f.length; qsa('.slide', r).forEach((s, i) => { s.classList.toggle('on', i === cur); s.setAttribute('aria-hidden', i !== cur); }); qsa('[data-dot]', r).forEach((d, i) => d.classList.toggle('on', i === cur)); };
      qsa('[data-dot]', r).forEach((d) => d.onclick = () => show(Number(d.dataset.dot)));
      const hero = qs('.hero', r); hero.onmouseenter = () => { paused = true; }; hero.onmouseleave = () => { paused = false; };
      const t = setInterval(() => { if (!paused && !document.hidden) show(cur + 1); }, 9000); onCleanup(() => clearInterval(t));
    },
  };
}
