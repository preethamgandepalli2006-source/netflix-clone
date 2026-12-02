import { html, raw, api, qs, qsa, toast, fmt, avatar, esc } from '../lib.js';
import { state, navigate } from '../router.js';
import { openModal, confirmDialog, options } from '../ui.js';
import { loadSession } from '../app.js';

const LANGS = ['en', 'hi', 'te', 'ta', 'ml', 'kn', 'bn', 'mr', 'ko', 'ja'].map((c) => [c, fmt.lang(c)]);
const AGES = [[7, '7+ (Kids)'], [13, '13+ (Teens)'], [16, '16+'], [18, '18+ (All titles)']];

async function refresh() { await loadSession(); navigate(location.pathname + location.search, { replace: true }); }

function profileModal(p) {
  const isNew = !p;
  const sel = Number((p?.avatar || '').startsWith('preset:') ? p.avatar.split(':')[1] : 0);
  const m = openModal(html`<h2 class="mt0">${isNew ? 'Add profile' : 'Edit profile'}</h2>
    <form id="pform" class="stack" novalidate><p class="form-err" role="alert" hidden></p>
      <div class="field"><input id="pname" name="name" placeholder=" " required maxlength="30" value="${p?.name || ''}"><label for="pname">Profile name</label></div>
      <fieldset class="avatars"><legend>Avatar</legend>${Array.from({ length: 8 }, (_, i) => html`<label class="av-opt"><input type="radio" name="avatarPreset" value="${i}" ${i === sel ? raw('checked') : ''}>${avatar('preset:' + i, p?.name || 'A', 'md')}</label>`)}</fieldset>
      ${p ? html`<div class="field-file"><label for="pfile">Or upload a picture (JPG, PNG or WebP, max 2 MB)</label><input id="pfile" type="file" accept="image/png,image/jpeg,image/webp"></div>` : ''}
      <label class="check"><input type="checkbox" name="isKids" ${p?.isKids ? raw('checked') : ''}> Kids profile <small class="muted">(only shows titles rated 7+ and below)</small></label>
      <div class="two"><label class="sel">Maturity limit<select name="maxAge">${options(AGES, p?.maxAge || 18)}</select></label><label class="sel">Preferred language<select name="language">${options(LANGS, p?.language || 'en')}</select></label></div>
      <div class="row-btns"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" data-cancel>Cancel</button></div></form>`.s, { label: 'Profile' });
  const f = qs('#pform', m.el); const err = qs('.form-err', f);
  qs('[data-cancel]', f).onclick = () => m.close();
  const kids = qs('[name=isKids]', f); const age = qs('[name=maxAge]', f);
  kids.onchange = () => { if (kids.checked) age.value = '7'; }; if (kids.checked) age.value = '7';
  f.onsubmit = async (e) => {
    e.preventDefault(); err.hidden = true; const fd = new FormData(f); const b = qs('button[type=submit]', f); b.disabled = true;
    const body = { name: fd.get('name'), isKids: kids.checked, maxAge: Number(fd.get('maxAge')), language: fd.get('language') };
    try {
      let id = p?.id;
      if (fd.get('avatarPreset') !== null && !(p && p.avatar.startsWith('/uploads/') && Number(fd.get('avatarPreset')) === sel)) body.avatarPreset = Number(fd.get('avatarPreset'));
      if (isNew) id = (await api.post('/profiles', body)).profile.id; else await api.patch(`/profiles/${id}`, body);
      const file = qs('#pfile', f)?.files[0];
      if (file) { const form = new FormData(); form.append('avatar', file); await api(`/profiles/${id}/avatar`, { method: 'POST', form }); }
      m.close(); toast('Profile saved', 'success'); await refresh();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; b.disabled = false; }
  };
}

