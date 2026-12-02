const { AppError } = require('./errors');
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

// rules: { field: { type:'string'|'int'|'number'|'bool'|'email'|'password'|'enum', min, max, values, optional } }
function check(rules, src) {
  const out = {}; const errors = {};
  for (const [k, r] of Object.entries(rules)) {
    let v = src[k];
    if (v === undefined || v === null || v === '') {
      if (r.optional) { if (r.default !== undefined) out[k] = r.default; continue; }
      errors[k] = 'is required'; continue;
    }
    switch (r.type) {
      case 'email':
        v = String(v).trim().toLowerCase();
        if (!EMAIL.test(v)) errors[k] = 'must be a valid email address'; else out[k] = v; break;
      case 'password':
        v = String(v);
        if (v.length < 8 || v.length > 72 || !/[A-Za-z]/.test(v) || !/\d/.test(v)) errors[k] = 'must be 8-72 characters with at least one letter and one number';
        else out[k] = v; break;
      case 'int': case 'number': {
        const n = Number(v);
        if (!Number.isFinite(n) || (r.type === 'int' && !Number.isInteger(n))) { errors[k] = 'must be a number'; break; }
        if ((r.min !== undefined && n < r.min) || (r.max !== undefined && n > r.max)) { errors[k] = `must be between ${r.min ?? '-inf'} and ${r.max ?? 'inf'}`; break; }
        out[k] = n; break;
      }
      case 'bool': out[k] = v === true || v === 1 || v === '1' || v === 'true'; break;
      case 'enum':
        if (!r.values.includes(v)) errors[k] = `must be one of: ${r.values.join(', ')}`; else out[k] = v; break;
      default: {
        v = String(v).trim();
        if (r.min !== undefined && v.length < r.min) errors[k] = `must be at least ${r.min} characters`;
        else if (r.max !== undefined && v.length > r.max) errors[k] = `must be at most ${r.max} characters`;
        else if (r.pattern && !r.pattern.test(v)) errors[k] = 'has an invalid format';
        else out[k] = v;
      }
    }
  }
  if (Object.keys(errors).length) {
    const first = Object.entries(errors)[0];
    throw new AppError(400, `${first[0]} ${first[1]}`, errors);
  }
  return out;
}
const body = (rules) => (req, res, next) => { try { req.body = check(rules, req.body || {}); next(); } catch (e) { next(e); } };
const query = (rules) => (req, res, next) => { try { req.q = check(rules, req.query || {}); next(); } catch (e) { next(e); } };
module.exports = { check, body, query, EMAIL };
