const bcrypt = require('bcryptjs');
const { db } = require('../config/db');
const { AppError } = require('../middleware/errors');
const content = require('../models/content');
const sub = require('../models/subscription');
const tmdb = require('../services/tmdb');
const { check } = require('../middleware/validate');
const config = require('../config/env');
const http = require('../services/http');
const watchmode = require('../services/watchmode');

const page = (req) => { const p = Math.max(Number(req.query.page) || 1, 1); const l = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100); return { p, l, off: (p - 1) * l }; };
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const id = (req) => Number(req.params.id);

// ---------- Overview / analytics ----------
exports.stats = (req, res) => {
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  res.json({
    totals: {
      users: one("SELECT COUNT(*) c FROM users WHERE role<>'admin'").c,
      activeSubscribers: one("SELECT COUNT(DISTINCT user_id) c FROM subscriptions WHERE status IN ('active','cancelled') AND end_at>datetime('now')").c,
      movies: one('SELECT COUNT(*) c FROM movies').c, shows: one('SELECT COUNT(*) c FROM tv_shows').c, episodes: one('SELECT COUNT(*) c FROM episodes').c,
      revenue: one("SELECT COALESCE(SUM(amount),0) c FROM payments WHERE status='paid'").c,
      revenueThisMonth: one("SELECT COALESCE(SUM(amount),0) c FROM payments WHERE status='paid' AND strftime('%Y-%m',paid_at)=strftime('%Y-%m','now')").c,
      openFeedback: one("SELECT COUNT(*) c FROM feedback WHERE status='open'").c,
      blockedUsers: one("SELECT COUNT(*) c FROM users WHERE status='blocked'").c,
      withTmdb: one('SELECT (SELECT COUNT(*) FROM movies WHERE tmdb_id IS NOT NULL)+(SELECT COUNT(*) FROM tv_shows WHERE tmdb_id IS NOT NULL) c').c,
      titlesWithOffers: one("SELECT COUNT(*) c FROM (SELECT DISTINCT media_type,media_id FROM streaming_availability WHERE region=? AND hidden=0)", config.region).c,
      verifiedSources: one('SELECT COUNT(*) c FROM licensed_sources WHERE verified=1').c,
      pendingSources: one('SELECT COUNT(*) c FROM licensed_sources WHERE verified=0').c,
      playableTitles: one("SELECT COUNT(*) c FROM (SELECT DISTINCT media_type,media_id FROM licensed_sources WHERE verified=1 AND (expires_at IS NULL OR expires_at>datetime('now')))").c,
    },
    revenueByMonth: db.prepare("SELECT strftime('%Y-%m',paid_at) month, SUM(amount) amount, COUNT(*) payments FROM payments WHERE status='paid' GROUP BY month ORDER BY month DESC LIMIT 6").all().reverse(),
    signupsByDay: db.prepare("SELECT date(created_at) day, COUNT(*) n FROM users WHERE created_at>=date('now','-13 days') AND role<>'admin' GROUP BY day ORDER BY day").all(),
    planDistribution: db.prepare("SELECT p.name, COUNT(*) n FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.status IN ('active','cancelled') AND s.end_at>datetime('now') GROUP BY p.id ORDER BY p.tier").all(),
    topWatched: db.prepare(`SELECT h.media_type type, h.media_id id, COALESCE(m.title,t.title) title, COUNT(*) views FROM watch_history h LEFT JOIN movies m ON h.media_type='movie' AND m.id=h.media_id LEFT JOIN tv_shows t ON h.media_type='tv' AND t.id=h.media_id GROUP BY h.media_type,h.media_id ORDER BY views DESC LIMIT 8`).all(),
    topProviders: db.prepare(`SELECT p.name, p.logo_url logo, COUNT(DISTINCT a.media_type||':'||a.media_id) titles FROM streaming_availability a JOIN streaming_providers p ON p.id=a.provider_id
      WHERE a.hidden=0 AND a.region=? GROUP BY p.id ORDER BY titles DESC LIMIT 8`).all(config.region),
    recentPayments: db.prepare('SELECT p.id,p.amount,p.status,p.created_at createdAt,u.email FROM payments p JOIN users u ON u.id=p.user_id ORDER BY p.id DESC LIMIT 6').all(),
    categoryBreakdown: db.prepare("SELECT category, media_type type, COUNT(*) n FROM catalog_view GROUP BY category, media_type ORDER BY n DESC").all(),
  });
};

