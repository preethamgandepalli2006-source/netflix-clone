document.addEventListener('DOMContentLoaded', () => {
  // FAQ accordion
  document.querySelectorAll('.faq-item').forEach((item) => {
    const btn = item.querySelector('.faq-question'); const ans = item.querySelector('.faq-answer');
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', () => {
      const open = ans.classList.contains('open');
      document.querySelectorAll('.faq-answer').forEach((a) => { a.style.maxHeight = null; a.classList.remove('open'); });
      document.querySelectorAll('.faq-question').forEach((b) => { b.classList.remove('active'); b.setAttribute('aria-expanded', 'false'); });
      if (!open) { ans.classList.add('open'); btn.classList.add('active'); btn.setAttribute('aria-expanded', 'true'); ans.style.maxHeight = ans.scrollHeight + 48 + 'px'; }
    });
  });

  // Sticky nav on scroll
  const navbar = document.querySelector('.navbar');
  const onScroll = () => navbar.classList.toggle('sticky', window.scrollY > 10);
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();

  // Email form: validate, then continue to sign-up with the email pre-filled
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  document.querySelectorAll('.email-form').forEach((form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = form.querySelector('input[type="email"]'); const group = form.querySelector('.input-group');
      group.querySelector('.error-message')?.remove();
      const value = input.value.trim();
      if (!emailRegex.test(value)) {
        group.classList.add('error');
        const msg = document.createElement('div'); msg.className = 'error-message'; msg.style.display = 'block';
        msg.textContent = value ? 'Please enter a valid email address.' : 'Email is required.';
        group.appendChild(msg); input.focus(); return;
      }
      group.classList.remove('error');
      window.location.href = '/signup?email=' + encodeURIComponent(value);
    });
  });

  // Signed-in visitors get a shortcut into the app
  fetch('/api/auth/me', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((s) => {
    if (!s) return;
    const a = document.getElementById('signin'); if (a) { a.textContent = 'Go to Streamora'; a.href = '/home'; }
    document.querySelectorAll('.email-form').forEach((f) => {
      const p = document.createElement('a'); p.href = '/home'; p.className = 'btn-cta-wide'; p.textContent = 'Continue watching'; f.replaceWith(p);
    });
  }).catch(() => {});

  // Real plans from the API (built with textContent - no HTML injection)
  fetch('/api/plans').then((r) => r.json()).then(({ plans }) => {
    const row = document.getElementById('plans-row'); if (!plans?.length) return;
    plans.forEach((p) => {
      const t = document.createElement('div'); t.className = 'plan-tile';
      const h = document.createElement('h3'); h.textContent = p.name;
      const price = document.createElement('div'); price.className = 'p'; price.textContent = p.priceMonthly ? '\u20B9' + p.priceMonthly.toLocaleString('en-IN') : 'Free';
      if (p.priceMonthly) { const s = document.createElement('small'); s.textContent = ' / month'; price.appendChild(s); }
      const ul = document.createElement('ul'); p.features.forEach((f) => { const li = document.createElement('li'); li.textContent = '\u2713 ' + f; ul.appendChild(li); });
      t.append(h, price, ul); row.appendChild(t);
    });
    document.getElementById('plans-strip').hidden = false;
  }).catch(() => {});
});
