const { db } = require('../config/db');

const PRESET_COUNT = 8;
function createUserWithProfile({ email, name, passwordHash, role = 'user' }) {
  const tx = db.transaction(() => {
    const r = db.prepare('INSERT INTO users (email,name,password_hash,role) VALUES (?,?,?,?)').run(email, name, passwordHash, role);
    const id = Number(r.lastInsertRowid);
    db.prepare('INSERT INTO profiles (user_id,name,avatar) VALUES (?,?,?)').run(id, name.split(' ')[0].slice(0, 30), `preset:${id % PRESET_COUNT}`);
    return id;
  });
  return tx();
}
const publicUser = (u) => u && { id: u.id, email: u.email, name: u.name, role: u.role, preferredLanguage: u.preferred_language, createdAt: u.created_at };
const publicProfile = (p) => p && { id: p.id, name: p.name, avatar: p.avatar, isKids: !!p.is_kids, maxAge: p.max_age, language: p.language };
module.exports = { createUserWithProfile, publicUser, publicProfile, PRESET_COUNT };