// ---------- Users ----------
exports.users = (req, res) => {
  const { p, l, off } = page(req); const w = []; const a = [];
  if (req.query.q) { w.push("(u.email LIKE ? ESCAPE '\\' OR u.name LIKE ? ESCAPE '\\')"); a.push(content.like(req.query.q), content.like(req.query.q)); }
  if (['active', 'blocked'].includes(req.query.status)) { w.push('u.status=?'); a.push(req.query.status); }
  if (['user', 'premium', 'admin'].includes(req.query.role)) { w.push('u.role=?'); a.push(req.query.role); }
  const W = w.length ? 'WHERE ' + w.join(' AND ') : '';
  const total = db.prepare(`SELECT COUNT(*) c FROM users u ${W}`).get(...a).c;
  const rows = db.prepare(`SELECT u.id,u.email,u.name,u.role,u.status,u.created_at createdAt,u.last_login lastLogin,
    (SELECT p.name FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.user_id=u.id AND s.status IN ('active','cancelled') AND s.end_at>datetime('now') ORDER BY p.tier DESC LIMIT 1) plan,
    (SELECT COUNT(*) FROM profiles WHERE user_id=u.id) profiles FROM users u ${W} ORDER BY u.id DESC LIMIT ? OFFSET ?`).all(...a, l, off);
  res.json({ users: rows, total, page: p, pages: Math.max(Math.ceil(total / l), 1) });
};
exports.updateUser = (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(id(req));
  if (!u) throw new AppError(404, 'User not found');
  const b = check({ status: { type: 'enum', values: ['active', 'blocked'], optional: true }, role: { type: 'enum', values: ['user', 'admin'], optional: true }, name: { type: 'string', min: 2, max: 60, optional: true } }, req.body);
  if (u.id === req.user.id && (b.status === 'blocked' || (b.role && b.role !== 'admin'))) throw new AppError(400, 'You cannot block or demote your own account');
  db.prepare('UPDATE users SET status=COALESCE(?,status), role=COALESCE(?,role), name=COALESCE(?,name), token_version=token_version+? WHERE id=?').run(b.status ?? null, b.role ?? null, b.name ?? null, b.status === 'blocked' || b.role ? 1 : 0, u.id);
  if (b.role === 'admin') db.prepare('INSERT OR IGNORE INTO admin_accounts (user_id,display_name) VALUES (?,?)').run(u.id, u.name);
  if (b.role === 'user') sub.syncRole(u.id);
  res.json({ ok: true });
};
exports.deleteUser = (req, res) => {
  if (id(req) === req.user.id) throw new AppError(400, 'You cannot delete your own account');
  const r = db.prepare('DELETE FROM users WHERE id=?').run(id(req));
  if (!r.changes) throw new AppError(404, 'User not found');
  res.json({ ok: true });
};
exports.grantPlan = (req, res) => {
  const b = check({ planCode: { type: 'string', min: 2, max: 30 }, days: { type: 'int', min: 1, max: 3650 } }, req.body);
  const plan = db.prepare('SELECT * FROM plans WHERE code=?').get(b.planCode);
  if (!plan || plan.tier === 0) throw new AppError(400, 'Choose a paid plan');
  if (!db.prepare('SELECT 1 FROM users WHERE id=?').get(id(req))) throw new AppError(404, 'User not found');
  sub.activate(id(req), plan, 'monthly', { days: b.days });
  res.json({ ok: true });
};

