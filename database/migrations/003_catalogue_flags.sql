-- 003: "Top rated" flag (from TMDB's top-rated lists), vote counts in the catalogue view, and a fix for the
-- licence of Elephants Dream (CC BY 2.5, not 3.0) in rows carried over by migration 002.
ALTER TABLE movies ADD COLUMN is_top_rated INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tv_shows ADD COLUMN is_top_rated INTEGER NOT NULL DEFAULT 0;

DROP VIEW IF EXISTS catalog_view;
CREATE VIEW catalog_view AS
  SELECT 'movie' AS media_type, id, title, overview, release_date, release_year, rating, vote_count, certification, min_age,
         language, poster_url, backdrop_url, category, access_level, popularity, is_trending, is_popular, is_top_rated,
         is_featured, is_available, is_demo, added_at, runtime, NULL AS seasons_count
    FROM movies
  UNION ALL
  SELECT 'tv', id, title, overview, release_date, release_year, rating, vote_count, certification, min_age,
         language, poster_url, backdrop_url, category, access_level, popularity, is_trending, is_popular, is_top_rated,
         is_featured, is_available, is_demo, added_at, NULL, seasons_count
    FROM tv_shows;

CREATE INDEX IF NOT EXISTS idx_movies_tmdb ON movies(tmdb_id);
CREATE INDEX IF NOT EXISTS idx_tv_tmdb ON tv_shows(tmdb_id);

UPDATE licensed_sources SET license_name='Creative Commons Attribution 2.5 (CC BY 2.5)', license_url='https://creativecommons.org/licenses/by/2.5/'
 WHERE url LIKE '%/ElephantsDream.mp4' AND license_type='open_license';
