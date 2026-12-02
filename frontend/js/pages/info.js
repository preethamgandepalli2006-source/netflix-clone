import { html, raw, api, qs, qsa, toast } from '../lib.js';
import { state } from '../router.js';

const FAQ = [
  ['Getting started', [
    ['How do I create an account?', 'Choose Sign Up, enter your name, email and a password. You will get a free profile immediately and can start watching free titles.'],
    ['What is the difference between an account and a profile?', 'An account holds your plan and payments. Profiles (up to 5) keep separate watchlists, history and parental settings for each viewer.'],
    ['How do I set up a kids profile?', 'Open Profile, choose Add profile and turn on Kids. Kids profiles only show content rated 7+ and below.'],
  ]],
  ['Plans & billing', [
    ['What plans are available?', 'Free, Basic, Standard and Premium. Higher plans unlock more titles, better video quality and more simultaneous screens. See the Plans page for current prices.'],
    ['How do I cancel?', 'Go to Subscription and choose Cancel subscription. You keep access until the end of the period you paid for.'],
    ['Which payment methods are supported?', 'Payments are processed by Razorpay (UPI, cards, net banking and wallets). Streamora never sees or stores your card number or UPI PIN.'],
    ['I paid but my plan did not change.', 'Open Payment history and check the status. If it shows Paid, refresh the page. If the amount was debited but the status is Failed, contact us with your payment ID.'],
  ]],
  ['Watching', [
    ['Why can I only watch a trailer for some titles?', 'We only stream titles we are licensed to show. Titles without a licensed stream display their official trailer instead.'],
    ['How do I change video quality or subtitles?', 'Use the gear and subtitle buttons in the player. Maximum quality depends on your plan.'],
    ['Why does the player not resume where I stopped?', 'Progress is saved every few seconds per profile. Make sure you are using the same profile.'],
  ]],
  ['Account & privacy', [
    ['How do I reset my password?', 'On the sign-in page choose Forgot password and follow the emailed link. The link works once and expires after an hour.'],
    ['How do I delete my account?', 'Account settings has a Delete account section. This permanently removes your profiles, history and payments records linked to your account.'],
  ]],
];

