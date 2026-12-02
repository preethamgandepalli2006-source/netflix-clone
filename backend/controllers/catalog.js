const { db } = require('../config/db');
const { AppError } = require('../middleware/errors');
const content = require('../models/content');
const config = require('../config/env');
const sources = require('../services/sources');
const availability = require('../services/availability');
const watch = require('../services/watch');
const { entitlements, TIERS, QUALITY_HEIGHT } = require('../models/subscription');

const maxAge = (req) => (req.profile ? req.profile.max_age : 18);
const decorate = (items, req) => content.markInList(items, req.profile?.id);
const withProfile = (req, o) => ({ maxAge: maxAge(req), ...o });

function continueItems(req, limit = 20) {
  if (!req.profile) return [];
  const rows = db.prepare('SELECT * FROM watch_history WHERE profile_id=? AND completed=0 AND position_sec>=5 ORDER BY updated_at DESC LIMIT ?').all(req.profile.id, limit * 2);
  const out = [];
  for (const h of rows) {
    const r = db.prepare(`SELECT * FROM catalog_view WHERE media_type=? AND id=? AND is_available=1 AND min_age<=?`).get(h.media_type, h.media_id, maxAge(req));
    if (!r) continue;
    const item = content.hydrate([r])[0];
    item.progress = h.duration_sec ? Math.min(h.position_sec / h.duration_sec, 1) : 0;
    item.positionSec = h.position_sec; item.episodeId = h.episode_id;
    out.push(item);
    if (out.length >= limit) break;
  }
  return decorate(out, req);
}

function recommended(req) {
  if (!req.profile) return [];
  const pid = req.profile.id;
  const seen = db.prepare(`SELECT media_type||':'||media_id AS k FROM watch_history WHERE profile_id=? UNION SELECT media_type||':'||media_id FROM watchlists WHERE profile_id=?`).all(pid, pid).map((r) => r.k);
  const liked = db.prepare(`SELECT g.id, COUNT(*) c FROM (
      SELECT media_type, media_id FROM watch_history WHERE profile_id=? UNION SELECT media_type, media_id FROM watchlists WHERE profile_id=?) s
      JOIN (SELECT 'movie' t, movie_id id, genre_id FROM movie_genres UNION ALL SELECT 'tv', show_id, genre_id FROM tv_genres) x ON x.t=s.media_type AND x.id=s.media_id
      JOIN genres g ON g.id=x.genre_id GROUP BY g.id ORDER BY c DESC LIMIT 3`).all(pid, pid).map((r) => r.id);
  const r = content.list(withProfile(req, { genreIds: liked.length ? liked : undefined, excludeKeys: seen.slice(0, 200), sort: 'rating', limit: 20 }));
  return { items: decorate(r.items, req), personalised: liked.length > 0 };
}

const PROVIDER_ROWS = [['netflix', 'Netflix'], ['prime-video', 'Amazon Prime Video'], ['jiohotstar', 'JioHotstar'], ['zee5', 'ZEE5'], ['sonyliv', 'Sony LIV']];
const LANG_ROWS = [['hindi', 'Hindi Movies', 'hi'], ['telugu', 'Telugu Movies', 'te'], ['tamil', 'Tamil Movies', 'ta'], ['malayalam', 'Malayalam Movies', 'ml'], ['kannada', 'Kannada Movies', 'kn'], ['english', 'English Movies', 'en']];