// ---------- Movies / TV shows ----------
const URL_RE = /^(https:\/\/|http:\/\/|\/)[^\s<>"']+$/i;
const subSchema = (v) => {
  if (v === undefined || v === '' || v === null) return undefined;
  const arr = typeof v === 'string' ? JSON.parse(v) : v;
  if (!Array.isArray(arr) || arr.length > 12) throw new AppError(400, 'subtitles must be a list');
  return arr.map((s) => { if (!URL_RE.test(s.url || '')) throw new AppError(400, 'Invalid subtitle URL'); return { url: s.url, lang: String(s.lang || 'en').slice(0, 10), label: String(s.label || s.lang || 'English').slice(0, 30) }; });
};
const AGE = { U: 0, '7+': 7, '13+': 13, '16+': 16, A: 18 };
const titleRules = (kind) => ({
  title: { type: 'string', min: 1, max: 200 }, overview: { type: 'string', max: 3000, optional: true }, release_date: { type: 'string', pattern: /^\d{4}-\d{2}-\d{2}$/, optional: true },
  rating: { type: 'number', min: 0, max: 10, optional: true }, certification: { type: 'enum', values: Object.keys(AGE), optional: true, default: '13+' },
  language: { type: 'string', min: 2, max: 5, optional: true, default: 'en' }, poster_url: { type: 'string', max: 500, pattern: URL_RE, optional: true }, backdrop_url: { type: 'string', max: 500, pattern: URL_RE, optional: true },
  trailer_key: { type: 'string', pattern: /^[\w-]{6,20}$/, optional: true },
  category: { type: 'string', pattern: /^[a-z_]{2,20}$/, optional: true, default: kind === 'movie' ? 'movie' : 'tv' },
  access_level: { type: 'enum', values: ['free', 'basic', 'standard', 'premium'], optional: true, default: 'free' },
  is_trending: { type: 'bool', optional: true }, is_popular: { type: 'bool', optional: true }, is_featured: { type: 'bool', optional: true }, is_available: { type: 'bool', optional: true, default: true },
  ...(kind === 'movie' ? { runtime: { type: 'int', min: 1, max: 600, optional: true } } : { seasons_count: { type: 'int', min: 1, max: 100, optional: true, default: 1 }, status: { type: 'string', max: 40, optional: true } }),
});
function setGenres(kind, rowId, names) {
  if (!Array.isArray(names)) return;
  const [t, c] = kind === 'movie' ? ['movie_genres', 'movie_id'] : ['tv_genres', 'show_id'];
  db.prepare(`DELETE FROM ${t} WHERE ${c}=?`).run(rowId);
  for (const n of names.slice(0, 10)) {
    const g = db.prepare('SELECT id FROM genres WHERE name=? OR slug=?').get(String(n), slug(n));
    if (g) db.prepare(`INSERT OR IGNORE INTO ${t} (${c},genre_id) VALUES (?,?)`).run(rowId, g.id);
  }
}
const adminList = (kind) => (req, res) => {
  const { p, l, off } = page(req); const T = content.TABLE[kind]; const w = []; const a = [];
  if (req.query.q) { w.push("title LIKE ? ESCAPE '\\'"); a.push(content.like(req.query.q)); }
  if (req.query.category) { w.push('category=?'); a.push(req.query.category); }
  const W = w.length ? 'WHERE ' + w.join(' AND ') : '';
  const total = db.prepare(`SELECT COUNT(*) c FROM ${T} ${W}`).get(...a).c;
  const cols = (kind === 'movie' ? 'runtime' : 'seasons_count, (SELECT COUNT(*) FROM episodes e WHERE e.show_id=tv_shows.id) episodes') + `, (SELECT COUNT(*) FROM licensed_sources s WHERE s.media_type='${kind}' AND s.media_id=${T}.id AND s.verified=1) verified_sources, (SELECT COUNT(*) FROM licensed_sources s WHERE s.media_type='${kind}' AND s.media_id=${T}.id AND s.verified=0) pending_sources`;
  const rows = db.prepare(`SELECT id,tmdb_id,title,release_year,language,category,certification,rating,access_level,is_available,is_featured,is_trending,is_popular,is_top_rated,is_demo,poster_url,${cols} FROM ${T} ${W} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...a, l, off);
  res.json({ items: rows.map((r) => ({ ...r, hasStream: r.verified_sources > 0 })), total, page: p, pages: Math.max(Math.ceil(total / l), 1) });
};
const adminGet = (kind) => (req, res) => {
  const r = content.getRaw(kind, id(req)); if (!r) throw new AppError(404, 'Not found');
  const genres = [...content.genresFor(kind, [r.id]).get(r.id) || []].map((g) => g.name);
  res.json({ item: { ...r, genres, subtitles: JSON.parse(r.subtitles_json || '[]'), sources_json: undefined, subtitles_json: undefined, cast_json: undefined } });
};
const adminSave = (kind) => (req, res) => {
  const T = content.TABLE[kind]; const isNew = !req.params.id;
  const existing = isNew ? null : content.getRaw(kind, id(req));
  if (!isNew && !existing) throw new AppError(404, 'Not found');
  const b = check(titleRules(kind), { ...(existing || {}), ...req.body, certification: req.body.certification ?? (existing ? Object.keys(AGE).find((k) => AGE[k] === existing.min_age) : undefined) });
  const subs = subSchema(req.body.subtitles);
  const cols = { title: b.title, overview: b.overview ?? null, release_date: b.release_date ?? null, release_year: b.release_date ? Number(b.release_date.slice(0, 4)) : null, rating: b.rating ?? 0,
    certification: b.certification, min_age: AGE[b.certification], language: b.language.toLowerCase(), poster_url: b.poster_url ?? null, backdrop_url: b.backdrop_url ?? null, trailer_key: b.trailer_key ?? null,
    category: b.category, access_level: b.access_level, is_trending: +!!b.is_trending, is_popular: +!!b.is_popular, is_featured: +!!b.is_featured, is_available: +!!b.is_available };
  if (kind === 'movie') { cols.runtime = b.runtime ?? null; if (subs) cols.subtitles_json = JSON.stringify(subs); } else { cols.seasons_count = b.seasons_count; cols.status = b.status ?? null; }
  const keys = Object.keys(cols);
  let rowId;
  if (isNew) rowId = Number(db.prepare(`INSERT INTO ${T} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => cols[k])).lastInsertRowid);
  else { db.prepare(`UPDATE ${T} SET ${keys.map((k) => k + '=?').join(',')} WHERE id=?`).run(...keys.map((k) => cols[k]), existing.id); rowId = existing.id; }
  setGenres(kind, rowId, req.body.genres);
  res.status(isNew ? 201 : 200).json({ ok: true, id: rowId });
};
const adminDelete = (kind) => (req, res) => { const r = db.prepare(`DELETE FROM ${content.TABLE[kind]} WHERE id=?`).run(id(req)); if (!r.changes) throw new AppError(404, 'Not found'); db.prepare('DELETE FROM watchlists WHERE media_type=? AND media_id=?').run(kind, id(req)); db.prepare('DELETE FROM watch_history WHERE media_type=? AND media_id=?').run(kind, id(req)); db.prepare('DELETE FROM reviews WHERE media_type=? AND media_id=?').run(kind, id(req)); res.json({ ok: true }); };
exports.movies = { list: adminList('movie'), get: adminGet('movie'), save: adminSave('movie'), remove: adminDelete('movie') };
exports.shows = { list: adminList('tv'), get: adminGet('tv'), save: adminSave('tv'), remove: adminDelete('tv') };