export default async function ({ path }) {
  if (path === '/help') return {
    title: 'Help Center',
    view: html`<section class="page narrow"><h1>Help Center</h1><p class="muted">Find quick answers or <a href="/contact" data-link>contact our team</a>.</p><input id="faqsearch" class="search-in" type="search" placeholder="Search help articles" aria-label="Search help articles">${FAQ.map(([sec, items]) => html`<div class="faq-sec"><h2>${sec}</h2>${items.map(([q, a]) => html`<details class="faq"><summary>${q}</summary><p>${a}</p></details>`)}</div>`)}<p id="nofaq" class="muted" hidden>No articles match your search.</p></section>`,
    mount(r) { qs('#faqsearch', r).oninput = (e) => { const t = e.target.value.toLowerCase(); let n = 0; qsa('.faq', r).forEach((d) => { const m = d.textContent.toLowerCase().includes(t); d.hidden = !m; if (m) n++; }); qsa('.faq-sec', r).forEach((s) => { s.hidden = !qsa('.faq:not([hidden])', s).length; }); qs('#nofaq', r).hidden = n > 0; }; },
  };
  if (path === '/contact') return {
    title: 'Contact Us',
    view: html`<section class="page narrow"><h1>Contact Us</h1><p class="muted">Questions about your account, billing or a title? Send us a message${state.meta?.supportEmail ? html` or email <strong>${state.meta.supportEmail}</strong>` : ''}.</p>
      <form id="contact" class="stack" novalidate><p class="form-err" role="alert" hidden></p><div class="two"><div class="field"><input id="name" name="name" placeholder=" " required minlength="2" maxlength="80" value="${state.user?.name || ''}"><label for="name">Your name</label></div><div class="field"><input id="email" name="email" type="email" placeholder=" " required value="${state.user?.email || ''}"><label for="email">Email</label></div></div><div class="field"><input id="subject" name="subject" placeholder=" " required minlength="3" maxlength="120"><label for="subject">Subject</label></div><div class="field"><textarea id="message" name="message" placeholder=" " required minlength="10" maxlength="2000" rows="6"></textarea><label for="message">Message</label></div><button class="btn primary" type="submit">Send message</button><div class="form-ok" id="sent" role="status" hidden></div></form></section>`,
    mount(r) {
      const f = qs('#contact', r);
      f.onsubmit = async (e) => { e.preventDefault(); const err = qs('.form-err', f); err.hidden = true; const b = qs('button', f); b.disabled = true; try { const res = await api.post('/support/contact', Object.fromEntries(new FormData(f))); const ok = qs('#sent', f); ok.textContent = res.message; ok.hidden = false; f.reset(); } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { b.disabled = false; } };
    },
  };
  const date = 'Last updated: 1 January 2026';
  if (path === '/privacy') return { title: 'Privacy Policy', view: html`<section class="page narrow legal"><h1>Privacy Policy</h1><p class="muted">${date}</p>
    <p>This policy explains what personal data Streamora collects, why, and the choices you have. It is a general template - have it reviewed by a legal professional before launching publicly.</p>
    <h2>Information we collect</h2><ul><li><strong>Account data:</strong> name, email address and a salted password hash.</li><li><strong>Profile data:</strong> profile names, avatars, language and parental settings.</li><li><strong>Viewing data:</strong> your watchlist, watch history, playback position, searches and ratings.</li><li><strong>Payment data:</strong> plan, amount, status and Razorpay order/payment IDs. We never receive or store card numbers, CVV or UPI PINs - those go directly to Razorpay.</li><li><strong>Support messages</strong> you send us.</li></ul>
    <h2>How we use it</h2><p>To run the service, personalise recommendations, process payments, prevent abuse, and respond to support requests. We do not sell personal data.</p>
    <h2 id="cookies">Cookies and local storage</h2><p>We use a strictly necessary, HTTP-only session cookie to keep you signed in, a security (CSRF) cookie, and browser local storage to remember your selected profile. We do not use advertising cookies.</p>
    <h2>Third parties</h2><p>Razorpay (payments), TMDB (movie metadata and artwork) and YouTube (embedded trailers, loaded from the privacy-enhanced youtube-nocookie.com domain only when you open a trailer).</p>
    <h2>Retention and your rights</h2><p>You can edit your profiles, clear your watch history and delete your account at any time from Account settings. Deleting your account removes your profiles, watchlists, history and reviews. Payment records may be retained where required by law.</p>
    <h2>Security</h2><p>Passwords are hashed, sessions use signed tokens in HTTP-only cookies, and all state-changing requests are protected against CSRF.</p>
    <h2>Contact</h2><p>Questions? Use the <a href="/contact" data-link>Contact page</a>.</p></section>` };
  if (path === '/terms') return { title: 'Terms & Conditions', view: html`<section class="page narrow legal"><h1>Terms &amp; Conditions</h1><p class="muted">${date}</p>
    <p>These terms govern your use of Streamora. This is a general template and should be reviewed by a legal professional before public launch.</p>
    <h2>1. Your account</h2><p>You must provide accurate information and keep your password secure. You are responsible for activity on your account and profiles.</p>
    <h2>2. Plans and payments</h2><p>Paid plans are billed for the period shown at checkout (monthly or yearly) through Razorpay. Plans do not renew automatically unless stated at checkout; we send a reminder before your plan ends. You may cancel at any time and keep access until the end of the paid period. Fees already paid are non-refundable except where required by law or at our discretion.</p>
    <h2>3. Content</h2><p>Streamora streams only content it is licensed or permitted to show. Titles without a licensed stream show metadata and, where available, an official trailer. Content is for personal, non-commercial viewing. You may not copy, record, redistribute or circumvent access controls.</p>
    <h2>4. Acceptable use</h2><p>Do not share your account in violation of your plan's screen limit, attempt to disrupt the service, or use automated tools to scrape it.</p>
    <h2>5. Parental controls</h2><p>Kids profiles and maturity limits are tools to help you; they do not replace parental supervision.</p>
    <h2>6. Suspension</h2><p>We may suspend or block accounts that violate these terms.</p>
    <h2>7. Disclaimer and liability</h2><p>The service is provided "as is". To the extent permitted by law, Streamora is not liable for indirect or consequential losses.</p>
    <h2>8. Changes</h2><p>We may update these terms; continued use means you accept the changes.</p></section>` };
  return notFound();
}
export function notFound() {
  return { title: 'Page not found', view: html`<section class="notfound"><p class="code">404</p><h1>Lost your way?</h1><p class="muted">Sorry, we can't find that page. You'll find lots to explore on the home page.</p><a class="btn primary" href="${state.user ? '/home' : '/'}" ${state.user ? raw('data-link') : ''}>Streamora Home</a></section>` };
}
