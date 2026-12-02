// TMDB integration + automatic catalogue synchronisation.
//  - every request goes through services/http.js: persistent SQLite cache, rate-limit/Retry-After handling, retries, stale-if-error
//  - syncAll() pulls trending / popular / top-rated / upcoming / now-playing movies, popular / trending / top-rated TV, anime,
//    regional-language lists (India first), stores real metadata (posters, backdrops, cast, trailers, runtime...) and never
//    duplicates rows (upsert by tmdb_id). Nothing is invented: when TMDB cannot be reached nothing is written.
const config = require('../config/env');
const { db } = require('../config/db');
const { AppError } = require('../middleware/errors');
const http = require('./http');

const enabled = () => !!(config.tmdb.token || config.tmdb.apiKey);
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const LIST_TTL = 30 * 60e3;          // lists change often
const DETAIL_TTL = 24 * 3600e3;      // titles change slowly
const PROVIDER_TTL = 6 * 3600e3;

async function get(path, params = {}, o = {}) {
  if (!enabled()) throw new AppError(503, 'TMDB is not configured. Set TMDB_READ_TOKEN or TMDB_API_KEY in .env');
  const url = new URL(config.tmdb.baseUrl + path);
  const p = { language: config.tmdb.language, ...params };
  if (!config.tmdb.token) p.api_key = config.tmdb.apiKey;
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null) url.searchParams.set(k, v);
  const headers = config.tmdb.token ? { Authorization: `Bearer ${config.tmdb.token}` } : {};
  const { data } = await http.requestJson({ provider: 'tmdb', url: url.toString(), headers, ttlMs: o.ttlMs ?? DETAIL_TTL, force: o.force, minGapMs: 30 });
  return data;
}

const imgUrl = (p, size) => (p ? `${config.tmdb.imageBase}/${size}${p}` : null);
const LABEL = { 0: 'U', 7: '7+', 13: '13+', 16: '16+', 18: 'A' };
const ageLabel = (a) => LABEL[a] || '13+';

function movieAge(releaseDates) {
  const results = releaseDates?.results || [];
  const pick = (cc) => results.find((r) => r.iso_3166_1 === cc)?.release_dates?.map((d) => d.certification).find(Boolean);
  const m = { U: 0, UA: 13, A: 18, S: 18, G: 0, PG: 7, 'PG-13': 13, R: 18, 'NC-17': 18 };
  for (const cc of [config.region, 'IN', 'US']) { const c = pick(cc); if (c && m[c] !== undefined) return m[c]; }
  return 13;
}
function tvAge(ratings) {
  const results = ratings?.results || [];
  const m = { 'TV-Y': 0, 'TV-G': 0, 'TV-Y7': 7, 'TV-PG': 7, 'TV-14': 16, 'TV-MA': 18, U: 0, UA: 13, A: 18 };
  for (const cc of [config.region, 'IN', 'US']) { const c = results.find((r) => r.iso_3166_1 === cc)?.rating; if (c && m[c] !== undefined) return m[c]; }
  return 13;
}
const trailer = (videos) => {
  const v = (videos?.results || []).filter((x) => x.site === 'YouTube' && /^[\w-]{6,20}$/.test(x.key));
  return (v.find((x) => x.type === 'Trailer' && x.official) || v.find((x) => x.type === 'Trailer') || v[0])?.key || null;
};
const cast = (credits) => (credits?.cast || []).slice(0, 12).map((c) => ({ name: c.name, character: c.character, photo: imgUrl(c.profile_path, 'w185') }));
const VIDEO_LANGS = 'en,hi,te,ta,ml,kn,null';

function linkGenres(table, col, id, genres) {
  db.prepare(`DELETE FROM ${table} WHERE ${col}=?`).run(id);
  for (const g of genres || []) {
    db.prepare('INSERT INTO genres (tmdb_id,name,slug) VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET tmdb_id=COALESCE(genres.tmdb_id,excluded.tmdb_id)').run(g.id, g.name, slug(g.name));
    const gid = db.prepare('SELECT id FROM genres WHERE name=?').get(g.name).id;
    db.prepare(`INSERT OR IGNORE INTO ${table} (${col},genre_id) VALUES (?,?)`).run(id, gid);
  }
}