exports.episodes = (req, res) => res.json({ episodes: db.prepare('SELECT * FROM episodes WHERE show_id=? ORDER BY season_no,episode_no').all(id(req)).map((e) => ({ ...e, verifiedSources: db.prepare("SELECT COUNT(*) c FROM licensed_sources WHERE episode_id=? AND verified=1").get(e.id).c, subtitles: JSON.parse(e.subtitles_json || '[]'), sources_json: undefined, subtitles_json: undefined })) });
exports.saveEpisode = (req, res) => {
  const isNew = !req.params.eid;
  const b = check({ season_no: { type: 'int', min: 1, max: 100, optional: true, default: 1 }, episode_no: { type: 'int', min: 1, max: 10000 }, title: { type: 'string', min: 1, max: 200 }, overview: { type: 'string', max: 2000, optional: true }, runtime: { type: 'int', min: 1, max: 600, optional: true }, still_url: { type: 'string', pattern: URL_RE, max: 500, optional: true } }, req.body);
  const subs = subSchema(req.body.subtitles) || [];
  if (!db.prepare('SELECT 1 FROM tv_shows WHERE id=?').get(id(req))) throw new AppError(404, 'Show not found');
  try {
    if (isNew) { const r = db.prepare('INSERT INTO episodes (show_id,season_no,episode_no,title,overview,runtime,still_url,subtitles_json) VALUES (?,?,?,?,?,?,?,?)').run(id(req), b.season_no, b.episode_no, b.title, b.overview ?? null, b.runtime ?? null, b.still_url ?? null, JSON.stringify(subs)); return res.status(201).json({ ok: true, id: Number(r.lastInsertRowid) }); }
    const r = db.prepare('UPDATE episodes SET season_no=?,episode_no=?,title=?,overview=?,runtime=?,still_url=?,subtitles_json=? WHERE id=? AND show_id=?').run(b.season_no, b.episode_no, b.title, b.overview ?? null, b.runtime ?? null, b.still_url ?? null, JSON.stringify(subs), Number(req.params.eid), id(req));
    if (!r.changes) throw new AppError(404, 'Episode not found');
    res.json({ ok: true });
  } catch (e) { if (/UNIQUE/.test(e.message)) throw new AppError(409, 'That season/episode number already exists'); throw e; }
};
exports.deleteEpisode = (req, res) => { const r = db.prepare('DELETE FROM episodes WHERE id=? AND show_id=?').run(Number(req.params.eid), id(req)); if (!r.changes) throw new AppError(404, 'Episode not found'); res.json({ ok: true }); };

