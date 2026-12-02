-- 002: automatic catalogue, streaming availability (India-first) and verified licensed playback sources.

-- ---------- API response cache + usage counters (persistent, so restarts do not burn API quota) ----------
CREATE TABLE IF NOT EXISTS api_cache (
  key TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  body TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_api_cache_exp ON api_cache(expires_at);

CREATE TABLE IF NOT EXISTS api_usage (
  provider TEXT NOT NULL,
  period TEXT NOT NULL,            -- YYYY-MM
  calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (provider, period)
);

-- ---------- catalogue sync history ----------
CREATE TABLE IF NOT EXISTS sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'catalogue',
  trigger TEXT NOT NULL DEFAULT 'admin',
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','ok','partial','failed')),
  movies INTEGER NOT NULL DEFAULT 0,
  shows INTEGER NOT NULL DEFAULT 0,
  offers_checked INTEGER NOT NULL DEFAULT 0,
  message TEXT,
  errors_json TEXT NOT NULL DEFAULT '[]'
);

-- TMDB "recommendations" for each title (stored as TMDB ids; resolved against the local catalogue when shown)
CREATE TABLE IF NOT EXISTS title_recommendations (
  media_type TEXT NOT NULL CHECK (media_type IN ('movie','tv')),
  media_id INTEGER NOT NULL,
  rec_tmdb_id INTEGER NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (media_type, media_id, rec_tmdb_id)
);
CREATE INDEX IF NOT EXISTS idx_recs_title ON title_recommendations(media_type, media_id, position);

CREATE TABLE IF NOT EXISTS title_external_ids (
  media_type TEXT NOT NULL CHECK (media_type IN ('movie','tv')),
  media_id INTEGER NOT NULL,
  watchmode_id INTEGER,
  checked_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (media_type, media_id)
);

-- ---------- streaming providers & availability ----------
CREATE TABLE IF NOT EXISTS streaming_providers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,                 -- canonical slug, e.g. netflix, prime-video, jiohotstar
  name TEXT NOT NULL,
  logo_url TEXT,
  website_url TEXT,
  tmdb_provider_id INTEGER,
  watchmode_source_id INTEGER,
  enabled INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 100,    -- lower = listed first
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_prov_tmdb ON streaming_providers(tmdb_provider_id);
CREATE INDEX IF NOT EXISTS idx_prov_wm ON streaming_providers(watchmode_source_id);

CREATE TABLE IF NOT EXISTS streaming_availability (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  media_type TEXT NOT NULL CHECK (media_type IN ('movie','tv')),
  media_id INTEGER NOT NULL,
  region TEXT NOT NULL DEFAULT 'IN',
  provider_id INTEGER NOT NULL REFERENCES streaming_providers(id) ON DELETE CASCADE,
  monetization TEXT NOT NULL CHECK (monetization IN ('subscription','free','ads','rent','buy','*')),
  web_url TEXT,
  price REAL,
  currency TEXT,
  quality TEXT,
  source TEXT NOT NULL CHECK (source IN ('tmdb','watchmode','manual')),
  hidden INTEGER NOT NULL DEFAULT 0,        -- manual rows with hidden=1 suppress that provider/monetization ('*' = all)
  note TEXT,
  fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (media_type, media_id, region, provider_id, monetization, source)
);
CREATE INDEX IF NOT EXISTS idx_avail_title ON streaming_availability(media_type, media_id, region);

CREATE TABLE IF NOT EXISTS availability_checks (
  media_type TEXT NOT NULL CHECK (media_type IN ('movie','tv')),
  media_id INTEGER NOT NULL,
  region TEXT NOT NULL,
  source TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok','empty','error')),
  error TEXT,
  checked_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (media_type, media_id, region, source)
);