function storeRecommendations(type, id, recs) {
  db.prepare('DELETE FROM title_recommendations WHERE media_type=? AND media_id=?').run(type, id);
  const ins = db.prepare('INSERT OR IGNORE INTO title_recommendations (media_type,media_id,rec_tmdb_id,position) VALUES (?,?,?,?)');
  (recs?.results || []).slice(0, 20).forEach((r, i) => { if (r?.id) ins.run(type, id, r.id, i); });
}

const flag = (v) => (v ? 1 : 0);

// o.linkTo: id of an existing hand-added row that this TMDB record belongs to (keeps its title, plan and licensed sources).
async function importMovie(tmdbId, o = {}) {
  const d = await get(`/movie/${tmdbId}`, { append_to_response: 'videos,release_dates,credits,recommendations', include_video_language: VIDEO_LANGS }, { force: o.force });
  const age = movieAge(d.release_dates);
  const row = {
    tmdb_id: d.id, title: d.title || d.original_title, overview: d.overview || '', release_date: d.release_date || null,
    release_year: d.release_date ? Number(d.release_date.slice(0, 4)) : null, runtime: d.runtime || null, rating: Math.round((d.vote_average || 0) * 10) / 10,
    vote_count: d.vote_count || 0, certification: ageLabel(age), min_age: age, language: d.original_language || 'en',
    poster_url: imgUrl(d.poster_path, 'w500'), backdrop_url: imgUrl(d.backdrop_path, 'w1280'), trailer_key: trailer(d.videos), cast_json: JSON.stringify(cast(d.credits)),
    category: o.category || 'movie', popularity: d.popularity || 0, is_trending: flag(o.trending), is_popular: flag(o.popular), is_top_rated: flag(o.topRated),
  };
  let id;
  if (o.linkTo) {
    // keep the admin's own title/overview/plan; take real artwork and facts from TMDB
    db.prepare(`UPDATE movies SET tmdb_id=@tmdb_id, overview=COALESCE(NULLIF(overview,''),@overview), release_date=COALESCE(release_date,@release_date), runtime=COALESCE(runtime,@runtime),
      rating=@rating, vote_count=@vote_count, poster_url=@poster_url, backdrop_url=@backdrop_url, trailer_key=COALESCE(trailer_key,@trailer_key), cast_json=@cast_json, popularity=@popularity WHERE id=@id`)
      .run({ id: o.linkTo, tmdb_id: row.tmdb_id, overview: row.overview, release_date: row.release_date, runtime: row.runtime, rating: row.rating, vote_count: row.vote_count,
        poster_url: row.poster_url, backdrop_url: row.backdrop_url, trailer_key: row.trailer_key, cast_json: row.cast_json, popularity: row.popularity });
    id = o.linkTo;
  } else {
    db.prepare(`INSERT INTO movies (tmdb_id,title,overview,release_date,release_year,runtime,rating,vote_count,certification,min_age,language,poster_url,backdrop_url,trailer_key,cast_json,category,popularity,is_trending,is_popular,is_top_rated)
      VALUES (@tmdb_id,@title,@overview,@release_date,@release_year,@runtime,@rating,@vote_count,@certification,@min_age,@language,@poster_url,@backdrop_url,@trailer_key,@cast_json,@category,@popularity,@is_trending,@is_popular,@is_top_rated)
      ON CONFLICT(tmdb_id) DO UPDATE SET title=excluded.title,overview=excluded.overview,release_date=excluded.release_date,release_year=excluded.release_year,runtime=excluded.runtime,rating=excluded.rating,
        vote_count=excluded.vote_count,certification=excluded.certification,min_age=excluded.min_age,language=excluded.language,poster_url=excluded.poster_url,backdrop_url=excluded.backdrop_url,
        trailer_key=excluded.trailer_key,cast_json=excluded.cast_json,popularity=excluded.popularity,
        category=CASE WHEN excluded.category<>'movie' THEN excluded.category ELSE movies.category END,
        is_trending=MAX(movies.is_trending,excluded.is_trending),is_popular=MAX(movies.is_popular,excluded.is_popular),is_top_rated=MAX(movies.is_top_rated,excluded.is_top_rated)`).run(row);
    id = db.prepare('SELECT id FROM movies WHERE tmdb_id=?').get(d.id).id;
  }
  linkGenres('movie_genres', 'movie_id', id, d.genres);
  storeRecommendations('movie', id, d.recommendations);
  return id;
}