// ---------- Genres / categories ----------
exports.genres = (req, res) => res.json({ genres: db.prepare('SELECT g.*, (SELECT COUNT(*) FROM movie_genres WHERE genre_id=g.id)+(SELECT COUNT(*) FROM tv_genres WHERE genre_id=g.id) AS titles FROM genres g ORDER BY name').all() });
exports.saveGenre = (req, res) => {
  const b = check({ name: { type: 'string', min: 2, max: 40 } }, req.body);
  try {
    if (!req.params.id) { const r = db.prepare('INSERT INTO genres (name,slug) VALUES (?,?)').run(b.name, slug(b.name)); return res.status(201).json({ ok: true, id: Number(r.lastInsertRowid) }); }
    const r = db.prepare('UPDATE genres SET name=?, slug=? WHERE id=?').run(b.name, slug(b.name), id(req)); if (!r.changes) throw new AppError(404, 'Genre not found');
    res.json({ ok: true });
  } catch (e) { if (/UNIQUE/.test(e.message)) throw new AppError(409, 'A genre with that name already exists'); throw e; }
};
exports.deleteGenre = (req, res) => { const r = db.prepare('DELETE FROM genres WHERE id=?').run(id(req)); if (!r.changes) throw new AppError(404, 'Genre not found'); res.json({ ok: true }); };
exports.categories = (req, res) => res.json({ categories: db.prepare('SELECT c.*, (SELECT COUNT(*) FROM catalog_view v WHERE v.category=c.slug) titles FROM categories c ORDER BY sort_order').all() });
exports.saveCategory = (req, res) => {
  const b = check({ name: { type: 'string', min: 2, max: 40 }, active: { type: 'bool', optional: true, default: true }, sort_order: { type: 'int', min: 0, max: 999, optional: true, default: 0 } }, req.body);
  try {
    if (!req.params.id) { const r = db.prepare('INSERT INTO categories (slug,name,active,sort_order) VALUES (?,?,?,?)').run(slug(b.name).replace(/-/g, '_'), b.name, +b.active, b.sort_order); return res.status(201).json({ ok: true, id: Number(r.lastInsertRowid) }); }
    const r = db.prepare('UPDATE categories SET name=?, active=?, sort_order=? WHERE id=?').run(b.name, +b.active, b.sort_order, id(req)); if (!r.changes) throw new AppError(404, 'Category not found');
    res.json({ ok: true });
  } catch (e) { if (/UNIQUE/.test(e.message)) throw new AppError(409, 'A category with that name already exists'); throw e; }
};
exports.deleteCategory = (req, res) => {
  const c = db.prepare('SELECT slug FROM categories WHERE id=?').get(id(req)); if (!c) throw new AppError(404, 'Category not found');
  if (db.prepare('SELECT 1 FROM catalog_view WHERE category=? LIMIT 1').get(c.slug)) throw new AppError(409, 'Move or delete the titles in this category first');
  db.prepare('DELETE FROM categories WHERE id=?').run(id(req)); res.json({ ok: true });
};

