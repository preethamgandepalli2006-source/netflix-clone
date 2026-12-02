const express = require('express');
const { body, query } = require('../middleware/validate');
const A = require('../middleware/auth');
const { authLimiter, strictLimiter } = require('../middleware/security');
const { wrap } = require('../middleware/errors');
const { avatarUpload } = require('../middleware/upload');
const auth = require('../controllers/auth');
const account = require('../controllers/account');
const catalog = require('../controllers/catalog');
const activity = require('../controllers/activity');
const billing = require('../controllers/billing');
const admin = require('../controllers/admin');
const adminCat = require('../controllers/adminCatalogue');

const r = express.Router();
const user = [A.requireAuth, A.resolveProfile];
const viewer = [A.requireAuth, A.resolveProfile, A.requireProfile];
const adminOnly = [A.requireAdmin];
const idv = { id: { type: 'int', min: 1 } };

// ---- public ----
r.get('/csrf', (req, res) => res.json({ ok: true }));
r.get('/meta', catalog.meta);
r.get('/plans', billing.plans);
r.post('/support/contact', strictLimiter, body({ name: { type: 'string', min: 2, max: 80 }, email: { type: 'email' }, subject: { type: 'string', min: 3, max: 120 }, message: { type: 'string', min: 10, max: 2000 } }), activity.contact);

// ---- auth ----
r.post('/auth/register', authLimiter, body({ name: { type: 'string', min: 2, max: 60 }, email: { type: 'email' }, password: { type: 'password' } }), wrap(auth.register));
r.post('/auth/login', authLimiter, body({ email: { type: 'email' }, password: { type: 'string', min: 1, max: 100 } }), wrap(auth.login));
r.post('/auth/logout', auth.logout);
r.get('/auth/me', A.requireAuth, auth.me);
r.post('/auth/forgot-password', authLimiter, body({ email: { type: 'email' } }), wrap(auth.forgot));
r.post('/auth/reset-password', authLimiter, body({ token: { type: 'string', min: 20, max: 200 }, password: { type: 'password' } }), wrap(auth.reset));

// ---- account & profiles ----
const prof = { name: { type: 'string', min: 1, max: 30 }, isKids: { type: 'bool', optional: true }, maxAge: { type: 'enum', values: [7, 13, 16, 18], optional: true }, language: { type: 'string', min: 2, max: 5, optional: true }, avatarPreset: { type: 'int', min: 0, max: 7, optional: true } };
const normAge = (req, res, next) => { if (req.body.maxAge !== undefined) req.body.maxAge = Number(req.body.maxAge); next(); };
r.get('/profiles', A.requireAuth, account.listProfiles);
r.post('/profiles', A.requireAuth, normAge, body(prof), account.createProfile);
r.patch('/profiles/:id', A.requireAuth, normAge, body({ ...prof, name: { ...prof.name, optional: true } }), account.updateProfile);
r.delete('/profiles/:id', A.requireAuth, account.deleteProfile);
r.post('/profiles/:id/avatar', A.requireAuth, avatarUpload, account.uploadAvatar);
r.patch('/account', A.requireAuth, body({ name: { type: 'string', min: 2, max: 60, optional: true }, preferredLanguage: { type: 'string', min: 2, max: 5, optional: true } }), account.updateAccount);
r.post('/account/password', A.requireAuth, authLimiter, body({ currentPassword: { type: 'string', min: 1, max: 100 }, newPassword: { type: 'password' } }), wrap(account.changePassword));
r.delete('/account', A.requireAuth, authLimiter, body({ password: { type: 'string', min: 1, max: 100 } }), wrap(account.deleteAccount));

