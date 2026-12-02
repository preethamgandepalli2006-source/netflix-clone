// TEST-ONLY catalogue used by the API/UI suites so they have deterministic titles to browse. It is never loaded by the application:
// the real catalogue always comes from TMDB (services/tmdb.js).
const FIXTURE_BASE = 900000;

function installCatalogue(db) {
  const gid = (n) => db.prepare('SELECT id FROM genres WHERE name=?').get(n)?.id;
  const link = (t, c, id, names) => { for (const n of names) { const g = gid(n); if (g) db.prepare(`INSERT OR IGNORE INTO ${t} (${c},genre_id) VALUES (?,?)`).run(id, g); } };
  const AGE = { Horror: [16, '16+'], Thriller: [16, '16+'], Comedy: [7, '7+'], Family: [0, 'U'] };
  let n = 0; let seq = FIXTURE_BASE;
  const movie = (title, genre, language, o = {}) => {
    const [age, cert] = AGE[genre] || [13, '13+']; n++;
    const id = db.prepare(`INSERT INTO movies (tmdb_id,title,overview,release_date,release_year,runtime,rating,vote_count,certification,min_age,language,poster_url,backdrop_url,category,popularity,is_trending,is_popular,is_top_rated)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(seq++, title, `Fixture film ${n}`, `${2015 + (n % 10)}-03-0${1 + (n % 8)}`, 2015 + (n % 10), 100, 5 + (n % 40) / 10, 50, cert, age, language,
      `https://img.test/p${n}.jpg`, `https://img.test/b${n}.jpg`, o.category || 'movie', 100 - n, +!!(n % 3 === 0), +!!(n % 2 === 0), +!!(n % 5 === 0)).lastInsertRowid;
    link('movie_genres', 'movie_id', Number(id), [genre]); return Number(id);
  };
  for (const lang of ['te', 'hi', 'ta', 'en']) for (const g of ['Action', 'Comedy', 'Horror', 'Romance', 'Thriller', 'Drama']) for (let i = 0; i < 2; i++) movie(`${lang.toUpperCase()} ${g} ${i + 1}`, g, lang);
  for (let i = 0; i < 4; i++) movie(`Anime Film ${i + 1}`, 'Animation', 'ja', { category: 'anime' });
  const show = (title, genre, language, category) => {
    n++;
    const id = Number(db.prepare(`INSERT INTO tv_shows (tmdb_id,title,overview,release_date,release_year,seasons_count,status,rating,vote_count,certification,min_age,language,poster_url,backdrop_url,category,popularity,is_trending,is_popular)
      VALUES (?,?,?,?,?,1,'Returning Series',7.5,20,'13+',13,?,?,?,?,?,?,?)`).run(seq++, title, 'Fixture show', '2022-01-01', 2022, language, `https://img.test/s${n}.jpg`, `https://img.test/sb${n}.jpg`, category, 50, 1, 1).lastInsertRowid);
    link('tv_genres', 'show_id', id, [genre]);
    for (let e = 1; e <= 3; e++) db.prepare('INSERT INTO episodes (show_id,season_no,episode_no,title,runtime) VALUES (?,1,?,?,40)').run(id, e, `Episode ${e}`);
    return id;
  };
  for (let i = 0; i < 3; i++) show(`K-Drama ${i + 1}`, 'Drama', 'ko', 'kdrama');
  for (let i = 0; i < 3; i++) show(`Anime Series ${i + 1}`, 'Action', 'ja', 'anime');
  for (let i = 0; i < 3; i++) show(`Web Series ${i + 1}`, 'Thriller', 'hi', 'web_series');
  for (let i = 0; i < 3; i++) show(`TV Show ${i + 1}`, 'Drama', 'en', 'tv');

  // a show whose five episodes are all openly licensed and verified (plays inside the site)
  const sid = Number(db.prepare(`INSERT INTO tv_shows (title,overview,release_date,release_year,seasons_count,status,rating,certification,min_age,language,category,access_level,popularity)
    VALUES ('Open Movie Shorts','Anthology of openly licensed shorts','2008-01-01',2008,1,'Ended',7,'7+',7,'en','tv','free',5)`).run().lastInsertRowid);
  link('tv_genres', 'show_id', sid, ['Animation']);
  ['Big Buck Bunny', 'Elephants Dream', 'Sintel', 'Tears of Steel', 'Adaptive HLS Test Stream'].forEach((t, i) => {
    const eid = Number(db.prepare('INSERT INTO episodes (show_id,season_no,episode_no,title,runtime) VALUES (?,1,?,?,10)').run(sid, i + 1, t).lastInsertRowid);
    db.prepare(`INSERT INTO licensed_sources (media_type,media_id,episode_id,url,format,license_type,license_name,license_url,rights_holder,attribution,verified,verified_at)
      VALUES ('tv',?,?,?,?,'open_license','CC BY 3.0','https://creativecommons.org/licenses/by/3.0/','Blender Foundation','(c) Blender Foundation',1,datetime('now'))`)
      .run(sid, eid, `https://video.test/shorts-${i}.${i === 4 ? 'm3u8' : 'mp4'}`, i === 4 ? 'hls' : 'mp4');
  });
  return n;
}
module.exports = { installCatalogue, FIXTURE_BASE };