async function importTv(tmdbId, o = {}) {
  const d = await get(`/tv/${tmdbId}`, { append_to_response: 'videos,content_ratings,credits,recommendations', include_video_language: VIDEO_LANGS }, { force: o.force });
  const age = tvAge(d.content_ratings);
  const row = {
    tmdb_id: d.id, title: d.name || d.original_name, overview: d.overview || '', release_date: d.first_air_date || null,
    release_year: d.first_air_date ? Number(d.first_air_date.slice(0, 4)) : null, seasons_count: d.number_of_seasons || 1, status: d.status || null,
    rating: Math.round((d.vote_average || 0) * 10) / 10, vote_count: d.vote_count || 0, certification: ageLabel(age), min_age: age, language: d.original_language || 'en',
    poster_url: imgUrl(d.poster_path, 'w500'), backdrop_url: imgUrl(d.backdrop_path, 'w1280'), trailer_key: trailer(d.videos), cast_json: JSON.stringify(cast(d.credits)),
    category: o.category || 'tv', popularity: d.popularity || 0, is_trending: flag(o.trending), is_popular: flag(o.popular), is_top_rated: flag(o.topRated),
  };
  let id;
  if (o.linkTo) {
    db.prepare(`UPDATE tv_shows SET tmdb_id=@tmdb_id, overview=COALESCE(NULLIF(overview,''),@overview), release_date=COALESCE(release_date,@release_date), seasons_count=@seasons_count, status=@status,
      rating=@rating, vote_count=@vote_count, poster_url=@poster_url, backdrop_url=@backdrop_url, trailer_key=COALESCE(trailer_key,@trailer_key), cast_json=@cast_json, popularity=@popularity WHERE id=@id`)
      .run({ id: o.linkTo, tmdb_id: row.tmdb_id, overview: row.overview, release_date: row.release_date, seasons_count: row.seasons_count, status: row.status, rating: row.rating, vote_count: row.vote_count,
        poster_url: row.poster_url, backdrop_url: row.backdrop_url, trailer_key: row.trailer_key, cast_json: row.cast_json, popularity: row.popularity });
    id = o.linkTo;
  } else {
    db.prepare(`INSERT INTO tv_shows (tmdb_id,title,overview,release_date,release_year,seasons_count,status,rating,vote_count,certification,min_age,language,poster_url,backdrop_url,trailer_key,cast_json,category,popularity,is_trending,is_popular,is_top_rated)
      VALUES (@tmdb_id,@title,@overview,@release_date,@release_year,@seasons_count,@status,@rating,@vote_count,@certification,@min_age,@language,@poster_url,@backdrop_url,@trailer_key,@cast_json,@category,@popularity,@is_trending,@is_popular,@is_top_rated)
      ON CONFLICT(tmdb_id) DO UPDATE SET title=excluded.title,overview=excluded.overview,release_date=excluded.release_date,release_year=excluded.release_year,seasons_count=excluded.seasons_count,status=excluded.status,
        rating=excluded.rating,vote_count=excluded.vote_count,certification=excluded.certification,min_age=excluded.min_age,language=excluded.language,poster_url=excluded.poster_url,backdrop_url=excluded.backdrop_url,
        trailer_key=excluded.trailer_key,cast_json=excluded.cast_json,popularity=excluded.popularity,
        category=CASE WHEN excluded.category<>'tv' THEN excluded.category ELSE tv_shows.category END,
        is_trending=MAX(tv_shows.is_trending,excluded.is_trending),is_popular=MAX(tv_shows.is_popular,excluded.is_popular),is_top_rated=MAX(tv_shows.is_top_rated,excluded.is_top_rated)`).run(row);
    id = db.prepare('SELECT id FROM tv_shows WHERE tmdb_id=?').get(d.id).id;
  }
  linkGenres('tv_genres', 'show_id', id, d.genres);
  storeRecommendations('tv', id, d.recommendations);
  const seasons = (d.seasons || []).filter((s) => s.season_number > 0).slice(0, o.seasons ?? 2);
  for (const s of seasons) {
    try {
      const sd = await get(`/tv/${d.id}/season/${s.season_number}`, {}, { force: o.force });
      for (const e of sd.episodes || []) {
        db.prepare(`INSERT INTO episodes (show_id,season_no,episode_no,title,overview,runtime,still_url,air_date) VALUES (?,?,?,?,?,?,?,?)
          ON CONFLICT(show_id,season_no,episode_no) DO UPDATE SET title=excluded.title,overview=excluded.overview,runtime=excluded.runtime,still_url=excluded.still_url,air_date=excluded.air_date`)
          .run(id, s.season_number, e.episode_number, e.name || `Episode ${e.episode_number}`, e.overview || '', e.runtime || null, imgUrl(e.still_path, 'w300'), e.air_date || null);
      }
    } catch (e) { console.warn('[tmdb] season fetch failed', d.id, s.season_number, e.message); }
  }
  return id;
}