// ---- catalog ----
const qs = { type: { type: 'enum', values: ['movie', 'tv'], optional: true }, category: { type: 'string', max: 80, optional: true }, genre: { type: 'string', max: 40, optional: true }, language: { type: 'string', max: 5, optional: true }, year: { type: 'int', min: 1900, max: 2100, optional: true }, rating: { type: 'number', min: 0, max: 10, optional: true }, sort: { type: 'string', max: 20, optional: true }, page: { type: 'int', min: 1, max: 1000, optional: true }, limit: { type: 'int', min: 1, max: 60, optional: true }, flag: { type: 'enum', values: ['is_trending', 'is_popular', 'is_featured', 'is_top_rated'], optional: true }, released: { type: 'string', max: 5, optional: true }, upcoming: { type: 'string', max: 5, optional: true }, q: { type: 'string', max: 100, optional: true }, save: { type: 'string', max: 5, optional: true }, episode: { type: 'int', min: 1, optional: true }, provider: { type: 'string', max: 40, pattern: /^[a-z0-9-]+$/, optional: true }, monetization: { type: 'enum', values: ['subscription', 'free', 'rent', 'buy'], optional: true }, playable: { type: 'string', max: 5, optional: true } };
r.get('/home', ...viewer, catalog.home);
r.get('/browse', ...viewer, query(qs), catalog.browse);
r.get('/search', ...viewer, query(qs), catalog.search);
r.get('/search/suggest', ...viewer, query(qs), catalog.suggest);
r.get('/search/history', ...user, catalog.searchHistory);
r.delete('/search/history', ...user, catalog.clearSearchHistory);
r.get('/title/:type/:id', ...viewer, wrap(catalog.details));
r.get('/playback/:type/:id', ...viewer, query(qs), catalog.playback);

// ---- activity ----
const tid = { type: { type: 'enum', values: ['movie', 'tv'] }, id: { type: 'int', min: 1 } };
r.get('/watchlist', ...viewer, activity.watchlist);
r.post('/watchlist', ...viewer, body(tid), activity.addWatchlist);
r.delete('/watchlist/:type/:id', ...viewer, activity.removeWatchlist);
r.get('/history', ...viewer, activity.history);
r.get('/history/continue', ...viewer, activity.continueWatching);
r.post('/history', ...viewer, body({ ...tid, episodeId: { type: 'int', min: 1, optional: true }, position: { type: 'number', min: 0, max: 86400 }, duration: { type: 'number', min: 0, max: 86400 } }), activity.saveProgress);
r.delete('/history', ...viewer, activity.clearHistory);
r.delete('/history/:type/:id', ...viewer, activity.removeHistory);
r.get('/reviews/:type/:id', A.requireAuth, activity.reviews);
r.post('/reviews', A.requireAuth, body({ ...tid, rating: { type: 'int', min: 1, max: 5 }, comment: { type: 'string', max: 1000, optional: true } }), activity.saveReview);
r.delete('/reviews/:type/:id', A.requireAuth, activity.deleteReview);
r.get('/notifications', A.requireAuth, activity.notifications);
r.post('/notifications/read-all', A.requireAuth, activity.readAllNotifications);
r.post('/notifications/:id/read', A.requireAuth, activity.readNotification);

// ---- billing ----
r.get('/subscription', A.requireAuth, billing.mySubscription);
r.post('/subscription/cancel', A.requireAuth, billing.cancel);
r.post('/subscription/resume', A.requireAuth, billing.resume);
r.post('/subscription/auto-renew', A.requireAuth, body({ enabled: { type: 'bool' } }), billing.setAutoRenew);
r.get('/payments/config', A.requireAuth, billing.config);
r.post('/payments/order', A.requireAuth, strictLimiter, body({ planCode: { type: 'string', min: 2, max: 30 }, cycle: { type: 'enum', values: ['monthly', 'yearly'] } }), wrap(billing.createOrder));
r.post('/payments/simulate', A.requireAuth, body({ orderId: { type: 'string', min: 5, max: 80 } }), billing.simulate);
r.post('/payments/verify', A.requireAuth, body({ razorpay_order_id: { type: 'string', min: 5, max: 80 }, razorpay_payment_id: { type: 'string', min: 5, max: 80 }, razorpay_signature: { type: 'string', min: 10, max: 200 } }), wrap(billing.verify));
r.post('/payments/failed', A.requireAuth, body({ orderId: { type: 'string', min: 5, max: 80 } }), billing.markFailed);
r.get('/payments/history', A.requireAuth, billing.history);

