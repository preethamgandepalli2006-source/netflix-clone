const path = require('path');
const crypto = require('crypto');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const root = path.join(__dirname, '..', '..');
const isProd = process.env.NODE_ENV === 'production';

let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.startsWith('change-me')) {
  if (isProd) throw new Error('JWT_SECRET must be set to a long random string in production.');
  jwtSecret = 'dev-only-insecure-secret-' + crypto.createHash('sha1').update(root).digest('hex');
  console.warn('[config] JWT_SECRET not set - using an insecure development secret.');
}

module.exports = {
  root,
  isProd,
  port: Number(process.env.PORT) || 3000,
  appUrl: (process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, ''),
  jwtSecret,
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  dbPath: path.resolve(root, process.env.DB_PATH || './database/streamora.db'),
  tmdb: {
    token: process.env.TMDB_READ_TOKEN || '',
    apiKey: process.env.TMDB_API_KEY || '',
    baseUrl: process.env.TMDB_BASE_URL || 'https://api.themoviedb.org/3',
    imageBase: process.env.TMDB_IMAGE_BASE || 'https://image.tmdb.org/t/p',
    language: process.env.TMDB_LANGUAGE || 'en-US',
  },
  region: (process.env.REGION || 'IN').toUpperCase().slice(0, 2),
  availabilityTtlHours: Number(process.env.AVAILABILITY_TTL_HOURS) || 24,
  catalogueSyncHours: process.env.CATALOGUE_SYNC_HOURS === undefined ? 24 : Number(process.env.CATALOGUE_SYNC_HOURS) || 0,
  watchmode: {
    apiKey: process.env.WATCHMODE_API_KEY || '',
    baseUrl: (process.env.WATCHMODE_BASE_URL || 'https://api.watchmode.com/v1').replace(/\/$/, ''),
    // Local safety cap so a bulk refresh can never exhaust your plan. Set it to your plan's monthly request allowance.
    monthlyLimit: Number(process.env.WATCHMODE_MONTHLY_LIMIT) || 1000,
  },
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID || '',
    keySecret: process.env.RAZORPAY_KEY_SECRET || '',
    baseUrl: process.env.RAZORPAY_BASE_URL || 'https://api.razorpay.com/v1',
    allowLive: process.env.ALLOW_LIVE_PAYMENTS === 'true',
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT) || 587,
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || 'Streamora <no-reply@streamora.local>',
  },
  admin: {
    email: (process.env.ADMIN_EMAIL || 'admin@streamora.local').toLowerCase(),
    password: process.env.ADMIN_PASSWORD || 'Admin@12345',
  },
  uploadDir: path.join(root, 'frontend', 'uploads'),
};