async function syncGenreLists() {
  for (const t of ['movie', 'tv']) {
    const r = await get(`/genre/${t}/list`, {}, { ttlMs: 7 * 86400e3 });
    for (const g of r.genres || []) db.prepare('INSERT INTO genres (tmdb_id,name,slug) VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET tmdb_id=COALESCE(genres.tmdb_id,excluded.tmdb_id)').run(g.id, g.name, slug(g.name));
  }
}

// ---------- availability data from TMDB (JustWatch) ----------
// Returns TMDB's provider block for the configured region (flatrate / free / ads / rent / buy / link) or null when none is listed.
async function watchProviders(type, tmdbId, o = {}) {
  const d = await get(`/${type}/${tmdbId}/watch/providers`, {}, { ttlMs: PROVIDER_TTL, force: o.force });
  return d?.results?.[config.region] || null;
}

// ---------- sync ----------
const status = { running: false, trigger: null, startedAt: null, finishedAt: null, total: 0, done: 0, movies: 0, shows: 0, offers: 0, errors: [], message: 'Idle' };

// Every list that feeds the catalogue. `flag` marks what the list means on the site; `region` makes TMDB rank for India.
function plan() {
  const R = config.region;
  const s = [];
  const add = (type, path, params, o) => s.push({ type, path, params, ...o });
  add('movie', '/movie/popular', { region: R }, { popular: true });
  add('movie', '/trending/movie/week', {}, { trending: true });
  add('movie', '/movie/top_rated', { region: R }, { topRated: true });
  add('movie', '/movie/upcoming', { region: R }, {});
  add('movie', '/movie/now_playing', { region: R }, {});
  for (const l of ['hi', 'te', 'ta', 'ml', 'kn', 'en']) add('movie', '/discover/movie', { with_original_language: l, sort_by: 'popularity.desc', include_adult: false, 'vote_count.gte': 20 }, { popular: l === 'en' });
  add('movie', '/discover/movie', { with_genres: 16, with_original_language: 'ja', sort_by: 'popularity.desc' }, { category: 'anime' });
  add('tv', '/tv/popular', {}, { popular: true });
  add('tv', '/trending/tv/week', {}, { trending: true });
  add('tv', '/tv/top_rated', {}, { topRated: true });
  add('tv', '/tv/on_the_air', {}, {});
  add('tv', '/discover/tv', { with_original_language: 'ko', with_genres: 18, sort_by: 'popularity.desc' }, { category: 'kdrama' });
  add('tv', '/discover/tv', { with_genres: 16, with_original_language: 'ja', sort_by: 'popularity.desc' }, { category: 'anime' });
  for (const l of ['hi', 'te', 'ta', 'ml']) add('tv', '/discover/tv', { with_original_language: l, sort_by: 'popularity.desc' }, { category: 'web_series' });
  return s;
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); } }));
}

