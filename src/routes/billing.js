const express = require('express');
const { db, audit } = require('../db');
const A = require('../auth');
const { html, fmtDate } = require('../html');
const { page, csrfField } = require('../layout');
const cfg = require('../config');

const stripe = cfg.STRIPE_SECRET_KEY ? require('stripe')(cfg.STRIPE_SECRET_KEY) : null;
const r = express.Router();
const back = (res, to, msg, kind = 'ok') => res.redirect(`${to}?${kind}=${encodeURIComponent(msg)}`);

const SUB_LABEL = { active: 'Active', trialing: 'Free trial', past_due: 'Payment overdue', unpaid: 'Unpaid', canceled: 'Cancelled', incomplete: 'Awaiting first payment', incomplete_expired: 'Expired', paused: 'Paused' };

// Copy a Stripe subscription onto the user record.
function applySubscription(user, sub) {
  const item = sub.items && sub.items.data && sub.items.data[0];
  const periodEnd = sub.current_period_end || (item && item.current_period_end) || null;
  const price = item && item.price;
  const plan = (cfg.STRIPE_PRICES.find(p => price && p.id === price.id) || {}).name || (price && price.nickname) || '';
  const before = user.subscription_status;
  db.prepare('UPDATE users SET stripe_subscription_id=?, subscription_status=?, current_period_end=?, plan_name=? WHERE id=?')
    .run(sub.id, sub.status, periodEnd ? periodEnd * 1000 : null, plan, user.id);
  if (before !== sub.status) audit(null, 'subscription_status', 'user', user.id, `${before || 'none'} → ${sub.status}`);
}

async function syncFromStripe(user) {
  if (!stripe || !user.stripe_customer_id) return false;
  const subs = await stripe.subscriptions.list({ customer: user.stripe_customer_id, status: 'all', limit: 10 });
  const order = ['active', 'trialing', 'past_due', 'unpaid', 'incomplete', 'paused', 'canceled', 'incomplete_expired'];
  const best = subs.data.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status))[0];
  if (best) applySubscription(user, best);
  else db.prepare("UPDATE users SET subscription_status='', stripe_subscription_id=NULL WHERE id=?").run(user.id);
  return true;
}

// ---------- customer billing page ----------
r.get('/app/billing', A.requireLogin, (req, res) => {
  const u = req.user, a = A.access(u);
  const subActive = ['active', 'trialing', 'past_due', 'unpaid'].includes(u.subscription_status);
  res.send(page(req, 'Billing', html`<div class="top"><div><h1>Billing</h1><p class="sub">Your subscription keeps your tags and pages live.</p></div></div>
  <div class="grid g2"><div class="card"><h2>Status</h2>
    <p><span class="badge ${a.ok ? (a.reason === 'grace' ? 'b-warn' : 'b-ok') : 'b-bad'}">${A.ACCESS_LABEL[a.reason]}</span></p>
    ${u.plan_name ? html`<p>Plan: <b>${u.plan_name}</b></p>` : ''}
    ${u.subscription_status ? html`<p>Subscription: <b>${SUB_LABEL[u.subscription_status] || u.subscription_status}</b>${u.current_period_end ? html` · ${u.subscription_status === 'canceled' ? 'ended' : 'renews'} ${fmtDate(u.current_period_end)}` : ''}</p>` : ''}
    ${u.billing_exempt ? html`<p class="hint">Your account is billed separately by our team, so there's nothing to do here.</p>` : ''}
    ${stripe && u.stripe_customer_id ? html`<form method="post" action="/app/billing/portal">${csrfField(req)}<button class="btn">Manage card, invoices &amp; plan</button></form>` : ''}
  </div>
  ${!u.billing_exempt && !subActive ? html`<div class="card"><h2>Choose a plan</h2>
    ${stripe && cfg.STRIPE_PRICES.length ? html`<form method="post" action="/app/billing/checkout">${csrfField(req)}
      ${cfg.STRIPE_PRICES.map((p, i) => html`<label class="check f"><input type="radio" name="price" value="${p.id}" ${i ? '' : 'checked'}><span><b>${p.name}</b></span></label>`)}
      <button class="btn">Continue to secure payment</button><p class="hint" style="margin-top:10px">Payments are handled by Stripe. We never see your card details.</p></form>`
      : html`<p>Online payment isn't set up yet. Contact us${cfg.SUPPORT_EMAIL ? html` at <b>${cfg.SUPPORT_EMAIL}</b>` : ''} to activate your account.</p>`}
  </div>` : ''}</div>`));
});

r.post('/app/billing/checkout', A.requireLogin, async (req, res) => {
  if (!stripe) return back(res, '/app/billing', 'Billing is not set up yet.', 'err');
  const price = cfg.STRIPE_PRICES.find(p => p.id === req.body.price);
  if (!price) return back(res, '/app/billing', 'Choose a plan.', 'err');
  try {
    let u = req.user;
    if (!u.stripe_customer_id) {
      const c = await stripe.customers.create({ email: u.email, name: u.business_name || u.name, metadata: { user_id: String(u.id) } });
      db.prepare('UPDATE users SET stripe_customer_id=? WHERE id=?').run(c.id, u.id);
      u = { ...u, stripe_customer_id: c.id };
    }
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription', customer: u.stripe_customer_id, client_reference_id: String(u.id),
      line_items: [{ price: price.id, quantity: 1 }],
      success_url: `${cfg.BASE_URL}/app/billing?ok=${encodeURIComponent('Thanks! Your subscription is being activated.')}`,
      cancel_url: `${cfg.BASE_URL}/app/billing`,
      allow_promotion_codes: true,
      subscription_data: { metadata: { user_id: String(u.id) } },
    });
    res.redirect(303, session.url);
  } catch (e) {
    console.error('Stripe checkout error:', e.message);
    back(res, '/app/billing', "We couldn't start checkout. Please try again or contact us.", 'err');
  }
});

