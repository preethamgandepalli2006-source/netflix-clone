import { html, raw, api, qs, qsa, fmt, ic, toast, esc, PLAN_LABEL } from '../lib.js';
import { navigate } from '../router.js';
import { offersView, trailerModal } from '../ui.js';

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
let hlsLoader = null;
const loadHls = () => (window.Hls ? Promise.resolve(window.Hls) : (hlsLoader ||= new Promise((res, rej) => { const s = document.createElement('script'); s.src = '/vendor/hls.min.js'; s.onload = () => res(window.Hls); s.onerror = () => rej(new Error('Could not load the streaming library')); document.head.appendChild(s); })));

const topBar = (d) => html`<div class="p-top"><a class="p-back" href="/title/${d.type}/${d.id}" data-link aria-label="Back to details">${ic('left')}</a><div class="p-title"><strong>${d.title}</strong>${d.episode ? html`<span>S${d.episode.season}:E${d.episode.number} \u2022 ${d.episode.title}</span>` : ''}</div></div>`;

function lockedView(d) {
  return html`<div class="p-screen"><img class="hero-bg" src="${d.backdrop}" alt="">${topBar(d)}<div class="p-gate"><span class="gate-ic">${ic('lock')}</span><h1>Upgrade to keep watching</h1><p>${d.error}</p><div class="row-btns"><a class="btn primary lg" href="/plans" data-link>See plans</a><a class="btn glass lg" href="/title/${d.type}/${d.id}" data-link>Back</a></div></div></div>`;
}
// Shown when this site has no verified, licensed full-length source. Never plays a trailer as the film.
function noStreamView(d) {
  const offers = d.watch?.providers || [];
  const providers = d.watch?.mode === 'providers' && offers.length;
  return html`<div class="p-screen">${topBar(d)}<div class="p-gate"><h1>${providers ? 'Watch on an official service' : 'Currently unavailable for streaming'}</h1>
    <p>${d.message}</p>
    ${providers ? html`<div style="width:min(520px,92vw);text-align:left">${offersView({ offers, region: '', attribution: '' }, { compact: true })}</div>` : ''}
    <div class="row-btns">${d.trailerKey ? html`<button class="btn glass lg" id="trailerbtn" type="button">Watch Trailer</button>` : ''}<a class="btn glass lg" href="/title/${d.type}/${d.id}" data-link>Back to details</a></div>
    ${d.trailerKey ? html`<p class="small muted">The trailer is a preview only, not the full film.</p>` : ''}</div></div>`;
}

