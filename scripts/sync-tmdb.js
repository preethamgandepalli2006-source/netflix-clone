const { migrate } = require('../backend/config/db');
const seed = require('../backend/services/seed');
const tmdb = require('../backend/services/tmdb');
(async () => {
  migrate(); seed.seedCore();
  const pages = Number(process.argv[2]) || 1;
  await tmdb.syncAll({ pages });
  const t = setInterval(() => process.stdout.write(`\r${tmdb.status.message} (${tmdb.status.done}/${tmdb.status.total})   `), 1000);
  while (tmdb.status.running) await new Promise((r) => setTimeout(r, 500));
  clearInterval(t);
  console.log('\n' + tmdb.status.message);
  if (tmdb.status.errors.length) console.log('Warnings:', tmdb.status.errors.slice(0, 10));
})().catch((e) => { console.error(e.message); process.exit(1); });
