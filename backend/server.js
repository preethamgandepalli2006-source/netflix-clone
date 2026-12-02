const config = require('./config/env');
const { migrate } = require('./config/db');
const { createApp } = require('./app');
const seed = require('./services/seed');
const jobs = require('./services/jobs');
const tmdb = require('./services/tmdb');
const razorpay = require('./services/razorpay');
const { db } = require('./config/db');

const applied = migrate();
if (applied.length) console.log('[db] applied migrations:', applied.join(', '));
const s = seed.bootstrap();
if (s.adminCreated) console.log(`[seed] admin account created: ${config.admin.email} (change the password after first login)`);
jobs.start();

const app = createApp();
app.listen(config.port, () => {
  console.log(`\nStreamora running at ${config.appUrl}`);
  console.log(`  Admin panel : ${config.appUrl}/admin`);
  console.log(`  TMDB        : ${tmdb.enabled() ? 'configured (region ' + config.region + ')' : 'NOT configured - add TMDB_READ_TOKEN to .env to load the catalogue'}`);
  console.log(`  Watchmode   : ${require('./services/watchmode').enabled() ? 'configured' : 'not configured (optional - TMDB watch providers are used)'}`);
  console.log(`  Payments    : ${razorpay.mode()}${razorpay.mode() === 'simulator' ? ' (local simulator - add Razorpay TEST keys for real checkout)' : ''}\n`);
  const hasTmdb = db.prepare('SELECT COUNT(*) c FROM movies WHERE tmdb_id IS NOT NULL').get().c;
  if (tmdb.enabled() && !hasTmdb) { console.log('[tmdb] first run - importing catalogue in the background...'); tmdb.syncAll({ pages: 2, trigger: 'startup' }).catch((e) => console.error('[tmdb]', e.message)); }
});
