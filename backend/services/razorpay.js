const crypto = require('crypto');
const config = require('../config/env');
const { AppError } = require('../middleware/errors');

const { keyId, keySecret } = config.razorpay;
const configured = () => !!(keyId && keySecret);
const isLiveKey = () => keyId.startsWith('rzp_live');

// 'razorpay' = real Razorpay (test keys), 'simulator' = local dev-only simulator, 'unconfigured' = payments unavailable
function mode() {
  if (configured()) return 'razorpay';
  return config.isProd ? 'unconfigured' : 'simulator';
}
const simKey = () => config.jwtSecret + ':payment-simulator';
const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');
const authHeader = () => 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');

function assertUsable() {
  const m = mode();
  if (m === 'unconfigured') throw new AppError(503, 'Payments are not configured on this server.');
  if (m === 'razorpay' && isLiveKey() && !config.razorpay.allowLive) throw new AppError(503, 'Live Razorpay keys are blocked. Use Razorpay TEST keys (rzp_test_...).');
  return m;
}

async function rzp(path, opts = {}) {
  const r = await fetch(config.razorpay.baseUrl + path, { ...opts, headers: { Authorization: authHeader(), 'Content-Type': 'application/json' } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error('[razorpay]', r.status, JSON.stringify(data));
    throw new AppError(502, 'Payment gateway error. Please try again.');
  }
  return data;
}

async function createOrder({ amountPaise, receipt, notes }) {
  if (assertUsable() === 'simulator') return { id: 'order_sim_' + crypto.randomBytes(8).toString('hex'), amount: amountPaise, currency: 'INR' };
  return rzp('/orders', { method: 'POST', body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt, notes }) });
}

function verifySignature(orderId, paymentId, signature) {
  const secret = mode() === 'razorpay' ? keySecret : simKey();
  const expected = hmac(secret, `${orderId}|${paymentId}`);
  const a = Buffer.from(expected); const b = Buffer.from(String(signature || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Extra server-to-server confirmation that the payment really belongs to the order and amount.
async function confirmPayment(paymentId, orderId, amountPaise) {
  if (mode() !== 'razorpay') return true;
  const p = await rzp(`/payments/${encodeURIComponent(paymentId)}`);
  return p.order_id === orderId && Number(p.amount) === amountPaise && ['captured', 'authorized'].includes(p.status);
}

// Dev-only: behaves like the checkout success callback.
function simulatePayment(orderId) {
  if (mode() !== 'simulator') throw new AppError(404, 'Simulator is not available');
  const paymentId = 'pay_sim_' + crypto.randomBytes(8).toString('hex');
  return { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: hmac(simKey(), `${orderId}|${paymentId}`) };
}

module.exports = { mode, assertUsable, createOrder, verifySignature, confirmPayment, simulatePayment, keyId: () => keyId, isTestKey: () => keyId.startsWith('rzp_test') };