export default async function ({ params, onCleanup }) {
  const epParam = new URLSearchParams(location.search).get('episode');
  let d;
  try { d = await api.get(`/playback/${params.type}/${params.id}${epParam ? '?episode=' + encodeURIComponent(epParam) : ''}`); }
  catch (e) { if (e.status === 402) return { title: 'Upgrade required', view: lockedView(e.data) }; throw e; }
  if (!d.streamAvailable) return { title: d.title, view: noStreamView(d), mount(r) { qs('#trailerbtn', r)?.addEventListener('click', () => trailerModal(d.trailerKey, d.title)); } };

  const view = html`<div class="player idle-off" id="player" tabindex="-1">
    <video id="v" playsinline preload="metadata" poster="${d.backdrop}" crossorigin="anonymous"></video>
 ${topBar(d)}
    ${d.license ? html`<div class="p-license" id="lic"><strong>${{ licensed: 'Licensed content', public_domain: 'Public domain', open_license: 'Openly licensed' }[d.license.type] || 'Licence'}</strong>${d.license.name ? ' \u2022 ' + d.license.name : ''}${d.license.attribution ? html`<br>${d.license.attribution}` : ''}${d.license.url ? html` <a href="${d.license.url}" target="_blank" rel="noopener noreferrer">Licence terms</a>` : ''}</div>` : ''}
    <button class="p-big" id="big" aria-label="Play">${ic('play')}</button><div class="p-buffer" id="buffer" hidden><div class="spinner"></div></div>
    <div class="p-err" id="err" role="alert" hidden></div>
    <div class="p-next" id="nextbox" hidden><p>Next episode in <strong id="count">5</strong>s</p>${d.episode?.next ? html`<p class="muted small">${d.episode.next.title}</p>` : ''}<div class="row-btns"><button class="btn primary sm" id="nowbtn">Play now</button><button class="btn sm" id="cancelnext">Cancel</button></div></div>
    <div class="p-bar" id="bar">
      <div class="seek"><div class="buf" id="bufbar"></div><input id="seek" type="range" min="0" max="1000" value="0" step="1" aria-label="Seek"></div>
      <div class="ctl">
        ${d.episode?.prev ? html`<button class="cbtn" id="prev" aria-label="Previous episode">${raw('<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor"><path d="M6 6h2v12H6zM9.5 12l8.5 6V6z"/></svg>')}</button>` : ''}
        <button class="cbtn" id="pp" aria-label="Play">${ic('play')}</button>
        ${d.episode?.next ? html`<button class="cbtn" id="nextep" aria-label="Next episode">${raw('<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg>')}</button>` : ''}
        <button class="cbtn" id="mute" aria-label="Mute">${raw('<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor"><path d="M4 9v6h4l5 4V5L8 9zM16 8.5a5 5 0 010 7"/></svg>')}</button><input id="vol" type="range" min="0" max="1" step="0.05" value="1" aria-label="Volume">
        <span class="time"><span id="cur">0:00</span> / <span id="dur">0:00</span></span><span class="sp"></span>
        <div class="pm"><button class="cbtn txt" data-menu="speed" aria-haspopup="true">Speed</button></div>
        <div class="pm"><button class="cbtn txt" data-menu="quality" aria-haspopup="true">Quality</button></div>
        <div class="pm"><button class="cbtn txt" data-menu="subs" aria-haspopup="true">Subtitles</button></div>
        <div class="pm"><button class="cbtn txt" data-menu="audio" aria-haspopup="true">Audio</button></div>
        <button class="cbtn" id="fs" aria-label="Fullscreen">${raw('<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>')}</button>
      </div>
    </div>
    <div class="p-menu" id="menu" hidden></div>
  </div>`;

  return {
    title: d.title, view, keepScroll: false,
    async mount(root) {
      const $ = (s) => qs(s, root); const v = $('#v'); const player = $('#player');
      let hls = null; let lastSave = 0; let dragging = false; let hideT; let nextTimer = null;
      const state = { speed: 1, quality: 'auto', sub: -1, audio: 0, hlsSubs: [], hlsAudio: [], levels: [] };
      const isHls = (s) => s.type === 'hls';
      let src = d.sources.find((s) => s.quality) ? [...d.sources].sort((a, b) => parseInt(b.quality) - parseInt(a.quality))[0] : d.sources[0];
      if (d.sources.some(isHls) && !d.sources.some((s) => !isHls(s))) src = d.sources[0];
      const err = (m) => { const e = $('#err'); e.textContent = m; e.hidden = false; };

      // ---- progress saving ----
      const save = (force) => {
        if (!v.duration || v.currentTime < 1) return;
        const now = Date.now(); if (!force && now - lastSave < 9000) return; lastSave = now;
        api('/history', { method: 'POST', body: { type: d.type, id: d.id, episodeId: d.episode?.id, position: v.currentTime, duration: v.duration }, keepalive: true }).catch(() => {});
      };
      const onHide = () => save(true);
      addEventListener('pagehide', onHide); document.addEventListener('visibilitychange', () => { if (document.hidden) save(true); });

      // ---- load source ----
      let startAt = d.resumeAt || 0;
      async function attach(s, keepTime) {
        const t = keepTime ?? startAt; const wasPaused = v.paused && keepTime !== undefined;
        hls?.destroy(); hls = null;
        if (isHls(s)) {
          const Hls = await loadHls().catch((e) => { err(e.message); return null; });
          if (Hls?.isSupported()) {
            hls = new Hls({ capLevelToPlayerSize: false, startLevel: -1 });
            hls.loadSource(s.url); hls.attachMedia(v);
            hls.on(Hls.Events.MANIFEST_PARSED, () => {
              state.levels = hls.levels.map((l, i) => ({ i, h: l.height || 0, label: l.height ? l.height + 'p' : Math.round(l.bitrate / 1000) + ' kbps' })).filter((l) => !l.h || l.h <= (d.maxHeight || 2160));
              const allowed = state.levels.length ? Math.max(...state.levels.map((l) => l.i)) : -1; if (allowed >= 0) hls.autoLevelCapping = allowed;
              state.hlsAudio = hls.audioTracks || []; state.hlsSubs = hls.subtitleTracks || [];
              if (t > 0) v.currentTime = t; if (!wasPaused) v.play().catch(() => {});
            });
            hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => { state.hlsAudio = hls.audioTracks || []; });
            hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => { state.hlsSubs = hls.subtitleTracks || []; });
            hls.on(Hls.Events.ERROR, (_, data) => {
              if (!data.fatal) return;
              if (data.type === Hls.ErrorTypes.NETWORK_ERROR) { err('Network problem - retrying...'); setTimeout(() => { $('#err').hidden = true; hls?.startLoad(); }, 2000); }
              else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
              else err('Playback failed. Please try again later.');
            });
            return;
          }
          if (!v.canPlayType('application/vnd.apple.mpegurl')) return err('Your browser cannot play this stream format.');
        }
        v.src = s.url;
        v.addEventListener('loadedmetadata', () => { if (t > 0 && t < (v.duration || 1e9) - 10) v.currentTime = t; if (!wasPaused) v.play().catch(() => {}); }, { once: true });
      }
      for (const st of d.subtitles || []) { const tr = document.createElement('track'); tr.kind = 'subtitles'; tr.label = st.label; tr.srclang = st.lang; tr.src = st.url; tr.mode = 'disabled'; v.appendChild(tr); }
      await attach(src);

      // ---- controls ----
      const setPP = () => { const playing = !v.paused; $('#pp').innerHTML = playing ? '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>' : ic('play').s; $('#pp').setAttribute('aria-label', playing ? 'Pause' : 'Play'); $('#big').hidden = playing; };
      const toggle = () => (v.paused ? v.play().catch(() => {}) : v.pause());
      $('#pp').onclick = toggle; $('#big').onclick = toggle; v.onclick = toggle;
      v.addEventListener('play', setPP); v.addEventListener('pause', () => { setPP(); save(true); }); setPP();
      v.addEventListener('waiting', () => { $('#buffer').hidden = false; }); v.addEventListener('playing', () => { $('#buffer').hidden = true; $('#err').hidden = true; }); v.addEventListener('canplay', () => { $('#buffer').hidden = true; });
      v.addEventListener('error', () => err('This video could not be played. Check your connection and try again.'));
      v.addEventListener('timeupdate', () => { $('#cur').textContent = fmt.time(v.currentTime); if (v.duration && !dragging) $('#seek').value = (v.currentTime / v.duration) * 1000; save(false); });
      v.addEventListener('durationchange', () => { $('#dur').textContent = fmt.time(v.duration); });
      v.addEventListener('progress', () => { if (v.buffered.length && v.duration) $('#bufbar').style.width = (v.buffered.end(v.buffered.length - 1) / v.duration) * 100 + '%'; });
      const seek = $('#seek'); seek.oninput = () => { dragging = true; $('#cur').textContent = fmt.time((seek.value / 1000) * v.duration); }; seek.onchange = () => { if (v.duration) v.currentTime = (seek.value / 1000) * v.duration; dragging = false; };
      const vol = $('#vol'); vol.oninput = () => { v.volume = Number(vol.value); v.muted = v.volume === 0; };
      $('#mute').onclick = () => { v.muted = !v.muted; vol.value = v.muted ? 0 : v.volume || 1; };
      const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
      $('#fs').onclick = () => { if (fsEl()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); else if (player.requestFullscreen) player.requestFullscreen(); else if (player.webkitRequestFullscreen) player.webkitRequestFullscreen(); else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen(); };
      const goEp = (e) => { save(true); navigate(`/watch/tv/${d.id}?episode=${e.id}`); };
      $('#prev')?.addEventListener('click', () => goEp(d.episode.prev)); $('#nextep')?.addEventListener('click', () => goEp(d.episode.next));

      // auto-play next episode
      const autoplay = () => localStorage.getItem('autoplayNext') !== '0';
      v.addEventListener('ended', () => {
        save(true);
        if (!d.episode?.next) return;
        if (!autoplay()) { $('#nextbox').hidden = false; $('#count').parentElement.textContent = 'Up next'; return; }
        let n = 5; $('#nextbox').hidden = false; $('#count').textContent = n;
        nextTimer = setInterval(() => { n--; $('#count').textContent = n; if (n <= 0) { clearInterval(nextTimer); goEp(d.episode.next); } }, 1000);
      });
      $('#nowbtn').onclick = () => goEp(d.episode.next); $('#cancelnext').onclick = () => { clearInterval(nextTimer); $('#nextbox').hidden = true; };

      // ---- settings menus ----
      const menu = $('#menu'); let openMenu = null;
      const opt = (label, on, data) => html`<button class="mi ${on ? 'on' : ''}" role="menuitemradio" aria-checked="${String(on)}" ${raw(data)}>${on ? ic('check') : raw('<span class="sq"></span>')}<span>${label}</span></button>`;
      const build = (kind) => {
        if (kind === 'speed') return html`<h4>Playback speed</h4>${SPEEDS.map((s) => opt(s === 1 ? 'Normal' : s + 'x', state.speed === s, `data-speed="${s}"`))}`;
        if (kind === 'quality') {
          if (hls) return html`<h4>Quality</h4>${opt('Auto', state.quality === 'auto', 'data-q="auto"')}${[...state.levels].reverse().map((l) => opt(l.label, state.quality === l.i, `data-q="${l.i}"`))}<p class="mn">Maximum on your plan: ${d.maxQuality}</p>`;
          const q = d.sources.map((s, i) => [s.quality || 'Original ' + (i + 1), i]);
          return html`<h4>Quality</h4>${q.map(([l, i]) => opt(l, d.sources[i] === src, `data-src="${i}"`))}<p class="mn">Maximum on your plan: ${d.maxQuality}</p>`;
        }
        if (kind === 'subs') {
          const ext = [...(v.textTracks || [])].filter((t) => t.kind === 'subtitles'); const items = [opt('Off', state.sub === -1 && !hls?.subtitleDisplay, 'data-sub="off"')];
          ext.forEach((t, i) => items.push(opt(t.label || t.language, state.sub === 'x' + i, `data-sub="x${i}"`)));
          state.hlsSubs.forEach((t, i) => items.push(opt(t.name || t.lang, state.sub === 'h' + i, `data-sub="h${i}"`)));
          return html`<h4>Subtitles</h4>${items}${items.length === 1 ? html`<p class="mn">No subtitle tracks for this title.</p>` : ''}`;
        }
        const tracks = state.hlsAudio;
        return html`<h4>Audio language</h4>${tracks.length > 1 ? tracks.map((t, i) => opt(t.name || t.lang || 'Track ' + (i + 1), state.audio === i, `data-audio="${i}"`)) : html`<p class="mn">This title has a single audio track${tracks[0] ? ' (' + esc(tracks[0].name || tracks[0].lang || 'default') + ')' : ''}.</p>`}`;
      };
      const show = (kind, btn) => { if (openMenu === kind) { menu.hidden = true; openMenu = null; return; } openMenu = kind; menu.innerHTML = build(kind).s; menu.hidden = false; const r = btn.getBoundingClientRect(); const pr = player.getBoundingClientRect(); menu.style.right = Math.max(8, pr.right - r.right - 8) + 'px'; };
      qsa('[data-menu]', root).forEach((b) => b.onclick = (e) => { e.stopPropagation(); show(b.dataset.menu, b); });
      menu.onclick = async (e) => {
        const b = e.target.closest('.mi'); if (!b) return; e.stopPropagation(); const ds = b.dataset;
        if (ds.speed) { state.speed = Number(ds.speed); v.playbackRate = state.speed; }
        else if (ds.q !== undefined) { state.quality = ds.q === 'auto' ? 'auto' : Number(ds.q); hls.currentLevel = ds.q === 'auto' ? -1 : Number(ds.q); }
        else if (ds.src !== undefined) { src = d.sources[Number(ds.src)]; await attach(src, v.currentTime); }
        else if (ds.sub !== undefined) {
          [...(v.textTracks || [])].forEach((t) => { t.mode = 'disabled'; }); if (hls) hls.subtitleTrack = -1; state.sub = -1;
          if (ds.sub.startsWith('x')) { [...(v.textTracks || [])].filter((t) => t.kind === 'subtitles')[Number(ds.sub.slice(1))].mode = 'showing'; state.sub = ds.sub; }
          if (ds.sub.startsWith('h')) { hls.subtitleTrack = Number(ds.sub.slice(1)); hls.subtitleDisplay = true; state.sub = ds.sub; }
        } else if (ds.audio !== undefined) { state.audio = Number(ds.audio); hls.audioTrack = state.audio; }
        menu.innerHTML = build(openMenu).s;
      };
      const closeMenu = () => { menu.hidden = true; openMenu = null; }; document.addEventListener('click', closeMenu);

      // ---- keyboard + idle hiding ----
      const keys = (e) => {
        if (e.target.matches('input[type=text],textarea')) return;
        const k = e.key.toLowerCase();
        if (k === ' ' || k === 'k') { if (e.target.matches('button')) return; e.preventDefault(); toggle(); }
        else if (k === 'f') $('#fs').click(); else if (k === 'm') $('#mute').click();
        else if (k === 'arrowleft' || k === 'j') { if (!e.target.matches('input')) { v.currentTime = Math.max(0, v.currentTime - 10); } }
        else if (k === 'arrowright' || k === 'l') { if (!e.target.matches('input')) { v.currentTime = Math.min(v.duration || 0, v.currentTime + 10); } }
        else if (k === 'arrowup' && !e.target.matches('input')) { e.preventDefault(); v.volume = Math.min(1, v.volume + 0.1); vol.value = v.volume; }
        else if (k === 'arrowdown' && !e.target.matches('input')) { e.preventDefault(); v.volume = Math.max(0, v.volume - 0.1); vol.value = v.volume; }
      };
      document.addEventListener('keydown', keys);
      const wake = () => { player.classList.remove('idle'); clearTimeout(hideT); hideT = setTimeout(() => { if (!v.paused && menu.hidden) player.classList.add('idle'); }, 3000); };
      ['mousemove', 'touchstart', 'keydown', 'click'].forEach((ev) => player.addEventListener(ev, wake)); wake();
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) closeMenu(); });

      // ---- cleanup when leaving ----
      onCleanup(() => { save(true); clearInterval(nextTimer); clearTimeout(hideT); hls?.destroy(); removeEventListener('pagehide', onHide); document.removeEventListener('keydown', keys); document.removeEventListener('click', closeMenu); v.pause(); v.removeAttribute('src'); v.load(); if (fsEl()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); });
    },
  };
}