// ---- admin ----
const ad = express.Router();
ad.post('/login', authLimiter, body({ email: { type: 'email' }, password: { type: 'string', min: 1, max: 100 } }), wrap(auth.adminLogin));
ad.use(...adminOnly);
ad.get('/stats', admin.stats);
ad.get('/users', admin.users); ad.patch('/users/:id', admin.updateUser); ad.delete('/users/:id', admin.deleteUser); ad.post('/users/:id/grant', admin.grantPlan);
for (const [path, c] of [['movies', admin.movies], ['shows', admin.shows]]) {
  ad.get(`/${path}`, c.list); ad.post(`/${path}`, c.save); ad.get(`/${path}/:id`, c.get); ad.put(`/${path}/:id`, c.save); ad.delete(`/${path}/:id`, c.remove);
}
ad.get('/shows/:id/episodes', admin.episodes); ad.post('/shows/:id/episodes', admin.saveEpisode); ad.put('/shows/:id/episodes/:eid', admin.saveEpisode); ad.delete('/shows/:id/episodes/:eid', admin.deleteEpisode);
ad.get('/genres', admin.genres); ad.post('/genres', admin.saveGenre); ad.put('/genres/:id', admin.saveGenre); ad.delete('/genres/:id', admin.deleteGenre);
ad.get('/categories', admin.categories); ad.post('/categories', admin.saveCategory); ad.put('/categories/:id', admin.saveCategory); ad.delete('/categories/:id', admin.deleteCategory);
ad.get('/plans', admin.plans); ad.put('/plans/:id', admin.savePlan);
ad.get('/subscriptions', admin.subscriptions); ad.patch('/subscriptions/:id', admin.updateSubscription);
ad.get('/payments', admin.payments); ad.post('/payments/:id/refund', admin.refundPayment);
ad.get('/reports/:kind', admin.report);
ad.get('/feedback', admin.feedback); ad.patch('/feedback/:id', admin.updateFeedback); ad.delete('/feedback/:id', admin.deleteFeedback);
ad.get('/settings', admin.settings); ad.put('/settings', admin.saveSettings);
ad.get('/profile', admin.profile); ad.put('/profile', admin.saveProfile);
// streaming availability, providers, licensed sources, per-title refresh
ad.get('/availability', adminCat.availabilityList); ad.post('/availability/refresh-stale', wrap(adminCat.availabilityBulk));
ad.get('/availability/:type/:id', adminCat.availabilityGet); ad.post('/availability/:type/:id/refresh', wrap(adminCat.availabilityRefresh));
ad.post('/availability/:type/:id/offers', adminCat.addOffer); ad.post('/availability/:type/:id/suppress', adminCat.suppressOffer); ad.delete('/availability/rows/:rowId', adminCat.deleteOfferRow);
ad.post('/titles/:type/:id/refresh', wrap(adminCat.refreshTitle));
ad.get('/providers', adminCat.providers); ad.post('/providers', adminCat.saveProvider); ad.put('/providers/:id', adminCat.saveProvider); ad.delete('/providers/:id', adminCat.deleteProvider);
ad.get('/sources', adminCat.sourcesList); ad.post('/sources', adminCat.sourcesCreate); ad.put('/sources/:id', adminCat.sourcesUpdate);
ad.post('/sources/:id/verify', wrap(adminCat.sourcesVerify)); ad.post('/sources/:id/unverify', adminCat.sourcesUnverify); ad.delete('/sources/:id', adminCat.sourcesDelete);
ad.get('/archive/lookup', wrap(adminCat.archiveLookup));
ad.get('/tmdb/status', admin.tmdbStatus); ad.post('/tmdb/sync', wrap(admin.tmdbSync)); ad.get('/tmdb/search', wrap(admin.tmdbSearch)); ad.post('/tmdb/import', wrap(admin.tmdbImport));
r.use('/admin', ad);

module.exports = r;
