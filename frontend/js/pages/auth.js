import { html, raw, api, qs, toast } from '../lib.js';
import { navigate } from '../router.js';
import { setSession } from '../app.js';

const field = (id, label, type, extra = '') => html`<div class="field"><input id="${id}" name="${id}" type="${type}" placeholder=" " ${raw(extra)} required><label for="${id}">${label}</label></div>`;
const pwField = (id, label, auto) => html`<div class="field pw"><input id="${id}" name="${id}" type="password" placeholder=" " autocomplete="${auto}" required minlength="8" maxlength="72"><label for="${id}">${label}</label><button type="button" class="show" data-show="${id}" aria-label="Show password">Show</button></div>`;
const wrap = (title, body, foot) => html`<section class="auth-card"><h1>${title}</h1>${body}<div class="auth-foot">${foot}</div></section>`;

function bind(root, onSubmit) {
  const form = qs('form', root); const err = qs('.form-err', root);
  root.querySelectorAll('[data-show]').forEach((b) => b.onclick = () => { const i = qs('#' + b.dataset.show, root); i.type = i.type === 'password' ? 'text' : 'password'; b.textContent = i.type === 'password' ? 'Show' : 'Hide'; });
  form.onsubmit = async (e) => {
    e.preventDefault(); err.textContent = ''; err.hidden = true;
    const btn = qs('button[type=submit]', form); btn.disabled = true; const old = btn.textContent; btn.textContent = 'Please wait...';
    try { await onSubmit(Object.fromEntries(new FormData(form))); } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { btn.disabled = false; btn.textContent = old; }
  };
}
async function afterLogin(session) {
  setSession(session);
  const next = new URLSearchParams(location.search).get('next');
  const safe = next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login') ? next : '/home';
  if (session.profiles.length > 1) { sessionStorage.removeItem('profilePicked'); navigate('/profiles?next=' + encodeURIComponent(safe), { replace: true }); } else { sessionStorage.setItem('profilePicked', '1'); navigate(safe, { replace: true }); }
}

export default async function ({ path }) {
  const q = new URLSearchParams(location.search);
  if (path === '/login') return {
    title: 'Sign In',
    view: wrap('Sign In', html`<form novalidate class="auth-form"><p class="form-err" role="alert" hidden></p>${field('email', 'Email address', 'email', 'autocomplete="email"')}${pwField('password', 'Password', 'current-password')}<button type="submit" class="btn primary block">Sign In</button><div class="auth-row"><label class="check"><input type="checkbox" checked disabled> Keep me signed in</label><a href="/forgot-password" data-link>Forgot password?</a></div></form>`, html`New to Streamora? <a href="/signup" data-link>Sign up now</a>.`),
    mount: (r) => bind(r, async (d) => afterLogin(await api.post('/auth/login', { email: d.email, password: d.password }))),
  };
  if (path === '/signup') return {
    title: 'Sign Up',
    view: wrap('Create your account', html`<form novalidate class="auth-form"><p class="form-err" role="alert" hidden></p>${field('name', 'Full name', 'text', 'autocomplete="name" maxlength="60" minlength="2"')}${field('email', 'Email address', 'email', `autocomplete="email" value="${(q.get('email') || '').replace(/[^\w@.+-]/g, '')}"`)}${pwField('password', 'Password (8+ characters, letters and numbers)', 'new-password')}<button type="submit" class="btn primary block">Create account</button><p class="small muted">By creating an account you agree to our <a href="/terms" data-link>Terms</a> and <a href="/privacy" data-link>Privacy Policy</a>.</p></form>`, html`Already have an account? <a href="/login" data-link>Sign in</a>.`),
    mount: (r) => bind(r, async (d) => { const s = await api.post('/auth/register', { name: d.name, email: d.email, password: d.password }); toast('Welcome to Streamora!', 'success'); await afterLogin(s); }),
  };
  if (path === '/forgot-password') return {
    title: 'Forgot password',
    view: wrap('Reset your password', html`<form novalidate class="auth-form"><p class="form-err" role="alert" hidden></p><p class="muted">Enter your account email and we will send you a link to reset your password.</p>${field('email', 'Email address', 'email', 'autocomplete="email"')}<button type="submit" class="btn primary block">Send reset link</button><div class="form-ok" id="ok" role="status" hidden></div></form>`, html`<a href="/login" data-link>Back to sign in</a>`),
    mount: (r) => bind(r, async (d) => {
      const res = await api.post('/auth/forgot-password', { email: d.email }); const ok = qs('#ok', r); ok.hidden = false;
      ok.textContent = res.message;
      if (res.devResetLink) { const a = document.createElement('a'); a.href = res.devResetLink; a.textContent = 'Open reset link (development only)'; a.style.display = 'block'; a.style.marginTop = '.5rem'; ok.appendChild(a); }
    }),
  };
  // reset-password
  const token = q.get('token');
  return {
    title: 'Choose a new password',
    view: wrap('Choose a new password', token ? html`<form novalidate class="auth-form"><p class="form-err" role="alert" hidden></p>${pwField('password', 'New password', 'new-password')}${pwField('confirm', 'Confirm new password', 'new-password')}<button type="submit" class="btn primary block">Update password</button></form>` : html`<p class="form-err">This reset link is missing its token. Request a new one.</p><a class="btn primary block" href="/forgot-password" data-link>Request a new link</a>`, html`<a href="/login" data-link>Back to sign in</a>`),
    mount: (r) => token && bind(r, async (d) => { if (d.password !== d.confirm) throw new Error('Passwords do not match'); await api.post('/auth/reset-password', { token, password: d.password }); toast('Password updated. Please sign in.', 'success'); navigate('/login'); }),
  };
}
