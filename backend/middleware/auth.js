const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const config = require('../config/env');
const { db } = require('../config/db');
const { AppError } = require('./errors');

const COOKIE = 'sid';
const cookieOpts = () => ({ httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, maxAge: 7 * 24 * 3600 * 1000, path: '/' });

function issueSession(res, user) {
  const token = jwt.sign({ sub: user.id, tv: user.token_version }, config.jwtSecret, { expiresIn: '7d' });
  res.cookie(COOKIE, token, cookieOpts());
}
const clearSession = (res) => res.clearCookie(COOKIE, { path: '/' });

// Loads req.user when a valid session exists; never rejects.
function authenticate(req, res, next) {
  const hdr = req.headers.authorization;
  const token = req.cookies?.[COOKIE] || (hdr && hdr.startsWith('Bearer ') ? hdr.slice(7) : null);
  if (!token) return next();
  try {
    const p = jwt.verify(token, config.jwtSecret);
    const u = db.prepare('SELECT id,email,name,role,status,preferred_language,token_version,created_at FROM users WHERE id=?').get(p.sub);
    if (u && u.status === 'active' && u.token_version === p.tv) req.user = u;
  } catch (_) { /* invalid/expired token => anonymous */ }
  next();
}

const requireAuth = (req, res, next) => (req.user ? next() : next(new AppError(401, 'Please sign in to continue')));
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return next(new AppError(401, 'Please sign in to continue'));
  if (!roles.includes(req.user.role)) return next(new AppError(403, 'You do not have permission to do that'));
  next();
};
const requireAdmin = requireRole('admin');

// Resolves the active viewing profile from X-Profile-Id (must belong to the user) or falls back to the first profile.
function resolveProfile(req, res, next) {
  if (!req.user) return next();
  const id = Number(req.headers['x-profile-id']);
  let p = id ? db.prepare('SELECT * FROM profiles WHERE id=? AND user_id=?').get(id, req.user.id) : null;
  if (!p) p = db.prepare('SELECT * FROM profiles WHERE user_id=? ORDER BY id LIMIT 1').get(req.user.id);
  req.profile = p || null;
  next();
}
const requireProfile = (req, res, next) => (req.profile ? next() : next(new AppError(400, 'Create a viewing profile first')));

// Double-submit-cookie CSRF protection for state-changing API calls.
function csrf(req, res, next) {
  let t = req.cookies?.csrf;
  if (!t) {
    t = crypto.randomBytes(24).toString('hex');
    res.cookie('csrf', t, { httpOnly: false, sameSite: 'lax', secure: config.cookieSecure, path: '/' });
    req.cookies = { ...(req.cookies || {}), csrf: t };
  }
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const h = req.headers['x-csrf-token'];
  if (!h || h.length !== t.length || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from(t))) return next(new AppError(403, 'Invalid or missing CSRF token. Refresh the page and try again.'));
  next();
}

module.exports = { issueSession, clearSession, authenticate, requireAuth, requireRole, requireAdmin, resolveProfile, requireProfile, csrf };
