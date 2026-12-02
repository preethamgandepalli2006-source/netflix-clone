// Licensed / public-domain playback sources. The site only plays a video itself when the source row is
//   verified = 1, not expired, valid for the configured region, and carries licence details.
// Everything else is either sent to an official provider or shown as unavailable. Trailers are never treated as films.
const fs = require('fs');
const path = require('path');
const config = require('../config/env');
const { db } = require('../config/db');
const { AppError } = require('../middleware/errors');
const http = require('./http');

const LICENSE_TYPES = ['licensed', 'public_domain', 'open_license'];
const OPEN_TYPES = ['public_domain', 'open_license'];
const QUALITIES = ['480p', '720p', '1080p', '4K'];

const PLAYABLE_SQL = `verified=1 AND (expires_at IS NULL OR expires_at > datetime('now')) AND (territories='WW' OR (',' || territories || ',') LIKE '%,' || ? || ',%')`;

const mapRow = (r) => r && ({
  id: r.id, type: r.media_type, mediaId: r.media_id, episodeId: r.episode_id, url: r.url, format: r.format, quality: r.quality,
  licenseType: r.license_type, licenseName: r.license_name, licenseUrl: r.license_url, rightsHolder: r.rights_holder, attribution: r.attribution,
  territories: r.territories, expiresAt: r.expires_at, verified: !!r.verified, verifiedAt: r.verified_at,
  probeStatus: r.probe_status, probeDetail: r.probe_detail, probeCheckedAt: r.probe_checked_at, notes: r.notes, createdAt: r.created_at,
});

// Playable sources for a movie, or for one episode of a show.
function playable(type, id, episodeId = null) {
  const rows = episodeId
    ? db.prepare(`SELECT * FROM licensed_sources WHERE media_type=? AND media_id=? AND episode_id=? AND ${PLAYABLE_SQL} ORDER BY license_type='licensed' DESC, id`).all(type, id, episodeId, config.region)
    : db.prepare(`SELECT * FROM licensed_sources WHERE media_type=? AND media_id=? AND episode_id IS NULL AND ${PLAYABLE_SQL} ORDER BY license_type='licensed' DESC, id`).all(type, id, config.region);
  // One source per format+quality: licensed copies are listed first, so an open-licence copy of the same quality is only a redundant duplicate.
  const seen = new Set();
  return rows.filter((r) => { const k = r.format + '|' + (r.quality || ''); if (seen.has(k)) return false; seen.add(k); return true; });
}

// What kinds of verified playback exist for a whole title (any episode counts for a show).
function summary(type, id) {
  const rows = db.prepare(`SELECT license_type, COUNT(*) n FROM licensed_sources WHERE media_type=? AND media_id=? AND ${PLAYABLE_SQL} GROUP BY license_type`).all(type, id, config.region);
  const n = (t) => rows.filter((r) => r.license_type === t).reduce((a, r) => a + r.n, 0);
  const licensed = n('licensed'); const open = n('public_domain') + n('open_license');
  const first = (cond) => db.prepare(`SELECT * FROM licensed_sources WHERE media_type=? AND media_id=? AND ${PLAYABLE_SQL} AND ${cond} ORDER BY id LIMIT 1`).get(type, id, config.region);
  const licenseInfo = (r) => r && ({ type: r.license_type, name: r.license_name, url: r.license_url, holder: r.rights_holder, attribution: r.attribution });
  return {
    licensed, open,
    licensedInfo: licensed ? licenseInfo(first("license_type='licensed'")) : null,
    openInfo: open ? licenseInfo(first("license_type IN ('public_domain','open_license')")) : null,
  };
}

// ---------- validation ----------
const isHttps = (u) => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };
const isLocalUpload = (u) => /^\/uploads\/[\w.\-/]+$/.test(u) && !u.includes('..');

function normalise(b) {
  const url = String(b.url || '').trim();
  if (!(isHttps(url) || isLocalUpload(url))) throw new AppError(400, 'The video URL must be https:// (or a file under /uploads/ on this site)');
  const license_type = b.license_type || b.licenseType;
  if (!LICENSE_TYPES.includes(license_type)) throw new AppError(400, `license_type must be one of: ${LICENSE_TYPES.join(', ')}`);
  const format = b.format === 'hls' || /\.m3u8(\?|$)/i.test(url) ? 'hls' : 'mp4';
  const territories = String(b.territories || 'WW').toUpperCase().replace(/\s+/g, '');
  if (!/^(WW|[A-Z]{2}(,[A-Z]{2})*)$/.test(territories)) throw new AppError(400, "territories must be 'WW' or a comma-separated list of country codes such as IN,US");
  const exp = b.expires_at || b.expiresAt;
  if (exp && !/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(exp)) throw new AppError(400, 'expires_at must look like 2027-12-31');
  const licenseUrl = (b.license_url || b.licenseUrl || '').trim() || null;
  if (licenseUrl && !isHttps(licenseUrl)) throw new AppError(400, 'license_url must be an https link');
  const clip = (v, n) => (v ? String(v).trim().slice(0, n) || null : null);
  return {
    url, format, quality: QUALITIES.includes(b.quality) ? b.quality : null, license_type,
    license_name: clip(b.license_name ?? b.licenseName, 150), license_url: licenseUrl, rights_holder: clip(b.rights_holder ?? b.rightsHolder, 150),
    attribution: clip(b.attribution, 300), territories, expires_at: exp || null, notes: clip(b.notes, 500),
  };
}

