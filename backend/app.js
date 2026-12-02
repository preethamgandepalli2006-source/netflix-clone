const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const config = require('./config/env');
const { helmetMw, apiLimiter } = require('./middleware/security');
const { authenticate, csrf } = require('./middleware/auth');
const { notFound, errorHandler } = require('./middleware/errors');
const routes = require('./routes');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmetMw);
  app.use(express.json({ limit: '100kb' }));
  app.use((req, res, next) => { req.body = req.body || {}; next(); });
  app.use(cookieParser());

  const fe = path.join(config.root, 'frontend');
  const staticOpts = { maxAge: config.isProd ? '1h' : 0, index: false };
  app.get('/vendor/hls.min.js', (req, res) => res.sendFile(path.join(config.root, 'node_modules', 'hls.js', 'dist', 'hls.min.js')));
  app.use('/uploads', express.static(config.uploadDir, { ...staticOpts, setHeaders: (res) => res.set('X-Content-Type-Options', 'nosniff') }));
  for (const d of ['css', 'js', 'assets']) app.use('/' + d, express.static(path.join(fe, d), staticOpts));
  app.use('/admin', express.static(path.join(fe, 'admin'), { ...staticOpts, index: 'index.html' }));

  app.use('/api', apiLimiter, authenticate, csrf, routes);
  app.use(notFound);

  const page = (f) => (req, res) => res.sendFile(path.join(fe, f));
  app.get('/', page('index.html'));
  app.get('/favicon.ico', (req, res) => res.redirect(301, '/assets/images/favicon.svg'));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || path.extname(req.path)) return next();
    res.sendFile(path.join(fe, 'app.html'));
  });
  app.use((req, res) => res.status(404).type('text').send('Not found'));
  app.use(errorHandler);
  return app;
}
module.exports = { createApp };