// ---------- Plans / subscriptions / payments ----------
exports.plans = (req, res) => res.json({ plans: db.prepare('SELECT * FROM plans ORDER BY sort_order,tier').all().map((p) => ({ ...p, features: JSON.parse(p.features_json || '[]'), features_json: undefined, subscribers: db.prepare("SELECT COUNT(*) c FROM subscriptions WHERE plan_id=? AND status IN ('active','cancelled') AND end_at>datetime('now')").get(p.id).c })) });
exports.savePlan = (req, res) => {
  const p = db.prepare('SELECT * FROM plans WHERE id=?').get(id(req)); if (!p) throw new AppError(404, 'Plan not found');
  const b = check({ name: { type: 'string', min: 2, max: 30 }, price_monthly: { type: 'int', min: 0, max: 100000 }, price_yearly: { type: 'int', min: 0, max: 1000000 }, max_quality: { type: 'enum', values: ['480p', '720p', '1080p', '4K'] }, screens: { type: 'int', min: 1, max: 10 }, active: { type: 'bool', optional: true, default: true } }, req.body);
  const features = Array.isArray(req.body.features) ? req.body.features.map((f) => String(f).slice(0, 80)).slice(0, 10) : JSON.parse(p.features_json);
  if (p.tier === 0 && (b.price_monthly || b.price_yearly)) throw new AppError(400, 'The Free plan must stay free');
  db.prepare('UPDATE plans SET name=?,price_monthly=?,price_yearly=?,max_quality=?,screens=?,active=?,features_json=? WHERE id=?').run(b.name, b.price_monthly, b.price_yearly, b.max_quality, b.screens, +b.active, JSON.stringify(features), p.id);
  res.json({ ok: true });
};
exports.subscriptions = (req, res) => {
  const { p, l, off } = page(req); const w = []; const a = [];
  if (['active', 'cancelled', 'expired'].includes(req.query.status)) { w.push('s.status=?'); a.push(req.query.status); }
  const W = w.length ? 'WHERE ' + w.join(' AND ') : '';
  const total = db.prepare(`SELECT COUNT(*) c FROM subscriptions s ${W}`).get(...a).c;
  res.json({ total, page: p, pages: Math.max(Math.ceil(total / l), 1), subscriptions: db.prepare(`SELECT s.id,s.status,s.billing_cycle billingCycle,s.start_at startAt,s.end_at endAt,s.auto_renew autoRenew,u.email,u.name,pl.name plan FROM subscriptions s JOIN users u ON u.id=s.user_id JOIN plans pl ON pl.id=s.plan_id ${W} ORDER BY s.id DESC LIMIT ? OFFSET ?`).all(...a, l, off) });
};
exports.updateSubscription = (req, res) => {
  const b = check({ status: { type: 'enum', values: ['active', 'cancelled', 'expired'] } }, req.body);
  const s = db.prepare('SELECT * FROM subscriptions WHERE id=?').get(id(req)); if (!s) throw new AppError(404, 'Subscription not found');
  db.prepare("UPDATE subscriptions SET status=?, end_at=CASE WHEN ?='expired' THEN datetime('now') ELSE end_at END WHERE id=?").run(b.status, b.status, s.id);
  sub.syncRole(s.user_id); res.json({ ok: true });
};
exports.payments = (req, res) => {
  const { p, l, off } = page(req); const w = []; const a = [];
  if (['created', 'paid', 'failed', 'refunded'].includes(req.query.status)) { w.push('p.status=?'); a.push(req.query.status); }
  const W = w.length ? 'WHERE ' + w.join(' AND ') : '';
  const total = db.prepare(`SELECT COUNT(*) c FROM payments p ${W}`).get(...a).c;
  res.json({ total, page: p, pages: Math.max(Math.ceil(total / l), 1), payments: db.prepare(`SELECT p.id,p.amount,p.currency,p.status,p.provider,p.provider_order_id orderId,p.provider_payment_id paymentId,p.billing_cycle billingCycle,p.is_test isTest,p.created_at createdAt,p.paid_at paidAt,u.email,pl.name plan FROM payments p JOIN users u ON u.id=p.user_id JOIN plans pl ON pl.id=p.plan_id ${W} ORDER BY p.id DESC LIMIT ? OFFSET ?`).all(...a, l, off) });
};
exports.refundPayment = (req, res) => {
  const p = db.prepare('SELECT * FROM payments WHERE id=?').get(id(req)); if (!p) throw new AppError(404, 'Payment not found');
  if (p.status !== 'paid') throw new AppError(400, 'Only paid payments can be marked refunded');
  db.transaction(() => { db.prepare("UPDATE payments SET status='refunded' WHERE id=?").run(p.id); if (p.subscription_id) { db.prepare("UPDATE subscriptions SET status='expired', end_at=datetime('now') WHERE id=?").run(p.subscription_id); sub.syncRole(p.user_id); } })();
  res.json({ ok: true, note: 'Marked as refunded in the platform. Issue the actual refund from the Razorpay dashboard.' });
};