const sqlNow = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

async function run(runId, { pages, availability, force }) {
  const errors = status.errors;
  let ok = false;
  try {
    try { await syncGenreLists(); } catch (e) { errors.push(`genres: ${e.message}`); }
    const want = new Map(); const listOk = { trending: false, popular: false, topRated: false };
    for (const s of plan()) {
      for (let page = 1; page <= pages; page++) {
        try {
          const r = await get(s.path, { ...s.params, page }, { ttlMs: LIST_TTL, force });
          for (const k of ['trending', 'popular', 'topRated']) if (s[k]) listOk[k] = true;
          for (const it of r.results || []) {
            const key = `${s.type}:${it.id}`;
            const cur = want.get(key) || { type: s.type, id: it.id, trending: false, popular: false, topRated: false, category: s.type === 'movie' ? 'movie' : 'tv' };
            cur.trending ||= !!s.trending; cur.popular ||= !!s.popular; cur.topRated ||= !!s.topRated;
            if (s.category) cur.category = s.category;
            want.set(key, cur);
          }
          if (r.total_pages && page >= r.total_pages) break;
        } catch (e) { errors.push(`${s.path}: ${e.message}`); break; }
      }
    }
    status.total = want.size; status.message = `Importing ${want.size} titles...`;
    // Only reset a flag when TMDB actually returned that list, so an outage never empties the "Trending" row.
    if (listOk.trending) db.exec('UPDATE movies SET is_trending=0 WHERE tmdb_id IS NOT NULL; UPDATE tv_shows SET is_trending=0 WHERE tmdb_id IS NOT NULL');
    if (listOk.popular) db.exec('UPDATE movies SET is_popular=0 WHERE tmdb_id IS NOT NULL; UPDATE tv_shows SET is_popular=0 WHERE tmdb_id IS NOT NULL');
    if (listOk.topRated) db.exec('UPDATE movies SET is_top_rated=0 WHERE tmdb_id IS NOT NULL; UPDATE tv_shows SET is_top_rated=0 WHERE tmdb_id IS NOT NULL');
    const imported = [];
    await pool([...want.values()], 5, async (w) => {
      try {
        const id = w.type === 'movie' ? await importMovie(w.id, { ...w, force }) : await importTv(w.id, { ...w, force });
        if (w.type === 'movie') status.movies++; else status.shows++;
        imported.push({ type: w.type, id });
      } catch (e) { errors.push(`${w.type} ${w.id}: ${e.message}`); }
      status.done++;
    });
    if (status.movies + status.shows > 0) {
      try { const n = await matchManualTitles(); if (n) status.message = `Linked ${n} hand-added title(s) to TMDB`; } catch (e) { errors.push(`match: ${e.message}`); }
      if (availability) {
        status.message = 'Checking where titles stream in ' + config.region + '...';
        const av = require('./availability'); // lazy: availability requires this module
        const r = await av.refreshMany(imported, { sources: ['tmdb'], concurrency: 4, force: false });
        status.offers = r.checked; if (r.errors) errors.push(`availability: ${r.errors} title(s) could not be checked`);
      }
    }
    ok = status.movies + status.shows > 0;
    status.message = ok ? `Done: ${status.movies} movies, ${status.shows} TV shows synchronised` : `Sync failed: TMDB returned no titles${errors[0] ? ' (' + errors[0] + ')' : ''}`;
  } catch (e) {
    errors.push(e.message); status.message = 'Sync failed: ' + e.message;
  } finally {
    status.running = false; status.finishedAt = new Date().toISOString();
    const st = ok ? (errors.length ? 'partial' : 'ok') : 'failed';
    db.prepare('UPDATE sync_runs SET finished_at=?, status=?, movies=?, shows=?, offers_checked=?, message=?, errors_json=? WHERE id=?')
      .run(sqlNow(), st, status.movies, status.shows, status.offers, status.message, JSON.stringify(errors.slice(0, 50)), runId);
  }
}