exports.home = (req, res) => {
  const L = (o) => decorate(content.list(withProfile(req, o)).items, req);
  const feat = db.prepare(`SELECT * FROM catalog_view WHERE is_available=1 AND min_age<=? AND backdrop_url IS NOT NULL AND overview<>'' AND (release_date IS NULL OR release_date<=date('now'))
    ORDER BY is_featured DESC, is_trending DESC, popularity DESC LIMIT 6`).all(maxAge(req));
  const featured = content.hydrate(feat);
  for (const f of featured) {
    f.trailerKey = content.getRaw(f.type, f.id)?.trailer_key || null;
    f.watch = watch.decide(f.type, f.id, content.getRaw(f.type, f.id));
    f.watch = { mode: f.watch.mode, providers: f.watch.providers.slice(0, 3) };
  }
  const rec = recommended(req);
  const rows = [
    { key: 'continue', title: 'Continue Watching', items: continueItems(req), href: '/continue-watching' },
    { key: 'trending', title: 'Trending Now', items: L({ flag: 'is_trending', limit: 20 }), href: '/trending' },
    { key: 'free', title: 'Play Free on Streamora', items: L({ playable: true, limit: 20 }), href: '/movies?playable=true', note: 'Licensed or openly licensed films that play right here' },
    { key: 'top10', title: 'Top 10 in India Today', items: L({ flag: 'is_popular', sort: 'popularity', limit: 10 }), ranked: true },
    { key: 'popular', title: 'Popular Movies', items: L({ type: 'movie', flag: 'is_popular', limit: 20 }), href: '/popular' },
    { key: 'latest', title: 'Latest Releases', items: L({ released: true, sort: 'newest', flag: 'is_popular', limit: 20 }), href: '/latest' },
    { key: 'upcoming', title: 'Coming Soon', items: L({ upcoming: true, sort: 'soonest', limit: 20 }), href: '/movies?upcoming=true' },
    { key: 'toprated', title: 'Top Rated', items: L({ flag: 'is_top_rated', sort: 'rating', limit: 20 }), href: '/movies?sort=rating' },
    { key: 'recommended', title: 'Recommended For You', items: rec.items || [] },
    ...PROVIDER_ROWS.map(([key, name]) => ({ key: 'on-' + key, title: `Streaming on ${name}`, provider: key, items: L({ provider: key, monetization: 'subscription', sort: 'popularity', limit: 20 }), href: `/movies?provider=${key}` })),
    { key: 'tv', title: 'Popular TV Shows', items: L({ type: 'tv', flag: 'is_popular', limit: 20 }), href: '/tv-shows' },
    { key: 'trending-tv', title: 'Trending TV Shows', items: L({ type: 'tv', flag: 'is_trending', limit: 20 }), href: '/tv-shows?sort=popularity' },
    ...LANG_ROWS.map(([key, title, language]) => ({ key, title, items: L({ type: 'movie', language, limit: 20 }), href: `/movies?language=${language}` })),
    { key: 'action', title: 'Action Movies', items: L({ type: 'movie', genre: 'action', limit: 20 }), href: '/movies?genre=action' },
    { key: 'comedy', title: 'Comedy Movies', items: L({ type: 'movie', genre: 'comedy', limit: 20 }), href: '/movies?genre=comedy' },
    { key: 'horror', title: 'Horror Movies', items: L({ type: 'movie', genre: 'horror', limit: 20 }), href: '/movies?genre=horror' },
    { key: 'romance', title: 'Romance Movies', items: L({ type: 'movie', genre: 'romance', limit: 20 }), href: '/movies?genre=romance' },
    { key: 'kdrama', title: 'Korean Dramas', items: L({ type: 'tv', categories: ['kdrama'], limit: 20 }), href: '/tv-shows?category=kdrama' },
    { key: 'webseries', title: 'Indian Web Series', items: L({ type: 'tv', categories: ['web_series'], limit: 20 }), href: '/web-series' },
    { key: 'anime', title: 'Anime', items: L({ categories: ['anime'], limit: 20 }), href: '/anime' },
  ].filter((r) => r.items.length);
  res.json({ featured, rows, region: config.region, personalised: !!rec.personalised });
};

exports.browse = (req, res) => {
  const q = req.q;
  const categories = q.category ? q.category.split(',').filter((c) => /^[a-z_]+$/.test(c)) : undefined;
  const r = content.list(withProfile(req, {
    type: q.type, categories, genre: q.genre, language: q.language, year: q.year, minRating: q.rating, sort: q.sort, page: q.page, limit: q.limit,
    flag: q.flag, released: q.released === 'true' || undefined, upcoming: q.upcoming === 'true' || undefined, q: q.q,
    provider: q.provider, monetization: q.monetization, playable: q.playable === true || q.playable === 'true' || undefined,
  }));
  decorate(r.items, req);
  res.json(r);
};

exports.search = (req, res) => {
  const q = (req.q.q || '').trim();
  if (q.length < 1) return res.json({ items: [], total: 0, page: 1, pages: 1 });
  const r = content.list(withProfile(req, { q, type: req.q.type, genre: req.q.genre, language: req.q.language, year: req.q.year, minRating: req.q.rating, sort: req.q.sort || 'popularity', page: req.q.page, limit: req.q.limit || 24 }));
  decorate(r.items, req);
  if (req.profile && req.q.save === 'true' && q.length >= 2) {
    db.prepare("INSERT INTO search_history (profile_id,query) VALUES (?,?) ON CONFLICT(profile_id,query) DO UPDATE SET created_at=datetime('now')").run(req.profile.id, q.slice(0, 80));
    db.prepare('DELETE FROM search_history WHERE profile_id=? AND id NOT IN (SELECT id FROM search_history WHERE profile_id=? ORDER BY created_at DESC, id DESC LIMIT 15)').run(req.profile.id, req.profile.id);
  }
  res.json(r);
};

