// Minimal HTTP client with a cookie jar + CSRF handling for API tests.
class Client {
  constructor(base) { this.base = base; this.cookies = {}; this.profileId = null; }
  async req(method, path, body, extra = {}) {
    const headers = { ...(extra.headers || {}) };
    if (!this.cookies.csrf && method !== 'GET') await this.req('GET', '/api/csrf');
    const cookie = Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; ');
    if (cookie) headers.cookie = cookie;
    if (this.cookies.csrf && !extra.noCsrf) headers['x-csrf-token'] = this.cookies.csrf;
    if (this.profileId) headers['x-profile-id'] = String(this.profileId);
    let payload = body;
    if (body && !(body instanceof FormData)) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(this.base + path, { method, headers, body: payload, redirect: 'manual' });
    for (const c of res.headers.getSetCookie?.() || []) {
      const [pair] = c.split(';'); const i = pair.indexOf('=');
      const k = pair.slice(0, i); const v = pair.slice(i + 1);
      if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c)) delete this.cookies[k]; else this.cookies[k] = v;
    }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  }
  get(p) { return this.req('GET', p); }
  post(p, b, e) { return this.req('POST', p, b ?? {}, e); }
  put(p, b) { return this.req('PUT', p, b ?? {}); }
  patch(p, b) { return this.req('PATCH', p, b ?? {}); }
  del(p, b) { return this.req('DELETE', p, b); }
}
module.exports = { Client };
