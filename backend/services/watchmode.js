// Watchmode client (https://api.watchmode.com/docs). Optional: used as a second availability source that
// provides direct provider links. Subject to your Watchmode plan and terms - calls are capped locally by
// WATCHMODE_MONTHLY_LIMIT so a free plan cannot be exhausted by a bulk refresh.
const config = require('../config/env');
const { AppError } = require('../middleware/errors');
const http = require('./http');

const enabled = () => !!config.watchmode.apiKey;
const used = () => http.usage('watchmode');
const remaining = () => Math.max(0, config.watchmode.monthlyLimit - used());

async function get(path, params = {}, o = {}) {
  if (!enabled()) throw new AppError(503, 'Watchmode is not configured (WATCHMODE_API_KEY)');
  if (remaining() <= 0) throw new AppError(429, 'Watchmode monthly request limit reached (WATCHMODE_MONTHLY_LIMIT)');
  const url = new URL(config.watchmode.baseUrl + path);
  url.searchParams.set('apiKey', config.watchmode.apiKey);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, v);
  const { data } = await http.requestJson({ provider: 'watchmode', url: url.toString(), ttlMs: o.ttlMs ?? 6 * 3600e3, force: o.force, minGapMs: 120 });
  return data;
}

// Watchmode title id for a TMDB movie/show (null when Watchmode does not know it).
async function findTitleId(type, tmdbId, o = {}) {
  const d = await get('/search/', { search_field: type === 'tv' ? 'tmdb_tv_id' : 'tmdb_movie_id', search_value: tmdbId }, { ...o, ttlMs: 30 * 86400e3 });
  const hit = (d.title_results || [])[0];
  return hit ? hit.id : null;
}

// Offers for one title in the configured region. type: sub | rent | buy | free
async function titleSources(watchmodeId, region, o = {}) {
  const d = await get(`/title/${watchmodeId}/sources/`, { regions: region }, o);
  return (Array.isArray(d) ? d : []).filter((s) => !s.region || s.region === region);
}

// Provider catalogue (names + logos), cached for a month.
async function listSources(region) {
  const d = await get('/sources/', { regions: region }, { ttlMs: 30 * 86400e3 });
  return Array.isArray(d) ? d : [];
}

module.exports = { enabled, get, findTitleId, titleSources, listSources, used, remaining };