-- ---------- verified, licensed / public-domain playback sources ----------
-- A source is only ever played inside the site when verified=1 AND not expired AND valid for the region.
CREATE TABLE IF NOT EXISTS licensed_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  media_type TEXT NOT NULL CHECK (media_type IN ('movie','tv')),
  media_id INTEGER NOT NULL,
  episode_id INTEGER REFERENCES episodes(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'mp4' CHECK (format IN ('mp4','hls')),
  quality TEXT,
  license_type TEXT NOT NULL CHECK (license_type IN ('licensed','public_domain','open_license')),
  license_name TEXT,
  license_url TEXT,
  rights_holder TEXT,
  attribution TEXT,
  territories TEXT NOT NULL DEFAULT 'WW',   -- 'WW' or comma list of ISO country codes, e.g. 'IN,US'
  expires_at TEXT,
  verified INTEGER NOT NULL DEFAULT 0,
  verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  verified_at TEXT,
  probe_status TEXT,
  probe_detail TEXT,
  probe_checked_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lsrc_unique ON licensed_sources(media_type, media_id, IFNULL(episode_id,0), url);
CREATE INDEX IF NOT EXISTS idx_lsrc_title ON licensed_sources(media_type, media_id, verified);

-- Carry over the legacy per-title source lists. Only the openly licensed Blender Foundation films that shipped with the
-- project are marked verified; everything else must be reviewed and verified by an admin before it plays.
INSERT OR IGNORE INTO licensed_sources (media_type, media_id, episode_id, url, format, quality, license_type, license_name, license_url, rights_holder, attribution, verified, verified_at, notes)
SELECT 'movie', t.id, NULL, t.url,
  CASE WHEN t.ty='hls' OR t.url LIKE '%.m3u8%' THEN 'hls' ELSE 'mp4' END, t.q,
  CASE WHEN t.open_cc THEN 'open_license' ELSE 'licensed' END,
  CASE WHEN t.open_cc THEN 'Creative Commons Attribution 3.0 (CC BY 3.0)' ELSE NULL END,
  CASE WHEN t.open_cc THEN 'https://creativecommons.org/licenses/by/3.0/' ELSE NULL END,
  CASE WHEN t.open_cc THEN 'Blender Foundation' ELSE NULL END,
  CASE WHEN t.open_cc THEN '(c) Blender Foundation | www.blender.org' ELSE NULL END,
  CASE WHEN t.open_cc THEN 1 ELSE 0 END,
  CASE WHEN t.open_cc THEN datetime('now') ELSE NULL END,
  CASE WHEN t.open_cc THEN 'Open movie shipped with the project.' ELSE 'Migrated from the legacy source list - confirm you hold the rights, then verify.' END
FROM (
  SELECT m.id, json_extract(j.value,'$.url') AS url, json_extract(j.value,'$.type') AS ty, json_extract(j.value,'$.quality') AS q,
         (json_extract(j.value,'$.url') LIKE 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/%') AS open_cc
  FROM movies m, json_each(m.sources_json) j
  WHERE json_valid(m.sources_json) AND m.sources_json<>'[]'
) t WHERE t.url IS NOT NULL;

INSERT OR IGNORE INTO licensed_sources (media_type, media_id, episode_id, url, format, quality, license_type, license_name, license_url, rights_holder, attribution, verified, verified_at, notes)
SELECT 'tv', t.show_id, t.id, t.url,
  CASE WHEN t.ty='hls' OR t.url LIKE '%.m3u8%' THEN 'hls' ELSE 'mp4' END, t.q,
  CASE WHEN t.open_cc THEN 'open_license' ELSE 'licensed' END,
  CASE WHEN t.open_cc THEN 'Creative Commons Attribution 3.0 (CC BY 3.0)' ELSE NULL END,
  CASE WHEN t.open_cc THEN 'https://creativecommons.org/licenses/by/3.0/' ELSE NULL END,
  CASE WHEN t.open_cc THEN 'Blender Foundation' ELSE NULL END,
  CASE WHEN t.open_cc THEN '(c) Blender Foundation | www.blender.org' ELSE NULL END,
  CASE WHEN t.open_cc THEN 1 ELSE 0 END,
  CASE WHEN t.open_cc THEN datetime('now') ELSE NULL END,
  CASE WHEN t.open_cc THEN 'Open movie shipped with the project.' ELSE 'Migrated from the legacy source list - confirm you hold the rights, then verify.' END
FROM (
  SELECT e.id, e.show_id, json_extract(j.value,'$.url') AS url, json_extract(j.value,'$.type') AS ty, json_extract(j.value,'$.quality') AS q,
         (json_extract(j.value,'$.url') LIKE 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/%'
          OR json_extract(j.value,'$.url') = 'https://test-streams.mux.dev/x36xhztz/x36xhztz.m3u8') AS open_cc
  FROM episodes e, json_each(e.sources_json) j
  WHERE json_valid(e.sources_json) AND e.sources_json<>'[]'
) t WHERE t.url IS NOT NULL;

-- ---------- remove the fictional sample titles (the catalogue is now TMDB-driven; no fake fallback data) ----------
DELETE FROM movies WHERE is_demo=1;
DELETE FROM tv_shows WHERE is_demo=1;
DELETE FROM watchlists WHERE (media_type='movie' AND media_id NOT IN (SELECT id FROM movies)) OR (media_type='tv' AND media_id NOT IN (SELECT id FROM tv_shows));
DELETE FROM watch_history WHERE (media_type='movie' AND media_id NOT IN (SELECT id FROM movies)) OR (media_type='tv' AND media_id NOT IN (SELECT id FROM tv_shows));
DELETE FROM reviews WHERE (media_type='movie' AND media_id NOT IN (SELECT id FROM movies)) OR (media_type='tv' AND media_id NOT IN (SELECT id FROM tv_shows));

INSERT OR IGNORE INTO settings (key, value) VALUES ('region', 'IN');
