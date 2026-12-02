const bcrypt = require('bcryptjs');
const { db } = require('../config/db');
const config = require('../config/env');

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const GENRES = ['Action', 'Adventure', 'Animation', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy', 'Horror', 'Mystery', 'Romance', 'Science Fiction', 'Thriller', 'War'];
const CATEGORIES = [['movie', 'Movies'], ['tv', 'TV Shows'], ['web_series', 'Web Series'], ['anime', 'Anime'], ['kdrama', 'Korean Dramas']];
const PLANS = [
  ['free', 'Free', 0, 0, 0, '480p', 1, ['Free titles only', '480p video quality', '1 screen at a time', 'Trailers and previews']],
  ['basic', 'Basic', 1, 149, 1490, '720p', 1, ['Basic + free titles', '720p HD video', '1 screen at a time', 'Watchlist and history']],
  ['standard', 'Standard', 2, 299, 2990, '1080p', 2, ['Standard + basic + free titles', '1080p Full HD', '2 screens at a time', 'Up to 5 profiles']],
  ['premium', 'Premium', 3, 499, 4990, '4K', 4, ['Everything on the platform', '4K Ultra HD where available', '4 screens at a time', 'Early access to new releases']],
];

// Streaming services shown on "Where to watch" (India first). IDs/logos are filled in automatically from TMDB and Watchmode the first time
// each service appears in their data; website_url is only the fallback destination when an API gives no deep link.
const PROVIDERS = [
  ['netflix', 'Netflix', 'https://www.netflix.com/in/', 10], ['prime-video', 'Amazon Prime Video', 'https://www.primevideo.com/', 20],
  ['jiohotstar', 'JioHotstar', 'https://www.hotstar.com/in', 30], ['zee5', 'ZEE5', 'https://www.zee5.com/', 40], ['sonyliv', 'Sony LIV', 'https://www.sonyliv.com/', 50],
  ['apple-tv', 'Apple TV', 'https://tv.apple.com/in', 60], ['youtube', 'YouTube', 'https://www.youtube.com/movies', 70], ['google-play', 'Google Play Movies', 'https://play.google.com/store/movies', 80],
  ['mx-player', 'MX Player', 'https://www.mxplayer.in/', 90],
];
function seedProviders() {
  for (const [key, name, url, priority] of PROVIDERS) db.prepare('INSERT OR IGNORE INTO streaming_providers (key,name,website_url,priority) VALUES (?,?,?,?)').run(key, name, url, priority);
}

function seedCore() {
  const tx = db.transaction(() => {
    for (const g of GENRES) db.prepare('INSERT OR IGNORE INTO genres (name,slug) VALUES (?,?)').run(g, slug(g));
    CATEGORIES.forEach(([s, n], i) => db.prepare('INSERT OR IGNORE INTO categories (slug,name,sort_order) VALUES (?,?,?)').run(s, n, i));
    PLANS.forEach(([code, name, tier, pm, py, q, scr, feats], i) => db.prepare('INSERT OR IGNORE INTO plans (code,name,tier,price_monthly,price_yearly,max_quality,screens,features_json,sort_order) VALUES (?,?,?,?,?,?,?,?,?)').run(code, name, tier, pm, py, q, scr, JSON.stringify(feats), i));
    for (const [k, v] of [['site_name', 'Streamora'], ['allow_registration', '1'], ['announcement', ''], ['support_email', 'support@streamora.local'], ['region', 'IN']]) db.prepare('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)').run(k, v);
  });
  tx();
  seedProviders();
  if (!db.prepare('SELECT 1 FROM users WHERE email=?').get(config.admin.email)) {
    const r = db.prepare('INSERT INTO users (email,password_hash,name,role) VALUES (?,?,?,?)').run(config.admin.email, bcrypt.hashSync(config.admin.password, 11), 'Administrator', 'admin');
    db.prepare('INSERT INTO profiles (user_id,name,avatar) VALUES (?,?,?)').run(r.lastInsertRowid, 'Admin', 'preset:0');
    db.prepare('INSERT INTO admin_accounts (user_id,display_name) VALUES (?,?)').run(r.lastInsertRowid, 'Administrator');
    return { adminCreated: true };
  }
  return { adminCreated: false };
}

const gid = (name) => db.prepare('SELECT id FROM genres WHERE name=?').get(name)?.id;
function link(table, col, id, names) { for (const n of names) { const g = gid(n); if (g) db.prepare(`INSERT OR IGNORE INTO ${table} (${col},genre_id) VALUES (?,?)`).run(id, g); } }

// Openly licensed (Creative Commons) films by the Blender Foundation: the only content that ships with the project and plays inside the
// site. Each carries its licence + attribution; replace/extend with content you have rights to (Admin -> Licensed sources).
const GS = 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/';
const HLS = 'https://test-streams.mux.dev/x36xhztz/x36xhztz.m3u8'; // adaptive-bitrate version of Big Buck Bunny (Mux test stream)
const CC3 = { name: 'Creative Commons Attribution 3.0 (CC BY 3.0)', url: 'https://creativecommons.org/licenses/by/3.0/' };
const CC25 = { name: 'Creative Commons Attribution 2.5 (CC BY 2.5)', url: 'https://creativecommons.org/licenses/by/2.5/' };
const FILMS = [
  { title: 'Big Buck Bunny', year: 2008, date: '2008-04-10', runtime: 10, cert: '7+', age: 7, genres: ['Animation', 'Comedy', 'Family'], access: 'free', file: 'BigBuckBunny.mp4', lic: CC3, hls: HLS,
    ov: 'A giant rabbit with a heart bigger than himself takes revenge on three bullying rodents. A Blender Foundation open movie.' },
  { title: 'Elephants Dream', year: 2006, date: '2006-03-24', runtime: 11, cert: '13+', age: 13, genres: ['Animation', 'Science Fiction', 'Fantasy'], access: 'basic', file: 'ElephantsDream.mp4', lic: CC25,
    ov: 'Two strange characters explore a capricious and seemingly infinite machine. The first Blender Foundation open movie.' },
  { title: 'Sintel', year: 2010, date: '2010-09-30', runtime: 15, cert: '13+', age: 13, genres: ['Animation', 'Fantasy', 'Adventure'], access: 'standard', file: 'Sintel.mp4', lic: CC3,
    ov: 'A lonely young woman searches for the baby dragon she befriended, in a world of warriors and wonders. A Blender Foundation open movie.' },
  { title: 'Tears of Steel', year: 2012, date: '2012-09-26', runtime: 12, cert: '13+', age: 13, genres: ['Science Fiction', 'Action'], access: 'premium', file: 'TearsOfSteel.mp4', lic: CC3,
    ov: 'In a dystopian future a group of warriors and scientists tries to save the world from destructive robots. A Blender Foundation open movie.' },
];

function seedOpenContent() {
  let n = 0;
  const srcIns = db.prepare(`INSERT OR IGNORE INTO licensed_sources (media_type,media_id,episode_id,url,format,quality,license_type,license_name,license_url,rights_holder,attribution,territories,verified,verified_at,notes)
    VALUES ('movie',?,NULL,?,?,?,'open_license',?,?,'Blender Foundation',?, 'WW',1,datetime('now'),'Open movie shipped with the project.')`);
  db.transaction(() => {
    for (const f of FILMS) {
      let row = db.prepare('SELECT id FROM movies WHERE title=? AND release_year=?').get(f.title, f.year);
      if (!row) {
        const id = db.prepare(`INSERT INTO movies (title,overview,release_date,release_year,runtime,rating,certification,min_age,language,category,access_level,sources_json,subtitles_json,popularity)
          VALUES (?,?,?,?,?,0,?,?,'en','movie',?,'[]','[]',1)`).run(f.title, f.ov, f.date, f.year, f.runtime, f.cert, f.age, f.access).lastInsertRowid;
        link('movie_genres', 'movie_id', id, f.genres); row = { id }; n++;
      }
      const attr = `${f.title} (c) Blender Foundation | www.blender.org - ${f.lic.name}`;
      srcIns.run(row.id, GS + f.file, 'mp4', null, f.lic.name, f.lic.url, attr);
      if (f.hls) srcIns.run(row.id, f.hls, 'hls', null, f.lic.name, f.lic.url, attr);
    }
  })();
  return n;
}

// No fictional/sample titles are created: the catalogue comes from TMDB (see services/tmdb.js).
function bootstrap() { const core = seedCore(); const open = seedOpenContent(); return { ...core, openContentAdded: open }; }
module.exports = { seedCore, seedOpenContent, seedProviders, bootstrap, PROVIDERS };
