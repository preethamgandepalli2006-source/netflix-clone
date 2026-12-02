// Background jobs: subscription expiry/reminders (hourly), automatic catalogue sync, stale availability refresh and cache pruning.
const config = require('../config/env');
const { db } = require('../config/db');
const { expireSubscriptions, sendRenewalReminders } = require('../models/subscription');
const timers = [];
const every = (ms, fn) => { const t = setInterval(fn, ms); t.unref(); timers.push(t); };

function tick() { try { expireSubscriptions(); sendRenewalReminders(); } catch (e) { console.error('[jobs]', e); } }

async function catalogueSync() {
  const tmdb = require('./tmdb');
  if (!tmdb.enabled() || tmdb.status.running) return;
  try { await tmdb.syncAll({ pages: 2, trigger: 'schedule' }); } catch (e) { console.error('[jobs] catalogue sync', e.message); }
}
async function availabilityRefresh() {
  const tmdb = require('./tmdb'); const availability = require('./availability'); const watchmode = require('./watchmode');
  if (!tmdb.enabled() || tmdb.status.running) return;
  try {
    const sources = ['tmdb', ...(watchmode.enabled() && watchmode.remaining() > 50 ? ['watchmode'] : [])]; // keep a reserve of Watchmode quota for details pages
    await availability.refreshStale({ limit: 60, sources });
    require('./http').pruneCache();
  } catch (e) { console.error('[jobs] availability refresh', e.message); }
}

function start() {
  tick(); every(60 * 60 * 1000, tick);
  const tmdb = require('./tmdb');
  if (config.catalogueSyncHours > 0) {
    // run shortly after start when the last successful sync is older than the interval (e.g. after the server was off), then on a timer
    const last = db.prepare("SELECT finished_at FROM sync_runs WHERE kind='catalogue' AND status IN ('ok','partial') ORDER BY id DESC LIMIT 1").get();
    const age = last?.finished_at ? Date.now() - new Date(last.finished_at.replace(' ', 'T') + 'Z').getTime() : Infinity;
    if (tmdb.enabled() && age > config.catalogueSyncHours * 3600e3) { const t = setTimeout(catalogueSync, 20000); t.unref(); timers.push(t); }
    every(config.catalogueSyncHours * 3600e3, catalogueSync);
  }
  every(3 * 3600e3, availabilityRefresh);
}
function stop() { timers.forEach((t) => { clearInterval(t); clearTimeout(t); }); timers.length = 0; }
module.exports = { start, stop, tick, catalogueSync, availabilityRefresh };
