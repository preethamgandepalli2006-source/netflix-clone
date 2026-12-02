// Shared helpers: safe HTML templating, API client, toasts, formatters.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(s);
const str = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(str).join('') : v === null || v === undefined || v === false ? '' : esc(v));
// Tagged template: every interpolated value is HTML-escaped unless it is itself html`` output (or raw()).
export const html = (strings, ...vals) => new Raw(strings.reduce((out, s, i) => out + s + (i < vals.length ? str(vals[i]) : ''), ''));
export const qs = (s, r = document) => r.querySelector(s);
export const qsa = (s, r = document) => [...r.querySelectorAll(s)];
const cookie = (n) => document.cookie.split('; ').find((c) => c.startsWith(n + '='))?.slice(n.length + 1);

export async function api(path, { method = 'GET', body, form, signal, keepalive } = {}) {
  const headers = {};
  if (method !== 'GET') {
    if (!cookie('csrf')) await fetch('/api/csrf', { credentials: 'same-origin' });
    headers['x-csrf-token'] = cookie('csrf') || '';
  }
  const pid = localStorage.getItem('profileId');
  if (pid) headers['x-profile-id'] = pid;
  if (body !== undefined && !form) headers['content-type'] = 'application/json';
  const res = await fetch('/api' + path, { method, headers, body: form || (body !== undefined ? JSON.stringify(body) : undefined), credentials: 'same-origin', signal, keepalive });
  let data = null;
  try { data = await res.json(); } catch (_) { /* non-JSON */ }
  if (!res.ok) { const e = new Error(data?.error || `Request failed (${res.status})`); e.status = res.status; e.data = data; throw e; }
  return data;
}
api.get = (p, o) => api(p, o);
api.post = (p, body = {}) => api(p, { method: 'POST', body });
api.put = (p, body = {}) => api(p, { method: 'PUT', body });
api.patch = (p, body = {}) => api(p, { method: 'PATCH', body });
api.del = (p, body) => api(p, { method: 'DELETE', body });
const memo = new Map();
export async function cached(path, ttl = 60000) {
  const h = memo.get(path); if (h && Date.now() - h.t < ttl) return h.v;
  const v = await api.get(path); memo.set(path, { t: Date.now(), v }); return v;
}

export function toast(msg, type = 'info') {
  let box = qs('#toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
  const t = document.createElement('div'); t.className = 'toast ' + type; t.textContent = msg; box.appendChild(t);
  setTimeout(() => t.classList.add('out'), 3500); setTimeout(() => t.remove(), 4000);
}

const LANGS = { en: 'English', hi: 'Hindi', te: 'Telugu', ta: 'Tamil', ml: 'Malayalam', kn: 'Kannada', ko: 'Korean', ja: 'Japanese', es: 'Spanish', fr: 'French', de: 'German', zh: 'Chinese', bn: 'Bengali', mr: 'Marathi', pa: 'Punjabi', ur: 'Urdu', th: 'Thai', it: 'Italian', pt: 'Portuguese', ru: 'Russian', tr: 'Turkish' };
export const fmt = {
  lang: (c) => LANGS[c] || (c ? c.toUpperCase() : ''),
  date(s) { if (!s) return '-'; const d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z'); return isNaN(d) ? s : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); },
  dateTime(s) { if (!s) return '-'; const d = new Date(s.replace(' ', 'T') + 'Z'); return isNaN(d) ? s : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); },
  money: (n) => '\u20B9' + Number(n || 0).toLocaleString('en-IN'),
  time(sec) { sec = Math.max(0, Math.floor(sec || 0)); const h = Math.floor(sec / 3600); const m = Math.floor((sec % 3600) / 60); const s = sec % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); },
  runtime(m) { if (!m) return ''; return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; },
  ago(s) { const d = new Date(s.replace(' ', 'T') + 'Z'); const x = (Date.now() - d) / 1000; if (x < 60) return 'just now'; if (x < 3600) return Math.floor(x / 60) + 'm ago'; if (x < 86400) return Math.floor(x / 3600) + 'h ago'; return Math.floor(x / 86400) + 'd ago'; },
};
const HUES = [0, 210, 150, 40, 280, 330, 180, 20];
export function avatar(av, name = '', cls = '') {
  if (av && av.startsWith('/uploads/')) return html`<img class="avatar ${cls}" src="${av}" alt="" loading="lazy">`;
  const n = Number((av || 'preset:0').split(':')[1]) || 0;
  return html`<span class="avatar ${cls}" style="--h:${HUES[n % 8]}" aria-hidden="true">${(name || '?').trim().charAt(0).toUpperCase()}</span>`;
}
export const PLAN_LABEL = { free: 'Free', basic: 'Basic', standard: 'Standard', premium: 'Premium' };
export const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const icons = {
  play: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  info: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
  search: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  bell: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 1112 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9zM10 20a2 2 0 004 0"/></svg>',
  star: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>',
  left: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  right: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  x: '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};
export const ic = (n) => raw(icons[n]);
