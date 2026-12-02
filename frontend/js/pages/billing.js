import { html, raw, api, qs, qsa, toast, fmt, PLAN_LABEL, ic } from '../lib.js';
import { state, navigate, query } from '../router.js';
import { confirmDialog } from '../ui.js';
import { loadSession } from '../app.js';

const status = (s) => html`<span class="pill ${s}">${s}</span>`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);

async function plansPage() {
  const { plans } = await api.get('/plans');
  const cur = state.plan?.code || 'free';
  const card = (p, cycle) => {
    const price = cycle === 'yearly' ? p.priceYearly : p.priceMonthly; const isCur = p.code === cur;
    const cta = isCur ? html`<button class="btn block" disabled>Current plan</button>` : p.tier === 0 ? html`<a class="btn block" href="/subscription" data-link>Cancel paid plan to downgrade</a>` : html`<a class="btn primary block" href="/payment?plan=${p.code}&cycle=${cycle}" data-link>${p.tier > (plans.find((x) => x.code === cur)?.tier || 0) ? 'Choose' : 'Switch to'} ${p.name}</a>`;
    return html`<article class="plan ${p.code === 'standard' ? 'pop' : ''} ${isCur ? 'cur' : ''}">${p.code === 'standard' ? html`<span class="ribbon">Most popular</span>` : ''}<h2>${p.name}</h2><p class="price">${price ? html`${fmt.money(price)}<small>/${cycle === 'yearly' ? 'year' : 'month'}</small>` : 'Free'}</p>${cycle === 'yearly' && p.priceMonthly ? html`<p class="small muted">Save ${fmt.money(p.priceMonthly * 12 - p.priceYearly)} vs monthly</p>` : html`<p class="small muted">&nbsp;</p>`}<ul>${p.features.map((f) => html`<li>${ic('check')} ${f}</li>`)}</ul>${cta}</article>`;
  };
  const table = html`<div class="table-wrap"><table class="cmp"><caption class="sr">Plan comparison</caption><thead><tr><th></th>${plans.map((p) => html`<th>${p.name}</th>`)}</tr></thead><tbody>
    <tr><th scope="row">Monthly price</th>${plans.map((p) => html`<td>${p.priceMonthly ? fmt.money(p.priceMonthly) : 'Free'}</td>`)}</tr>
    <tr><th scope="row">Yearly price</th>${plans.map((p) => html`<td>${p.priceYearly ? fmt.money(p.priceYearly) : '-'}</td>`)}</tr>
    <tr><th scope="row">Max video quality</th>${plans.map((p) => html`<td>${p.maxQuality}</td>`)}</tr>
    <tr><th scope="row">Screens at once</th>${plans.map((p) => html`<td>${p.screens}</td>`)}</tr>
    <tr><th scope="row">Free titles</th>${plans.map(() => html`<td>${ic('check')}</td>`)}</tr>
    <tr><th scope="row">Basic titles</th>${plans.map((p) => html`<td>${p.tier >= 1 ? ic('check') : '-'}</td>`)}</tr>
    <tr><th scope="row">Standard titles</th>${plans.map((p) => html`<td>${p.tier >= 2 ? ic('check') : '-'}</td>`)}</tr>
    <tr><th scope="row">Premium titles</th>${plans.map((p) => html`<td>${p.tier >= 3 ? ic('check') : '-'}</td>`)}</tr></tbody></table></div>`;
  return {
    title: 'Plans',
    view: html`<section class="page wide plans-page"><header class="page-head center"><h1>Choose the plan that's right for you</h1><p class="muted">Watch free titles for nothing, or upgrade for more content, sharper video and more screens. Cancel anytime.</p><div class="seg" role="tablist" aria-label="Billing cycle"><button role="tab" class="on" data-cycle="monthly" aria-selected="true">Monthly</button><button role="tab" data-cycle="yearly" aria-selected="false">Yearly <small>save ~17%</small></button></div></header><div class="plans" id="plans">${plans.map((p) => card(p, 'monthly'))}</div><h2 class="sec center">Compare plans</h2>${table}<p class="small muted center">Prices in INR, inclusive of taxes. Payments are processed securely by Razorpay.</p></section>`,
    mount(r) { qsa('[data-cycle]', r).forEach((b) => b.onclick = () => { qsa('[data-cycle]', r).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); }); qs('#plans', r).innerHTML = plans.map((p) => card(p, b.dataset.cycle)).join(''); }); },
  };
}

