# Streamora - OTT streaming platform

A complete Netflix-inspired streaming platform built by upgrading the original `Netflix-clone-main` landing page (kept, re-branded and wired to the app) into a full-stack application:

* **Frontend:** HTML5, CSS3, vanilla JavaScript (ES modules, no build step). Landing page + single-page app (28 pages) + separate admin dashboard.
* **Backend:** Node.js + Express REST API, JWT sessions in HTTP-only cookies, CSRF protection, rate limiting, input validation.
* **Database:** SQLite (zero setup, file based). Schema and migrations are in `database/`. See "Database note" below.
* **Integrations:** TMDB (movie metadata, posters, cast, trailers), Razorpay **test mode** (payments), HLS.js (adaptive streaming).

> The original project is preserved untouched in `backup/original-netflix-clone/`.

---

## 1. Quick start (VS Code)

Requirements: **Node.js 18.17 or newer** (22 recommended). Check with `node -v`.

```bash
# 1. open the folder in VS Code, then open the terminal (Ctrl+`)
npm install

# 2. create your environment file
cp .env.example .env          # Windows PowerShell: copy .env.example .env

# 3. start the server
npm start
```

Open **http://localhost:3000**. On first start the server creates the database, the four plans, an admin account and a sample catalogue automatically.

| What | Where |
|---|---|
| Website | http://localhost:3000 |
| Admin dashboard | http://localhost:3000/admin |
| Default admin login | `admin@streamora.local` / `Admin@12345` (set in `.env` - **change it**) |

Use `npm run dev` for auto-restart while editing backend code.

## 2. Environment configuration (`.env`)

| Variable | Purpose |
|---|---|
| `JWT_SECRET` | **Required in production.** Long random string. Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `TMDB_READ_TOKEN` or `TMDB_API_KEY` | Real movie/TV metadata. Free key: https://www.themoviedb.org/settings/api |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Razorpay **test** keys (Dashboard -> Test Mode -> API Keys). Live keys (`rzp_live_`) are refused unless `ALLOW_LIVE_PAYMENTS=true`. |
| `SMTP_*`, `MAIL_FROM` | Password-reset emails. Without SMTP the reset link is printed in the server console and shown on the page (development only). |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Admin created on first run. |
| `COOKIE_SECURE=true` | Set when serving over HTTPS. |

API keys are only read by the server. Nothing secret is ever sent to the browser (Razorpay's public key id is the only value the checkout needs).

### Automatic catalogue (TMDB) - no manual uploads
1. Put your TMDB token in `.env` (`TMDB_READ_TOKEN`) and start the server. The first start imports the catalogue in the background; after that it re-syncs every `CATALOGUE_SYNC_HOURS` (default 24). You can also run it by hand: `npm run sync:tmdb` (optionally a page count: `npm run sync:tmdb 3`) or **Admin -> Catalogue sync**.
2. What is fetched (region `REGION`, default **IN**): trending, popular, top-rated, now-playing/latest and upcoming movies; popular, trending and top-rated TV; anime; K-dramas; Indian web series; movies by genre, language (Hindi, Telugu, Tamil, Malayalam, English...) and year; TMDB recommendations ("More like this"). Stored per title: poster, backdrop, title, release date, rating, genres, runtime, cast, description, language, certification, trailer.
3. How it behaves: SQLite upserts keyed on the TMDB id (no duplicates, existing rows are updated, your admin edits to availability/plan/visibility are kept), paged requests, a response cache (`api_cache`), request spacing, back-off on HTTP 429 / `Retry-After`, and failures are recorded and skipped - **there are no fake fallback titles**. If TMDB is unreachable the catalogue simply stays as it was.
4. Artwork is always the real TMDB image. A title with no image gets a plain neutral tile with its name - never a generated gradient poster.
5. A fresh install contains no sample movies. (Only the test suites use a fixture catalogue; it is never loaded by the app.)

### Where to watch (streaming availability)
* Sources: **TMDB watch providers** (JustWatch data, free) and, optionally, **Watchmode** (`WATCHMODE_API_KEY`). Watchmode adds direct links and prices but its free plan is small, so every answer is cached and the app stops at `WATCHMODE_MONTHLY_LIMIT` (set it to your plan's allowance). Check Watchmode's current plan limits and terms before enabling it in production.
* Each title shows only the services that actually carry it in your region: provider logo, **Stream (subscription) / Free / Rent / Buy**, price when known, and an **official link** that opens the service's own page in a new tab. Nothing is assumed: a title with no listing shows none.
* Data is refreshed when a title page is opened and older than `AVAILABILITY_TTL_HOURS`, by a background job for the stalest popular titles, and on demand from **Admin -> Streaming availability** (per title, or "refresh stale titles"). A failing source keeps the previously cached offers.
* Required attribution ("Streaming availability data provided by JustWatch (via TMDB)") is shown on the page. TMDB's logo/attribution terms apply to your public site.

### Smart Watch Now (what the button does)
1. A **verified, licensed** full-length source attached by an admin -> plays in the built-in player.
2. Else an **official provider** carries it -> "Watch Now" opens a chooser; picking a service opens that service's official page (new tab). Nothing is embedded or proxied.
3. Else a verified **public-domain / openly licensed** source -> plays in the built-in player with its licence shown.
4. Else -> a disabled button: **"Currently unavailable for streaming"**.

A trailer is never presented as the film: it only ever appears behind a button labelled "Watch Trailer". The server (`/api/playback`) enforces this: it returns stream URLs only for sources that are **verified**, not expired, valid in the viewer's country, and carry licence details; subscription tiers are enforced there too.

### Licensed and public-domain sources (admin)
**Admin -> Licensed & public domain**: add a source (https MP4/HLS URL or a file under `/uploads/`), choose the licence type (`licensed`, `public_domain`, `open_license`), licence name/URL, rights holder, attribution, territories and expiry. A source is **not playable until you verify it** (the server probes the URL and checks the licence fields; the Internet Archive lookup helps find the licence of archive.org items). Unverify or delete it at any time.
* Only add content you own, are licensed to distribute, or that is genuinely public domain / openly licensed in the territories you serve. Public-domain status differs by country - verify it. The app cannot decide that for you.
* The bundled playable titles are the Creative Commons films by the Blender Foundation (*Big Buck Bunny*, *Elephants Dream*, *Sintel*, *Tears of Steel*) and an HLS test stream, hosted by third parties; if a host moves a file, replace the URL in the admin panel.

## 3. Features

**Pages (28):** Landing, Sign Up, Login, Forgot Password (+ Reset Password), Home, Movies, TV Shows, Web Series, Anime, Trending, Popular Movies, Latest Releases, Movie/TV Details, Search, My List, Continue Watching, Video Player, Profile (+ "Who's watching?"), Account Settings, Plans, Payment, Payment History (+ Subscription management), Help Center, Contact, Privacy Policy, Terms, 404.

**Browsing:** cinematic hero carousel with "Available on" logos, horizontal rows with real posters, desktop hover previews, full-screen search overlay (press `/`), My List, Continue Watching, responsive/mobile layout. **Home rows:** Featured banner, Trending, Popular, Top 10, Recently Added, Continue Watching, Recommended (based on your list/history genres), Action, Comedy, Horror, Romance, Telugu, Hindi, English, Tamil, Korean Dramas, Anime.

**Accounts & profiles:** registration/login/logout, password hashing (bcrypt), reset by emailed one-time link, roles (user / premium / admin), up to 5 profiles per account with avatars (presets or uploaded images), kids profiles and maturity limits (7+/13+/16+/18+) enforced by the API, per-profile My List, history and search history, change password (signs out other devices), delete account.

**Player:** play/pause, seek with buffer bar, volume, fullscreen, playback speed, quality (HLS levels or multiple MP4 sources, capped by plan), subtitles (WebVTT + HLS tracks), audio tracks (HLS), previous/next episode, auto-play next with countdown, resume from last position, progress saved every ~10 s, keyboard shortcuts (Space/K, F, M, arrows, J/L).

**Subscriptions & payments:** Free / Basic / Standard / Premium, monthly or yearly, backend-enforced access (`/api/playback` returns stream URLs only if your plan allows it), quality caps by plan, payment history, cancel/resume (access until period end), reminders 3 days before expiry, automatic expiry job, upgrades/downgrades. Payment is verified server-side (HMAC signature + gateway lookup), is idempotent and ties each payment to the logged-in user. No card/UPI data touches this server.

**Admin dashboard (`/admin`):** overview stats and charts, users (search, block/activate, roles, grant plan, delete), movies and TV shows (add/edit/delete/hide, episodes, stream and subtitle URLs, TMDB import), genres, categories, plans, subscriptions, payments (+ mark refunded), analytics, CSV reports, user feedback inbox, admin profile, site settings, **catalogue sync** (run, progress, history), **streaming availability** (per-title refresh, manual offers/suppression, bulk refresh), **streaming providers**, **licensed & public-domain sources** (add, verify, unverify, expire), platform statistics.

## 4. Payments

* **With Razorpay test keys in `.env`:** real Razorpay Checkout opens. Test card `4111 1111 1111 1111` (any future expiry / CVV) or test UPI `success@razorpay`.
* **Without keys (development only):** a clearly labelled **simulator** performs the same order -> signature -> verify flow locally so you can test everything offline. It is disabled when `NODE_ENV=production`.
* Renewals are **manual** (we remind you, you renew in one click). Razorpay recurring mandates are not implemented, so nothing is ever charged automatically.

## 5. Project structure

```
backend/   config/ controllers/ middleware/ models/ routes/ services/ server.js app.js
database/  migrations/001_init.sql  002_catalogue_availability.sql  003_catalogue_flags.sql   (migrations are applied automatically at start and by `npm run migrate`; they are the source of truth - schema.sql is the original 001 schema)
frontend/  index.html (landing)  app.html (app shell)  admin/  css/  js/ (lib, router, ui, app, pages/)  assets/
scripts/   migrate.js  seed.js  sync-tmdb.js  check-syntax.js
tests/     catalogue.test.js (sync, availability, sources, Watch Now)  api.test.js  ui.test.js  e2e/browser.test.js (Playwright)
tests/     api.test.js (backend)  ui.test.js (frontend in jsdom)
backup/    original-netflix-clone/
```

## 6. Testing

```bash
npm test          # 25 tests: API/security/payments/admin/TMDB-sync + browser-side UI flows
npm run check     # syntax check of every JS file
```
The TMDB sync test runs against a local fake TMDB server; the UI tests run the real frontend code in jsdom against a live test server.

## 7. Security summary
bcrypt password hashing; JWT in HTTP-only SameSite cookies with server-side revocation (`token_version`); CSRF double-submit token on every state-changing request; helmet + strict Content-Security-Policy; rate limits (global, auth, payments, contact); schema validation on all inputs; parameterised SQL everywhere (sort/filter fields are whitelisted); all client rendering escapes by default (`html` template tag); avatar uploads verified by file signature; CSV export neutralises formula injection; role checks are server-side on every `/api/admin` route; blocked users are signed out immediately; generic error messages (no stack traces).

## 8. Database note
You listed MySQL/PostgreSQL as preferred. This build uses **SQLite** so it runs with no installation and could be fully tested. The schema uses portable SQL (the only SQLite-specific parts are `AUTOINCREMENT`, `datetime('now')` defaults and the date helpers in a few queries); moving to MySQL/PostgreSQL means swapping `backend/config/db.js` for a driver and adjusting those statements.

## 9. Known limitations / not verified
* **Not tested against live services:** real TMDB responses (tested against a fake with TMDB's response shape), real Razorpay Checkout (only the simulator path was exercised end-to-end), and the third-party sample video URLs.
* **No real-browser verification:** responsive CSS (breakpoints at 900/600 px) and video playback/HLS were not exercised in Chrome/Safari/Firefox; only DOM behaviour in jsdom was tested. Please check these on your devices.
* Web only (no mobile apps). DRM, download-for-offline and casting are not implemented. Email verification on sign-up is not implemented.
* Legal pages (Privacy, Terms) are templates - have them reviewed before public launch.


## 7. Testing

```bash
npm test            # catalogue/availability/Watch Now + API + UI suites (offline, deterministic: TMDB/Watchmode are replaced by in-process fakes with the real response shapes)
npm run test:e2e    # real browser (needs: npm i -D playwright && npx playwright install chromium)
```
The browser test covers: browse -> open a title -> Where to watch -> Watch Now -> provider chooser -> official link (https, new tab, `noopener`); a title with no listing shows the disabled "Currently unavailable" button; a verified public-domain title -> built-in player -> play -> pause -> resume -> progress saved; admin screens; mobile layout.

**Live check on your machine (needs internet + your keys):** set `TMDB_READ_TOKEN` (and optionally `WATCHMODE_API_KEY`), run `npm run sync:tmdb`, then open a popular Indian title and confirm that the providers shown match the service's own site. These live-API checks could not be run in the environment this project was built in (no outbound access to TMDB/Watchmode), so the TMDB/Watchmode code is verified against fakes that mirror their documented responses - please run the live check once.
