const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const config = require('../config/env');

const tmdbImg = new URL(config.tmdb.imageBase).origin;
const helmetMw = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://checkout.razorpay.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'blob:', tmdbImg, 'https://i.ytimg.com', 'https://cdn.watchmode.com', 'https:'],
      mediaSrc: ["'self'", 'blob:', 'https:', 'http://localhost:*'],
      connectSrc: ["'self'", 'https:', 'http://localhost:*', 'https://lumberjack.razorpay.com'],
      frameSrc: ["'self'", 'https://www.youtube-nocookie.com', 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'self'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'same-site' },
  hsts: config.isProd,
});

const json429 = (msg) => (req, res) => res.status(429).json({ error: msg });
const mk = (windowMs, prod, dev, msg) => rateLimit({ windowMs, limit: config.isProd ? prod : dev, standardHeaders: true, legacyHeaders: false, handler: json429(msg) });
const apiLimiter = mk(15 * 60 * 1000, 600, 5000, 'Too many requests. Please slow down.');
const authLimiter = mk(15 * 60 * 1000, 20, 200, 'Too many attempts. Try again in a few minutes.');
const strictLimiter = mk(60 * 60 * 1000, 10, 100, 'Too many requests. Try again later.');

module.exports = { helmetMw, apiLimiter, authLimiter, strictLimiter };
