// Plans and tag limits.
//
// A customer's tag limit = their plan's tags (or a limit you set by hand)
// + extra tags you added by hand + extra tags they bought through Stripe.
// No plan and no hand-set limit means no limit (e.g. accounts you bill manually).
// Tags over the limit keep working; the limit only stops new tags being added.
const { db } = require('./db');

// perUnit: tags for each unit of the Stripe quantity (Airbnb per property, Hotel per room).
const PLANS = {
  starter: { name: 'Reviews Starter', tags: 3 },
  pro: { name: 'Reviews Pro', tags: 10 },
  airbnb: { name: 'Airbnb Smart Tag', tags: 1, perUnit: 'property' },
  hotel: { name: 'Hotel Smart Tags', tags: 1, perUnit: 'room' },
};

// The plan you picked for them, otherwise worked out from their Stripe plan's name.
function planKey(u) {
  if (u && u.plan_key === 'none') return '';
  if (u && PLANS[u.plan_key]) return u.plan_key;
  const n = String((u && u.plan_name) || '').toLowerCase();
  if (/\bairbnb\b|\bproperty\b/.test(n)) return 'airbnb';
  if (/\bhotel\b|\brooms?\b/.test(n)) return 'hotel';
  if (/\bpro\b/.test(n)) return 'pro';
  if (/\bstarter\b/.test(n)) return 'starter';
  return '';
}

function info(u) {
  const key = planKey(u), plan = PLANS[key] || null;
  const qty = Math.max(1, Number(u && u.plan_qty) || 1);
  const planTags = plan ? plan.tags * (plan.perUnit ? qty : 1) : null;
  const base = u && u.tag_limit != null ? u.tag_limit : planTags;
  const extra = (Number(u && u.extra_tags) || 0) + (Number(u && u.stripe_extra_tags) || 0);
  const limit = base == null ? null : base + extra;
  const used = u && u.id ? db.prepare('SELECT COUNT(*) n FROM tags WHERE user_id=?').get(u.id).n : 0;
  return { key, plan, planTags, base, extra, limit, used, left: limit == null ? Infinity : Math.max(0, limit - used), over: limit != null && used > limit };
}

const label = i => i.limit == null ? `${i.used}` : `${i.used} of ${i.limit}`;

module.exports = { PLANS, planKey, info, label };
