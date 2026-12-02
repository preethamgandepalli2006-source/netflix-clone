const { db } = require('../config/db');
const { AppError } = require('../middleware/errors');
const sub = require('../models/subscription');
const rzp = require('../services/razorpay');

const publicPlan = (p) => ({ code: p.code, name: p.name, tier: p.tier, priceMonthly: p.price_monthly, priceYearly: p.price_yearly, maxQuality: p.max_quality, screens: p.screens, features: JSON.parse(p.features_json || '[]') });
exports.plans = (req, res) => res.json({ plans: db.prepare('SELECT * FROM plans WHERE active=1 ORDER BY sort_order,tier').all().map(publicPlan) });

exports.mySubscription = (req, res) => {
  const ent = sub.entitlements(req.user); const s = ent.subscription;
  const plan = db.prepare('SELECT * FROM plans WHERE code=?').get(ent.planCode);
  res.json({
    plan: plan && publicPlan(plan), tier: ent.tier,
    subscription: s && { id: s.id, status: s.status, billingCycle: s.billing_cycle, startAt: s.start_at, endAt: s.end_at, autoRenew: !!s.auto_renew, cancelledAt: s.cancelled_at },
  });
};

exports.cancel = (req, res) => {
  const s = sub.activeSubscription(req.user.id);
  if (!s || s.status !== 'active') throw new AppError(400, 'There is no active subscription to cancel');
  db.prepare("UPDATE subscriptions SET status='cancelled', auto_renew=0, cancelled_at=datetime('now') WHERE id=?").run(s.id);
  sub.notify(req.user.id, 'Subscription cancelled', `You can keep watching until ${s.end_at.slice(0, 10)}.`, '/subscription');
  res.json({ ok: true, endsAt: s.end_at });
};
exports.resume = (req, res) => {
  const s = sub.activeSubscription(req.user.id);
  if (!s || s.status !== 'cancelled') throw new AppError(400, 'There is no cancelled subscription to resume');
  db.prepare("UPDATE subscriptions SET status='active', auto_renew=1, cancelled_at=NULL WHERE id=?").run(s.id);
  res.json({ ok: true });
};
exports.setAutoRenew = (req, res) => {
  const s = sub.activeSubscription(req.user.id);
  if (!s) throw new AppError(400, 'No active subscription');
  db.prepare('UPDATE subscriptions SET auto_renew=? WHERE id=?').run(req.body.enabled ? 1 : 0, s.id);
  res.json({ ok: true });
};

// ---- Payments ----
exports.config = (req, res) => res.json({ mode: rzp.mode(), keyId: rzp.mode() === 'razorpay' ? rzp.keyId() : null, testMode: rzp.mode() !== 'razorpay' || rzp.isTestKey() });

exports.createOrder = async (req, res) => {
  const plan = db.prepare("SELECT * FROM plans WHERE code=? AND active=1").get(req.body.planCode);
  if (!plan || plan.tier === 0) throw new AppError(400, 'Choose a paid plan');
  const cycle = req.body.cycle;
  const amount = cycle === 'yearly' ? plan.price_yearly : plan.price_monthly;
  if (!amount) throw new AppError(400, 'This billing option is not available for the selected plan');
  rzp.assertUsable();
  const ins = db.prepare("INSERT INTO payments (user_id,plan_id,amount,billing_cycle,status,provider,is_test) VALUES (?,?,?,?, 'created', ?, 1)")
    .run(req.user.id, plan.id, amount, cycle, rzp.mode() === 'razorpay' ? 'razorpay' : 'simulator');
  const payId = Number(ins.lastInsertRowid);
  try {
    const order = await rzp.createOrder({ amountPaise: amount * 100, receipt: `rcpt_${payId}`, notes: { user_id: String(req.user.id), plan: plan.code, cycle } });
    db.prepare('UPDATE payments SET provider_order_id=? WHERE id=?').run(order.id, payId);
    res.status(201).json({ orderId: order.id, amount: amount * 100, currency: 'INR', keyId: rzp.mode() === 'razorpay' ? rzp.keyId() : null, mode: rzp.mode(), plan: publicPlan(plan), cycle, user: { name: req.user.name, email: req.user.email } });
  } catch (e) { db.prepare("UPDATE payments SET status='failed' WHERE id=?").run(payId); throw e; }
};

exports.simulate = (req, res) => {
  const p = db.prepare("SELECT * FROM payments WHERE provider_order_id=? AND user_id=? AND status='created'").get(req.body.orderId, req.user.id);
  if (!p) throw new AppError(404, 'Order not found');
  res.json(rzp.simulatePayment(p.provider_order_id));
};

exports.verify = async (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body;
  const p = db.prepare('SELECT * FROM payments WHERE provider_order_id=? AND user_id=?').get(orderId, req.user.id);
  if (!p) throw new AppError(404, 'Order not found');
  if (p.status === 'paid') return res.json({ ok: true, alreadyProcessed: true });
  if (p.status !== 'created') throw new AppError(400, 'This payment can no longer be verified');
  if (!rzp.verifySignature(orderId, paymentId, signature)) {
    db.prepare("UPDATE payments SET status='failed' WHERE id=?").run(p.id);
    throw new AppError(400, 'Payment verification failed');
  }
  if (!(await rzp.confirmPayment(paymentId, orderId, p.amount * 100))) {
    db.prepare("UPDATE payments SET status='failed' WHERE id=?").run(p.id);
    throw new AppError(400, 'Payment could not be confirmed with the gateway');
  }
  const plan = db.prepare('SELECT * FROM plans WHERE id=?').get(p.plan_id);
  const subId = sub.activate(req.user.id, plan, p.billing_cycle);
  db.prepare("UPDATE payments SET status='paid', provider_payment_id=?, subscription_id=?, paid_at=datetime('now') WHERE id=?").run(paymentId, subId, p.id);
  res.json({ ok: true, plan: publicPlan(plan) });
};

exports.markFailed = (req, res) => {
  db.prepare("UPDATE payments SET status='failed' WHERE provider_order_id=? AND user_id=? AND status='created'").run(req.body.orderId, req.user.id);
  res.json({ ok: true });
};

exports.history = (req, res) => res.json({
  payments: db.prepare(`SELECT p.id, p.amount, p.currency, p.status, p.billing_cycle billingCycle, p.provider, p.provider_order_id orderId, p.provider_payment_id paymentId, p.is_test isTest, p.created_at createdAt, p.paid_at paidAt, pl.name planName
    FROM payments p JOIN plans pl ON pl.id=p.plan_id WHERE p.user_id=? ORDER BY p.id DESC LIMIT 100`).all(req.user.id).map((r) => ({ ...r, isTest: !!r.isTest })),
});