exports.suggest = (req, res) => {
  const q = (req.q.q || '').trim();
  if (q.length < 2) return res.json({ items: [] });
  const r = content.list(withProfile(req, { q, sort: 'popularity', limit: 8 }));
  res.json({ items: r.items.map((i) => ({ type: i.type, id: i.id, title: i.title, year: i.year, poster: i.poster })) });
};
exports.searchHistory = (req, res) => res.json({ items: req.profile ? db.prepare('SELECT query FROM search_history WHERE profile_id=? ORDER BY created_at DESC, id DESC LIMIT 10').all(req.profile.id).map((r) => r.query) : [] });
exports.clearSearchHistory = (req, res) => { if (req.profile) db.prepare('DELETE FROM search_history WHERE profile_id=?').run(req.profile.id); res.json({ ok: true }); };

exports.meta = (req, res) => {
  const genres = db.prepare(`SELECT g.name,g.slug,(SELECT COUNT(*) FROM movie_genres WHERE genre_id=g.id)+(SELECT COUNT(*) FROM tv_genres WHERE genre_id=g.id) AS n FROM genres g ORDER BY g.name`).all().filter((g) => g.n > 0);
  const languages = db.prepare(`SELECT language code, COUNT(*) n FROM catalog_view WHERE is_available=1 AND language IS NOT NULL GROUP BY language ORDER BY n DESC`).all();
  const years = db.prepare('SELECT DISTINCT release_year y FROM catalog_view WHERE release_year IS NOT NULL ORDER BY y DESC LIMIT 40').all().map((r) => r.y);
  const categories = db.prepare('SELECT slug,name FROM categories WHERE active=1 ORDER BY sort_order').all();
  const s = Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map((r) => [r.key, r.value]));
  res.json({ genres, languages, years, categories, announcement: s.announcement || '', siteName: s.site_name || 'Streamora', supportEmail: s.support_email || '', allowRegistration: s.allow_registration !== '0' });
};

function loadTitle(req) {
  const type = req.params.type; const id = Number(req.params.id);
  const raw = content.getRaw(type, id);
  if (!raw || (!raw.is_available && req.user?.role !== 'admin')) throw new AppError(404, 'Title not found');
  if (raw.min_age > maxAge(req)) throw new AppError(403, 'This title is restricted for the current profile.');
  return { type, id, raw };
}

// TMDB's own recommendations first (resolved against titles we actually have), then same-genre titles to fill the row.
function similarTo(req, type, id, genreSlugs) {
  const recIds = db.prepare('SELECT rec_tmdb_id FROM title_recommendations WHERE media_type=? AND media_id=? ORDER BY position').all(type, id).map((r) => r.rec_tmdb_id);
  const out = []; const seen = new Set([`${type}:${id}`]);
  if (recIds.length) {
    const rows = db.prepare(`SELECT * FROM catalog_view WHERE media_type=? AND is_available=1 AND min_age<=? AND id IN (SELECT id FROM ${content.TABLE[type]} WHERE tmdb_id IN (${recIds.map(() => '?').join(',')}))`).all(type, maxAge(req), ...recIds);
    const order = new Map(db.prepare(`SELECT id, tmdb_id FROM ${content.TABLE[type]} WHERE tmdb_id IN (${recIds.map(() => '?').join(',')})`).all(...recIds).map((r) => [r.id, recIds.indexOf(r.tmdb_id)]));
    rows.sort((a, b) => order.get(a.id) - order.get(b.id));
    for (const it of content.hydrate(rows)) { out.push(it); seen.add(`${it.type}:${it.id}`); }
  }
  if (out.length < 12 && genreSlugs.length) {
    for (const it of content.list(withProfile(req, { genre: genreSlugs[0], excludeKeys: [...seen], limit: 12 - out.length, sort: 'rating' })).items) out.push(it);
  }
  return decorate(out.slice(0, 12), req);
}

exports.details = async (req, res) => {
  const { type, id, raw } = loadTitle(req);
  await availability.ensureFresh(type, id); // refreshes stale provider data (background) so "Where to watch" stays current
  const row = db.prepare('SELECT * FROM catalog_view WHERE media_type=? AND id=?').get(type, id);
  const item = content.hydrate([row])[0];
  item.cast = content.parseJson(raw.cast_json, []);
  item.trailerKey = raw.trailer_key;
  item.status = raw.status || null;
  item.voteCount = raw.vote_count || 0;
  item.tmdbId = raw.tmdb_id || null;
  const sum = sources.summary(type, id);
  item.hasStream = !!(sum.licensed || sum.open);
  const ent = entitlements(req.user);
  item.requiredTier = TIERS[raw.access_level]; item.userTier = ent.tier; item.locked = item.hasStream && ent.tier < TIERS[raw.access_level];
  item.availability = availability.get(type, id);
  item.watch = watch.decide(type, id, raw);
  decorate([item], req);
  if (type === 'tv') {
    const playableEps = new Set(db.prepare(`SELECT DISTINCT episode_id FROM licensed_sources s WHERE media_type='tv' AND media_id=? AND episode_id IS NOT NULL AND ${sources.PLAYABLE_SQL}`).all(id, config.region).map((r) => r.episode_id));
    item.episodes = db.prepare('SELECT id,season_no season,episode_no number,title,overview,runtime,still_url still,air_date airDate FROM episodes WHERE show_id=? ORDER BY season_no,episode_no').all(id)
      .map((e) => ({ ...e, playable: playableEps.has(e.id), still: e.still || null }));
  }
  const prog = req.profile && db.prepare('SELECT * FROM watch_history WHERE profile_id=? AND media_type=? AND media_id=?').get(req.profile.id, type, id);
  item.progress = prog ? { positionSec: prog.position_sec, durationSec: prog.duration_sec, episodeId: prog.episode_id, completed: !!prog.completed } : null;
  const agg = db.prepare('SELECT COUNT(*) n, AVG(rating) avg FROM reviews WHERE media_type=? AND media_id=?').get(type, id);
  item.reviewSummary = { count: agg.n, average: agg.avg ? Math.round(agg.avg * 10) / 10 : null };
  item.myReview = (req.user && db.prepare('SELECT rating,comment FROM reviews WHERE user_id=? AND media_type=? AND media_id=?').get(req.user.id, type, id)) || null;
  item.similar = similarTo(req, type, id, (item.genres || []).map((g) => g.slug));
  res.json({ title: item });
};