// What an admin must have recorded before a source can be verified (i.e. before it can play).
function verificationProblems(r) {
  const p = [];
  if (!r.rights_holder) p.push('rights holder / licensor');
  if (!r.license_name) p.push(r.license_type === 'licensed' ? 'licence or contract reference' : 'licence name');
  if (OPEN_TYPES.includes(r.license_type) && !r.license_url) p.push('link to the licence or public-domain declaration');
  return p;
}

// Checks the URL really serves video (never marks a page or trailer as a film).
async function probe(url) {
  if (isLocalUpload(url)) {
    const f = path.join(config.uploadDir, url.replace(/^\/uploads\//, ''));
    return fs.existsSync(f) ? { ok: true, detail: 'File exists on this server' } : { ok: false, detail: 'File not found in /uploads' };
  }
  try {
    const head = await http.hooks.fetch(url, { method: 'GET', headers: { range: 'bytes=0-1023' }, redirect: 'follow', signal: AbortSignal.timeout(12000) });
    const ct = (head.headers.get('content-type') || '').toLowerCase();
    if (![200, 206].includes(head.status)) return { ok: false, detail: `Server answered ${head.status}` };
    if (/mpegurl/.test(ct) || /\.m3u8(\?|$)/i.test(url)) {
      const text = await head.text();
      return /^#EXTM3U/.test(text.trim()) ? { ok: true, detail: 'HLS playlist reachable' } : { ok: false, detail: 'URL does not return an HLS playlist' };
    }
    if (/^video\//.test(ct) || /(octet-stream|mp4)/.test(ct)) { try { await head.body?.cancel(); } catch { /* ignore */ } return { ok: true, detail: `Serves ${ct}` }; }
    return { ok: false, detail: `URL returns ${ct || 'unknown content'}, not video` };
  } catch (e) { return { ok: false, detail: `Could not reach the URL (${e.cause?.code || e.name})` }; }
}

// ---------- CRUD ----------
function list({ type, id, episodeId, licenseType, verified, q, page = 1, limit = 30 } = {}) {
  const w = []; const a = [];
  if (type) { w.push('s.media_type=?'); a.push(type); if (id) { w.push('s.media_id=?'); a.push(id); } }
  if (episodeId) { w.push('s.episode_id=?'); a.push(episodeId); }
  if (licenseType === 'open') w.push("s.license_type IN ('public_domain','open_license')"); else if (LICENSE_TYPES.includes(licenseType)) { w.push('s.license_type=?'); a.push(licenseType); }
  if (verified === '1' || verified === '0') { w.push('s.verified=?'); a.push(Number(verified)); }
  if (q) { w.push("(COALESCE(m.title,t.title) LIKE ? ESCAPE '\\')"); a.push('%' + String(q).replace(/[\\%_]/g, (c) => '\\' + c) + '%'); }
  const W = w.length ? 'WHERE ' + w.join(' AND ') : '';
  const from = `FROM licensed_sources s LEFT JOIN movies m ON s.media_type='movie' AND m.id=s.media_id LEFT JOIN tv_shows t ON s.media_type='tv' AND t.id=s.media_id LEFT JOIN episodes e ON e.id=s.episode_id`;
  const total = db.prepare(`SELECT COUNT(*) c ${from} ${W}`).get(...a).c;
  const rows = db.prepare(`SELECT s.*, COALESCE(m.title,t.title) AS title, e.season_no, e.episode_no ${from} ${W} ORDER BY s.id DESC LIMIT ? OFFSET ?`).all(...a, limit, (page - 1) * limit);
  return { items: rows.map((r) => ({ ...mapRow(r), title: r.title, season: r.season_no, episode: r.episode_no })), total, page, pages: Math.max(Math.ceil(total / limit), 1) };
}

function create(type, mediaId, episodeId, body) {
  const table = type === 'tv' ? 'tv_shows' : 'movies';
  if (!db.prepare(`SELECT 1 FROM ${table} WHERE id=?`).get(mediaId)) throw new AppError(404, 'Title not found');
  if (episodeId) { if (type !== 'tv' || !db.prepare('SELECT 1 FROM episodes WHERE id=? AND show_id=?').get(episodeId, mediaId)) throw new AppError(404, 'Episode not found'); }
  else if (type === 'tv') throw new AppError(400, 'Attach TV sources to an episode');
  const n = normalise(body);
  try {
    const r = db.prepare(`INSERT INTO licensed_sources (media_type,media_id,episode_id,url,format,quality,license_type,license_name,license_url,rights_holder,attribution,territories,expires_at,notes)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(type, mediaId, episodeId || null, n.url, n.format, n.quality, n.license_type, n.license_name, n.license_url, n.rights_holder, n.attribution, n.territories, n.expires_at, n.notes);
    return Number(r.lastInsertRowid);
  } catch (e) { if (/UNIQUE/.test(e.message)) throw new AppError(409, 'That video URL is already attached to this title'); throw e; }
}

function update(id, body) {
  const cur = db.prepare('SELECT * FROM licensed_sources WHERE id=?').get(id);
  if (!cur) throw new AppError(404, 'Source not found');
  const n = normalise({ ...cur, ...body, license_type: body.license_type ?? cur.license_type });
  // Any edit to what is being played or its licence terms needs re-verification.
  const material = ['url', 'license_type', 'license_name', 'license_url', 'rights_holder', 'territories', 'format'].some((k) => n[k] !== cur[k]);
  db.prepare(`UPDATE licensed_sources SET url=?,format=?,quality=?,license_type=?,license_name=?,license_url=?,rights_holder=?,attribution=?,territories=?,expires_at=?,notes=?,
    verified=CASE WHEN ? THEN 0 ELSE verified END, verified_at=CASE WHEN ? THEN NULL ELSE verified_at END, probe_status=CASE WHEN ? THEN NULL ELSE probe_status END WHERE id=?`)
    .run(n.url, n.format, n.quality, n.license_type, n.license_name, n.license_url, n.rights_holder, n.attribution, n.territories, n.expires_at, n.notes, +material, +material, +material, id);
  return { reverify: material && !!cur.verified };
}

async function verify(id, adminId, { force = false } = {}) {
  const r = db.prepare('SELECT * FROM licensed_sources WHERE id=?').get(id);
  if (!r) throw new AppError(404, 'Source not found');
  const missing = verificationProblems(r);
  if (missing.length) throw new AppError(422, `Before verifying, record the ${missing.join(', ')}.`);
  const pr = await probe(r.url);
  db.prepare("UPDATE licensed_sources SET probe_status=?, probe_detail=?, probe_checked_at=datetime('now') WHERE id=?").run(pr.ok ? 'ok' : 'failed', pr.detail, id);
  if (!pr.ok && !force) throw new AppError(422, `The video could not be confirmed: ${pr.detail}. Fix the URL, or confirm manually to override.`, { probe: pr });
  db.prepare("UPDATE licensed_sources SET verified=1, verified_by=?, verified_at=datetime('now') WHERE id=?").run(adminId || null, id);
  return pr;
}
const unverify = (id) => { const r = db.prepare('UPDATE licensed_sources SET verified=0 WHERE id=?').run(id); if (!r.changes) throw new AppError(404, 'Source not found'); };
const remove = (id) => { const r = db.prepare('DELETE FROM licensed_sources WHERE id=?').run(id); if (!r.changes) throw new AppError(404, 'Source not found'); };

// ---------- Internet Archive lookup (helps admins find genuinely public-domain / open-licence films) ----------
// The licence on archive.org is uploader-supplied metadata: it is shown to the admin as a lead to verify, never auto-trusted.
async function archiveLookup(identifier) {
  if (!/^[A-Za-z0-9._-]{3,120}$/.test(identifier || '')) throw new AppError(400, 'Enter a valid Internet Archive identifier (the last part of the item URL)');
  const { data } = await http.requestJson({ provider: 'archive', url: `https://archive.org/metadata/${identifier}`, ttlMs: 3600e3, minGapMs: 300 });
  const m = data.metadata;
  if (!m) throw new AppError(404, 'Item not found on the Internet Archive');
  const lic = String(m.licenseurl || '');
  let suggested = null;
  if (/creativecommons\.org\/(publicdomain\/(mark|zero)|licenses\/publicdomain)/i.test(lic)) suggested = 'public_domain';
  else if (/creativecommons\.org\/licenses\//i.test(lic)) suggested = 'open_license';
  const files = (data.files || []).filter((f) => /\.(mp4|m4v)$/i.test(f.name) && !/_thumb|_sample/i.test(f.name))
    .map((f) => ({ name: f.name, size: Number(f.size) || null, url: `https://archive.org/download/${identifier}/${encodeURIComponent(f.name)}` }));
  return {
    identifier, title: m.title, year: m.year || m.date?.slice(0, 4) || null, description: String(m.description || '').replace(/<[^>]+>/g, '').slice(0, 400), mediatype: m.mediatype,
    licenseUrl: lic || null, rights: m.rights || null, suggestedLicenseType: suggested, files,
    note: suggested ? 'Licence read from Internet Archive metadata. This is supplied by the uploader - confirm it before verifying.' : 'No clear public-domain / open licence is declared on this item. Do not publish it unless you can establish the rights yourself.',
  };
}

module.exports = { LICENSE_TYPES, OPEN_TYPES, playable, summary, list, create, update, verify, unverify, remove, probe, archiveLookup, verificationProblems, normalise, mapRow, PLAYABLE_SQL };
