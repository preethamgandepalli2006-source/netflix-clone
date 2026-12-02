const { db } = require('../config/db');
const { AppError } = require('../middleware/errors');
const content = require('../models/content');

const maxAge = (req) => req.profile.max_age;
const typeOk = (t) => { if (!content.TABLE[t]) throw new AppError(400, 'Invalid title type'); return t; };
const exists = (type, id) => { const r = content.getRaw(type, id); if (!r || !r.is_available) throw new AppError(404, 'Title not found'); return r; };

function itemsFromKeys(rows, req) {
  const out = [];
  for (const k of rows) {
    const r = db.prepare('SELECT * FROM catalog_view WHERE media_type=? AND id=? AND is_available=1 AND min_age<=?').get(k.media_type, k.media_id, maxAge(req));
    if (!r) continue;
    const it = content.hydrate([r])[0];
    if (k.position_sec !== undefined) { it.progress = k.duration_sec ? Math.min(k.position_sec / k.duration_sec, 1) : 0; it.positionSec = k.position_sec; it.watchedAt = k.updated_at; it.completed = !!k.completed; it.episodeId = k.episode_id; }
    if (k.added_at) it.addedAt = k.added_at;
    out.push(it);
  }
  return out;
}

// ---- Watchlist ----
exports.watchlist = (req, res) => {
  const rows = db.prepare('SELECT * FROM watchlists WHERE profile_id=? ORDER BY added_at DESC, id DESC').all(req.profile.id);
  const items = itemsFromKeys(rows, req); items.forEach((i) => { i.inList = true; });
  res.json({ items });
};
exports.addWatchlist = (req, res) => {
  const type = typeOk(req.body.type); exists(type, req.body.id);
  db.prepare('INSERT OR IGNORE INTO watchlists (profile_id,media_type,media_id) VALUES (?,?,?)').run(req.profile.id, type, req.body.id);
  res.status(201).json({ ok: true, inList: true });
};
exports.removeWatchlist = (req, res) => {
  db.prepare('DELETE FROM watchlists WHERE profile_id=? AND media_type=? AND media_id=?').run(req.profile.id, typeOk(req.params.type), Number(req.params.id));
  res.json({ ok: true, inList: false });
};

// ---- Watch history / progress ----
exports.saveProgress = (req, res) => {
  const { type, id, episodeId, position, duration } = req.body;
  typeOk(type); exists(type, id);
  let ep = episodeId || null; let pos = Math.max(0, position); let completed = duration > 0 && pos / duration >= 0.95 ? 1 : 0;
  if (type === 'tv') {
    if (ep && !db.prepare('SELECT 1 FROM episodes WHERE id=? AND show_id=?').get(ep, id)) throw new AppError(400, 'Episode does not belong to this show');
    if (completed && ep) {
      const cur = db.prepare('SELECT season_no,episode_no FROM episodes WHERE id=?').get(ep);
      const next = db.prepare('SELECT id FROM episodes WHERE show_id=? AND (season_no>? OR (season_no=? AND episode_no>?)) ORDER BY season_no,episode_no LIMIT 1').get(id, cur.season_no, cur.season_no, cur.episode_no);
      if (next) { ep = next.id; pos = 0; completed = 0; } // continue watching points at the next episode
    }
  }
  db.prepare(`INSERT INTO watch_history (profile_id,media_type,media_id,episode_id,position_sec,duration_sec,completed,updated_at) VALUES (?,?,?,?,?,?,?,datetime('now'))
    ON CONFLICT(profile_id,media_type,media_id) DO UPDATE SET episode_id=excluded.episode_id,position_sec=excluded.position_sec,duration_sec=excluded.duration_sec,completed=excluded.completed,updated_at=datetime('now')`)
    .run(req.profile.id, type, id, ep, pos, type === 'tv' && ep !== episodeId ? 0 : duration, completed);
  res.json({ ok: true, completed: !!completed });
};
exports.continueWatching = (req, res) => {
  const rows = db.prepare('SELECT * FROM watch_history WHERE profile_id=? AND completed=0 AND position_sec>=5 ORDER BY updated_at DESC').all(req.profile.id);
  res.json({ items: content.markInList(itemsFromKeys(rows, req), req.profile.id) });
};
exports.history = (req, res) => {
  const rows = db.prepare('SELECT * FROM watch_history WHERE profile_id=? ORDER BY updated_at DESC LIMIT 100').all(req.profile.id);
  res.json({ items: content.markInList(itemsFromKeys(rows, req), req.profile.id) });
};
exports.removeHistory = (req, res) => { db.prepare('DELETE FROM watch_history WHERE profile_id=? AND media_type=? AND media_id=?').run(req.profile.id, typeOk(req.params.type), Number(req.params.id)); res.json({ ok: true }); };
exports.clearHistory = (req, res) => { db.prepare('DELETE FROM watch_history WHERE profile_id=?').run(req.profile.id); res.json({ ok: true }); };

// ---- Reviews ----
exports.reviews = (req, res) => {
  typeOk(req.params.type);
  const rows = db.prepare(`SELECT r.rating,r.comment,r.created_at createdAt,u.name FROM reviews r JOIN users u ON u.id=r.user_id WHERE r.media_type=? AND r.media_id=? ORDER BY r.created_at DESC LIMIT 30`).all(req.params.type, Number(req.params.id));
  res.json({ reviews: rows });
};
exports.saveReview = (req, res) => {
  const { type, id, rating, comment } = req.body; typeOk(type); exists(type, id);
  db.prepare(`INSERT INTO reviews (user_id,media_type,media_id,rating,comment) VALUES (?,?,?,?,?) ON CONFLICT(user_id,media_type,media_id) DO UPDATE SET rating=excluded.rating,comment=excluded.comment,created_at=datetime('now')`).run(req.user.id, type, id, rating, comment || null);
  res.json({ ok: true });
};
exports.deleteReview = (req, res) => { db.prepare('DELETE FROM reviews WHERE user_id=? AND media_type=? AND media_id=?').run(req.user.id, typeOk(req.params.type), Number(req.params.id)); res.json({ ok: true }); };

// ---- Notifications ----
exports.notifications = (req, res) => res.json({
  items: db.prepare('SELECT id,title,body,link,is_read isRead,created_at createdAt FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 30').all(req.user.id).map((n) => ({ ...n, isRead: !!n.isRead })),
  unread: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND is_read=0').get(req.user.id).c,
});
exports.readNotification = (req, res) => { db.prepare('UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?').run(Number(req.params.id), req.user.id); res.json({ ok: true }); };
exports.readAllNotifications = (req, res) => { db.prepare('UPDATE notifications SET is_read=1 WHERE user_id=?').run(req.user.id); res.json({ ok: true }); };

// ---- Support ----
exports.contact = (req, res) => {
  const { name, email, subject, message } = req.body;
  db.prepare('INSERT INTO feedback (user_id,name,email,subject,message) VALUES (?,?,?,?,?)').run(req.user?.id || null, name, email, subject, message);
  res.status(201).json({ ok: true, message: 'Thanks! Your message has been received.' });
};