const licenseOf = (r) => r && ({ type: r.license_type, name: r.license_name, url: r.license_url, holder: r.rights_holder, attribution: r.attribution });

// Plays only verified, unexpired, region-valid sources that carry licence details. Otherwise the response says where to watch
// officially (providers) or that the title is unavailable - a trailer is never returned as if it were the film.
exports.playback = (req, res) => {
  const { type, id, raw } = loadTitle(req);
  let episode = null; let episodes = [];
  if (type === 'tv') {
    episodes = db.prepare('SELECT * FROM episodes WHERE show_id=? ORDER BY season_no,episode_no').all(id);
    const last = req.profile && db.prepare('SELECT episode_id FROM watch_history WHERE profile_id=? AND media_type=? AND media_id=?').get(req.profile.id, 'tv', id)?.episode_id;
    const wanted = Number(req.q.episode) || last;
    const hasSrc = (e) => sources.playable('tv', id, e.id).length > 0;
    episode = episodes.find((e) => e.id === wanted) || episodes.find(hasSrc) || episodes[0] || null;
  }
  const list = type === 'tv' ? (episode ? sources.playable('tv', id, episode.id) : []) : sources.playable('movie', id);
  const ent = entitlements(req.user);
  const need = TIERS[raw.access_level];
  const decision = watch.decide(type, id, raw);
  const base = { type, id, title: raw.title, poster: raw.poster_url || null, backdrop: raw.backdrop_url || null, trailerKey: raw.trailer_key || null, watch: decision };
  const idx = episode ? episodes.findIndex((e) => e.id === episode.id) : -1;
  const nav = (e) => (e ? { id: e.id, season: e.season_no, number: e.episode_no, title: e.title, playable: sources.playable('tv', id, e.id).length > 0 } : null);
  const ep = episode && { ...nav(episode), overview: episode.overview, still: episode.still_url, count: episodes.length, prev: nav(episodes[idx - 1]), next: nav(episodes[idx + 1]) };
  if (!list.length) {
    const message = decision.mode === 'providers' ? 'This title is not streamed on this site. Choose an official service to watch it.' : 'Currently unavailable for streaming';
    return res.json({ ...base, episode: ep, streamAvailable: false, locked: false, message });
  }
  if (ent.tier < need) return res.status(402).json({ error: `This title requires the ${raw.access_level[0].toUpperCase() + raw.access_level.slice(1)} plan or higher.`, requiredPlan: raw.access_level, ...base, episode: ep, locked: true });
  const cap = QUALITY_HEIGHT[ent.maxQuality] || 480;
  const mapped = list.map((s) => ({ id: s.id, url: s.url, type: s.format, quality: s.quality }));
  const allowed = mapped.filter((s) => !s.quality || (QUALITY_HEIGHT[s.quality] || 0) <= cap);
  const subs = type === 'tv' ? content.parseJson(episode?.subtitles_json, []) : content.parseJson(raw.subtitles_json, []);
  const prog = req.profile && db.prepare('SELECT position_sec,completed,episode_id FROM watch_history WHERE profile_id=? AND media_type=? AND media_id=?').get(req.profile.id, type, id);
  const resume = prog && !prog.completed && (type === 'movie' || (episode && prog.episode_id === episode.id)) ? prog.position_sec : 0;
  res.json({ ...base, episode: ep, streamAvailable: true, locked: false, sources: allowed.length ? allowed : mapped.slice(0, 1), subtitles: subs, license: licenseOf(list[0]), maxHeight: cap, maxQuality: ent.maxQuality, resumeAt: resume });
};