async function paymentPage() {
  const q = query(); const { plans } = await api.get('/plans');
  const plan = plans.find((p) => p.code === q.plan && p.tier > 0); const cycle = q.cycle === 'yearly' ? 'yearly' : 'monthly';
  if (!plan) { navigate('/plans', { replace: true }); return { title: 'Payment', view: html`` }; }
  const cfg = await api.get('/payments/config'); const amount = cycle === 'yearly' ? plan.priceYearly : plan.priceMonthly;
  return {
    title: 'Payment',
    view: html`<section class="page narrow"><h1>Complete your purchase</h1>
      <div class="panel"><div class="pay-row"><div><h2 class="mt0">${plan.name} plan</h2><p class="muted small">${cycle === 'yearly' ? 'Billed yearly' : 'Billed monthly'} \u2022 ${plan.maxQuality} \u2022 ${plan.screens} screen${plan.screens > 1 ? 's' : ''}</p></div><p class="price sm">${fmt.money(amount)}</p></div><ul class="plain">${plan.features.map((f) => html`<li>${ic('check')} ${f}</li>`)}</ul></div>
      ${cfg.mode === 'unconfigured' ? html`<div class="notice">Payments are not configured on this server.</div>` : cfg.mode === 'simulator' ? html`<div class="notice warn"><strong>Developer payment simulator.</strong> Razorpay keys are not configured, so no real payment is made. Add <code>RAZORPAY_KEY_ID</code> and <code>RAZORPAY_KEY_SECRET</code> (test keys) to <code>.env</code> to use real Razorpay Checkout.</div>` : html`<div class="notice subtle"><strong>Test mode.</strong> Use Razorpay's test card 4111 1111 1111 1111 with any future expiry and CVV, or the test UPI ID <code>success@razorpay</code>. No real money is charged.</div>`}
      <div id="paybox"><button class="btn primary lg block" id="pay" ${cfg.mode === 'unconfigured' ? raw('disabled') : ''}>${cfg.mode === 'simulator' ? 'Start simulated payment' : `Pay ${fmt.money(amount)} securely`}</button><p class="small muted center">Streamora never sees or stores your card details or UPI PIN. <a href="/plans" data-link>Change plan</a></p></div><p class="form-err" id="payerr" role="alert" hidden></p></section>`,
    mount(r) {
      const err = qs('#payerr', r); const box = qs('#paybox', r); const btn = qs('#pay', r);
      const success = async () => { box.innerHTML = html`<div class="success"><div class="tick">${ic('check')}</div><h2>Payment successful</h2><p class="muted">Your ${plan.name} plan is now active.</p></div>`.s; await loadSession(); setTimeout(() => navigate('/subscription'), 1400); };
      const verify = async (resp) => { try { await api.post('/payments/verify', resp); await success(); } catch (e) { err.textContent = e.message; err.hidden = false; box.innerHTML = ''; } };
      btn.onclick = async () => {
        err.hidden = true; btn.disabled = true;
        try {
          const o = await api.post('/payments/order', { planCode: plan.code, cycle });
          if (o.mode === 'simulator') {
            box.innerHTML = html`<div class="panel"><h3 class="mt0">Simulated checkout</h3><p class="muted">Order <code>${o.orderId}</code> for ${fmt.money(o.amount / 100)}</p><div class="row-btns"><button class="btn primary" id="simok">Simulate successful payment</button><button class="btn danger" id="simfail">Simulate failed payment</button></div></div>`.s;
            qs('#simok', r).onclick = async () => { try { await verify(await api.post('/payments/simulate', { orderId: o.orderId })); } catch (e) { err.textContent = e.message; err.hidden = false; } };
            qs('#simfail', r).onclick = async () => { await api.post('/payments/failed', { orderId: o.orderId }); err.textContent = 'Payment failed. You have not been charged.'; err.hidden = false; box.innerHTML = '<a class="btn" href="/payment?plan=' + plan.code + '&cycle=' + cycle + '" data-link>Try again</a>'; };
            return;
          }
          await new Promise((res, rej) => { if (window.Razorpay) return res(); const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = res; s.onerror = () => rej(new Error('Could not load Razorpay Checkout. Check your connection.')); document.head.appendChild(s); });
          const rz = new window.Razorpay({ key: o.keyId, amount: o.amount, currency: o.currency, order_id: o.orderId, name: 'Streamora', description: `${plan.name} plan (${cycle})`, prefill: { name: o.user.name, email: o.user.email }, theme: { color: '#e50914' }, handler: verify, modal: { ondismiss: () => { api.post('/payments/failed', { orderId: o.orderId }).catch(() => {}); btn.disabled = false; } } });
          rz.on('payment.failed', (resp) => { err.textContent = resp.error?.description || 'Payment failed.'; err.hidden = false; api.post('/payments/failed', { orderId: o.orderId }).catch(() => {}); btn.disabled = false; });
          rz.open();
        } catch (e) { err.textContent = e.message; err.hidden = false; btn.disabled = false; }
      };
    },
  };
}

async function historyPage() {
  const { payments } = await api.get('/payments/history');
  return {
    title: 'Payment history',
    view: html`<section class="page wide"><header class="page-head"><h1>Payment history</h1><p class="muted">All payments made with this account.</p></header>${payments.length ? html`<div class="table-wrap"><table class="tbl"><thead><tr><th>Date</th><th>Plan</th><th>Billing</th><th>Amount</th><th>Status</th><th>Order ID</th><th>Payment ID</th></tr></thead><tbody>${payments.map((p) => html`<tr><td data-l="Date">${fmt.dateTime(p.paidAt || p.createdAt)}</td><td data-l="Plan">${p.planName}</td><td data-l="Billing">${cap(p.billingCycle)}</td><td data-l="Amount">${fmt.money(p.amount)}</td><td data-l="Status">${status(p.status)}${p.provider === 'simulator' ? html` <small class="muted">(simulated)</small>` : p.isTest ? html` <small class="muted">(test)</small>` : ''}</td><td data-l="Order"><code>${p.orderId || '-'}</code></td><td data-l="Payment"><code>${p.paymentId || '-'}</code></td></tr>`)}</tbody></table></div>` : html`<div class="empty"><h2>No payments yet</h2><p>When you subscribe, your payments will appear here.</p><a class="btn primary" href="/plans" data-link>View plans</a></div>`}</section>`,
  };
}

async function subscriptionPage() {
  const s = await api.get('/subscription'); const sub = s.subscription; const plan = s.plan;
  return {
    title: 'Subscription',
    view: html`<section class="page narrow"><h1>Subscription</h1>
      <div class="panel big"><p class="eyebrow">Current plan</p><h2 class="mt0">${plan?.name || 'Free'} ${sub ? status(sub.status) : status('active')}</h2>
      ${sub ? html`<dl class="kv"><dt>Billing</dt><dd>${cap(sub.billingCycle)}</dd><dt>Started</dt><dd>${fmt.date(sub.startAt)}</dd><dt>${sub.status === 'cancelled' ? 'Access ends' : 'Current period ends'}</dt><dd>${fmt.date(sub.endAt)}</dd><dt>Reminder emails</dt><dd>${sub.status === 'cancelled' ? 'Off' : html`<label class="check"><input type="checkbox" id="auto" ${sub.autoRenew ? raw('checked') : ''}> Remind me before this plan ends</label>`}</dd></dl><p class="small muted">Plans are renewed manually: we notify you 3 days before expiry and you can renew in one click. We never charge you automatically.</p>
        <div class="row-btns"><a class="btn primary" href="/payment?plan=${plan.code}&cycle=${sub.billingCycle}" data-link>Renew / extend</a><a class="btn" href="/plans" data-link>Change plan</a>${sub.status === 'active' ? html`<button class="btn danger" id="cancel">Cancel subscription</button>` : html`<button class="btn" id="resume">Resume subscription</button>`}</div>` : html`<p class="muted">You're on the free plan: free titles in ${plan?.maxQuality || '480p'}. Upgrade for more content, HD/4K video and more screens.</p><a class="btn primary" href="/plans" data-link>See plans</a>`}</div>
      <div class="panel"><h2>Included in your plan</h2><ul class="plain">${(plan?.features || []).map((f) => html`<li>${ic('check')} ${f}</li>`)}</ul></div></section>`,
    mount(r) {
      const done = async (msg) => { toast(msg, 'success'); await loadSession(); navigate('/subscription', { replace: true }); };
      qs('#cancel', r)?.addEventListener('click', async () => { if (await confirmDialog(`Your plan stays active until ${fmt.date(sub.endAt)}, then you'll move to Free.`, 'Cancel subscription')) { try { await api.post('/subscription/cancel'); await done('Subscription cancelled'); } catch (e) { toast(e.message, 'error'); } } });
      qs('#resume', r)?.addEventListener('click', async () => { try { await api.post('/subscription/resume'); await done('Subscription resumed'); } catch (e) { toast(e.message, 'error'); } });
      qs('#auto', r)?.addEventListener('change', async (e) => { try { await api.post('/subscription/auto-renew', { enabled: e.target.checked }); toast('Preference saved', 'success'); } catch (x) { toast(x.message, 'error'); } });
    },
  };
}

export default async function ({ path }) {
  if (path === '/plans') return plansPage();
  if (path === '/payment') return paymentPage();
  if (path === '/payment-history') return historyPage();
  return subscriptionPage();
}
