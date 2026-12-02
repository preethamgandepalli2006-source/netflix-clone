const { db } = require('../config/db');
const config = require('../config/env');

const { PLAYABLE_SQL } = require('../services/sources');
const TABLE = { movie: 'movies', tv: 'tv_shows' };
const GENRE_LINK = { movie: ['movie_genres', 'movie_id'], tv: ['tv_genres', 'show_id'] };
const SORTS = {
  popularity: 'popularity DESC, rating DESC', rating: 'rating DESC, popularity DESC', newest: 'release_date DESC', added: 'added_at DESC, id DESC',
  title: 'title COLLATE NOCASE ASC', year: 'release_year DESC', soonest: 'release_date ASC',
};
const like = (s) => '%' + String(s).replace(/[\\%_]/g, (c) => '\\' + c) + '%';

function genresFor(type, ids) {
  const map = new Map();
  if (!ids.length) return map;
  const [t, c] = GENRE_LINK[type];
  const rows = db.prepare(`SELECT x.${c} AS cid, g.name, g.slug FROM ${t} x JOIN genres g ON g.id=x.genre_id WHERE x.${c} IN (${ids.map(() => '?').join(',')}) ORDER BY g.name`).all(...ids);
  for (const r of rows) { if (!map.has(r.cid)) map.set(r.cid, []); map.get(r.cid).push({ name: r.name, slug: r.slug }); }
  return map;
}

function toItem(r, genres) {
  return {
    type: r.media_type, id: r.id, title: r.title, year: r.release_year, releaseDate: r.release_date, rating: r.rating || 0, certification: r.certification || null,
    language: r.language, category: r.category, access: r.access_level, overview: r.overview || '',
    poster: r.poster_url || null, backdrop: r.backdrop_url || null,
    runtime: r.runtime || null, seasons: r.seasons_count || null, genres: genres || [], inList: false,
  };
}

function hydrate(rows) {
  const g = { movie: genresFor('movie', rows.filter((r) => r.media_type === 'movie').map((r) => r.id)), tv: genresFor('tv', rows.filter((r) => r.media_type === 'tv').map((r) => r.id)) };
  return rows.map((r) => toItem(r, g[r.media_type].get(r.id)));
}

function markInList(items, profileId) {
  if (!profileId || !items.length) return items;
  const set = new Set(db.prepare("SELECT media_type||':'||media_id AS k FROM watchlists WHERE profile_id=?").all(profileId).map((r) => r.k));
  for (const i of items) i.inList = set.has(`${i.type}:${i.id}`);
  return items;
}

function list(o = {}) {
  const where = ['is_available=1']; const p = [];
  if (o.type) { where.push('media_type=?'); p.push(o.type); }
  if (o.categories?.length) { where.push(`category IN (${o.categories.map(() => '?').join(',')})`); p.push(...o.categories); }
  if (o.language) { where.push('language=?'); p.push(o.language); }
  if (o.year) { where.push('release_year=?'); p.push(o.year); }
  if (o.minRating) { where.push('rating>=?'); p.push(o.minRating); }
  if (o.maxAge !== undefined && o.maxAge !== null) { where.push('min_age<=?'); p.push(o.maxAge); }
  if (o.flag) { if (!/^is_[a-z_]+$/.test(o.flag)) throw new Error('bad flag'); where.push(`${o.flag}=1`); }
  if (o.provider) {
    // titles that a streaming service actually lists in the configured region (admin-hidden offers and disabled services excluded)
    where.push(`EXISTS (SELECT 1 FROM streaming_availability a JOIN streaming_providers p ON p.id=a.provider_id
      WHERE a.media_type=catalog_view.media_type AND a.media_id=catalog_view.id AND a.region=? AND a.hidden=0 AND p.enabled=1 AND p.key=?${o.monetization ? ' AND a.monetization=?' : ''}
      AND NOT EXISTS (SELECT 1 FROM streaming_availability h WHERE h.media_type=a.media_type AND h.media_id=a.media_id AND h.region=a.region AND h.provider_id=a.provider_id AND h.hidden=1 AND h.monetization IN ('*',a.monetization)))`);
    p.push(config.region, o.provider); if (o.monetization) p.push(o.monetization);
  }
  if (o.playable) {
    // titles that play inside the site: at least one verified, unexpired source valid in this region
    where.push(`EXISTS (SELECT 1 FROM licensed_sources s WHERE s.media_type=catalog_view.media_type AND s.media_id=catalog_view.id AND ${PLAYABLE_SQL.replace(/\b(verified|expires_at|territories)\b/g, 's.$1')})`);
    p.push(config.region);
  }
  if (o.released) where.push("(release_date IS NULL OR release_date<=date('now'))");
  if (o.upcoming) where.push("release_date>date('now')");
  if (o.q) { where.push("(title LIKE ? ESCAPE '\\' OR overview LIKE ? ESCAPE '\\')"); p.push(like(o.q), like(o.q)); }
  if (o.genre) {
    const g = db.prepare('SELECT id FROM genres WHERE slug=? OR name=?').get(o.genre, o.genre);
    if (!g) return { items: [], total: 0, page: 1, pages: 1 };
    where.push('((media_type=\'movie\' AND id IN (SELECT movie_id FROM movie_genres WHERE genre_id=?)) OR (media_type=\'tv\' AND id IN (SELECT show_id FROM tv_genres WHERE genre_id=?)))');
    p.push(g.id, g.id);
  }
  if (o.genreIds?.length) {
    const ph = o.genreIds.map(() => '?').join(',');
    where.push(`((media_type='movie' AND id IN (SELECT movie_id FROM movie_genres WHERE genre_id IN (${ph}))) OR (media_type='tv' AND id IN (SELECT show_id FROM tv_genres WHERE genre_id IN (${ph}))))`);
    p.push(...o.genreIds, ...o.genreIds);
  }
  if (o.excludeKeys?.length) { where.push(`(media_type||':'||id) NOT IN (${o.excludeKeys.map(() => '?').join(',')})`); p.push(...o.excludeKeys); }
  const limit = Math.min(Math.max(Number(o.limit) || 20, 1), 60);
  const page = Math.max(Number(o.page) || 1, 1);
  const order = SORTS[o.sort] || SORTS.popularity;
  const w = where.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) c FROM catalog_view WHERE ${w}`).get(...p).c;
  const rows = db.prepare(`SELECT * FROM catalog_view WHERE ${w} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...p, limit, (page - 1) * limit);
  return { items: hydrate(rows), total, page, pages: Math.max(Math.ceil(total / limit), 1) };
}

function getRaw(type, id) { return TABLE[type] ? db.prepare(`SELECT * FROM ${TABLE[type]} WHERE id=?`).get(id) : null; }
const parseJson = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

module.exports = { TABLE, SORTS, list, hydrate, toItem, markInList, genresFor, getRaw, parseJson, like };