// ---------- Reports (CSV) ----------
const csvCell = (v) => { let s = v === null || v === undefined ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const REPORTS = {
  users: "SELECT id,email,name,role,status,created_at,last_login FROM users ORDER BY id",
  payments: "SELECT p.id,u.email,pl.name plan,p.amount,p.currency,p.status,p.billing_cycle,p.provider_order_id,p.provider_payment_id,p.created_at,p.paid_at FROM payments p JOIN users u ON u.id=p.user_id JOIN plans pl ON pl.id=p.plan_id ORDER BY p.id",
  subscriptions: "SELECT s.id,u.email,pl.name plan,s.status,s.billing_cycle,s.start_at,s.end_at FROM subscriptions s JOIN users u ON u.id=s.user_id JOIN plans pl ON pl.id=s.plan_id ORDER BY s.id",
  content: "SELECT media_type,id,title,release_year,language,category,access_level,rating,is_available FROM catalog_view ORDER BY media_type,id",
  revenue: "SELECT strftime('%Y-%m',paid_at) month, COUNT(*) payments, SUM(amount) revenue FROM payments WHERE status='paid' GROUP BY month ORDER BY month",
};
exports.report = (req, res) => {
  const sql = REPORTS[req.params.kind]; if (!sql) throw new AppError(404, 'Unknown report');
  const rows = db.prepare(sql).all(); const cols = rows[0] ? Object.keys(rows[0]) : [];
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${req.params.kind}-report.csv"` });
  res.send([cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n'));
};

// ---------- Feedback / settings / profile ----------
exports.feedback = (req, res) => res.json({ items: db.prepare("SELECT * FROM feedback ORDER BY (status='open') DESC, id DESC LIMIT 200").all() });
exports.updateFeedback = (req, res) => { const b = check({ status: { type: 'enum', values: ['open', 'resolved'] } }, req.body); const r = db.prepare('UPDATE feedback SET status=? WHERE id=?').run(b.status, id(req)); if (!r.changes) throw new AppError(404, 'Not found'); res.json({ ok: true }); };
exports.deleteFeedback = (req, res) => { db.prepare('DELETE FROM feedback WHERE id=?').run(id(req)); res.json({ ok: true }); };
const SETTING_KEYS = { site_name: { type: 'string', max: 40, optional: true }, support_email: { type: 'email', optional: true }, announcement: { type: 'string', max: 200, optional: true, default: '' }, allow_registration: { type: 'bool', optional: true } };
exports.settings = (req, res) => res.json({ settings: Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map((r) => [r.key, r.value])) });
exports.saveSettings = (req, res) => {
  const b = check(SETTING_KEYS, req.body);
  for (const [k, v] of Object.entries(b)) db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, typeof v === 'boolean' ? (v ? '1' : '0') : v);
  res.json({ ok: true });
};
exports.profile = (req, res) => {
  const a = db.prepare('SELECT display_name displayName, phone FROM admin_accounts WHERE user_id=?').get(req.user.id) || {};
  res.json({ profile: { name: req.user.name, email: req.user.email, displayName: a.displayName || req.user.name, phone: a.phone || '' } });
};
exports.saveProfile = (req, res) => {
  const b = check({ name: { type: 'string', min: 2, max: 60 }, phone: { type: 'string', max: 20, optional: true } }, req.body);
  db.prepare('UPDATE users SET name=? WHERE id=?').run(b.name, req.user.id);
  db.prepare('INSERT INTO admin_accounts (user_id,display_name,phone) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET display_name=excluded.display_name, phone=excluded.phone').run(req.user.id, b.name, b.phone ?? null);
  res.json({ ok: true });
};

// ---------- TMDB ----------
exports.tmdbStatus = (req, res) => res.json({
  configured: tmdb.enabled(), ...tmdb.status, region: config.region, runs: tmdb.history(10),
  watchmode: { configured: watchmode.enabled(), used: watchmode.used(), limit: config.watchmode.monthlyLimit, remaining: watchmode.remaining() },
  api: { tmdbCalls: http.usage('tmdb'), cachedResponses: db.prepare('SELECT COUNT(*) c FROM api_cache').get().c },
  availabilityTtlHours: config.availabilityTtlHours, autoSyncHours: config.catalogueSyncHours,
});
exports.tmdbSync = async (req, res) => { const s = await tmdb.syncAll({ pages: Math.min(Math.max(Number(req.body.pages) || 1, 1), 5), trigger: 'admin', availability: req.body.availability !== false }); res.status(202).json({ ok: true, status: s }); };
exports.tmdbSearch = async (req, res) => { if (!req.query.q) return res.json({ results: [] }); res.json({ results: await tmdb.search(String(req.query.q).slice(0, 100), req.query.type) }); };
exports.tmdbImport = async (req, res) => {
  const b = check({ type: { type: 'enum', values: ['movie', 'tv'] }, tmdbId: { type: 'int', min: 1 } }, req.body);
  const newId = b.type === 'movie' ? await tmdb.importMovie(b.tmdbId, {}) : await tmdb.importTv(b.tmdbId, {});
  res.json({ ok: true, id: newId });
};
