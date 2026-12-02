class AppError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function notFound(req, res, next) {
  if (req.path.startsWith('/api/')) return next(new AppError(404, 'API endpoint not found'));
  next();
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err.type === 'entity.parse.failed') err = new AppError(400, 'Malformed JSON body');
  if (err.type === 'entity.too.large') err = new AppError(413, 'Request body too large');
  if (err.code === 'LIMIT_FILE_SIZE') err = new AppError(400, 'File is too large (max 2 MB)');
  const status = err.status || 500;
  if (status >= 500) console.error('[error]', req.method, req.originalUrl, err);
  res.status(status).json({
    error: status >= 500 ? 'Something went wrong. Please try again later.' : err.message,
    ...(err.details ? { details: err.details } : {}),
  });
}
module.exports = { AppError, wrap, notFound, errorHandler };
