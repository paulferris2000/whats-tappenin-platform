const express = require('express');
const { db, audit } = require('../db');
const A = require('../auth');
const { html, fmtDate } = require('../html');
const { page, csrfField } = require('../layout');
const cfg = require('../config');

let stripe = cfg.STRIPE_SECRET_KEY ? require('stripe')(cfg.STRIPE_SECRET_KEY) : null;
const Plans = require('../plans');
const isExtra = price => !!price && cfg.STRIPE_EXTRA_TAG_PRICES.includes(price.id || price);
const r = express.Router();
const back = (res, to, msg, kind = 'ok') => res.redirect(`${to}?${kind}=${encodeURIComponent(msg)}`);

const SUB_LABEL = { active: 'Active', trialing: 'Free trial', past_due: 'Payment overdue', unpaid: 'Unpaid', canceled: 'Cancelled', incomplete: 'Awaiting first payment', incomplete_expired: 'Expired', paused: 'Paused' };

// Copy a Stripe subscription onto the user record.
function applySubscription(user, sub) {
  const items = (sub.items && sub.items.data) || [];
  const item = items.find(i => !isExtra(i.price)) || items[0];
  const extras = items.filter(i => isExtra(i.price)).reduce((n, i) => n + (i.quantity || 0), 0);
  const periodEnd = sub.current_period_end || (item && item.current_period_end) || null;
  const price = item && item.price;
  const plan = (cfg.STRIPE_PRICES.find(p => price && p.id === price.id) || {}).name || (price && price.nickname) || '';
  const before = user.subscription_status;
  db.prepare('UPDATE users SET stripe_subscription_id=?, subscription_status=?, current_period_end=?, plan_name=?, plan_qty=?, stripe_extra_tags=? WHERE id=?')
    .run(sub.id, sub.status, periodEnd ? periodEnd * 1000 : null, plan, Math.max(1, (item && item.quantity) || 1), sub.status === 'canceled' ? 0 : extras, user.id);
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

// ---------- tags on the plan, and buying extra ones ----------
const canBuyTags = (u, subActive) => !!(stripe && cfg.STRIPE_EXTRA_TAG_PRICES.length && subActive && u.stripe_subscription_id && !u.billing_exempt);
function planCard(req, u, subActive) {
  const i = Plans.info(u);
  const name = i.plan ? i.plan.name : u.billing_exempt ? 'Set up by our team' : u.plan_name ? u.plan_name : 'No plan yet';
  const what = i.plan ? (i.plan.custom ? 'Tailored to your business' : `${i.plan.tags} tag${i.plan.tags === 1 ? '' : 's'} included`) : '';
  const pct = i.limit ? Math.min(100, Math.round(i.used / i.limit * 100)) : 0;
  return html`<style>.pl-row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line,#ECEBE3)}.pl-row b{font-size:18px}.pl-row.tot{border:0}.pl-row small{font-size:12.5px}</style>
  <div class="card" id="your-plan"><h2>Your plan</h2>
    <p style="font-size:22px;font-weight:800;margin:6px 0 2px">${name}</p>
    ${what ? html`<p class="hint" style="margin:0">${what}</p>` : ''}
    ${i.limit == null ? html`<div class="pl-row"><span>Tags</span><b>${i.used}</b></div>` : (() => {
      // Tags past the plan's own count are shown as extra tags, never as "4 of 3".
      const incl = i.base, inclUsed = Math.min(i.used, incl), extraUsed = i.used - inclUsed;
      const extra = Math.max(i.extra, extraUsed), total = incl + extra, free = total - i.used;
      return html`<div style="margin-top:16px">
        <div class="pl-row"><span>Included tags<br><small class="hint">part of your plan</small></span><b>${incl}</b></div>
        <div class="pl-row"><span>Extra tags<br><small class="hint">added on top of your plan</small></span><b>${extra}</b></div>
        <div class="pl-row tot"><span>Total tags</span><b>${total}</b></div></div>
        <div role="img" aria-label="${i.used} of ${total} tags in use" style="display:flex;height:10px;border-radius:99px;background:var(--line,#ECEBE3);overflow:hidden;margin-top:12px">
          <div style="width:${total ? inclUsed / total * 100 : 0}%;background:#141414"></div><div style="width:${total ? extraUsed / total * 100 : 0}%;background:#6B6B60"></div></div>
        <p class="hint" style="margin-top:8px">${i.used} in use${free > 0 ? ` · you can add ${free} more` : " · they're all in use"}</p>`;
    })()}
    ${i.limit == null ? '' : canBuyTags(u, subActive) ? html`<details class="box" id="add-tags" ${req.query.add ? 'open' : ''} style="margin-top:12px"><summary>Add more tags</summary>
      <form method="post" action="/app/billing/extra-tags" class="row" style="margin-top:10px;gap:10px">${csrfField(req)}
        <label for="xq">How many?</label><input id="xq" name="qty" type="number" min="1" max="20" value="1" style="width:80px" required>
        <button class="btn sm">Add to my plan</button></form>
      <p class="hint" style="margin-top:8px">Each extra tag is added to your subscription${cfg.STRIPE_TAG_SETUP_PRICE ? ', plus a one-off charge for the tag itself' : ''}. You pay a part-month for the rest of this billing period, charged to your card on file. We'll post your new tags out.</p></details>`
      : html`<p class="hint" style="margin-top:12px">Need more tags? Email <a href="mailto:${cfg.SUPPORT_EMAIL}">${cfg.SUPPORT_EMAIL}</a> and we'll add them.</p>`}
  </div>`;
}

// ---------- customer plan & billing page ----------
r.get('/app/billing', A.requireLogin, (req, res) => {
  const u = req.user, a = A.access(u);
  const subActive = ['active', 'trialing', 'past_due', 'unpaid'].includes(u.subscription_status);
  res.send(page(req, 'Plan & billing', html`<div class="top"><div><h1>Plan &amp; billing</h1><p class="sub">Your plan, your tags and your payments. Your subscription keeps your tags and pages live.</p></div></div>
  <div class="grid g2">${planCard(req, u, subActive)}
  <div class="card"><h2>Billing</h2>
    <p><span class="badge ${a.ok ? (a.reason === 'grace' ? 'b-warn' : 'b-ok') : 'b-bad'}">${A.ACCESS_LABEL[a.reason]}</span></p>
    ${u.plan_name ? html`<p>Payment plan: <b>${u.plan_name}</b></p>` : ''}
    ${u.subscription_status ? html`<p>Subscription: <b>${SUB_LABEL[u.subscription_status] || u.subscription_status}</b>${u.current_period_end ? html` · ${u.subscription_status === 'canceled' ? 'ended' : 'renews'} ${fmtDate(u.current_period_end)}` : ''}</p>` : ''}
    ${u.billing_exempt ? html`<p class="hint">Your account is billed separately by our team, so there's nothing to do here.</p>` : ''}
    ${stripe && u.stripe_customer_id ? html`<form method="post" action="/app/billing/portal">${csrfField(req)}<button class="btn">Manage card, invoices &amp; plan</button></form>` : ''}
  </div>
  ${!u.billing_exempt && !subActive ? html`<div class="card"><h2>Choose a plan</h2>
    ${stripe && cfg.STRIPE_PRICES.length ? html`<form method="post" action="/app/billing/checkout">${csrfField(req)}
      ${cfg.STRIPE_PRICES.map((p, i) => html`<label class="check f"><input type="radio" name="price" value="${p.id}" ${i ? '' : 'checked'}><span><b>${p.name}</b></span></label>`)}
      <p class="hint">Need more than ${Plans.PLANS.pro_plus.tags} tags? Ask about <b>Enterprise</b>: email <a href="mailto:${cfg.SUPPORT_EMAIL}">${cfg.SUPPORT_EMAIL}</a>.</p>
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

r.post('/app/billing/extra-tags', A.requireLogin, async (req, res) => {
  const u = req.user;
  const subActive = ['active', 'trialing', 'past_due', 'unpaid'].includes(u.subscription_status);
  if (!canBuyTags(u, subActive)) return back(res, '/app/billing', `To add tags, email ${cfg.SUPPORT_EMAIL}.`, 'err');
  const qty = Math.trunc(Number(req.body.qty));
  if (!(qty >= 1 && qty <= 20)) return back(res, '/app/billing', 'Choose between 1 and 20 tags.', 'err');
  try {
    const sub = await stripe.subscriptions.retrieve(u.stripe_subscription_id);
    const items = sub.items.data, planItem = items.find(i => !isExtra(i.price)) || items[0];
    const interval = planItem && planItem.price && planItem.price.recurring && planItem.price.recurring.interval;
    const existing = items.find(i => isExtra(i.price));
    let priceId = existing && existing.price.id;
    if (!priceId) {
      for (const id of cfg.STRIPE_EXTRA_TAG_PRICES) {
        const p = await stripe.prices.retrieve(id);
        if (p.recurring && p.recurring.interval === interval) { priceId = p.id; break; }
      }
    }
    if (!priceId) return back(res, '/app/billing', `Extra tags can't be added to this plan online yet. Email ${cfg.SUPPORT_EMAIL} and we'll sort it.`, 'err');
    const updated = await stripe.subscriptions.update(sub.id, {
      items: [existing ? { id: existing.id, quantity: (existing.quantity || 0) + qty } : { price: priceId, quantity: qty }],
      proration_behavior: 'always_invoice',
      payment_behavior: 'error_if_incomplete',
      ...(cfg.STRIPE_TAG_SETUP_PRICE ? { add_invoice_items: [{ price: cfg.STRIPE_TAG_SETUP_PRICE, quantity: qty }] } : {}),
    });
    applySubscription(db.prepare('SELECT * FROM users WHERE id=?').get(u.id), updated);
    db.prepare('UPDATE users SET tags_to_post=tags_to_post+? WHERE id=?').run(qty, u.id);
    audit(u.id, 'extra_tags_bought', 'user', u.id, String(qty));
    const mail = require('../mail');
    if (mail.enabled()) {
      const who = u.business_name || u.name || u.email;
      mail.send(cfg.ENQUIRY_TO, `${who} bought ${qty} extra tag${qty > 1 ? 's' : ''}`,
        `${who} (${u.email}) just added ${qty} extra tag${qty > 1 ? 's' : ''} to their plan.\n\nPlease post ${qty > 1 ? 'them' : 'it'} out, then mark it done on their page:\n${cfg.BASE_URL}/admin/customers/${u.id}`).catch(() => {});
    }
    back(res, '/app/billing', `Done! ${qty} extra tag${qty > 1 ? 's have' : ' has'} been added to your plan. We'll post ${qty > 1 ? 'them' : 'it'} out to you.`);
  } catch (e) {
    console.error('Stripe extra tags error:', e.message);
    back(res, '/app/billing', "We couldn't add the tags. Your card may have been declined. Check it under Manage card, or contact us.", 'err');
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

module.exports = { router: r, webhook, syncFromStripe, applySubscription, stripeEnabled: () => !!stripe, SUB_LABEL, _setStripe: s => { stripe = s; } };