// Starts a catalogue sync in the background (one at a time). pages = pages of 20 titles fetched per list.
async function syncAll({ pages = 1, trigger = 'admin', availability = true, force = trigger !== 'schedule' } = {}) {
  if (status.running) throw new AppError(409, 'A TMDB sync is already running');
  if (!enabled()) throw new AppError(503, 'TMDB is not configured. Set TMDB_READ_TOKEN or TMDB_API_KEY in .env');
  const runId = Number(db.prepare("INSERT INTO sync_runs (kind,trigger) VALUES ('catalogue',?)").run(trigger).lastInsertRowid);
  Object.assign(status, { running: true, trigger, startedAt: new Date().toISOString(), finishedAt: null, total: 0, done: 0, movies: 0, shows: 0, offers: 0, errors: [], message: 'Collecting lists...' });
  run(runId, { pages: Math.min(Math.max(Number(pages) || 1, 1), 5), availability, force }).catch((e) => console.error('[tmdb] sync crashed', e));
  return status;
}

// Hand-added titles (e.g. the bundled open films) get real TMDB artwork and facts instead of staying bare.
async function matchManualTitles() {
  if (!enabled()) return 0;
  let n = 0;
  const rows = db.prepare('SELECT id,title,release_year FROM movies WHERE tmdb_id IS NULL AND is_demo=0').all();
  for (const r of rows) {
    try {
      const sr = await get('/search/movie', { query: r.title, include_adult: false, ...(r.release_year ? { year: r.release_year } : {}) }, { ttlMs: 30 * 86400e3 });
      const hit = (sr.results || []).find((x) => String(x.title || '').toLowerCase() === r.title.toLowerCase()
        && (!r.release_year || !x.release_date || Math.abs(Number(x.release_date.slice(0, 4)) - r.release_year) <= 1));
      if (!hit || db.prepare('SELECT 1 FROM movies WHERE tmdb_id=?').get(hit.id)) continue;
      await importMovie(hit.id, { linkTo: r.id }); n++;
    } catch (e) { console.warn('[tmdb] could not match', r.title, e.message); }
  }
  return n;
}

// Re-reads one title from TMDB (metadata) and, optionally, its India availability.
async function refreshTitle(type, id, { availability = true } = {}) {
  if (!enabled()) throw new AppError(503, 'TMDB is not configured');
  const table = type === 'tv' ? 'tv_shows' : 'movies';
  const raw = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
  if (!raw) throw new AppError(404, 'Title not found');
  if (!raw.tmdb_id) throw new AppError(422, 'This title has no TMDB id, so there is nothing to refresh. Hand-added titles are linked automatically when TMDB has a matching film.');
  if (type === 'tv') await importTv(raw.tmdb_id, { linkTo: id, force: true, category: raw.category }); else await importMovie(raw.tmdb_id, { linkTo: id, force: true, category: raw.category });
  if (availability) await require('./availability').refresh(type, id, { force: true, sources: ['tmdb'] });
}

async function search(q, type = 'movie') {
  const t = type === 'tv' ? 'tv' : 'movie';
  const r = await get(`/search/${t}`, { query: q, include_adult: false }, { ttlMs: 3600e3 });
  return (r.results || []).slice(0, 20).map((x) => ({
    tmdb_id: x.id, type: t, title: x.title || x.name, year: (x.release_date || x.first_air_date || '').slice(0, 4),
    poster: imgUrl(x.poster_path, 'w185'), rating: Math.round((x.vote_average || 0) * 10) / 10, overview: (x.overview || '').slice(0, 200),
    imported: !!db.prepare(`SELECT 1 FROM ${t === 'tv' ? 'tv_shows' : 'movies'} WHERE tmdb_id=?`).get(x.id),
  }));
}

function history(limit = 10) {
  return db.prepare('SELECT id,kind,trigger,started_at startedAt,finished_at finishedAt,status,movies,shows,offers_checked offers,message FROM sync_runs ORDER BY id DESC LIMIT ?').all(limit);
}

module.exports = { enabled, get, imgUrl, watchProviders, importMovie, importTv, syncAll, matchManualTitles, refreshTitle, search, history, status, ageLabel };
