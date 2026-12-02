// Admin endpoints for streaming availability, providers, licensed sources and title refresh.
const { db } = require('../config/db');
const config = require('../config/env');
const { AppError } = require('../middleware/errors');
const { check } = require('../middleware/validate');
const content = require('../models/content');
const tmdb = require('../services/tmdb');
const availability = require('../services/availability');
const watchmode = require('../services/watchmode');
const sources = require('../services/sources');

const TYPE = { type: { type: 'enum', values: ['movie', 'tv'] } };
const page = (req) => ({ p: Math.max(Number(req.query.page) || 1, 1), l: Math.min(Math.max(Number(req.query.limit) || 25, 1), 100) });
const need = (req) => {
  const type = req.params.type; const id = Number(req.params.id);
  if (!['movie', 'tv'].includes(type) || !Number.isInteger(id)) throw new AppError(400, 'Invalid title');
  if (!content.getRaw(type, id)) throw new AppError(404, 'Title not found');
  return { type, id };
};

// ---------- availability ----------
exports.availabilityList = (req, res) => {
  const { p, l } = page(req); const w = ['1=1']; const a = [];
  if (['movie', 'tv'].includes(req.query.type)) { w.push('v.media_type=?'); a.push(req.query.type); }
  if (req.query.q) { w.push("v.title LIKE ? ESCAPE '\\'"); a.push(content.like(req.query.q)); }
  if (req.query.state === 'none') w.push('NOT EXISTS (SELECT 1 FROM streaming_availability x WHERE x.media_type=v.media_type AND x.media_id=v.id AND x.hidden=0)');
  if (req.query.state === 'some') w.push('EXISTS (SELECT 1 FROM streaming_availability x WHERE x.media_type=v.media_type AND x.media_id=v.id AND x.hidden=0)');
  const W = w.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) c FROM catalog_view v WHERE ${W}`).get(...a).c;
  const rows = db.prepare(`SELECT v.media_type type, v.id, v.title, v.release_year year, v.is_available,
      (SELECT COUNT(*) FROM streaming_availability x WHERE x.media_type=v.media_type AND x.media_id=v.id AND x.hidden=0) offers,
      (SELECT COUNT(*) FROM licensed_sources s WHERE s.media_type=v.media_type AND s.media_id=v.id AND s.verified=1) verified_sources,
      (SELECT MAX(checked_at) FROM availability_checks c WHERE c.media_type=v.media_type AND c.media_id=v.id AND c.region=?) checked
    FROM catalog_view v WHERE ${W} ORDER BY v.popularity DESC LIMIT ? OFFSET ?`).all(config.region, ...a, l, (p - 1) * l);
  res.json({ items: rows, total, page: p, pages: Math.max(Math.ceil(total / l), 1), region: config.region });
};
exports.availabilityGet = (req, res) => { const { type, id } = need(req); res.json({ title: content.getRaw(type, id).title, ...availability.adminDetail(type, id), watchmode: { configured: watchmode.enabled(), remaining: watchmode.remaining() }, tmdbConfigured: tmdb.enabled() }); };
exports.availabilityRefresh = async (req, res) => {
  const { type, id } = need(req);
  const b = check({ sources: { type: 'string', max: 40, optional: true } }, req.body);
  const list = b.sources ? b.sources.split(',').filter((s) => ['tmdb', 'watchmode'].includes(s)) : ['tmdb', 'watchmode'];
  const result = await availability.refresh(type, id, { force: true, sources: list });
  res.json({ ok: true, result, ...availability.adminDetail(type, id) });
};
exports.availabilityBulk = async (req, res) => {
  const b = check({ limit: { type: 'int', min: 1, max: 500, optional: true, default: 100 }, watchmode: { type: 'bool', optional: true } }, req.body);
  const srcs = b.watchmode && watchmode.enabled() ? ['tmdb', 'watchmode'] : ['tmdb'];
  const r = await availability.refreshStale({ limit: b.limit, sources: srcs });
  res.json({ ok: true, sources: srcs, ...r });
};
exports.addOffer = (req, res) => {
  const { type, id } = need(req);
  const b = check({ providerId: { type: 'int', min: 1 }, monetization: { type: 'enum', values: ['subscription', 'free', 'rent', 'buy'] }, url: { type: 'string', max: 500 }, price: { type: 'number', min: 0, max: 100000, optional: true }, note: { type: 'string', max: 200, optional: true } }, req.body);
  availability.addManualOffer(type, id, { providerId: b.providerId, monetization: b.monetization, url: b.url, price: b.price, currency: b.price ? 'INR' : null, note: b.note });
  res.status(201).json({ ok: true, ...availability.adminDetail(type, id) });
};
exports.suppressOffer = (req, res) => {
  const { type, id } = need(req);
  const b = check({ providerId: { type: 'int', min: 1 }, monetization: { type: 'enum', values: ['subscription', 'free', 'rent', 'buy', '*'], optional: true, default: '*' } }, req.body);
  availability.suppress(type, id, b.providerId, b.monetization);
  res.json({ ok: true, ...availability.adminDetail(type, id) });
};
// Removes a manual offer or a suppression rule. API-sourced rows are not deletable here (they are re-synced); hide them instead.
exports.deleteOfferRow = (req, res) => {
  const r = db.prepare("DELETE FROM streaming_availability WHERE id=? AND source='manual'").run(Number(req.params.rowId));
  if (!r.changes) throw new AppError(404, 'Only manual offers and hide-rules can be removed. Hide API offers instead.');
  res.json({ ok: true });
};

// ---------- providers ----------
exports.providers = (req, res) => res.json({
  providers: db.prepare(`SELECT p.*, (SELECT COUNT(DISTINCT a.media_type||':'||a.media_id) FROM streaming_availability a WHERE a.provider_id=p.id AND a.hidden=0) AS titles FROM streaming_providers p ORDER BY p.priority, p.name`).all(),
  region: config.region,
});
const providerRules = { name: { type: 'string', min: 2, max: 60 }, logo_url: { type: 'string', max: 500, pattern: /^https:\/\/[^\s<>"']+$/i, optional: true }, website_url: { type: 'string', max: 500, pattern: /^https:\/\/[^\s<>"']+$/i, optional: true }, priority: { type: 'int', min: 1, max: 999, optional: true, default: 100 }, enabled: { type: 'bool', optional: true, default: true } };
exports.saveProvider = (req, res) => {
  const b = check(providerRules, req.body);
  try {
    if (!req.params.id) {
      const r = db.prepare('INSERT INTO streaming_providers (key,name,logo_url,website_url,priority,enabled) VALUES (?,?,?,?,?,?)').run(availability.canonKey(b.name), b.name, b.logo_url ?? null, b.website_url ?? null, b.priority, +b.enabled);
      return res.status(201).json({ ok: true, id: Number(r.lastInsertRowid) });
    }
    const r = db.prepare('UPDATE streaming_providers SET name=?,logo_url=?,website_url=?,priority=?,enabled=? WHERE id=?').run(b.name, b.logo_url ?? null, b.website_url ?? null, b.priority, +b.enabled, Number(req.params.id));
    if (!r.changes) throw new AppError(404, 'Provider not found');
    res.json({ ok: true });
  } catch (e) { if (/UNIQUE/.test(e.message)) throw new AppError(409, 'A provider with that name already exists'); throw e; }
};
exports.deleteProvider = (req, res) => {
  const r = db.prepare('DELETE FROM streaming_providers WHERE id=?').run(Number(req.params.id));
  if (!r.changes) throw new AppError(404, 'Provider not found');
  res.json({ ok: true });
};

// ---------- title refresh ----------
exports.refreshTitle = async (req, res) => {
  const { type, id } = need(req);
  await tmdb.refreshTitle(type, id, { availability: true });
  if (watchmode.enabled()) await availability.refresh(type, id, { force: true, sources: ['watchmode'] });
  res.json({ ok: true });
};

// ---------- licensed sources ----------
exports.sourcesList = (req, res) => {
  const { p, l } = page(req);
  res.json(sources.list({ type: req.query.type, id: Number(req.query.id) || undefined, episodeId: Number(req.query.episodeId) || undefined, licenseType: req.query.license, verified: req.query.verified, q: req.query.q, page: p, limit: l }));
};
exports.sourcesCreate = (req, res) => {
  const b = req.body || {};
  const type = b.type; const mediaId = Number(b.mediaId); const episodeId = b.episodeId ? Number(b.episodeId) : null;
  if (!['movie', 'tv'].includes(type) || !Number.isInteger(mediaId)) throw new AppError(400, 'type and mediaId are required');
  const id = sources.create(type, mediaId, episodeId, b);
  res.status(201).json({ ok: true, id });
};
exports.sourcesUpdate = (req, res) => res.json({ ok: true, ...sources.update(Number(req.params.id), req.body || {}) });
exports.sourcesVerify = async (req, res) => { const probe = await sources.verify(Number(req.params.id), req.user.id, { force: req.body?.force === true }); res.json({ ok: true, probe }); };
exports.sourcesUnverify = (req, res) => { sources.unverify(Number(req.params.id)); res.json({ ok: true }); };
exports.sourcesDelete = (req, res) => { sources.remove(Number(req.params.id)); res.json({ ok: true }); };
exports.archiveLookup = async (req, res) => res.json(await sources.archiveLookup(String(req.query.identifier || '').trim()));
