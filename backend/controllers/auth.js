const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { db } = require('../config/db');
const config = require('../config/env');
const { AppError } = require('../middleware/errors');
const { issueSession, clearSession } = require('../middleware/auth');
const { createUserWithProfile, publicUser, publicProfile } = require('../models/user');
const { entitlements, syncRole } = require('../models/subscription');
const { sendMail } = require('../services/mail');

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const setting = (k, d) => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value ?? d;

function sessionPayload(user) {
  syncRole(user.id);
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
  const ent = entitlements(u);
  const s = ent.subscription;
  return {
    user: publicUser(u),
    profiles: db.prepare('SELECT * FROM profiles WHERE user_id=? ORDER BY id').all(u.id).map(publicProfile),
    plan: { code: ent.planCode, tier: ent.tier, maxQuality: ent.maxQuality, endsAt: s?.end_at || null, status: s?.status || 'free' },
    unreadNotifications: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND is_read=0').get(u.id).c,
  };
}

exports.register = async (req, res) => {
  if (setting('allow_registration', '1') !== '1') throw new AppError(403, 'New registrations are currently closed.');
  const { name, email, password } = req.body;
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) throw new AppError(409, 'An account with this email already exists');
  const id = createUserWithProfile({ email, name, passwordHash: await bcrypt.hash(password, 11) });
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(id);
  db.prepare('INSERT INTO notifications (user_id,title,body,link) VALUES (?,?,?,?)').run(id, 'Welcome to Streamora', 'Pick a plan or start watching free titles right away.', '/home');
  issueSession(res, user);
  res.status(201).json(sessionPayload(user));
};

async function doLogin(req, res, { adminOnly }) {
  const { email, password } = req.body;
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  const ok = await bcrypt.compare(password, u ? u.password_hash : DUMMY_HASH);
  if (!u || !ok) throw new AppError(401, 'Incorrect email or password');
  if (u.status !== 'active') throw new AppError(403, 'This account has been blocked. Please contact support.');
  if (adminOnly && u.role !== 'admin') throw new AppError(403, 'This account does not have admin access');
  db.prepare("UPDATE users SET last_login=datetime('now') WHERE id=?").run(u.id);
  issueSession(res, u);
  res.json(sessionPayload(u));
}
exports.login = (req, res) => doLogin(req, res, { adminOnly: false });
exports.adminLogin = (req, res) => doLogin(req, res, { adminOnly: true });

exports.logout = (req, res) => { clearSession(res); res.json({ ok: true }); };
exports.me = (req, res) => res.json(sessionPayload(req.user));

exports.forgot = async (req, res) => {
  const u = db.prepare("SELECT * FROM users WHERE email=? AND status='active'").get(req.body.email);
  const out = { ok: true, message: 'If an account exists for that email, a reset link has been sent.' };
  if (u) {
    const token = crypto.randomBytes(32).toString('hex');
    db.prepare("DELETE FROM password_reset_tokens WHERE user_id=? AND used_at IS NULL").run(u.id);
    db.prepare("INSERT INTO password_reset_tokens (user_id,token_hash,expires_at) VALUES (?,?,datetime('now','+1 hour'))").run(u.id, sha(token));
    const link = `${config.appUrl}/reset-password?token=${token}`;
    const r = await sendMail({ to: u.email, subject: 'Reset your Streamora password', text: `Hi ${u.name},\n\nUse this link to reset your password (valid for 1 hour):\n${link}\n\nIf you did not request this, ignore this email.` }).catch((e) => { console.error('[mail]', e.message); return { sent: false }; });
    if (!r.sent && !config.isProd) { out.devResetLink = link; out.message += ' (Development mode: SMTP is not configured, so the link is shown here.)'; }
  }
  res.json(out);
};

exports.reset = async (req, res) => {
  const row = db.prepare("SELECT * FROM password_reset_tokens WHERE token_hash=? AND used_at IS NULL AND expires_at > datetime('now')").get(sha(req.body.token));
  if (!row) throw new AppError(400, 'This reset link is invalid or has expired');
  const hash = await bcrypt.hash(req.body.password, 11);
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash=?, token_version=token_version+1 WHERE id=?').run(hash, row.user_id);
    db.prepare("UPDATE password_reset_tokens SET used_at=datetime('now') WHERE user_id=?").run(row.user_id);
  })();
  res.json({ ok: true, message: 'Password updated. You can now sign in.' });
};

exports.sessionPayload = sessionPayload;