r.post('/app/billing/portal', A.requireLogin, async (req, res) => {
  if (!stripe || !req.user.stripe_customer_id) return back(res, '/app/billing', 'Billing is not set up for this account.', 'err');
  try {
    const s = await stripe.billingPortal.sessions.create({ customer: req.user.stripe_customer_id, return_url: `${cfg.BASE_URL}/app/billing` });
    res.redirect(303, s.url);
  } catch (e) {
    console.error('Stripe portal error:', e.message);
    back(res, '/app/billing', "We couldn't open the billing portal. Please try again.", 'err');
  }
});

// ---------- webhook (mounted with a raw body parser in server.js) ----------
async function webhook(req, res) {
  if (!stripe || !cfg.STRIPE_WEBHOOK_SECRET) return res.status(400).send('Stripe not configured');
  let event;
  try { event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], cfg.STRIPE_WEBHOOK_SECRET); }
  catch (e) { return res.status(400).send(`Webhook signature error: ${e.message}`); }
  if (db.prepare('SELECT 1 FROM stripe_events WHERE id=?').get(event.id)) return res.json({ received: true, duplicate: true });

  const o = event.data.object;
  const byCustomer = id => id ? db.prepare('SELECT * FROM users WHERE stripe_customer_id=?').get(id) : null;
  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const userId = Number(o.client_reference_id);
        const u = db.prepare('SELECT * FROM users WHERE id=?').get(userId);
        if (u && o.customer) {
          if (!u.stripe_customer_id) db.prepare('UPDATE users SET stripe_customer_id=? WHERE id=?').run(o.customer, u.id);
          if (o.subscription) {
            const sub = typeof o.subscription === 'string' ? await stripe.subscriptions.retrieve(o.subscription) : o.subscription;
            applySubscription(db.prepare('SELECT * FROM users WHERE id=?').get(u.id), sub);
          }
          audit(u.id, 'checkout_completed', 'user', u.id);
        }
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
      case 'customer.subscription.paused':
      case 'customer.subscription.resumed': {
        const u = byCustomer(o.customer);
        if (u) applySubscription(u, o);
        break;
      }
      case 'invoice.payment_failed': {
        const u = byCustomer(o.customer);
        if (u) audit(null, 'payment_failed', 'user', u.id, `Invoice ${o.id}`);
        break;
      }
      case 'invoice.paid': {
        const u = byCustomer(o.customer);
        if (u) audit(null, 'payment_received', 'user', u.id, `Invoice ${o.id}`);
        break;
      }
    }
    db.prepare('INSERT INTO stripe_events (id, ts) VALUES (?,?)').run(event.id, Date.now());
    res.json({ received: true });
  } catch (e) {
    console.error('Webhook handling error:', e.message);
    res.status(500).send('Webhook handler failed');
  }
}

module.exports = { router: r, webhook, syncFromStripe, stripeEnabled: () => !!stripe, SUB_LABEL };