function selector() {
  const next = new URLSearchParams(location.search).get('next');
  const dest = next && next.startsWith('/') && !next.startsWith('//') ? next : '/home';
  return {
    title: "Who's watching?",
    view: html`<section class="who"><img class="who-logo" src="/assets/images/logo.svg" alt="Streamora" width="150" height="34"><h1>Who's watching?</h1><div class="who-grid">${state.profiles.map((p) => html`<button class="who-p" data-pick="${p.id}">${avatar(p.avatar, p.name, 'xl')}<span>${p.name}</span>${p.isKids ? html`<small class="badge">Kids</small>` : ''}</button>`)}${state.profiles.length < 5 ? html`<button class="who-p add" id="addp"><span class="avatar xl plus">+</span><span>Add profile</span></button>` : ''}</div><a class="btn lg" href="/profile" data-link>Manage profiles</a></section>`,
    mount(r) {
      qsa('[data-pick]', r).forEach((b) => b.onclick = () => { localStorage.setItem('profileId', b.dataset.pick); sessionStorage.setItem('profilePicked', '1'); state.profile = state.profiles.find((p) => p.id === Number(b.dataset.pick)); navigate(dest); });
      qs('#addp', r)?.addEventListener('click', () => profileModal(null));
    },
  };
}

function profilePage() {
  return {
    title: 'Profile',
    view: html`<section class="page"><header class="page-head split"><div><h1>Profiles</h1><p class="muted">Each profile has its own My List, history and maturity settings. Up to 5 profiles.</p></div>${state.profiles.length < 5 ? html`<button class="btn primary" id="addp">Add profile</button>` : ''}</header>
      <div class="prof-list">${state.profiles.map((p) => html`<article class="prof-card">${avatar(p.avatar, p.name, 'lg')}<div class="grow"><h2>${p.name} ${p.id === state.profile?.id ? html`<small class="badge on">Active</small>` : ''}${p.isKids ? html` <small class="badge">Kids</small>` : ''}</h2><p class="muted small">Maturity: ${p.maxAge >= 18 ? 'All titles (18+)' : p.maxAge + '+'} \u2022 Language: ${fmt.lang(p.language)}</p></div><div class="row-btns"><button class="btn sm" data-edit="${p.id}">Edit</button>${p.id !== state.profile?.id ? html`<button class="btn sm" data-use="${p.id}">Use</button>` : ''}${state.profiles.length > 1 ? html`<button class="btn sm danger" data-del="${p.id}" aria-label="Delete profile ${p.name}">Delete</button>` : ''}</div></article>`)}</div></section>`,
    mount(r) {
      qs('#addp', r)?.addEventListener('click', () => profileModal(null));
      qsa('[data-edit]', r).forEach((b) => b.onclick = () => profileModal(state.profiles.find((p) => p.id === Number(b.dataset.edit))));
      qsa('[data-use]', r).forEach((b) => b.onclick = () => { localStorage.setItem('profileId', b.dataset.use); state.profile = state.profiles.find((p) => p.id === Number(b.dataset.use)); toast('Switched profile', 'success'); navigate('/home'); });
      qsa('[data-del]', r).forEach((b) => b.onclick = async () => { const p = state.profiles.find((x) => x.id === Number(b.dataset.del)); if (!await confirmDialog(`Delete "${p.name}"? Its My List and history will be removed.`, 'Delete profile')) return; try { await api.del(`/profiles/${p.id}`); if (localStorage.getItem('profileId') === String(p.id)) localStorage.removeItem('profileId'); toast('Profile deleted', 'success'); await refresh(); } catch (e) { toast(e.message, 'error'); } });
    },
  };
}

