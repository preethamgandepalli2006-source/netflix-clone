// Tiny History-API router. Pages are lazy-loaded modules returning { title, view, mount }.
export const state = { user: null, profiles: [], profile: null, plan: null, unread: 0, meta: null, ready: false };
let handler = null;
export const setHandler = (fn) => { handler = fn; };
export function navigate(path, { replace = false } = {}) {
  if (path === location.pathname + location.search + location.hash) { handler?.(); return; }
  history[replace ? 'replaceState' : 'pushState']({}, '', path);
  handler?.();
}
export const query = () => Object.fromEntries(new URLSearchParams(location.search));
export function setQuery(params, { replace = true } = {}) {
  const u = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(params)) { if (v === '' || v === null || v === undefined) u.delete(k); else u.set(k, v); }
  const s = u.toString();
  history[replace ? 'replaceState' : 'pushState']({}, '', location.pathname + (s ? '?' + s : ''));
}
export function match(pattern, path) {
  const a = pattern.split('/').filter(Boolean); const b = path.split('/').filter(Boolean);
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}
