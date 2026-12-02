const { db } = require('../config/db');

const TIERS = { free: 0, basic: 1, standard: 2, premium: 3 };
const QUALITY_HEIGHT = { '480p': 480, '720p': 720, '1080p': 1080, '4K': 2160 };
const toSql = (d) => d.toISOString().slice(0, 19).replace('T', ' ');
const parsePlan = (p) => p && { ...p, features: JSON.parse(p.features_json || '[]') };

function activeSubscription(userId) {
  return db.prepare(`SELECT s.*, p.code AS plan_code, p.name AS plan_name, p.tier, p.max_quality, p.screens
    FROM subscriptions s JOIN plans p ON p.id=s.plan_id
    WHERE s.user_id=? AND s.status IN ('active','cancelled') AND s.end_at > datetime('now')
    ORDER BY p.tier DESC, s.end_at DESC LIMIT 1`).get(userId);
}

function entitlements(user) {
  if (user?.role === 'admin') return { tier: 3, maxQuality: '4K', planCode: 'premium', subscription: null };
  const s = user ? activeSubscription(user.id) : null;
  if (!s) { const f = db.prepare("SELECT max_quality FROM plans WHERE code='free'").get(); return { tier: 0, maxQuality: f?.max_quality || '480p', planCode: 'free', subscription: null }; }
  return { tier: s.tier, maxQuality: s.max_quality, planCode: s.plan_code, subscription: s };
}

function syncRole(userId) {
  const u = db.prepare('SELECT role FROM users WHERE id=?').get(userId);
  if (!u || u.role === 'admin') return;
  const role = activeSubscription(userId) ? 'premium' : 'user';
  if (role !== u.role) db.prepare('UPDATE users SET role=? WHERE id=?').run(role, userId);
}

function notify(userId, title, body, link) {
  db.prepare('INSERT INTO notifications (user_id,title,body,link) VALUES (?,?,?,?)').run(userId, title, body || null, link || null);
}

// Creates a new subscription period. Extends from the current end date when renewing the same plan.
function activate(userId, plan, cycle, { days } = {}) {
  const tx = db.transaction(() => {
    const now = new Date();
    const cur = activeSubscription(userId);
    let start = now;
    if (cur && cur.plan_id === plan.id && new Date(cur.end_at.replace(' ', 'T') + 'Z') > now) start = new Date(cur.end_at.replace(' ', 'T') + 'Z');
    const end = new Date(start);
    if (days) end.setUTCDate(end.getUTCDate() + days);
    else if (cycle === 'yearly') end.setUTCFullYear(end.getUTCFullYear() + 1);
    else end.setUTCMonth(end.getUTCMonth() + 1);
    // Replace any other active plan (upgrade/downgrade). Same plan renewals are merged.
    db.prepare("UPDATE subscriptions SET status='expired', end_at=? WHERE user_id=? AND status IN ('active','cancelled')").run(toSql(now), userId);
    const r = db.prepare('INSERT INTO subscriptions (user_id,plan_id,status,billing_cycle,start_at,end_at,auto_renew) VALUES (?,?,?,?,?,?,1)')
      .run(userId, plan.id, 'active', cycle, toSql(start < now ? now : now), toSql(end));
    db.prepare("UPDATE users SET role='premium' WHERE id=? AND role<>'admin'").run(userId);
    notify(userId, `${plan.name} plan activated`, `Your ${plan.name} plan is active until ${toSql(end).slice(0, 10)}.`, '/subscription');
    return r.lastInsertRowid;
  });
  return tx();
}

function expireSubscriptions() {
  const due = db.prepare("SELECT id,user_id FROM subscriptions WHERE status IN ('active','cancelled') AND end_at <= datetime('now')").all();
  for (const s of due) {
    db.prepare("UPDATE subscriptions SET status='expired' WHERE id=?").run(s.id);
    syncRole(s.user_id);
    notify(s.user_id, 'Your subscription has expired', 'Renew your plan to keep watching premium content.', '/plans');
  }
  return due.length;
}

function sendRenewalReminders() {
  const soon = db.prepare("SELECT id,user_id,end_at FROM subscriptions WHERE status='active' AND end_at > datetime('now') AND end_at <= datetime('now','+3 days')").all();
  for (const s of soon) {
    const link = `/subscription#renew-${s.id}`;
    if (!db.prepare('SELECT 1 FROM notifications WHERE user_id=? AND link=?').get(s.user_id, link))
      notify(s.user_id, 'Your plan ends soon', `Your subscription ends on ${s.end_at.slice(0, 10)}. Renew to avoid interruption.`, link);
  }
}

module.exports = { TIERS, QUALITY_HEIGHT, parsePlan, activeSubscription, entitlements, syncRole, activate, expireSubscriptions, sendRenewalReminders, notify, toSql };