function accountPage() {
  const u = state.user; const pl = state.plan;
  return {
    title: 'Account settings',
    view: html`<section class="page narrow"><h1>Account settings</h1>
      <div class="panel"><h2>Membership</h2><p>Current plan: <strong>${pl?.code ? pl.code[0].toUpperCase() + pl.code.slice(1) : 'Free'}</strong>${pl?.endsAt ? html` \u2022 ${pl.status === 'cancelled' ? 'ends' : 'renews/ends'} ${fmt.date(pl.endsAt)}` : ''}</p><div class="row-btns"><a class="btn sm" href="/subscription" data-link>Manage subscription</a><a class="btn sm" href="/payment-history" data-link>Payment history</a></div></div>
      <form class="panel stack" id="details" novalidate><h2>Account details</h2><p class="form-err" role="alert" hidden></p><div class="field"><input id="aname" name="name" placeholder=" " value="${u.name}" required minlength="2" maxlength="60"><label for="aname">Full name</label></div><div class="field"><input id="aemail" value="${u.email}" placeholder=" " disabled><label for="aemail">Email (cannot be changed)</label></div><label class="sel">Preferred language<select name="preferredLanguage">${options(LANGS, u.preferredLanguage)}</select></label><div><button class="btn primary" type="submit">Save changes</button></div></form>
      <form class="panel stack" id="pw" novalidate><h2>Change password</h2><p class="form-err" role="alert" hidden></p><div class="field"><input id="cp" name="currentPassword" type="password" placeholder=" " autocomplete="current-password" required><label for="cp">Current password</label></div><div class="field"><input id="np" name="newPassword" type="password" placeholder=" " autocomplete="new-password" required minlength="8" maxlength="72"><label for="np">New password (8+ characters, letters and numbers)</label></div><div><button class="btn primary" type="submit">Update password</button></div><p class="small muted">Changing your password signs you out on all other devices.</p></form>
      <div class="panel"><h2>Viewing activity</h2><p class="muted">Clear everything you've watched on the current profile (${state.profile?.name}). This also empties Continue Watching.</p><div class="row-btns"><button class="btn" id="clearhist">Clear viewing history</button><button class="btn" id="clearsearch">Clear search history</button></div></div>
      <div class="panel danger-zone"><h2>Delete account</h2><p class="muted">Permanently deletes your account, profiles, watchlists, history and reviews. This cannot be undone.</p><button class="btn danger" id="delacc" ${u.role === 'admin' ? raw('disabled') : ''}>Delete my account</button></div></section>`,
    mount(r) {
      const run = (form, fn, ok) => { form.onsubmit = async (e) => { e.preventDefault(); const err = qs('.form-err', form); err.hidden = true; const b = qs('button[type=submit]', form); b.disabled = true; try { await fn(Object.fromEntries(new FormData(form))); toast(ok, 'success'); form.reset?.(); } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { b.disabled = false; } }; };
      run(qs('#details', r), async (d) => { await api.patch('/account', { name: d.name, preferredLanguage: d.preferredLanguage }); await loadSession(); }, 'Account updated');
      run(qs('#pw', r), (d) => api.post('/account/password', { currentPassword: d.currentPassword, newPassword: d.newPassword }), 'Password changed');
      qs('#clearhist', r).onclick = async () => { if (await confirmDialog('Clear all viewing history for this profile?', 'Clear history')) { await api.del('/history'); toast('Viewing history cleared', 'success'); } };
      qs('#clearsearch', r).onclick = async () => { await api.del('/search/history'); toast('Search history cleared', 'success'); };
      qs('#delacc', r).onclick = () => {
        const m = openModal(html`<h2 class="mt0">Delete your account?</h2><p class="muted">Enter your password to confirm. This permanently removes all your data.</p><form id="delf" class="stack"><p class="form-err" role="alert" hidden></p><div class="field"><input id="dp" name="password" type="password" placeholder=" " required autocomplete="current-password"><label for="dp">Password</label></div><div class="row-btns"><button class="btn danger" type="submit">Delete forever</button><button type="button" class="btn" data-c>Cancel</button></div></form>`.s, { label: 'Delete account' });
        qs('[data-c]', m.el).onclick = () => m.close();
        qs('#delf', m.el).onsubmit = async (e) => { e.preventDefault(); try { await api.del('/account', { password: new FormData(e.target).get('password') }); m.close(); state.user = null; localStorage.removeItem('profileId'); toast('Your account has been deleted'); navigate('/'); location.href = '/'; } catch (ex) { const er = qs('.form-err', m.el); er.textContent = ex.message; er.hidden = false; } };
      };
    },
  };
}

export default async function ({ path }) {
  if (path === '/profiles') return selector();
  if (path === '/profile') return profilePage();
  return accountPage();
}
