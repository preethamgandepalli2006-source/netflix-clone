const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');
const { db } = require('../config/db');
const { AppError } = require('../middleware/errors');
const { issueSession, clearSession } = require('../middleware/auth');
const { verifyImage, avatarDir } = require('../middleware/upload');
const { publicProfile, PRESET_COUNT } = require('../models/user');
const { sessionPayload } = require('./auth');

const MAX_PROFILES = 5;
const own = (req) => {
  const p = db.prepare('SELECT * FROM profiles WHERE id=? AND user_id=?').get(Number(req.params.id), req.user.id);
  if (!p) throw new AppError(404, 'Profile not found');
  return p;
};
const removeAvatarFile = (avatar) => {
  if (avatar && avatar.startsWith('/uploads/avatars/')) fs.promises.unlink(path.join(avatarDir, path.basename(avatar))).catch(() => {});
};

exports.listProfiles = (req, res) => res.json({ profiles: db.prepare('SELECT * FROM profiles WHERE user_id=? ORDER BY id').all(req.user.id).map(publicProfile) });

exports.createProfile = (req, res) => {
  const n = db.prepare('SELECT COUNT(*) c FROM profiles WHERE user_id=?').get(req.user.id).c;
  if (n >= MAX_PROFILES) throw new AppError(400, `You can have up to ${MAX_PROFILES} profiles`);
  const { name, isKids, maxAge, language, avatarPreset } = req.body;
  const kids = isKids ? 1 : 0;
  const r = db.prepare('INSERT INTO profiles (user_id,name,avatar,is_kids,max_age,language) VALUES (?,?,?,?,?,?)')
    .run(req.user.id, name, `preset:${avatarPreset ?? n % PRESET_COUNT}`, kids, kids ? Math.min(maxAge ?? 7, 7) : (maxAge ?? 18), language || 'en');
  res.status(201).json({ profile: publicProfile(db.prepare('SELECT * FROM profiles WHERE id=?').get(r.lastInsertRowid)) });
};

exports.updateProfile = (req, res) => {
  const p = own(req);
  const b = req.body;
  const kids = b.isKids === undefined ? p.is_kids : (b.isKids ? 1 : 0);
  let maxAge = b.maxAge ?? p.max_age;
  if (kids) maxAge = Math.min(maxAge, 7);
  const avatar = b.avatarPreset !== undefined ? `preset:${b.avatarPreset}` : p.avatar;
  if (b.avatarPreset !== undefined) removeAvatarFile(p.avatar);
  db.prepare('UPDATE profiles SET name=?, is_kids=?, max_age=?, language=?, avatar=? WHERE id=?').run(b.name ?? p.name, kids, maxAge, b.language ?? p.language, avatar, p.id);
  res.json({ profile: publicProfile(db.prepare('SELECT * FROM profiles WHERE id=?').get(p.id)) });
};

exports.deleteProfile = (req, res) => {
  const p = own(req);
  if (db.prepare('SELECT COUNT(*) c FROM profiles WHERE user_id=?').get(req.user.id).c <= 1) throw new AppError(400, 'You must keep at least one profile');
  db.prepare('DELETE FROM profiles WHERE id=?').run(p.id);
  removeAvatarFile(p.avatar);
  res.json({ ok: true });
};

exports.uploadAvatar = (req, res) => {
  const p = own(req);
  if (!req.file) throw new AppError(400, 'Choose an image to upload');
  verifyImage(req.file);
  removeAvatarFile(p.avatar);
  const url = `/uploads/avatars/${req.file.filename}`;
  db.prepare('UPDATE profiles SET avatar=? WHERE id=?').run(url, p.id);
  res.json({ profile: publicProfile(db.prepare('SELECT * FROM profiles WHERE id=?').get(p.id)) });
};

exports.updateAccount = (req, res) => {
  const { name, preferredLanguage } = req.body;
  db.prepare('UPDATE users SET name=COALESCE(?,name), preferred_language=COALESCE(?,preferred_language) WHERE id=?').run(name ?? null, preferredLanguage ?? null, req.user.id);
  res.json(sessionPayload(req.user));
};

exports.changePassword = async (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!(await bcrypt.compare(req.body.currentPassword, u.password_hash))) throw new AppError(400, 'Current password is incorrect');
  db.prepare('UPDATE users SET password_hash=?, token_version=token_version+1 WHERE id=?').run(await bcrypt.hash(req.body.newPassword, 11), u.id);
  issueSession(res, db.prepare('SELECT * FROM users WHERE id=?').get(u.id)); // keep this device signed in, sign out all others
  res.json({ ok: true, message: 'Password changed. Other devices were signed out.' });
};

exports.deleteAccount = async (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (u.role === 'admin') throw new AppError(400, 'Admin accounts cannot be deleted here');
  if (!(await bcrypt.compare(req.body.password, u.password_hash))) throw new AppError(400, 'Password is incorrect');
  const avatars = db.prepare('SELECT avatar FROM profiles WHERE user_id=?').all(u.id);
  db.prepare('DELETE FROM users WHERE id=?').run(u.id);
  avatars.forEach((a) => removeAvatarFile(a.avatar));
  clearSession(res);
  res.json({ ok: true });
};
