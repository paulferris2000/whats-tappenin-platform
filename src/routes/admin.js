const express = require('express');
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');
const { db, audit } = require('../db');
const A = require('../auth');
const { html, raw, esc, num, fmtDate, fmtDateTime } = require('../html');
const { page, csrfField } = require('../layout');
const { barChart, change, DAY } = require('../charts');
const stats = require('../stats');
const { dashboardBody, wentCard, tagUrl, upload, imageExt, wantsJson, savePhoto, removePhoto } = require('./app');
const P = require('../pages');
const D = require('../design');
const TT = require('../tagtypes');
const Pd = require('../period');
const crypto = require('crypto');
const billing = require('./billing');
const mail = require('../mail');
const reviews = require('../reviews');
const cfg = require('../config');
const Ref = require('../referral');

const r = express.Router();
r.use(A.requireAdmin);
const adm = (req, title, body) => page(req, title, body, { area: 'admin' });
const back = (res, to, msg, kind = 'ok') => res.redirect(`${to}${to.includes('?') ? '&' : '?'}${kind}=${encodeURIComponent(msg)}`);

const badge = u => {
  const a = A.access(u);
  const cls = a.ok ? (a.reason === 'grace' ? 'b-warn' : 'b-ok') : (a.reason === 'cancelled' ? 'b-mute' : a.reason === 'no_subscription' ? 'b-warn' : 'b-bad');
  return html`<span class="badge ${cls}">${A.ACCESS_LABEL[a.reason]}</span>`;
};

// ---------- overview ----------
r.get('/', (req, res) => {
  const customers = db.prepare("SELECT * FROM users WHERE role='customer'").all();
  const groups = { live: 0, grace: 0, unpaid: 0, frozen: 0, cancelled: 0, waiting: 0 };
  customers.forEach(u => {
    const a = A.access(u).reason;
    if (a === 'paid' || a === 'exempt') groups.live++; else if (a === 'grace') groups.grace++;
    else if (a === 'unpaid') groups.unpaid++; else if (a === 'frozen') groups.frozen++;
    else if (a === 'cancelled') groups.cancelled++; else groups.waiting++;
  });
  const firstAll = stats.firstTap(null), period = Pd.fromQuery(req.query, { earliest: firstAll });
  const s = stats.summary(null, period);
  const tagsT = db.prepare('SELECT COUNT(*) n, SUM(user_id IS NOT NULL) assigned FROM tags').get();
  const since = Date.now() - 30 * DAY;
  const top = db.prepare(`SELECT u.id, u.name, u.business_name, u.email, COUNT(t.id) taps FROM taps t JOIN users u ON u.id=t.user_id WHERE t.ts>=? AND t.ts<? GROUP BY u.id ORDER BY taps DESC LIMIT 8`).all(period.start, period.end);
  const newCustomers = db.prepare("SELECT COUNT(*) n FROM users WHERE role='customer' AND created_at>=?").get(since).n;
  const attention = customers.filter(u => ['grace', 'unpaid'].includes(A.access(u).reason)).slice(0, 10);
  const vs = Pd.vsText(period), tc = period.allTime ? { cls: 'flat', text: 'all time' } : change(s.taps, s.tapsPrev, vs), rc = period.allTime ? { cls: 'flat', text: 'all time' } : change(s.reviewClicks, s.reviewClicksPrev, vs);
  res.send(adm(req, 'Overview', html`<div class="top"><div><h1>Master dashboard</h1><p class="sub">Everything across all customers.</p></div>
    <div class="row"><a class="btn ghost" href="/admin/tags/new">Create tags</a><a class="btn" href="/admin/customers/new">Add customer</a></div></div>
  ${Pd.bar(period, '/admin', firstAll)}
  <div class="card row" style="justify-content:space-between;gap:12px"><div><h2>Monthly report email</h2><p class="hint" style="margin:4px 0 0">Customers get this on the 1st of each month. See what it looks like with sample numbers.</p></div>
    <div class="row"><a class="btn sm ghost" href="/admin/report-sample" target="_blank" rel="noopener">Preview</a>
    <form method="post" action="/admin/report-sample">${csrfField(req)}<button class="btn sm">Email a sample to ${cfg.ENQUIRY_TO}</button></form></div></div>
  <div class="grid g4" style="margin-bottom:18px">
    <div class="stat"><div class="l">Live customers</div><div class="v">${num(groups.live)}</div><div class="d flat">+${num(newCustomers)} new sign-ups this month</div></div>
    <div class="stat"><div class="l">Total taps · ${period.label}</div><div class="v">${num(s.taps)}</div><div class="d ${tc.cls}">${tc.text}</div></div>
    <div class="stat"><div class="l">Review clicks · ${period.label}</div><div class="v">${num(s.reviewClicks)}</div><div class="d ${rc.cls}">${rc.text}</div></div>
    <div class="stat"><div class="l">Tags in use</div><div class="v">${num(tagsT.assigned || 0)}</div><div class="d flat">${num((tagsT.n || 0) - (tagsT.assigned || 0))} unassigned in stock</div></div>
  </div>
  <div class="card"><h2>Taps and review clicks across all customers</h2>${barChart(s.tapSeries, { second: s.clickSeries, name: 'Taps', name2: 'Review clicks', detail: stats.breakdown(null, period) })}<p class="hint" style="margin:6px 0 0">Hover over a day (or tap it on a phone) to see where its taps came from.</p></div>
  ${wentCard(stats.whereWent({ from: period.start, to: period.end }), period.allTime ? 'all time' : period.label.toLowerCase(), { title: 'Where people went after tapping, all customers' })}
  <div class="grid g2">
    <div class="card"><h2>Customer accounts</h2><table><tbody>
      <tr><td>Live</td><td class="n"><b>${groups.live}</b></td></tr>
      <tr><td>Payment overdue (grace period)</td><td class="n"><b>${groups.grace}</b></td></tr>
      <tr><td>Frozen: unpaid</td><td class="n"><b>${groups.unpaid}</b></td></tr>
      <tr><td>Frozen manually</td><td class="n"><b>${groups.frozen}</b></td></tr>
      <tr><td>Awaiting subscription</td><td class="n"><b>${groups.waiting}</b></td></tr>
      <tr><td>Cancelled</td><td class="n"><b>${groups.cancelled}</b></td></tr></tbody></table></div>
    <div class="card"><h2>Most tapped customers</h2>${top.length ? html`<table><tbody>${top.map(t => html`<tr><td><a href="/admin/customers/${t.id}">${t.business_name || t.name || t.email}</a></td><td class="n"><b>${num(t.taps)}</b> taps</td></tr>`)}</tbody></table>` : html`<p class="hint">No taps yet.</p>`}</div>
  </div>
  <div class="card"><h2>Needs attention</h2>${attention.length ? html`<table><tbody>${attention.map(u => html`<tr><td><a href="/admin/customers/${u.id}">${u.business_name || u.name || u.email}</a></td><td>${badge(u)}</td><td>${u.current_period_end ? 'Period ended ' + fmtDate(u.current_period_end) : ''}</td></tr>`)}</tbody></table>` : html`<p class="hint">No overdue accounts.</p>`}</div>`));
});

// ---------- customers ----------
r.get('/customers', (req, res) => {
  const q = A.clip(req.query.q, 100), f = String(req.query.f || ''), ref = Ref.slug(req.query.ref);
  const since = Date.now() - 30 * DAY;
  let rows = db.prepare(`SELECT u.*, (SELECT COUNT(*) FROM tags t WHERE t.user_id=u.id) tags, (SELECT COUNT(*) FROM taps x WHERE x.user_id=u.id AND x.ts>=?) taps30
    FROM users u WHERE role='customer' AND (?='' OR u.email LIKE ? OR u.name LIKE ? OR u.business_name LIKE ?) ORDER BY u.created_at DESC`)
    .all(since, q, `%${q}%`, `%${q}%`, `%${q}%`);
  const map = { live: ['paid', 'exempt'], overdue: ['grace', 'unpaid'], frozen: ['frozen'], waiting: ['no_subscription'], cancelled: ['cancelled'] };
  if (map[f]) rows = rows.filter(u => map[f].includes(A.access(u).reason));
  if (ref) rows = rows.filter(u => u.referred_by === ref);
  const tab = (k, l) => html`<a class="${f === k ? 'on' : ''}" href="/admin/customers?f=${k}${q ? '&q=' + encodeURIComponent(q) : ''}">${l}</a>`;
  res.send(adm(req, 'Customers', html`<div class="top"><div><h1>Customers</h1><p class="sub">${rows.length} shown</p></div><a class="btn" href="/admin/customers/new">Add customer</a></div>
  ${ref ? html`<div class="flash ok">Showing customers referred by <b>${Ref.name(ref)}</b>. <a href="/admin/customers">Show everyone</a></div>` : ''}
  <form class="row" style="margin-bottom:14px" method="get"><input type="search" name="q" value="${q}" placeholder="Search name, business or email" style="max-width:360px" aria-label="Search">${f ? html`<input type="hidden" name="f" value="${f}">` : ''}${ref ? html`<input type="hidden" name="ref" value="${ref}">` : ''}<button class="btn ghost">Search</button></form>
  <nav class="tabs">${tab('', 'All')}${tab('live', 'Live')}${tab('overdue', 'Overdue / unpaid')}${tab('frozen', 'Frozen')}${tab('waiting', 'Awaiting subscription')}${tab('cancelled', 'Cancelled')}</nav>
  <div class="card">${rows.length ? html`<div class="scroll"><table><thead><tr><th>Customer</th><th>Status</th><th>Plan</th><th class="n">Tags</th><th class="n">Taps (30d)</th><th>Can activate tags</th><th class="sm-hide">Joined</th></tr></thead><tbody>
  ${rows.map(u => html`<tr><td><a href="/admin/customers/${u.id}"><b>${u.business_name || u.name || '(no name)'}</b></a><br><span class="hint">${u.email}</span>${u.referred_by ? html`<br><span class="badge b-mute">via ${Ref.name(u.referred_by)}</span>` : ''}</td><td>${badge(u)}</td>
    <td>${u.billing_exempt ? 'Billed manually' : u.plan_name || (u.subscription_status ? billing.SUB_LABEL[u.subscription_status] : '–')}</td><td class="n">${(() => { const i = require('../plans').info(u); return html`${Plans_label(i)}${i.over ? html` <span class="badge b-bad">over</span>` : ''}${u.tags_to_post ? html` <span class="badge b-warn">to post</span>` : ''}`; })()}</td><td class="n">${num(u.taps30)}</td><td>${require('../settings').canActivate(u) ? html`<span class="badge b-ok">Yes</span>` : html`<span class="badge b-mute">No</span>`}${u.self_activation == null ? html` <span class="hint">default</span>` : ''}</td><td>${fmtDate(u.created_at)}</td></tr>`)}
  </tbody></table></div>` : html`<div class="empty">No customers found.</div>`}</div>`));
});

r.get('/customers/new', (req, res) => {
  const e = req.query.enquiry ? db.prepare('SELECT * FROM enquiries WHERE id=?').get(Number(req.query.enquiry)) : null;
  const v = e || {};
  res.send(adm(req, 'Add customer', html`<div class="top"><h1>Add a customer</h1></div>
  ${e ? html`<div class="flash ok">Filled in from ${e.name}'s enquiry${e.referred_by ? html`, referred by <b>${Ref.name(e.referred_by)}</b>` : ''}. It'll be marked "Became a customer".</div>` : ''}
  <div class="card" style="max-width:640px"><form method="post" action="/admin/customers/new">${csrfField(req)}${e ? html`<input type="hidden" name="enquiry_id" value="${e.id}">` : ''}<div class="fgrid">
    <div class="f"><label for="n">Name</label><input id="n" name="name" value="${v.name || ''}" required></div>
    <div class="f"><label for="b">Business name</label><input id="b" name="business_name" value="${v.business_name || ''}" required maxlength="120"></div>
    <div class="f"><label for="e">Email</label><input id="e" type="email" name="email" value="${v.email || ''}" required></div>
    <div class="f"><label for="p">Phone <span class="hint">optional</span></label><input id="p" type="tel" name="phone" value="${v.phone || ''}"></div>
    <div class="f"><label for="rb">Referred by <span class="hint">optional</span></label>${salesSelect('rb', v.referred_by)}</div>
    <div class="f full"><span class="lbl" style="font-weight:700;font-size:14px;display:block;margin-bottom:6px">Assign tags <span class="hint">optional: search and tick, or type codes below</span></span>${tagPicker()}
      <input id="tg" name="tags" placeholder="…or type codes, e.g. 7K3QX9B, 9PQ2M4D" style="margin-top:8px" aria-label="Tag codes"></div>
    <div class="f full"><span class="lbl" style="font-weight:700;font-size:14px;display:block;margin-bottom:2px">Review page <span class="hint">optional: add a link and we'll build their review page and point the tags above at it</span></span></div>
    <div class="f full"><label for="gu">Google review link</label><input id="gu" name="google_url" placeholder="https://g.page/r/…/review"></div>
    <div class="f full"><label for="tu">Tripadvisor review link <span class="hint">optional</span></label><input id="tu" name="tripadvisor_url" placeholder="https://www.tripadvisor.co.uk/UserReviewEdit-…"></div>
    <label class="check f full"><input type="checkbox" name="billing_exempt" value="1"><span>Free pilot / billed manually (tags work without a Stripe subscription)</span></label>
  </div><button class="btn">Create customer</button></form></div>`));
});

// Searchable list of unassigned tags (ticked ones are submitted as tag_codes).
function tagPicker() {
  const free = db.prepare('SELECT code, product, batch, created_at FROM tags WHERE user_id IS NULL ORDER BY id DESC LIMIT 500').all();
  if (!free.length) return html`<p class="hint">No unassigned tags in stock. <a href="/admin/tags/new">Create some</a>.</p>`;
  return html`<div class="picker"><input type="search" data-filter placeholder="Search ${free.length} unassigned tags by code, product or batch" aria-label="Search unassigned tags">
    <div class="pick-list">${free.map(t => html`<label class="check pick" data-filter-item="${(t.code + ' ' + t.product + ' ' + t.batch).toLowerCase()}"><input type="checkbox" name="tag_codes" value="${t.code}"><span><b class="mono">${t.code}</b> <span class="hint">${t.product}${t.batch ? ' · ' + t.batch : ''}</span></span></label>`)}
    <p class="hint pick-none" hidden>No tags match that search.</p></div></div>`;
}

// Admin can go over a customer's tag limit, but gets told.
const Plans_label = i => require('../plans').label(i);
function overNote(userId) {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(userId); if (!u) return '';
  const i = require('../plans').info(u);
  return i.over ? ` Heads up: they now have ${i.used} tags, over their limit of ${i.limit}. Change it under "Plan and tags" on their page.` : '';
}

function assignCodes(userId, text, actorId, picked = []) {
  const codes = [].concat(picked || []).concat(String(text || '').split(/[\s,;]+/)).join(' ').toUpperCase().split(/[\s,;]+/).map(c => c.replace(/[^0-9A-Z]/g, '')).filter(Boolean).slice(0, 500);
  let ok = 0; const bad = [];
  for (const c of codes) {
    const t = db.prepare('SELECT * FROM tags WHERE code=?').get(c);
    if (!t || (t.user_id && t.user_id !== userId)) { bad.push(c); continue; }
    db.prepare('UPDATE tags SET user_id=?, assigned_at=? WHERE id=?').run(userId, Date.now(), t.id);
    audit(actorId, 'tag_assigned', 'tag', t.id, `${c} → user ${userId}`); ok++;
  }
  return { ok, bad };
}

r.get('/customers/:id/report', (req, res) => {
  const u = getCustomer(req); if (!u) return res.status(404).send('Not found');
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'");
  res.send(require('../report').build(u).html);
});
r.post('/customers/:id/report', async (req, res) => {
  const u = getCustomer(req); if (!u) return res.status(404).send('Not found');
  if (!require('../mail').enabled()) return back(res, `/admin/customers/${u.id}`, "Email sending isn't switched on yet, so the report can't be emailed. Use Preview to see it.", 'err');
  const ok = await require('../report').send(u, undefined, req.user.email);
  back(res, `/admin/customers/${u.id}`, ok ? `Report sent to ${req.user.email}.` : 'Sending failed. Check the email settings.', ok ? 'ok' : 'err');
});

function planCard(req, u) {
  const Pl = require('../plans'), i = Pl.info(u);
  const auto = Pl.planKey({ plan_name: u.plan_name });
  const intOr = (v, d = '') => v == null ? d : v;
  return html`<div class="card" id="plan"><h2>Plan and tags</h2>
    ${u.tags_to_post ? html`<div class="flash ok" style="margin:10px 0"><b>${u.tags_to_post} extra tag${u.tags_to_post === 1 ? '' : 's'} to post out.</b> They bought ${u.tags_to_post === 1 ? 'it' : 'them'} online.
      <form method="post" action="/admin/customers/${u.id}/posted" style="display:inline">${csrfField(req)}<button class="btn sm">Mark as posted</button></form></div>` : ''}
    <p style="margin:6px 0 12px">Tags in use: <b>${Pl.label(i)}</b>${i.limit == null ? html` <span class="hint">(no limit)</span>` : ''}${i.over ? html` <span class="badge b-bad">Over limit</span>` : ''}
      ${i.limit != null ? html`<br><span class="hint">${i.base} from ${u.tag_limit != null ? 'the limit you set' : 'their ' + i.plan.name + ' plan'}${u.extra_tags ? ` + ${u.extra_tags} extra you added` : ''}${u.stripe_extra_tags ? ` + ${u.stripe_extra_tags} extra they bought` : ''}</span>` : ''}</p>
    <form method="post" action="/admin/customers/${u.id}/plan">${csrfField(req)}<div class="fgrid">
      <div class="f"><label for="pk">Plan</label><select id="pk" name="plan_key">
        <option value="" ${!u.plan_key ? 'selected' : ''}>Match their Stripe plan${auto ? ` (${Pl.PLANS[auto].name})` : u.plan_name ? ` (${u.plan_name}: no limit)` : ' (none yet: no limit)'}</option>
        ${Object.entries(Pl.PLANS).map(([k, p]) => html`<option value="${k}" ${u.plan_key === k ? 'selected' : ''}>${p.name}: ${p.custom ? 'you set the limit' : `${p.tags} tag${p.tags === 1 ? '' : 's'}`}</option>`)}
        <option value="none" ${u.plan_key === 'none' ? 'selected' : ''}>No limit</option></select></div>
      <div class="f"><label for="tl">Your own tag limit <span class="hint">optional: replaces the plan's. Set this for Enterprise</span></label><input id="tl" name="tag_limit" type="number" min="0" max="5000" value="${intOr(u.tag_limit)}" placeholder="Use the plan's"></div>
      <div class="f"><label for="xt">Extra tags you've added <span class="hint">on top, e.g. sold in person</span></label><input id="xt" name="extra_tags" type="number" min="0" max="5000" value="${u.extra_tags || 0}"></div>
    </div><p class="hint">Tags they already have keep working even if they're over the limit. The limit only stops new ones being added.</p>
    <button class="btn sm">Save</button></form></div>`;
}
r.post('/customers/:id/plan', (req, res) => {
  const u = getCustomer(req); if (!u) return res.status(404).send('Not found');
  const Pl = require('../plans'), b = req.body;
  const key = b.plan_key === 'none' || Pl.PLANS[b.plan_key] ? b.plan_key : '';
  const n = (v, max) => { const x = Math.trunc(Number(v)); return Number.isFinite(x) ? Math.min(max, Math.max(0, x)) : 0; };
  const limit = String(b.tag_limit ?? '').trim() === '' ? null : n(b.tag_limit, 5000);
  db.prepare('UPDATE users SET plan_key=?, tag_limit=?, extra_tags=? WHERE id=?').run(key, limit, n(b.extra_tags, 5000), u.id);
  audit(req.user.id, 'customer_plan', 'user', u.id, `${key || 'auto'} limit=${limit ?? '-'} extra=${b.extra_tags}`);
  const i = Pl.info(db.prepare('SELECT * FROM users WHERE id=?').get(u.id));
  back(res, `/admin/customers/${u.id}`, i.limit == null ? 'Saved. This customer has no tag limit.' : `Saved. They can have ${i.limit} tag${i.limit === 1 ? '' : 's'} and are using ${i.used}.`);
});
r.post('/customers/:id/posted', (req, res) => {
  const u = getCustomer(req); if (!u) return res.status(404).send('Not found');
  db.prepare('UPDATE users SET tags_to_post=0 WHERE id=?').run(u.id);
  audit(req.user.id, 'extra_tags_posted', 'user', u.id, String(u.tags_to_post));
  back(res, `/admin/customers/${u.id}`, 'Marked as posted.');
});

r.post('/customers/:id/activation', (req, res) => {
  const u = getCustomer(req); if (!u) return res.status(404).send('Not found');
  const v = req.body.self_activation === '1' ? 1 : req.body.self_activation === '0' ? 0 : null;
  db.prepare('UPDATE users SET self_activation=? WHERE id=?').run(v, u.id);
  audit(req.user.id, 'customer_activation', 'user', u.id, v === null ? 'default' : String(v));
  back(res, `/admin/customers/${u.id}`, v === null ? 'This customer now follows the default.' : v ? 'This customer can activate tags themselves.' : 'Only you can assign tags for this customer.');
});

r.post('/customers/:id/details', (req, res) => {
  const u = getCustomer(req); if (!u) return res.status(404).send('Not found');
  const bn = A.clip(req.body.business_name, 120);
  if (!bn) return back(res, `/admin/customers/${u.id}`, 'Business name is required.', 'err');
  db.prepare('UPDATE users SET business_name=?, name=?, phone=?, referred_by=? WHERE id=?').run(bn, A.clip(req.body.name, 120) || u.name, A.clip(req.body.phone, 40), Ref.slug(req.body.referred_by), u.id);
  audit(req.user.id, 'customer_details', 'user', u.id, bn);
  back(res, `/admin/customers/${u.id}`, 'Business details saved.');
});

r.post('/customers/new', async (req, res) => {
  const b = req.body, email = A.clip(b.email, 200).toLowerCase();
  if (!A.validEmail(email) || !A.clip(b.name) || !A.clip(b.business_name)) return back(res, '/admin/customers/new', 'Business name, contact name and a valid email are required.', 'err');
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return back(res, '/admin/customers/new', 'A user with that email already exists.', 'err');
  const wantsPage = String(b.google_url || '').trim() || String(b.tripadvisor_url || '').trim();
  const rp = wantsPage ? P.parseForm('reviews', { business: A.clip(b.business_name, 80), google_url: b.google_url, tripadvisor_url: b.tripadvisor_url }) : null;
  if (rp && rp.errors.length) return back(res, '/admin/customers/new', rp.errors.join(' '), 'err');
  const info = db.prepare('INSERT INTO users (email, name, business_name, phone, billing_exempt, referred_by, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(email, A.clip(b.name, 120), A.clip(b.business_name, 120), A.clip(b.phone, 40), b.billing_exempt ? 1 : 0, Ref.slug(b.referred_by), Date.now());
  const id = info.lastInsertRowid;
  if (b.enquiry_id) db.prepare("UPDATE enquiries SET status='won' WHERE id=?").run(Number(b.enquiry_id));
  audit(req.user.id, 'customer_created', 'user', id, email);
  const { ok, bad } = assignCodes(id, b.tags, req.user.id, b.tag_codes);
  let pageId = null;
  if (rp) {
    pageId = db.prepare('INSERT INTO pages (public_id, user_id, template, name, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
      .run(A.randomCode(10).toLowerCase(), id, 'reviews', 'Review page', JSON.stringify(rp.data), Date.now(), Date.now()).lastInsertRowid;
    db.prepare("UPDATE tags SET mode='page', page_id=? WHERE user_id=?").run(pageId, id);
    audit(req.user.id, 'page_created_by_admin', 'user', id, 'reviews: Review page (quick setup)');
  }
  const myTags = db.prepare('SELECT id, code, label FROM tags WHERE user_id=? ORDER BY id').all(id);
  const t = A.createToken(id, 'invite', 24 * 7);
  const link = `${cfg.BASE_URL}/invite/${t}`;
  const sent = await mail.send(email, `Your ${cfg.BRAND} account`, `Hi ${A.clip(b.name)},\n\nYour ${cfg.BRAND} account is ready. Set your password here (link valid for 7 days):\n${link}\n\nThen you can manage your tags at ${cfg.BASE_URL}/app`);
  res.send(adm(req, 'Customer created', html`<div class="top"><h1>Customer created</h1></div><div class="card" style="max-width:720px">
    <p>${sent ? html`We've emailed an invite to <b>${email}</b>.` : html`Email isn't set up, so send this invite link to <b>${email}</b> yourself. It works once and expires in 7 days.`}</p>
    <div class="copy"><input id="il" readonly value="${link}"><button class="btn sm ghost" type="button" data-copy="il">Copy</button></div>
    ${bad.length ? html`<p class="down" style="margin-top:12px">Not assigned (not found or owned by someone else): ${bad.join(', ')}</p>` : ''}
    ${pageId ? html`<p style="margin-top:12px">Review page created${myTags.length ? html` and ${myTags.length} tag${myTags.length === 1 ? '' : 's'} pointed at it` : ''}. <a href="/admin/customers/${id}/pages/${pageId}">Add their logo or change the design</a></p>` : ''}
    </div>
    ${myTags.length ? html`<div class="card" style="max-width:720px"><h2>Write these links onto the chips</h2>
      <p class="hint">Use these exact links, not the page's share link, or taps won't be counted. Tap each chip once afterwards to check it.</p>
      ${myTags.map(x => html`<div class="f"><label for="cl${x.id}">${x.label || 'Tag'} <span class="mono hint">${x.code}</span></label><div class="copy"><input id="cl${x.id}" readonly value="${tagUrl(x.code)}"><button class="btn sm ghost" type="button" data-copy="cl${x.id}">Copy</button></div></div>`)}</div>` : ''}
    <p style="margin-top:16px"><a class="btn" href="/admin/customers/${id}">Open customer</a></p>`));
});

const getCustomer = req => db.prepare('SELECT * FROM users WHERE id=?').get(Number(req.params.id));

// What's left to do before a customer's tags are fully working.
function setupChecklist(u) {
  const tags = db.prepare('SELECT code, mode, page_id, target_url, last_seen_at FROM tags WHERE user_id=?').all(u.id);
  const noDest = tags.filter(t => t.mode === 'page' ? !t.page_id : !t.target_url);
  const untested = tags.filter(t => !t.last_seen_at);
  const list = xs => xs.slice(0, 6).map(t => t.code).join(', ') + (xs.length > 6 ? ` and ${xs.length - 6} more` : '');
  const steps = [
    [!!(u.business_name || '').trim(), 'Business name added', 'Add it under Business details below.'],
    [tags.length > 0, 'Tags assigned', 'Tick tags under Assign tags.'],
    [tags.length > 0 && !noDest.length, 'Every tag has somewhere to go', noDest.length ? `Not set up yet: ${list(noDest)}. Open one of their pages and tick these tags.` : 'Create a page and tick their tags on it.'],
    [tags.length > 0 && !untested.length, 'Every tag tested on a phone', untested.length ? `Never tapped: ${list(untested)}. Tap each chip once; if it opens a /p/ address, rewrite it with the tag's own link.` : 'Tap each chip once after writing it.'],
    [A.access(u).ok, 'Tags are live', 'Their tags show "temporarily unavailable" until they subscribe. For a free pilot, use "Mark as billed manually" under Billing below.'],
    [!!u.password_hash, 'Customer has set their password', 'Send them the invite link (Access, below).'],
  ];
  const left = steps.filter(x => !x[0]).length;
  return html`<details class="card" ${left ? 'open' : ''}><summary><b>Setup checklist</b> <span class="badge ${left ? 'b-warn' : 'b-ok'}">${left ? `${left} to do` : 'All done'}</span></summary>
    <ul style="list-style:none;padding:0;margin:12px 0 0">${steps.map(([done, label, help]) => html`<li style="padding:6px 0"><span class="badge ${done ? 'b-ok' : 'b-mute'}">${done ? '✓' : '○'}</span> <b>${label}</b>${done ? '' : html`<br><span class="hint">${help}</span>`}</li>`)}</ul></details>`;
}

r.get('/customers/:id', async (req, res) => {
  const u = getCustomer(req); if (!u) return res.status(404).send('Not found');
  const log = db.prepare("SELECT * FROM audit WHERE (target_type='user' AND target_id=?) OR actor_id=? ORDER BY ts DESC LIMIT 25").all(u.id, u.id);
  const pagesList = db.prepare('SELECT * FROM pages WHERE user_id=? ORDER BY updated_at DESC').all(u.id);
  const a = A.access(u);
  res.send(adm(req, u.business_name || u.name, html`
  <div class="top"><div><h1>${u.business_name || u.name || u.email}</h1><p class="sub">${u.name} · ${u.email}${u.phone ? ' · ' + u.phone : ''} · joined ${fmtDate(u.created_at)}</p></div>${badge(u)}</div>
  ${!(u.business_name || '').trim() ? html`<div class="flash warn">This customer has no business name yet, so they show as "${u.name || u.email}" in lists. Add one below.</div>` : ''}
  ${a.ok ? '' : html`<div class="flash warn">This customer's tags currently show the "temporarily unavailable" page.</div>`}
  ${setupChecklist(u)}
  <div class="grid g2">
    <div class="card"><h2>Their tags</h2>${(() => { const tl = db.prepare('SELECT t.*, p.name page_name FROM tags t LEFT JOIN pages p ON p.id=t.page_id WHERE t.user_id=? ORDER BY t.id').all(u.id);
      return tl.length ? html`<table><tbody>${tl.map(t => html`<tr><td><b>${t.label || 'Untitled tag'}</b><br><span class="mono hint">${t.code}</span></td>
        <td>${t.mode === 'page' ? (t.page_name ? html`Page: ${t.page_name}` : html`<span class="hint">No page</span>`) : (t.target_url ? html`<span class="hint">${t.target_url.replace(/^https?:\/\//, '').slice(0, 36)}</span>` : html`<span class="hint">Not set</span>`)}</td>
        <td class="n"><a class="btn sm ghost" href="/admin/tags/${t.id}">Manage</a></td></tr>`)}</tbody></table>` : html`<p class="hint">No tags assigned yet.</p>`; })()}</div>
    <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:12px"><h2>Assign tags</h2><a class="btn sm" href="/admin/tags/new?customer=${u.id}">+ New tag for them</a></div><form method="post" action="/admin/customers/${u.id}/assign">${csrfField(req)}
      ${tagPicker()}
      <div class="f" style="margin-top:10px"><label for="tg">…or type tag codes <span class="hint">separated by spaces or commas</span></label><input id="tg" name="tags" placeholder="7K3QX9B 9PQ2M4D"></div><button class="btn sm">Assign selected</button></form></div>
    <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:12px"><h2>Their pages</h2><a class="btn sm" href="/admin/customers/${u.id}/pages/new">Create page</a></div>
      ${pagesList.length ? html`<table><tbody>${pagesList.map(p => html`<tr><td><b>${p.name}</b><br><span class="hint">${P.typeName(p)} · updated ${fmtDate(p.updated_at)}</span></td>
        <td class="n"><a class="btn sm ghost" href="/p/${p.public_id}" target="_blank" rel="noopener">View</a> <a class="btn sm" href="/admin/customers/${u.id}/pages/${p.id}">Edit</a></td></tr>`)}</tbody></table>`
        : html`<p class="hint">No pages yet. Create a contact card, review page, guest guide or links page for them.</p>`}</div>
  </div>
  ${planCard(req, u)}
  <div class="card"><form method="post" action="/admin/customers/${u.id}/activation" class="row" style="justify-content:space-between;gap:12px">${csrfField(req)}
    <div><h2>Tag activation</h2><p class="hint" style="margin:4px 0 0">Can this customer link new tags to their account themselves, using the codes on the card?</p></div>
    <div class="row"><select name="self_activation" aria-label="Tag activation for this customer">
      <option value="" ${u.self_activation == null ? 'selected' : ''}>Use the default (${require('../settings').selfActivation() ? 'allowed' : 'not allowed'})</option>
      <option value="1" ${u.self_activation === 1 ? 'selected' : ''}>Allowed</option>
      <option value="0" ${u.self_activation === 0 ? 'selected' : ''}>Not allowed: I assign their tags</option></select>
    <button class="btn sm">Save</button></div></form></div>
  <div class="row" style="margin-bottom:14px"><a class="btn sm ghost" href="/admin/customers/${u.id}/report" target="_blank" rel="noopener">Preview monthly report</a>
    <form method="post" action="/admin/customers/${u.id}/report">${csrfField(req)}<button class="btn sm ghost">Email the report to me</button></form>
    <span class="hint">Monthly report: ${u.monthly_report ? 'on' : 'off'}${u.last_report_month ? ' · last sent for ' + u.last_report_month : ''}</span></div>
  <details class="box" ${!(u.business_name || '').trim() ? 'open' : ''}><summary>Business details</summary>
    <form method="post" action="/admin/customers/${u.id}/details" style="margin-top:12px">${csrfField(req)}<div class="fgrid">
      <div class="f"><label for="dbn">Business name</label><input id="dbn" name="business_name" value="${u.business_name}" maxlength="120" required></div>
      <div class="f"><label for="dcn">Contact name</label><input id="dcn" name="name" value="${u.name}" maxlength="120"></div>
      <div class="f"><label for="dph">Phone</label><input id="dph" name="phone" value="${u.phone}" maxlength="40"></div>
      <div class="f"><label for="drb">Referred by</label>${salesSelect('drb', u.referred_by)}</div></div>
      <button class="btn sm">Save details</button></form></details>
  <div class="grid g3">
    <div class="card"><h2>Account status</h2>
      <p>Admin setting: <b>${u.account_status}</b>${u.status_reason ? html`<br><span class="hint">Reason: ${u.status_reason}</span>` : ''}</p>
      <p class="hint">Tags work only when the account is active <i>and</i> paid (or billing exempt).</p>
      <form method="post" action="/admin/customers/${u.id}/status">${csrfField(req)}
        <div class="f"><label for="rs">Reason <span class="hint">shown to the customer if frozen</span></label><input id="rs" name="reason" maxlength="200" value="${u.status_reason}"></div>
        <div class="row">
          ${u.account_status !== 'active' ? html`<button class="btn sm" name="status" value="active">Reactivate</button>` : ''}
          ${u.account_status !== 'frozen' ? html`<button class="btn sm ghost" name="status" value="frozen">Freeze</button>` : ''}
          ${u.account_status !== 'cancelled' ? html`<button class="btn sm danger" name="status" value="cancelled">Cancel account</button>` : ''}
        </div></form></div>
    <div class="card"><h2>Billing</h2>
      <p>${u.billing_exempt ? html`<b>Billed manually / free</b>` : html`Stripe: <b>${billing.SUB_LABEL[u.subscription_status] || 'No subscription'}</b>${u.plan_name ? ' · ' + u.plan_name : ''}`}
      ${u.current_period_end ? html`<br><span class="hint">Period ends ${fmtDate(u.current_period_end)}</span>` : ''}
      ${u.stripe_customer_id ? html`<br><a class="hint" href="https://dashboard.stripe.com/customers/${u.stripe_customer_id}" target="_blank" rel="noopener">Open in Stripe ↗</a>` : ''}</p>
      <form method="post" action="/admin/customers/${u.id}/exempt">${csrfField(req)}<button class="btn sm ghost">${u.billing_exempt ? 'Require Stripe subscription' : 'Mark as billed manually'}</button></form>
      ${billing.stripeEnabled() && u.stripe_customer_id ? html`<form method="post" action="/admin/customers/${u.id}/sync" style="margin-top:8px">${csrfField(req)}<button class="btn sm ghost">Re-sync from Stripe</button></form>` : ''}
      <p class="hint" style="margin-top:10px">Grace period after a failed payment: ${cfg.GRACE_DAYS} days.</p></div>
    <div class="card"><h2>Access</h2>
      <form method="post" action="/admin/customers/${u.id}/link">${csrfField(req)}<button class="btn sm ghost" name="kind" value="${u.password_hash ? 'reset' : 'invite'}">${u.password_hash ? 'Create password reset link' : 'Create new invite link'}</button></form>
      <p class="hint" style="margin-top:10px">Last sign-in: ${fmtDateTime(u.last_login_at)}</p>
      <p class="hint">Review listings: ${(() => { const n = db.prepare("SELECT platform, COUNT(*) c FROM review_sources WHERE user_id=? AND (platform='tripadvisor' OR external_id LIKE 'place:%' OR external_id LIKE 'pending:%') GROUP BY platform").all(u.id); return n.length ? n.map(x => `${x.platform === 'google' ? 'Google' : 'Tripadvisor'} ${x.c}`).join(' · ') : 'none added yet'; })()}</p>
      <form method="post" action="/admin/customers/${u.id}/details" style="margin-top:12px">${csrfField(req)}
        <div class="f"><label for="nt">Internal notes</label><textarea id="nt" name="notes" maxlength="4000">${u.notes}</textarea></div><button class="btn sm ghost">Save notes</button></form></div>
  </div>
  <h2 style="margin:10px 0 14px">Their dashboard</h2>
  ${(() => { const first = stats.firstTap(u.id); req._period = Pd.fromQuery(req.query, { earliest: first }); return Pd.bar(req._period, `/admin/customers/${u.id}`, first); })()}
  ${await dashboardBody(u.id, req._period)}
  <div class="card"><h2>Recent activity</h2>${log.length ? html`<div class="scroll"><table><tbody>${log.map(l => html`<tr><td>${fmtDateTime(l.ts)}</td><td><b>${l.action.replace(/_/g, ' ')}</b></td><td class="hint">${l.detail}</td></tr>`)}</tbody></table></div>` : html`<p class="hint">Nothing yet.</p>`}</div>
  ${(() => { const nt = db.prepare('SELECT COUNT(*) n FROM taps WHERE user_id=?').get(u.id).n, nc = db.prepare('SELECT COUNT(*) n FROM clicks WHERE user_id=?').get(u.id).n;
    return html`<div class="card"><h2>Reset stats</h2><p class="hint">Clears this customer's taps and button clicks, for example your test taps before a pilot starts. Their tags, pages and account stay as they are, and tags stay marked as tested. This can't be undone.</p>
    <p>Currently: <b>${num(nt)}</b> tap${nt === 1 ? '' : 's'} and <b>${num(nc)}</b> click${nc === 1 ? '' : 's'}.</p>
    <form method="post" action="/admin/customers/${u.id}/reset-stats" data-confirm="Erase all ${nt} taps and ${nc} clicks for ${u.business_name || u.email}? This can't be undone.">${csrfField(req)}<button class="btn sm danger" ${nt || nc ? '' : 'disabled'}>Reset stats to zero</button></form></div>`; })()}
  <div class="card"><h2>Delete customer</h2><p class="hint">Permanently deletes this account, pages, uploaded logos and analytics, for example after a data deletion request. Tags go back into stock. This can't be undone.</p>
    <form method="post" action="/admin/customers/${u.id}/delete" class="row">${csrfField(req)}<input name="confirm" placeholder="Type the customer's email to confirm" style="max-width:340px" aria-label="Confirm email"><button class="btn sm danger">Delete permanently</button></form></div>`));
});

r.post('/customers/:id/status', (req, res) => {
  const u = getCustomer(req); if (!u || u.role === 'admin') return res.status(404).send('Not found');
  const status = ['active', 'frozen', 'cancelled'].includes(req.body.status) ? req.body.status : null;
  if (!status) return back(res, `/admin/customers/${u.id}`, 'Unknown status.', 'err');
  db.prepare('UPDATE users SET account_status=?, status_reason=? WHERE id=?').run(status, status === 'active' ? '' : A.clip(req.body.reason, 200), u.id);
  if (status === 'cancelled') A.endAllSessions(u.id);
  audit(req.user.id, `account_${status}`, 'user', u.id, A.clip(req.body.reason, 200));
  back(res, `/admin/customers/${u.id}`, { active: 'Account reactivated.', frozen: 'Account frozen. Their tags now show "temporarily unavailable".', cancelled: 'Account cancelled. Remember to cancel their Stripe subscription if they have one.' }[status]);
});
r.post('/customers/:id/exempt', (req, res) => {
  const u = getCustomer(req); if (!u) return res.status(404).send('Not found');
  db.prepare('UPDATE users SET billing_exempt=? WHERE id=?').run(u.billing_exempt ? 0 : 1, u.id);
  audit(req.user.id, u.billing_exempt ? 'billing_exempt_off' : 'billing_exempt_on', 'user', u.id);
  back(res, `/admin/customers/${u.id}`, 'Billing setting updated.');
});
r.post('/customers/:id/sync', async (req, res) => {
  const u = getCustomer(req); if (!u) return res.status(404).send('Not found');
  try { await billing.syncFromStripe(u); back(res, `/admin/customers/${u.id}`, 'Synced from Stripe.'); }
  catch (e) { back(res, `/admin/customers/${u.id}`, 'Stripe sync failed: ' + e.message, 'err'); }
});
r.post('/customers/:id/details', (req, res) => {
  const u = getCustomer(req); if (!u) return res.status(404).send('Not found');
  db.prepare('UPDATE users SET notes=? WHERE id=?').run(A.clip(req.body.notes, 4000), u.id);
  back(res, `/admin/customers/${u.id}`, 'Notes saved.');
});
r.post('/customers/:id/assign', (req, res) => {
  const u = getCustomer(req); if (!u) return res.status(404).send('Not found');
  const { ok, bad } = assignCodes(u.id, req.body.tags, req.user.id, req.body.tag_codes);
  back(res, `/admin/customers/${u.id}`, `${ok} tag(s) assigned.${bad.length ? ' Not assigned: ' + bad.join(', ') : ''}${ok ? overNote(u.id) : ''}`, bad.length && !ok ? 'err' : 'ok');
});
r.post('/customers/:id/link', async (req, res) => {
  const u = getCustomer(req); if (!u) return res.status(404).send('Not found');
  const kind = req.body.kind === 'reset' ? 'reset' : 'invite';
  const t = A.createToken(u.id, kind, kind === 'reset' ? 24 : 24 * 7);
  const link = `${cfg.BASE_URL}/${kind}/${t}`;
  const sent = await mail.send(u.email, kind === 'reset' ? `Reset your ${cfg.BRAND} password` : `Your ${cfg.BRAND} account`, `Hi ${u.name || ''},\n\nUse this link to ${kind === 'reset' ? 'set a new password' : 'set up your account'}:\n${link}`);
  audit(req.user.id, `${kind}_link_created`, 'user', u.id);
  res.send(adm(req, 'Link created', html`<div class="top"><h1>${kind === 'reset' ? 'Password reset link' : 'Invite link'}</h1></div><div class="card" style="max-width:720px">
    <p>${sent ? html`Emailed to <b>${u.email}</b>. You can also copy it:` : html`Send this to <b>${u.email}</b>. It works once and expires in ${kind === 'reset' ? '24 hours' : '7 days'}.`}</p>
    <div class="copy"><input id="lk" readonly value="${link}"><button class="btn sm ghost" type="button" data-copy="lk">Copy</button></div>
    <p style="margin-top:14px"><a href="/admin/customers/${u.id}">Back to customer</a></p></div>`));
});
r.post('/customers/:id/reset-stats', (req, res) => {
  const u = getCustomer(req); if (!u || u.role === 'admin') return res.status(404).send('Not found');
  let nt = 0, nc = 0;
  db.transaction(() => {
    nt = db.prepare('DELETE FROM taps WHERE user_id=?').run(u.id).changes;
    nc = db.prepare('DELETE FROM clicks WHERE user_id=?').run(u.id).changes;
  })();
  audit(req.user.id, 'customer_stats_reset', 'user', u.id, `${nt} taps, ${nc} clicks`);
  back(res, `/admin/customers/${u.id}`, `Stats reset: ${nt} tap${nt === 1 ? '' : 's'} and ${nc} click${nc === 1 ? '' : 's'} erased.`);
});
r.post('/customers/:id/delete', async (req, res) => {
  const u = getCustomer(req); if (!u || u.role === 'admin') return res.status(404).send('Not found');
  if (String(req.body.confirm || '').trim().toLowerCase() !== u.email.toLowerCase()) return back(res, `/admin/customers/${u.id}`, 'Type the customer\'s email exactly to confirm deletion.', 'err');
  const logos = db.prepare('SELECT logo FROM pages WHERE user_id=? AND logo IS NOT NULL').all(u.id);
  await reviews.disconnect(u.id); // revoke Google access before deleting
  db.transaction(() => {
    db.prepare("UPDATE tags SET user_id=NULL, label='', mode='url', target_url='', page_id=NULL, enabled=1, assigned_at=NULL WHERE user_id=?").run(u.id);
    db.prepare('DELETE FROM taps WHERE tag_id IN (SELECT id FROM tags WHERE user_id IS NULL) AND user_id=?').run(u.id);
    db.prepare('DELETE FROM users WHERE id=?').run(u.id);
  })();
  logos.forEach(l => fs.rm(path.join(cfg.DATA_DIR, 'uploads', l.logo), () => {}));
  audit(req.user.id, 'customer_deleted', 'user', u.id, `${u.email}${u.stripe_customer_id ? ' (Stripe customer ' + u.stripe_customer_id + ' not deleted)' : ''}`);
  back(res, '/admin/customers', `Deleted ${u.email}.${u.stripe_customer_id ? ' Cancel their Stripe subscription in Stripe if still active.' : ''}`);
});

// ---------- pages on behalf of a customer ----------
const custPage = req => db.prepare('SELECT * FROM pages WHERE id=? AND user_id=?').get(Number(req.params.pid), Number(req.params.id));
const pageBase = (u, p) => `/admin/customers/${u.id}/pages/${p.id}`;

r.get('/customers/:id/pages/new', (req, res) => {
  const u = getCustomer(req); if (!u) return res.status(404).send('Not found');
  res.send(adm(req, 'New page', html`<div class="top"><div><h1>Create a page</h1><p class="sub">For ${u.business_name || u.name || u.email}</p></div><a class="btn ghost" href="/admin/customers/${u.id}">Back to customer</a></div>
  <form method="post" action="/admin/customers/${u.id}/pages/new">${csrfField(req)}<div class="grid g2">
  ${Object.entries(P.TEMPLATES).map(([k, t], i) => html`<label class="card check" style="cursor:pointer;margin:0"><input type="radio" name="template" value="${k}" ${k === 'card' ? 'checked' : ''}><span><b>${t.name}</b><br><span class="hint">${t.desc}</span></span></label>`)}
  </div><div class="card" style="margin-top:18px;max-width:560px"><div class="f"><label for="n">Page name <span class="hint">the customer sees this in their portal</span></label><input id="n" name="name" required maxlength="80" placeholder="e.g. Sam's contact card"></div><button class="btn">Continue</button></div></form>`));
});
r.post('/customers/:id/pages/new', (req, res) => {
  const u = getCustomer(req); if (!u) return res.status(404).send('Not found');
  const template = P.TEMPLATES[req.body.template] ? req.body.template : null;
  const name = A.clip(req.body.name, 80);
  if (!template || !name) return back(res, `/admin/customers/${u.id}/pages/new`, 'Choose a type and give the page a name.', 'err');
  const seed = template === 'reviews' ? { business: u.business_name } : template === 'card' ? { name: u.name, company: u.business_name, email: u.email, phone: u.phone } : template === 'guide' ? {} : template === 'direct' ? { direct: true, links: [] } : { title: u.business_name };
  const info = db.prepare('INSERT INTO pages (public_id, user_id, template, name, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
    .run(A.randomCode(10).toLowerCase(), u.id, P.dbTemplate(template), name, JSON.stringify(P.withSavedSocials(db, u.id, seed)), Date.now(), Date.now());
  audit(req.user.id, 'page_created_by_admin', 'user', u.id, `${template}: ${name}`);
  res.redirect(`/admin/customers/${u.id}/pages/${info.lastInsertRowid}`);
});

function adminPageEditor(req, u, p, data, errors = []) {
  const tags = db.prepare('SELECT * FROM tags WHERE user_id=? ORDER BY id').all(u.id);
  const base = pageBase(u, p);
  return adm(req, p.name, html`<div class="top"><div><h1>${p.name}</h1><p class="sub">${P.typeName(p)} for <a href="/admin/customers/${u.id}">${u.business_name || u.name || u.email}</a></p></div>
    <div class="row"><a class="btn ghost" href="/p/${p.public_id}" target="_blank" rel="noopener">${P.hasPreview(p) ? 'View live page' : 'Preview'}</a><a class="btn ghost" href="/admin/customers/${u.id}">Back to customer</a></div></div>
    ${errors.length ? html`<div class="flash err">${errors.map(e => html`${e}<br>`)}</div>` : ''}
    ${P.hasPreview(p) ? P.previewToggle() : ''}
    <div class="grid gmain">
    <div class="edcol"><div class="card">${(() => { const sx = P.hasPreview(p), urls = { up: `${base}/logo?_csrf=${req.session.csrf}`, rm: `${base}/logo/remove`, photoUp: `${base}/photo?_csrf=${req.session.csrf}`, photoRm: `${base}/photo/remove` };
      return html`<form method="post" action="${base}" ${sx ? html`data-preview="${base}/preview" class="wz" data-wizard data-mode="edit"` : ''}>${csrfField(req)}
      ${sx ? html`<div class="wz-top"><ol class="wz-prog" aria-label="Sections"></ol></div>` : ''}
      <div class="f wz-name"><label for="pn">Page name</label><input id="pn" name="page_name" value="${p.name}" maxlength="80"></div>
      ${sx ? P.editorSteps(P.kind(p), data, { logo: p.logo, photo: p.photo, logoUrls: urls }) : P.editorFields(P.kind(p), data, { logo: p.logo, photo: p.photo, logoUrls: urls })}
      ${sx ? html`<div class="wz-nav"><button type="button" class="btn ghost" data-wz-back>Back</button><button type="button" class="btn ghost" data-wz-next>Next</button><button class="btn" data-wz-save>Save page</button><button type="button" class="btn ghost mob-only" data-seg="preview">Preview</button></div>` : html`<button class="btn" style="margin-top:8px">Save page</button>`}</form>`; })()}</div>
    
      <div class="card" ${P.hasPreview(p) ? 'data-wz-first' : ''}><h2>Use on their tags</h2>${tags.length ? html`<form method="post" action="${base}/tags">${csrfField(req)}
        ${tags.map(t => html`<label class="check f"><input type="checkbox" name="tag" value="${t.id}" ${t.mode === 'page' && t.page_id === p.id ? 'checked' : ''}><span><b>${t.label || 'Untitled tag'}</b> <span class="mono hint">${t.code}</span></span></label>`)}
        <button class="btn sm">Update tags</button><p class="hint" style="margin-top:8px">Ticked tags open this page when tapped. Unticking a tag leaves it with no destination until you set one.</p></form>`
        : html`<p class="hint">This customer has no tags yet. Assign some from their customer page.</p>`}</div>
      <div class="card" ${P.hasPreview(p) ? 'data-wz-first' : ''}><h2>Share link</h2><div class="copy"><input id="pl" readonly value="${cfg.BASE_URL}/p/${p.public_id}"><button class="btn sm ghost" type="button" data-copy="pl">Copy</button></div>
        <p class="hint" style="margin-top:8px"><b>For sharing and previews only. Don't write this onto a tag:</b> visits to it aren't counted as taps. Tags use their own link, shown on each tag's page.</p></div>
      <div class="card" ${P.hasPreview(p) ? 'data-wz-first' : ''}><h2>Delete page</h2><form method="post" action="${base}/delete" data-confirm="Delete this page? Tags using it will show 'Coming soon' until pointed elsewhere.">${csrfField(req)}<button class="btn sm danger">Delete page</button></form></div>
    </div>
    ${P.hasPreview(p) ? html`<div class="prevcol">${P.previewPane()}</div>` : ''}</div>`);
}

r.get('/customers/:id/pages/:pid', (req, res) => {
  const u = getCustomer(req), p = custPage(req); if (!u || !p) return res.status(404).send('Not found');
  res.send(adminPageEditor(req, u, p, JSON.parse(p.data)));
});
r.post('/customers/:id/pages/:pid', (req, res) => {
  const u = getCustomer(req), p = custPage(req); if (!u || !p) return res.status(404).send('Not found');
  const { data, errors } = P.parseForm(P.kind(p), req.body);
  const name = A.clip(req.body.page_name, 80) || p.name;
  if (errors.length) return res.status(400).send(adminPageEditor(req, u, { ...p, name }, data, errors));
  db.prepare('UPDATE pages SET name=?, data=?, updated_at=? WHERE id=?').run(name, JSON.stringify(data), Date.now(), p.id);
  audit(req.user.id, 'page_updated_by_admin', 'user', u.id, name);
  const sec = /^\d{1,2}$/.test(String(req.body.sec || '')) ? `#s${req.body.sec}` : '';
  res.redirect(`${pageBase(u, p)}?ok=${encodeURIComponent('Page saved. Changes are live.')}${sec}`);
});
r.post('/customers/:id/pages/:pid/preview', (req, res) => {
  const u = getCustomer(req), p = custPage(req); if (!u || !p) return res.status(404).send('Not found');
  res.set('Cache-Control', 'no-store').type('html').send(P.previewHtml(p, req.body));
});
r.post('/customers/:id/pages/:pid/tags', (req, res) => {
  const u = getCustomer(req), p = custPage(req); if (!u || !p) return res.status(404).send('Not found');
  const chosen = new Set([].concat(req.body.tag || []).map(Number));
  const tags = db.prepare('SELECT * FROM tags WHERE user_id=?').all(u.id);
  let n = 0;
  db.transaction(() => {
    for (const t of tags) {
      if (chosen.has(t.id)) { db.prepare("UPDATE tags SET mode='page', page_id=? WHERE id=?").run(p.id, t.id); n++; }
      else if (t.mode === 'page' && t.page_id === p.id) db.prepare('UPDATE tags SET page_id=NULL WHERE id=?').run(t.id);
    }
  })();
  audit(req.user.id, 'tags_pointed_by_admin', 'user', u.id, `${n} tag(s) → ${p.name}`);
  back(res, pageBase(u, p), `${n} tag${n === 1 ? '' : 's'} now open this page.`);
});
r.post('/customers/:id/pages/:pid/delete', (req, res) => {
  const u = getCustomer(req), p = custPage(req); if (!u || !p) return res.status(404).send('Not found');
  db.prepare('DELETE FROM pages WHERE id=?').run(p.id);
  if (p.logo) fs.rm(path.join(cfg.DATA_DIR, 'uploads', p.logo), () => {});
  audit(req.user.id, 'page_deleted_by_admin', 'user', u.id, p.name);
  back(res, `/admin/customers/${u.id}`, 'Page deleted.');
});
r.post('/customers/:id/pages/:pid/logo', (req, res) => {
  upload.single('logo')(req, res, err => {
    req.body = { ...(req.body || {}), _csrf: req.query._csrf };
    if (!A.csrfOk(req)) return res.status(403).send('This form has expired. Refresh and try again.');
    const u = getCustomer(req), p = custPage(req); if (!u || !p) return res.status(404).send('Not found');
    const to = D.safeRet(req.query.ret) || pageBase(u, p);
    const fail = msg => wantsJson(req) ? res.status(400).json({ ok: false, error: msg }) : back(res, to, msg, 'err');
    if (err) return fail(err.code === 'LIMIT_FILE_SIZE' ? 'That image is over 2 MB.' : 'Upload failed.');
    const ext = req.file && imageExt(req.file.buffer);
    if (!ext) return fail('Please upload a PNG, JPG or WebP image.');
    const name = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(cfg.DATA_DIR, 'uploads', name), req.file.buffer);
    if (p.logo) fs.rm(path.join(cfg.DATA_DIR, 'uploads', p.logo), () => {});
    db.prepare('UPDATE pages SET logo=?, updated_at=? WHERE id=?').run(name, Date.now(), p.id);
    if (wantsJson(req)) return res.json({ ok: true, logo: `/u/${name}` });
    const matched = D.matchLogoColours(p, req.body);
    back(res, to, matched ? 'Logo updated, and the page colours now match it.' : 'Logo updated.');
  });
});
r.post('/customers/:id/pages/:pid/photo', (req, res) => {
  upload.single('logo')(req, res, err => {
    req.body = { ...(req.body || {}), _csrf: req.query._csrf };
    if (!A.csrfOk(req)) return res.status(403).json({ ok: false, error: 'This form has expired. Refresh and try again.' });
    const u = getCustomer(req), p = custPage(req); if (!u || !p) return res.status(404).json({ ok: false, error: 'Not found' });
    res.json(savePhoto(p, req, err));
  });
});
r.post('/customers/:id/pages/:pid/photo/remove', (req, res) => {
  const u = getCustomer(req), p = custPage(req); if (!u || !p) return res.status(404).json({ ok: false });
  removePhoto(p); res.json({ ok: true });
});
r.post('/customers/:id/pages/:pid/logo/remove', (req, res) => {
  const u = getCustomer(req), p = custPage(req); if (!u || !p) return res.status(404).send('Not found');
  if (p.logo) fs.rm(path.join(cfg.DATA_DIR, 'uploads', p.logo), () => {});
  db.prepare('UPDATE pages SET logo=NULL WHERE id=?').run(p.id);
  if (wantsJson(req)) return res.json({ ok: true });
  back(res, D.safeRet(req.body.ret) || pageBase(u, p), 'Logo removed.');
});

// ---------- tags inventory ----------
// ---------- all pages, across every customer ----------
r.get('/pages', (req, res) => {
  const q = A.clip(req.query.q, 100), f = String(req.query.f || '');
  const all = db.prepare(`SELECT p.*, u.id owner_id, u.role owner_role, u.business_name, u.name owner_name, u.email owner_email,
      (SELECT COUNT(*) FROM tags t WHERE t.page_id=p.id AND t.mode='page') tags
    FROM pages p JOIN users u ON u.id=p.user_id ORDER BY p.updated_at DESC`).all();
  const ql = q.toLowerCase();
  const rows = all.filter(p => (!f || (f === 'admin' ? p.owner_role === 'admin' : p.owner_role !== 'admin'))
    && (!ql || [p.name, p.business_name, p.owner_name, p.owner_email].some(x => String(x || '').toLowerCase().includes(ql))));
  const nAdmin = all.filter(p => p.owner_role === 'admin').length;
  const customers = db.prepare("SELECT id, business_name, name, email FROM users WHERE role='customer' ORDER BY COALESCE(NULLIF(business_name,''), name, email)").all();
  const who = p => p.business_name || p.owner_name || p.owner_email;
  const link = (k, l, n) => html`<a class="chip ${f === k ? 'on' : ''}" href="/admin/pages${k ? '?f=' + k : ''}">${l} <b>${n}</b></a>`;
  res.send(adm(req, 'Pages', html`<div class="top"><div><h1>Pages</h1><p class="sub">Every hosted page, for every customer.</p></div></div>
  <div class="card newpage">${customers.length ? html`<form method="get" action="/admin/pages/new" class="row"><label for="np-c" class="lbl">Create a page for</label><select id="np-c" name="customer" required><option value="">Choose a customer…</option>${customers.map(c => html`<option value="${c.id}">${c.business_name || c.name || c.email}</option>`)}</select><button class="btn sm">Create page</button></form>`
    : html`<p class="hint" style="margin:0">Pages belong to a customer. <a href="/admin/customers/new">Add a customer</a> first, then create their page here.</p>`}</div>
  <div class="chips">${link('', 'All', all.length)}${link('customers', 'Customer pages', all.length - nAdmin)}${link('admin', 'Not with a customer', nAdmin)}</div>
  ${nAdmin && f !== 'admin' ? html`<div class="flash warn">${nAdmin} page${nAdmin === 1 ? ' was' : 's were'} made from the customer portal under an admin login, so no customer owns ${nAdmin === 1 ? 'it' : 'them'}. <a href="/admin/pages?f=admin">Move ${nAdmin === 1 ? 'it' : 'them'} to a customer</a>.</div>` : ''}
  <form class="row" method="get" action="/admin/pages" style="margin-bottom:14px">${f ? html`<input type="hidden" name="f" value="${f}">` : ''}<input type="search" name="q" value="${q}" placeholder="Search page or customer" aria-label="Search pages" style="max-width:340px"><button class="btn sm ghost">Search</button></form>
  <div class="card">${rows.length ? html`<div class="scroll"><table><thead><tr><th>Page</th><th>Type</th><th>Belongs to</th><th class="n">Tags</th><th class="sm-hide">Updated</th><th></th><th></th></tr></thead><tbody>
    ${rows.map(p => html`<tr><td><b>${p.name}</b></td><td>${P.typeName(p)}</td>
      <td>${p.owner_role === 'admin' ? html`<span class="badge b-warn">Admin: ${p.owner_name || p.owner_email}</span>` : html`<a href="/admin/customers/${p.owner_id}">${who(p)}</a>`}</td>
      <td class="n">${num(p.tags)}</td><td>${fmtDate(p.updated_at)}</td>
      <td class="mv">${customers.length && p.owner_role === 'admin' ? html`<form method="post" action="/admin/pages/${p.id}/move" class="move-form" data-confirm="Move this page to the chosen customer? Tags that aren't theirs will stop opening it.">${csrfField(req)}<select name="user_id" aria-label="Move ${p.name} to customer" required><option value="">Move to customer…</option>${customers.map(c => html`<option value="${c.id}">${c.business_name || c.name || c.email}</option>`)}</select><button class="btn sm ghost">Move</button></form>` : ''}</td>
      <td class="n"><div class="row" style="justify-content:flex-end;flex-wrap:nowrap"><a class="btn sm ghost" href="/p/${p.public_id}" target="_blank" rel="noopener">View</a> <a class="btn sm" href="/admin/customers/${p.owner_id}/pages/${p.id}">Edit</a></div></td></tr>`)}
  </tbody></table></div>` : html`<div class="empty">${q || f ? 'No pages match.' : 'No pages yet.'}</div>`}</div>`));
});
r.get('/pages/new', (req, res) => {
  const u = db.prepare("SELECT id FROM users WHERE id=? AND role='customer'").get(Number(req.query.customer));
  if (!u) return back(res, '/admin/pages', 'Choose a customer for the new page.', 'err');
  res.redirect(`/admin/customers/${u.id}/pages/new`);
});
r.post('/pages/:pid/move', (req, res) => {
  const p = db.prepare('SELECT * FROM pages WHERE id=?').get(Number(req.params.pid));
  const to = db.prepare("SELECT * FROM users WHERE id=? AND role='customer'").get(Number(req.body.user_id));
  if (!p) return res.status(404).send('Not found');
  if (!to) return back(res, '/admin/pages', 'Choose a customer to move the page to.', 'err');
  let freed = 0;
  db.transaction(() => {
    db.prepare('UPDATE pages SET user_id=?, updated_at=? WHERE id=?').run(to.id, Date.now(), p.id);
    freed = db.prepare('UPDATE tags SET page_id=NULL WHERE page_id=? AND (user_id IS NULL OR user_id<>?)').run(p.id, to.id).changes;
  })();
  audit(req.user.id, 'page_moved_by_admin', 'user', to.id, `${p.name} (from user ${p.user_id})${freed ? `, ${freed} old tag(s) unlinked` : ''}`);
  back(res, '/admin/pages', `"${p.name}" now belongs to ${to.business_name || to.name || to.email}.${freed ? ` ${freed} tag${freed === 1 ? '' : 's'} that aren't theirs no longer open it.` : ''}`);
});

r.get('/tags', (req, res) => {
  const view = ['stock', 'live', 'setup', 'frozen', 'off', 'all'].includes(req.query.view) ? req.query.view : 'all';
  const type = A.clip(req.query.type, 60), q = A.clip(req.query.q, 60).toLowerCase(), batch = A.clip(req.query.batch, 60), cust = Number(req.query.customer) || 0;
  const since = Date.now() - 30 * DAY;
  const all = db.prepare(`SELECT t.*, u.email, u.business_name, u.name, p.name page_name,
      (SELECT COUNT(*) FROM taps x WHERE x.tag_id=t.id AND x.ts>=?) taps30, (SELECT MAX(ts) FROM taps x WHERE x.tag_id=t.id) last_tap
    FROM tags t LEFT JOIN users u ON u.id=t.user_id LEFT JOIN pages p ON p.id=t.page_id ORDER BY t.id DESC LIMIT 5000`).all(since);
  const access = new Map();
  const ownerOk = id => { if (!access.has(id)) access.set(id, A.access(db.prepare('SELECT * FROM users WHERE id=?').get(id)).ok); return access.get(id); };
  all.forEach(t => { t.status = TT.tagStatus(t, t.user_id ? ownerOk(t.user_id) : true); });
  const counts = Object.fromEntries(Object.keys(TT.STATUS).map(k => [k, all.filter(t => t.status === k).length]));
  const inView = all.filter(t => view === 'all' || t.status === view);
  const typeCounts = {}; inView.forEach(t => { const k = t.product || 'Untyped'; typeCounts[k] = (typeCounts[k] || 0) + 1; });
  const rows = inView.filter(t => (!type || (t.product || 'Untyped') === type) && (!batch || t.batch === batch) && (!cust || t.user_id === cust) &&
    (!q || [t.code, t.label, t.product, t.batch, t.email, t.business_name, t.name].some(v => String(v || '').toLowerCase().includes(q))));
  const customers = db.prepare(`SELECT u.id, u.business_name, u.name, u.email, (SELECT COUNT(*) FROM tags t WHERE t.user_id=u.id) n FROM users u WHERE u.role='customer'
    ORDER BY CASE WHEN TRIM(u.business_name)='' OR u.business_name IS NULL THEN 1 ELSE 0 END, LOWER(COALESCE(NULLIF(TRIM(u.business_name),''), u.name, u.email))`).all();
  const bizLabel = c => (c.business_name || '').trim() || `${c.name || c.email} (no business name)`;
  const stockByType = {}; all.filter(t => t.status === 'stock').forEach(t => { const k = t.product || 'Untyped'; stockByType[k] = (stockByType[k] || 0) + 1; });
  const qs = o => { const p = new URLSearchParams({ view, type, q: req.query.q || '', batch, customer: cust || '', ...o }); [...p.keys()].forEach(k => { if (!p.get(k)) p.delete(k); }); return '/admin/tags?' + p; };
  const dest = t => t.mode === 'page' ? (t.page_name ? html`Page: ${t.page_name}` : html`<span class="hint">No page</span>`) : (t.target_url ? html`<span class="hint">${t.target_url.replace(/^https?:\/\//, '').slice(0, 34)}</span>` : html`<span class="hint">Not set</span>`);
  const shown = rows.slice(0, 500);
  res.send(adm(req, 'Tags', html`<div class="top"><div><h1>Tags</h1><p class="sub">${num(all.length)} tags · ${num(counts.stock)} in stock</p></div>
    <div class="row"><a class="btn ghost" href="/admin/tags/identify">Which tag is this?</a><a class="btn ghost" href="/admin/tags/export.csv">Export all (CSV)</a><a class="btn" href="/admin/tags/new">+ Create tags</a></div></div>
  <div class="grid tiles" style="margin-bottom:16px">
    <a class="stat tile ${view === 'all' ? 'on' : ''}" href="${qs({ view: 'all', type: '' })}"><div class="l">All tags</div><div class="v">${num(all.length)}</div></a>
    ${['live', 'setup', 'stock', 'frozen', 'off'].map(k => html`<a class="stat tile ${view === k ? 'on' : ''}" href="${qs({ view: k, type: '' })}" title="${TT.STATUS[k].desc}"><div class="l"><span class="badge ${TT.STATUS[k].cls}">${TT.STATUS[k].label}</span></div><div class="v">${num(counts[k])}</div></a>`)}
  </div>
  ${view === 'stock' && Object.keys(stockByType).length ? html`<div class="card"><h2>Stock by type</h2><div class="stockgrid">${TT.TAG_TYPES.concat(Object.keys(stockByType).filter(k => !TT.TAG_TYPES.includes(k))).filter(k => stockByType[k] !== undefined || TT.TAG_TYPES.includes(k)).map(k => html`<a class="stockitem" href="${qs({ type: k })}"><span>${k}</span><b class="${(stockByType[k] || 0) < TT.LOW_STOCK ? 'down' : ''}">${num(stockByType[k] || 0)}</b>${(stockByType[k] || 0) < TT.LOW_STOCK ? html`<small class="down">Low stock</small>` : ''}</a>`)}</div></div>` : ''}
  ${!all.length ? html`<div class="card empty">No tags yet. <a class="btn" href="/admin/tags/new">Create your first tags</a></div>` : ''}
  <form class="row filters" method="get" action="/admin/tags" style="margin:14px 0">
    <input type="hidden" name="view" value="${view}">${type ? html`<input type="hidden" name="type" value="${type}">` : ''}
    <input type="search" name="q" value="${req.query.q || ''}" placeholder="Search code, label, customer or batch" aria-label="Search tags" style="max-width:320px">
    <select name="customer" aria-label="Customer" style="max-width:240px"><option value="">All customers</option>${customers.map(c => html`<option value="${c.id}" ${cust === c.id ? 'selected' : ''}>${bizLabel(c)} · ${c.n} tag${c.n === 1 ? '' : 's'}</option>`)}</select>
    ${batch ? html`<input type="hidden" name="batch" value="${batch}"><a class="badge" href="${qs({ batch: '' })}">Batch: ${batch} ✕</a>` : ''}
    <button class="btn ghost">Filter</button></form>
  <nav class="tabs" aria-label="Tag types"><a class="${!type ? 'on' : ''}" href="${qs({ type: '' })}">All types (${num(inView.length)})</a>${Object.entries(typeCounts).sort((a, b) => b[1] - a[1]).map(([k, n]) => html`<a class="${type === k ? 'on' : ''}" href="${qs({ type: k })}">${k} (${num(n)})</a>`)}</nav>
  <form method="post" action="/admin/tags/bulk" class="card" id="bulk">${csrfField(req)}<input type="hidden" name="ret" value="${qs({})}">
    ${shown.length ? html`<div class="bulkbar row"><b data-selcount>None selected</b>
      <select name="action" aria-label="Bulk action" style="max-width:220px"><option value="">Choose an action…</option><option value="assign">Assign to customer…</option><option value="type">Change type…</option><option value="on">Switch on</option><option value="off">Switch off</option><option value="unassign">Return to stock</option><option value="export">Export selected (CSV)</option><option value="delete">Delete (unused stock only)</option></select>
      <select name="assign_to" aria-label="Assign to which business" style="max-width:260px" data-for="assign" hidden><option value="">Choose a business…</option>${customers.map(c => html`<option value="${c.id}">${bizLabel(c)}</option>`)}</select>
      <select name="ptype" aria-label="New type" style="max-width:180px" data-for="type" hidden>${TT.TAG_TYPES.map(t => html`<option>${t}</option>`)}</select>
      <button class="btn sm">Apply</button></div>
    <div class="scroll"><table><thead><tr><th style="width:34px"><input type="checkbox" data-selall aria-label="Select all"></th><th>Code</th><th>Type</th><th>Status</th><th>Customer</th><th>Goes to</th><th class="n sm-hide">Taps (30d)</th><th class="sm-hide">Last tap</th><th></th></tr></thead><tbody>
    ${shown.map(t => html`<tr><td><input type="checkbox" name="ids" value="${t.id}" aria-label="Select ${t.code}"></td>
      <td><b class="mono">${t.code}</b>${t.label ? html`<br><span class="hint">${t.label}</span>` : ''}</td><td>${t.product || html`<span class="hint">–</span>`}</td>
      <td><span class="badge ${TT.STATUS[t.status].cls}">${TT.STATUS[t.status].label}</span></td>
      <td>${t.user_id ? html`<a href="/admin/customers/${t.user_id}">${t.business_name || t.name || t.email}</a>` : html`<span class="hint">–</span>`}</td>
      <td>${t.user_id ? dest(t) : html`<span class="hint">–</span>`}</td><td class="n">${num(t.taps30)}</td><td>${t.last_tap ? fmtDate(t.last_tap) : '–'}</td>
      <td class="n"><a class="btn sm ghost" href="/admin/tags/${t.id}">Manage</a></td></tr>`)}
    </tbody></table></div>${rows.length > 500 ? html`<p class="hint">Showing 500 of ${num(rows.length)}. Use search or filters to narrow down.</p>` : ''}`
    : html`<div class="empty">No tags here.${view === 'stock' ? html` <a href="/admin/tags/new">Create tags</a>` : ''}</div>`}
  </form>`));
});

r.post('/tags/bulk', (req, res) => {
  const ret = /^\/admin\/tags(\?[\w=&%+.-]*)?$/.test(req.body.ret || '') ? req.body.ret : '/admin/tags';
  const ids = [].concat(req.body.ids || []).map(Number).filter(Boolean).slice(0, 2000);
  if (!ids.length) return back(res, ret, 'Tick at least one tag first.', 'err');
  const tags = ids.map(id => db.prepare('SELECT * FROM tags WHERE id=?').get(id)).filter(Boolean);
  const act = req.body.action;
  if (act === 'export') {
    const cell = v => { let x = String(v ?? ''); if (/^[=+\-@]/.test(x)) x = "'" + x; return /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
    const out = ['code,nfc_url,activation_code,type,batch,label'].concat(tags.map(t => [t.code, tagUrl(t.code), t.claim_code, t.product, t.batch, t.label].map(cell).join(','))).join('\r\n');
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="tags-selected.csv"' });
    return res.send('﻿' + out);
  }
  if (!['on', 'off', 'type', 'unassign', 'delete', 'assign'].includes(act)) return back(res, ret, 'Choose an action.', 'err');
  let n = 0, skipped = 0;
  try {
    const run = db.transaction(() => {
      for (const t of tags) {
        if (act === 'on' || act === 'off') { db.prepare('UPDATE tags SET enabled=? WHERE id=?').run(act === 'on' ? 1 : 0, t.id); n++; }
        else if (act === 'type') { const pt = TT.TAG_TYPES.includes(req.body.ptype) ? req.body.ptype : null; if (!pt) throw Object.assign(new Error('Choose a type.'), { user: true }); db.prepare('UPDATE tags SET product=? WHERE id=?').run(pt, t.id); n++; }
        else if (act === 'unassign') { db.prepare("UPDATE tags SET user_id=NULL, label='', mode='url', target_url='', page_id=NULL, enabled=1, assigned_at=NULL WHERE id=?").run(t.id); n++; }
        else if (act === 'delete') {
          const used = t.user_id || db.prepare('SELECT 1 FROM taps WHERE tag_id=? LIMIT 1').get(t.id);
          if (used) skipped++; else { db.prepare('DELETE FROM tags WHERE id=?').run(t.id); n++; }
        } else if (act === 'assign') {
          const owner = req.body.assign_to ? db.prepare("SELECT * FROM users WHERE id=? AND role='customer'").get(Number(req.body.assign_to))
            : db.prepare("SELECT * FROM users WHERE email=? AND role='customer'").get(A.clip(req.body.email, 200).toLowerCase());
          if (!owner) throw Object.assign(new Error('Choose a business to assign the tags to.'), { user: true });
          if (t.user_id && t.user_id !== owner.id) { skipped++; continue; }
          db.prepare('UPDATE tags SET user_id=?, assigned_at=COALESCE(assigned_at, ?) WHERE id=?').run(owner.id, Date.now(), t.id); n++;
        }
      }
    });
    run();
  } catch (e) { if (e.user) return back(res, ret, e.message, 'err'); throw e; }
  audit(req.user.id, 'tags_bulk_' + act, 'batch', null, `${n} tag(s)${skipped ? `, ${skipped} skipped` : ''}`);
  const what = { on: 'switched on', off: 'switched off', type: 'updated', unassign: 'returned to stock', delete: 'deleted', assign: 'assigned' }[act];
  const ownerId = act === 'assign' && n ? (db.prepare("SELECT id FROM users WHERE role='customer' AND (id=? OR email=?)").get(Number(req.body.assign_to) || 0, A.clip(req.body.email, 200).toLowerCase()) || {}).id : null;
  back(res, ret, `${n} tag${n === 1 ? '' : 's'} ${what}.${skipped ? ` ${skipped} skipped (${act === 'delete' ? 'only unused stock can be deleted' : 'they belong to another customer'}).` : ''}${ownerId ? overNote(ownerId) : ''}`);
});

r.get('/tags/identify', (req, res) => res.send(adm(req, 'Which tag is this?', D.identifyPage(req, { pollUrl: '/admin/tags/identify.json', back: '/admin/tags', title: 'Which tag is this?' }))));
r.get('/tags/identify.json', (req, res) => {
  const since = Math.max(Number(req.query.since) || 0, Date.now() - 10 * 60e3);
  const rows = db.prepare(`SELECT t.id, t.code, t.label, t.product, t.last_seen_at, t.last_seen_device, u.business_name, u.name, u.email FROM tags t LEFT JOIN users u ON u.id=t.user_id
    WHERE t.last_seen_at > ? ORDER BY t.last_seen_at DESC LIMIT 10`).all(since);
  res.set('Cache-Control', 'no-store').json({ now: Date.now(), tags: rows.map(t => ({ code: t.code, label: t.label, type: t.product, owner: t.business_name || t.name || t.email || '', device: t.last_seen_device, at: t.last_seen_at, href: `/admin/tags/${t.id}` })) });
});
r.post('/tags/:id/delete', (req, res) => {
  const t = getTag(req); if (!t) return res.status(404).send('Not found');
  const taps = db.prepare('SELECT COUNT(*) c FROM taps WHERE tag_id=?').get(t.id).c;
  if ((t.user_id || taps) && String(req.body.confirm || '').trim().toUpperCase() !== t.code) return back(res, `/admin/tags/${t.id}`, `Type the tag code ${t.code} to confirm.`, 'err');
  db.prepare('DELETE FROM tags WHERE id=?').run(t.id);
  audit(req.user.id, 'tag_deleted', 'tag', t.id, `${t.code}${t.user_id ? ' (user ' + t.user_id + ')' : ''}, ${taps} taps`);
  back(res, '/admin/tags', `Tag ${t.code} deleted. Its link no longer works.`);
});

r.get('/tags/new', (req, res) => {
  const customers = db.prepare(`SELECT id, business_name, name, email FROM users WHERE role='customer'
    ORDER BY CASE WHEN TRIM(COALESCE(business_name,''))='' THEN 1 ELSE 0 END, LOWER(COALESCE(NULLIF(TRIM(business_name),''), name, email))`).all();
  const pre = Number(req.query.customer) || 0;
  const label = c => (c.business_name || '').trim() || `${c.name || c.email} (no business name)`;
  res.send(adm(req, 'Create tags', html`<div class="top"><div><h1>Create tags</h1><p class="sub">Each tag gets its own permanent link to write onto the NFC chip.</p></div><a class="btn ghost" href="/admin/tags">All tags</a></div>
  <div class="card" style="max-width:720px"><form method="post" action="/admin/tags/generate">${csrfField(req)}<div class="fgrid">
    <div class="f"><label for="c">How many</label><input id="c" type="number" name="count" min="1" max="1000" value="1" required></div>
    <div class="f"><label for="pr">Type</label><select id="pr" name="product">${TT.TAG_TYPES.map(t => html`<option>${t}</option>`)}</select></div>
    <div class="f full"><label for="cu">Give to a business <span class="hint">optional. Leave as stock to assign later</span></label>
      <select id="cu" name="assign_to"><option value="">Keep in stock</option>${customers.map(c => html`<option value="${c.id}" ${pre === c.id ? 'selected' : ''}>${label(c)}</option>`)}</select></div>
    <div class="f"><label for="lb">Label <span class="hint">optional, e.g. "Table 4". Numbered if you make several</span></label><input id="lb" name="label" maxlength="70"></div>
    <div class="f"><label for="bn">Batch name <span class="hint">optional, e.g. order reference</span></label><input id="bn" name="batch" maxlength="60"></div>
  </div><button class="btn">Create tags</button></form></div>`));
});

r.post('/tags/generate', (req, res) => {
  const n = Math.min(1000, Math.max(1, parseInt(req.body.count, 10) || 0));
  const product = TT.RENAMED[req.body.product] || A.clip(req.body.product, 60) || 'Custom';
  const batch = A.clip(req.body.batch, 60) || `${new Date().toISOString().slice(0, 10)}-${A.randomCode(4)}`;
  const owner = req.body.assign_to ? db.prepare("SELECT * FROM users WHERE id=? AND role='customer'").get(Number(req.body.assign_to)) : null;
  if (req.body.assign_to && !owner) return back(res, '/admin/tags/new', 'That business no longer exists.', 'err');
  const url = '';
  const baseLabel = A.clip(req.body.label, 70);
  const ins = db.prepare('INSERT INTO tags (code, claim_code, product, batch, created_at, user_id, assigned_at, label, mode, target_url) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const exists = db.prepare('SELECT 1 FROM tags WHERE code=?');
  let lastId;
  db.transaction(() => {
    for (let i = 0; i < n; i++) {
      let code; do { code = A.randomCode(7); } while (exists.get(code));
      const k = A.randomCode(8), now = Date.now();
      const lbl = baseLabel ? (n > 1 ? `${baseLabel} ${i + 1}` : baseLabel) : '';
      lastId = ins.run(code, `${k.slice(0, 4)}-${k.slice(4)}`, product, batch, now, owner ? owner.id : null, owner ? now : null, lbl, 'url', url || '').lastInsertRowid;
    }
  })();
  audit(req.user.id, 'tags_generated', 'batch', null, `${n} × ${product} (${batch})${owner ? ' → user ' + owner.id : ''}`);
  if (n === 1) return back(res, `/admin/tags/${lastId}`, `Tag created${owner ? ' for ' + (owner.business_name || owner.name) : ''}. Write the link below onto the chip${owner ? ", then tick it on one of their pages" : ''}.`);
  back(res, `/admin/tags?view=all&batch=${encodeURIComponent(batch)}`, `${n} tags created${owner ? ' for ' + (owner.business_name || owner.name) : ''}. Tick them and choose "Export selected" to get the links for writing onto chips.`);
});

r.get('/tags/export.csv', (req, res) => {
  const batch = A.clip(req.query.batch, 60);
  const rows = db.prepare(`SELECT t.code, t.claim_code, t.product, t.batch, t.label, u.email FROM tags t LEFT JOIN users u ON u.id=t.user_id WHERE (?='' OR t.batch=?) ORDER BY t.id`).all(batch, batch);
  const cell = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const out = ['code,nfc_url,activation_code,product,batch,label,customer_email'].concat(rows.map(r => [r.code, tagUrl(r.code), r.claim_code, r.product, r.batch, r.label, r.email].map(cell).join(','))).join('\r\n');
  audit(req.user.id, 'tags_exported', 'batch', null, batch || 'all');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="tags-${(batch || 'all').replace(/[^\w-]/g, '')}.csv"` });
  res.send('﻿' + out);
});

const getTag = req => db.prepare('SELECT * FROM tags WHERE id=?').get(Number(req.params.id));
r.get('/tags/:id', async (req, res) => {
  const t = getTag(req); if (!t) return res.status(404).send('Not found');
  const owner = t.user_id ? db.prepare('SELECT * FROM users WHERE id=?').get(t.user_id) : null;
  const qr = await QRCode.toString(tagUrl(t.code), { type: 'svg', margin: 1, width: 180 });
  res.send(adm(req, t.code, html`<div class="top"><div><h1 class="mono">${t.code}</h1><p class="sub">${t.product}${t.batch ? ' · batch ' + t.batch : ''} · created ${fmtDate(t.created_at)}</p></div><a class="btn ghost" href="/admin/tags">All tags</a></div>
  <div class="grid g2"><div class="card"><h2>Write this to the chip</h2>
    <div class="copy"><input id="u" readonly value="${tagUrl(t.code)}"><button class="btn sm ghost" type="button" data-copy="u">Copy</button></div>
    <p style="margin-top:12px">Activation code: <b class="mono">${t.claim_code}</b> <span class="hint">(print on the product card so the customer can activate it)</span></p>
    <div style="max-width:180px;margin-top:10px" aria-label="QR code backup">${require('../html').raw(qr)}</div>
    <p class="hint">QR code backup for phones without NFC.</p></div>
  <div class="card"><h2>Ownership &amp; settings</h2>
    <p>Customer: ${owner ? html`<a href="/admin/customers/${owner.id}">${owner.business_name || owner.name || owner.email}</a> ${badge(owner)}` : html`<span class="hint">Unassigned</span>`}</p>
    <form method="post" action="/admin/tags/${t.id}">${csrfField(req)}
      <div class="f"><label for="ow">Assign to customer email <span class="hint">leave blank to unassign</span></label><input id="ow" type="email" name="owner_email" value="${owner ? owner.email : ''}"></div>
      <div class="f"><label for="lb">Label</label><input id="lb" name="label" value="${t.label}" maxlength="80"></div>
      <div class="f"><label for="ty">Type</label><select id="ty" name="product">${(TT.TAG_TYPES.includes(t.product) ? TT.TAG_TYPES : [t.product || 'Custom', ...TT.TAG_TYPES]).map(x => html`<option ${x === t.product ? 'selected' : ''}>${x}</option>`)}</select></div>
      <label class="check f"><input type="checkbox" name="enabled" value="1" ${t.enabled ? 'checked' : ''}><span>Switched on</span></label>
      <button class="btn">Save</button></form></div></div>
  ${(() => { const pg = owner && t.mode === 'page' && t.page_id ? db.prepare('SELECT * FROM pages WHERE id=? AND user_id=?').get(t.page_id, owner.id) : null;
    return html`<div class="card"><h2>What it opens</h2>${pg ? html`<p><b>${pg.name}</b> <span class="hint">(${P.typeName(pg)}${P.directUrl(pg) ? ': ' + P.directUrl(pg) : ''})</span></p>
      <div class="row"><a class="btn sm" href="/admin/customers/${owner.id}/pages/${pg.id}">Edit page</a><a class="btn sm ghost" href="${P.directUrl(pg) || '/p/' + pg.public_id}" target="_blank" rel="noopener">Open it</a></div>
      <p class="hint" style="margin-top:10px">To change it, tick this tag on a different page of theirs.</p>`
      : owner ? html`<p class="down">Not set up yet.</p><p class="hint">Open one of ${owner.business_name || owner.name || 'their'}'s pages and tick this tag, or create a new page.</p>
      <div class="row"><a class="btn sm" href="/admin/customers/${owner.id}">Their pages</a><a class="btn sm ghost" href="/admin/customers/${owner.id}/pages/new">Create a page</a></div>`
      : t.mode === 'url' && t.target_url ? html`<p>Goes straight to <b>${t.target_url}</b></p><p class="hint">Assign it to a customer, then tick it on one of their pages.</p>`
      : html`<p class="hint">In stock. Assign it to a customer, then tick it on one of their pages.</p>`}</div>`; })()}
  ${(() => { const taps = db.prepare('SELECT COUNT(*) c FROM taps WHERE tag_id=?').get(t.id).c; const used = owner || taps;
    return html`<details class="box" style="margin-top:18px"><summary>Delete this tag</summary>
    <p class="hint" style="margin-top:10px">${used ? html`This tag ${owner ? 'belongs to a customer' : ''}${owner && taps ? ' and ' : ''}${taps ? html`has <b>${num(taps)}</b> recorded taps` : ''}. Deleting it breaks its link (the chip will show "Link not found") and removes its tap history from their stats. If it might be used again, switch it off or return it to stock instead.` : 'This tag has never been used. Deleting it breaks its link permanently.'}</p>
    <form method="post" action="/admin/tags/${t.id}/delete" data-confirm="Delete tag ${t.code}? This can't be undone.">${csrfField(req)}
      ${used ? html`<div class="f" style="max-width:280px"><label for="dc">Type <b class="mono">${t.code}</b> to confirm</label><input id="dc" name="confirm" autocomplete="off" required></div>` : ''}
      <button class="btn sm danger">Delete tag permanently</button></form></details>`; })()}`));
});

r.post('/tags/:id/design-page', (req, res) => D.handleCreate(req, res, {
  upload, imageExt, getTag: () => getTag(req), getOwner: t => (t.user_id ? db.prepare('SELECT * FROM users WHERE id=?').get(t.user_id) : null),
  ret: t => `/admin/tags/${t.id}`, actorId: req.user.id, done: (to, msg, kind) => back(res, to, msg, kind),
}));
r.post('/customers/:id/pages/:pid/style', (req, res) => {
  const u = getCustomer(req), p = custPage(req); if (!u || !p) return res.status(404).send('Not found');
  D.applyStyle(p, req.body);
  audit(req.user.id, 'page_style_by_admin', 'user', u.id, p.name);
  back(res, D.safeRet(req.body.ret) || pageBase(u, p), 'Design saved. It\'s live now.');
});

r.post('/tags/:id', (req, res) => {
  const t = getTag(req); if (!t) return res.status(404).send('Not found');
  const email = A.clip(req.body.owner_email, 200).toLowerCase();
  let owner = null;
  if (email) { owner = db.prepare('SELECT * FROM users WHERE email=?').get(email); if (!owner) return back(res, `/admin/tags/${t.id}`, 'No customer with that email.', 'err'); }
  const ownerChanged = (owner ? owner.id : null) !== t.user_id;
  if (req.body.product !== undefined) { const pt = A.clip(req.body.product, 60); if (pt) db.prepare('UPDATE tags SET product=? WHERE id=?').run(pt, t.id); }
  // What a tag opens is set on pages; a new owner starts with nothing set.
  db.prepare('UPDATE tags SET user_id=?, label=?, enabled=?, assigned_at=? WHERE id=?').run(
    owner ? owner.id : null, A.clip(req.body.label, 80), req.body.enabled ? 1 : 0, ownerChanged ? (owner ? Date.now() : null) : t.assigned_at, t.id);
  if (ownerChanged) db.prepare("UPDATE tags SET mode='page', page_id=NULL, target_url='' WHERE id=?").run(t.id);
  audit(req.user.id, 'tag_admin_updated', 'tag', t.id, `${t.code}${ownerChanged ? ' owner → ' + (email || 'none') : ''}`);
  back(res, `/admin/tags/${t.id}`, 'Tag saved.' + (ownerChanged && owner ? overNote(owner.id) : ''));
});

// ---------- audit ----------
r.post('/report-sample', async (req, res) => {
  const mail = require('../mail');
  if (!mail.enabled()) return back(res, '/admin', "Email sending isn't switched on.", 'err');
  const to = req.body.to === 'me' ? req.user.email : cfg.ENQUIRY_TO;
  const r = require('../report').sample();
  const ok = await mail.send(to, r.subject, r.text, { html: r.html });
  audit(req.user.id, 'report_sample_sent', 'user', req.user.id, to);
  back(res, '/admin', ok ? `Sample monthly report sent to ${to}.` : 'Sending failed. Check the email settings.', ok ? 'ok' : 'err');
});
r.get('/report-sample', (req, res) => {
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'");
  res.send(require('../report').sample().html);
});

// ---------- settings ----------
r.get('/settings', (req, res) => {
  const S = require('../settings');
  res.send(adm(req, 'Settings', html`<div class="top"><div><h1>Settings</h1></div></div>
  <div class="card" style="max-width:720px"><h2>Tag activation</h2>
    <form method="post" action="/admin/settings">${csrfField(req)}
      <label class="check f"><input type="checkbox" name="self_activation" value="1" ${S.selfActivation() ? 'checked' : ''}><span><b>Default: let customers activate tags themselves</b><br><span class="hint">On: customers can enter a tag code and activation code to link a tag to their account (useful when you post tags out). Off: you assign every tag in admin, and customers don't see any "Activate a tag" buttons. You can override this for any single customer on their page.</span></span></label>
      <button class="btn">Save</button></form></div>`));
});
r.post('/settings', (req, res) => {
  const S = require('../settings');
  S.set('self_activation', req.body.self_activation ? '1' : '0');
  audit(req.user.id, 'setting_changed', 'settings', null, `self_activation=${req.body.self_activation ? 1 : 0}`);
  back(res, '/admin/settings', req.body.self_activation ? 'Customers can now activate tags themselves.' : 'Tag activation is now managed by you only.');
});

// ---------- website enquiries ----------
const ENQ_STATUS = { new: ['New', 'b-warn'], contacted: ['Contacted', 'b-mute'], won: ['Became a customer', 'b-ok'], closed: ['Closed', 'b-mute'] };
r.get('/enquiries', (req, res) => {
  const view = Object.keys(ENQ_STATUS).includes(req.query.view) ? req.query.view : '';
  const counts = Object.fromEntries(db.prepare('SELECT status, COUNT(*) n FROM enquiries GROUP BY status').all().map(x => [x.status, x.n]));
  const rows = db.prepare(`SELECT * FROM enquiries WHERE (?='' OR status=?) ORDER BY created_at DESC LIMIT 500`).all(view, view);
  const mailOn = require('../mail').enabled();
  res.send(adm(req, 'Enquiries', html`<div class="top"><div><h1>Enquiries</h1><p class="sub">Everything sent through the forms on whatstappenin.com.</p></div>
    <a class="btn ghost" href="/admin/enquiries.csv">Export (CSV)</a></div>
    ${mailOn ? html`<div class="flash ok">New enquiries are also emailed to ${cfg.ENQUIRY_TO}.</div>` : html`<div class="flash warn">Email sending isn't switched on yet, so enquiries are saved here only. Check this page, or turn on email to get them in your inbox too.</div>`}
    <div class="chips"><a class="chip ${!view ? 'on' : ''}" href="/admin/enquiries">All <b>${Object.values(counts).reduce((a, b) => a + b, 0)}</b></a>
      ${Object.entries(ENQ_STATUS).map(([k, [l]]) => html`<a class="chip ${view === k ? 'on' : ''}" href="/admin/enquiries?view=${k}">${l} <b>${counts[k] || 0}</b></a>`)}</div>
    <div class="card">${rows.length ? html`<div class="scroll"><table><thead><tr><th>From</th><th>Business</th><th>Interested in</th><th>Message</th><th class="sm-hide">Received</th><th>Status</th></tr></thead><tbody>
    ${rows.map(e => html`<tr><td><b>${e.name}</b><br><a href="mailto:${e.email}">${e.email}</a>${e.phone ? html`<br><a href="tel:${e.phone}">${e.phone}</a>` : ''}${e.marketing_consent ? html`<br><span class="badge b-ok">Marketing OK</span>` : ''}${e.referred_by ? html`<br><span class="badge b-warn">Referred by ${Ref.name(e.referred_by)}</span>` : ''}</td>
      <td>${e.business_name || html`<span class="hint">–</span>`}${e.business_type ? html`<br><span class="hint">${e.business_type}</span>` : ''}</td>
      <td>${e.products || html`<span class="hint">${e.kind === 'contact' ? 'General message' : '–'}</span>`}</td>
      <td style="max-width:340px;white-space:pre-wrap">${e.message || html`<span class="hint">–</span>`}</td>
      <td class="sm-hide" style="white-space:nowrap">${fmtDateTime(e.created_at)}</td>
      <td><form method="post" action="/admin/enquiries/${e.id}">${csrfField(req)}<select name="status" aria-label="Status" onchange="this.form.submit()">${Object.entries(ENQ_STATUS).map(([k, [l]]) => html`<option value="${k}" ${e.status === k ? 'selected' : ''}>${l}</option>`)}</select><noscript><button class="btn sm">Save</button></noscript></form>${e.kind === 'register' && e.status !== 'won' ? html`<a class="btn sm" style="margin-top:8px" href="/admin/customers/new?enquiry=${e.id}">Add as customer</a>` : ''}</td></tr>`)}
    </tbody></table></div>` : html`<div class="empty">No enquiries ${view ? 'here' : 'yet'}.</div>`}</div>`));
});
r.post('/enquiries/:id', (req, res) => {
  const st = Object.keys(ENQ_STATUS).includes(req.body.status) ? req.body.status : null;
  if (!st) return back(res, '/admin/enquiries', 'Choose a status.', 'err');
  db.prepare('UPDATE enquiries SET status=? WHERE id=?').run(st, Number(req.params.id));
  back(res, '/admin/enquiries', 'Enquiry updated.');
});
r.get('/enquiries.csv', (req, res) => {
  const cell = v => { let x = String(v ?? ''); if (/^[=+\-@]/.test(x)) x = "'" + x; return /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
  const rows = db.prepare('SELECT * FROM enquiries ORDER BY created_at DESC').all();
  const out = ['received,name,email,phone,business,business_type,interested_in,message,marketing_consent,referred_by,status'].concat(rows.map(e => [new Date(e.created_at).toISOString(), e.name, e.email, e.phone, e.business_name, e.business_type, e.products, e.message, e.marketing_consent ? 'yes' : 'no', e.referred_by ? Ref.name(e.referred_by) : '', e.status].map(cell).join(','))).join('\r\n');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="enquiries.csv"' });
  res.send('﻿' + out);
});

// ---------- booked calls ----------
const Bk = require('../booking');
r.get('/bookings', (req, res) => {
  const now = Date.now(), h = Bk.hours();
  const up = db.prepare("SELECT * FROM bookings WHERE status='booked' AND starts_at>=? ORDER BY starts_at").all(now - Bk.SLOT);
  const past = db.prepare("SELECT * FROM bookings WHERE status!='booked' OR starts_at<? ORDER BY starts_at DESC LIMIT 30").all(now - Bk.SLOT);
  const blocks = db.prepare('SELECT * FROM booking_blocks WHERE ends_at>? ORDER BY starts_at').all(now);
  const free = Bk.slots(now).reduce((n, d) => n + d.slots.length, 0);
  const times = []; for (let m = 7 * 60; m <= 21 * 60; m += 20) times.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  const tsel = (name, v) => html`<select name="${name}" id="b-${name}">${times.map(t => html`<option ${t === v ? 'selected' : ''}>${t}</option>`)}</select>`;
  const row = (b, live) => html`<tr><td style="white-space:nowrap"><b>${Bk.whenDay(b.starts_at)}</b><br>${Bk.whenTime(b.starts_at)}</td>
    <td><b>${b.name}</b>${b.business_name ? html`<br><span class="hint">${b.business_name}</span>` : ''}</td>
    <td><a href="tel:${b.phone}">${b.phone}</a><br><a href="mailto:${b.email}">${b.email}</a></td>
    <td style="max-width:300px;white-space:pre-wrap">${b.message || html`<span class="hint">–</span>`}</td>
    <td>${live ? html`<form method="post" action="/admin/bookings/${b.id}/cancel" onsubmit="return confirm('Cancel this call? We’ll email them to say so.')">${csrfField(req)}<button class="btn sm ghost">Cancel</button></form>` : html`<span class="badge ${b.status === 'cancelled' ? 'b-mute' : 'b-ok'}">${b.status === 'cancelled' ? 'Cancelled' : 'Done'}</span>`}</td></tr>`;
  const table = (rows, live) => html`<div class="scroll"><table><thead><tr><th>When (UK time)</th><th>Who</th><th>Contact</th><th>Notes</th><th></th></tr></thead><tbody>${rows.map(b => row(b, live))}</tbody></table></div>`;
  res.send(adm(req, 'Calls', html`<div class="top"><div><h1>Calls</h1><p class="sub">20-minute calls booked from whatstappenin.com. Each booking is emailed to ${cfg.ENQUIRY_TO} with a calendar invite.</p></div></div>
    ${require('../mail').enabled() ? '' : html`<div class="flash warn">Email sending isn't switched on, so bookings are only shown here.</div>`}
    <div class="card"><h2>Coming up</h2>${up.length ? table(up, true) : html`<div class="empty">No calls booked yet. ${h.on ? `${free} free slots over the next two weeks.` : 'Booking is switched off.'}</div>`}</div>
    <div class="card"><h2>When people can book</h2><form method="post" action="/admin/bookings/hours">${csrfField(req)}
      <label class="check"><input type="checkbox" name="on" value="1" ${h.on ? 'checked' : ''}> <span>Let people book calls from the website</span></label>
      <fieldset style="border:0;padding:0;margin:14px 0"><legend class="hint">Days</legend>${[1, 2, 3, 4, 5, 6, 0].map(d => html`<label class="check" style="display:inline-flex;margin-right:12px"><input type="checkbox" name="days" value="${d}" ${h.days.includes(d) ? 'checked' : ''}> <span>${Bk.DAY_NAMES[d]}</span></label>`)}</fieldset>
      <div class="row" style="display:flex;gap:12px;flex-wrap:wrap"><div><label for="b-from">From</label>${tsel('from', h.from)}</div><div><label for="b-to">Until</label>${tsel('to', h.to)}</div></div>
      <p class="hint">Calls are 20 minutes, can be booked up to two weeks ahead, and need at least 3 hours' notice.</p>
      <button class="btn">Save</button></form></div>
    <div class="card"><h2>Block out time</h2><p class="hint">Away, busy or on holiday? Nobody can book these times.</p>
      <form method="post" action="/admin/bookings/block" style="display:flex;gap:12px;flex-wrap:wrap;align-items:end">${csrfField(req)}
        <div><label for="bl-date">Date</label><input id="bl-date" type="date" name="date" required></div>
        <div><label for="bl-from">From</label><select id="bl-from" name="from"><option value="">All day</option>${times.map(t => html`<option>${t}</option>`)}</select></div>
        <div><label for="bl-to">Until</label><select id="bl-to" name="to"><option value="">All day</option>${times.map(t => html`<option>${t}</option>`)}</select></div>
        <div><label for="bl-note">Note <span class="hint">(optional)</span></label><input id="bl-note" name="note" maxlength="80"></div>
        <button class="btn">Block</button></form>
      ${blocks.length ? html`<ul style="margin-top:14px">${blocks.map(b => html`<li style="display:flex;gap:10px;align-items:center;margin:6px 0">${Bk.whenDay(b.starts_at)}, ${Bk.whenTime(b.starts_at)} to ${Bk.whenTime(b.ends_at)}${b.note ? html` <span class="hint">(${b.note})</span>` : ''}<form method="post" action="/admin/bookings/block/${b.id}/remove">${csrfField(req)}<button class="btn sm ghost">Remove</button></form></li>`)}</ul>` : ''}</div>
    ${past.length ? html`<div class="card"><h2>Past and cancelled</h2>${table(past, false)}</div>` : ''}`));
});
r.post('/bookings/hours', (req, res) => {
  const b = req.body, days = [].concat(b.days || []).flatMap(v => String(v).split(',')).filter(v => v !== '').map(Number).filter(n => n >= 0 && n <= 6);
  const from = Bk.hm(b.from), to = Bk.hm(b.to);
  if (!from || !to || from[0] * 60 + from[1] + 20 > to[0] * 60 + to[1]) return back(res, '/admin/bookings', 'The finish time needs to be at least 20 minutes after the start.', 'err');
  const S = require('../settings');
  S.set('booking_on', b.on ? '1' : '0'); S.set('booking_days', days.join(',')); S.set('booking_from', b.from); S.set('booking_to', b.to);
  audit(req.user.id, 'booking_hours', 'settings', null, `${b.on ? 'on' : 'off'} ${days.join(',')} ${b.from}-${b.to}`);
  back(res, '/admin/bookings', 'Booking times saved.');
});
r.post('/bookings/block', (req, res) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(req.body.date || '');
  if (!m) return back(res, '/admin/bookings', 'Choose a date.', 'err');
  const f = Bk.hm(req.body.from) || [0, 0], t = req.body.to ? Bk.hm(req.body.to) : null;
  const s = Bk.at(+m[1], +m[2], +m[3], f[0], f[1]), e = t ? Bk.at(+m[1], +m[2], +m[3], t[0], t[1]) : Bk.at(+m[1], +m[2], +m[3], 0, 0) + 864e5;
  if (e <= s) return back(res, '/admin/bookings', 'The end time needs to be after the start.', 'err');
  db.prepare('INSERT INTO booking_blocks (starts_at, ends_at, note) VALUES (?,?,?)').run(s, e, String(req.body.note || '').slice(0, 80));
  back(res, '/admin/bookings', 'Time blocked out.');
});
r.post('/bookings/block/:id/remove', (req, res) => {
  db.prepare('DELETE FROM booking_blocks WHERE id=?').run(Number(req.params.id));
  back(res, '/admin/bookings', 'Removed.');
});
r.post('/bookings/:id/cancel', (req, res) => {
  const b = db.prepare("SELECT * FROM bookings WHERE id=? AND status='booked'").get(Number(req.params.id));
  if (!b) return back(res, '/admin/bookings', 'That call was already cancelled.', 'err');
  const c = Bk.cancel(b);
  audit(req.user.id, 'call_cancelled', 'booking', b.id, b.email);
  Bk.notify(c, 'cancelled', 'us').catch(e => console.error('Booking email failed:', e.message));
  back(res, '/admin/bookings', `Cancelled. We've emailed ${b.name} to let them know.`);
});

// ---------- sales team ----------
// Dropdown of salespeople for "Referred by" (keeps an old code that isn't on the team yet).
function salesSelect(id, current = '') {
  const team = db.prepare('SELECT name, slug, active FROM salespeople ORDER BY active DESC, name').all();
  const extra = current && !team.some(t => t.slug === current) ? [{ name: Ref.name(current), slug: current }] : [];
  return html`<select id="${id}" name="referred_by"><option value="">Nobody</option>${[...team, ...extra].map(t => html`<option value="${t.slug}" ${t.slug === current ? 'selected' : ''}>${t.name}${t.active === 0 ? ' (inactive)' : ''}</option>`)}</select>`;
}
// Sign-ups, customers, trials and paying customers for one link code.
function salesStats(code) {
  const st = { enq: 0, cust: 0, trial: 0, live: 0, month: 0 }, since = new Date(); since.setDate(1); since.setHours(0, 0, 0, 0);
  for (const e of db.prepare('SELECT created_at FROM enquiries WHERE referred_by=?').all(code)) { st.enq++; if (e.created_at >= since.getTime()) st.month++; }
  for (const u of db.prepare("SELECT * FROM users WHERE role='customer' AND referred_by=?").all(code)) {
    st.cust++;
    if (u.account_status !== 'active') continue;
    if (!u.billing_exempt && u.subscription_status === 'active') st.live++;
    else if (u.billing_exempt || u.subscription_status === 'trialing') st.trial++;
  }
  return st;
}
const salesQr = (code, width = 260) => QRCode.toString(Ref.link(code), { type: 'svg', margin: 1, width });
const getSalesperson = req => db.prepare('SELECT * FROM salespeople WHERE id=?').get(Number(req.params.id));

r.get('/referrals', (req, res) => res.redirect('/admin/sales'));
r.get('/sales', (req, res) => {
  const team = db.prepare('SELECT * FROM salespeople ORDER BY active DESC, name').all();
  const known = new Set(team.map(t => t.slug));
  const loose = [...new Set([...db.prepare("SELECT DISTINCT referred_by c FROM enquiries WHERE referred_by<>''").all(), ...db.prepare("SELECT DISTINCT referred_by c FROM users WHERE referred_by<>''").all()].map(x => x.c))].filter(c => !known.has(c));
  res.send(adm(req, 'Sales team', html`<div class="top"><div><h1>Sales team</h1><p class="sub">Add someone who sells for you and they get their own QR code. Every business that signs up by scanning it is filed under their name.</p></div></div>
  <div class="grid g2" style="align-items:start">
  <div class="card"><h2>Add a salesperson</h2>
    <form method="post" action="/admin/sales">${csrfField(req)}<div class="fgrid">
      <div class="f full"><label for="sn">Name</label><input id="sn" name="name" required maxlength="80" placeholder="e.g. Harry Biggerstaff"></div>
      <div class="f"><label for="se">Email <span class="hint">optional</span></label><input id="se" type="email" name="email" maxlength="200"></div>
      <div class="f"><label for="sp">Phone <span class="hint">optional</span></label><input id="sp" type="tel" name="phone" maxlength="40"></div></div>
      <button class="btn">Add and make their QR code</button></form></div>
  <div class="card"><h2>How it works</h2><ol style="margin:0;padding-left:20px;line-height:1.6">
    <li>Add the person here. They get a link and a QR code with their name on it.</li>
    <li>Send them the QR code (download it, or print a card). They show it on their phone or leave the card behind.</li>
    <li>The business owner scans it and fills in the free-trial form on their own phone.</li>
    <li>The sign-up appears in Enquiries marked with the salesperson's name. Press "Add as customer" and it stays credited to them.</li></ol></div></div>
  <div class="card"><h2>Your team</h2>
    ${team.length ? html`<div class="scroll"><table><thead><tr><th>Salesperson</th><th class="n">Sign-ups</th><th class="n sm-hide">This month</th><th class="n">Customers</th><th class="n">On trial / free</th><th class="n">Paying</th><th></th></tr></thead><tbody>
    ${team.map(t => { const st = salesStats(t.slug); return html`<tr><td><a href="/admin/sales/${t.id}"><b>${t.name}</b></a>${t.active ? '' : html` <span class="badge b-mute">Inactive</span>`}<br><span class="mono hint">?ref=${t.slug}</span></td>
      <td class="n">${st.enq}</td><td class="n sm-hide">${st.month}</td><td class="n">${st.cust}</td><td class="n">${st.trial}</td><td class="n"><b>${st.live}</b></td><td class="n"><a class="btn sm" href="/admin/sales/${t.id}">Open</a></td></tr>`; })}
    </tbody></table></div><p class="hint" style="margin-top:10px">Sign-ups are forms sent through their QR code. Customers are accounts you've set up from those. Paying means their subscription is active.</p>`
    : html`<div class="empty">No salespeople yet. Add your first one above.</div>`}</div>
  ${loose.length ? html`<div class="card"><h2>Links used by people not on your team</h2><p class="hint">Someone signed up through a link code that doesn't belong to anyone here. Add them so their sign-ups are counted.</p>
    ${loose.map(c => html`<form method="post" action="/admin/sales" class="row" style="margin-top:8px">${csrfField(req)}<input type="hidden" name="slug" value="${c}"><span style="flex:1"><b>${Ref.label(c)}</b> <span class="mono hint">?ref=${c}</span> · ${salesStats(c).enq} sign-ups</span><input name="name" value="${Ref.label(c)}" maxlength="80" aria-label="Name" style="max-width:220px"><button class="btn sm">Add to team</button></form>`)}</div>` : ''}`));
});
r.post('/sales', (req, res) => {
  const name = A.clip(req.body.name, 80);
  if (!name) return back(res, '/admin/sales', 'Add their name.', 'err');
  const email = A.clip(req.body.email, 200);
  if (email && !A.validEmail(email)) return back(res, '/admin/sales', "That email address doesn't look right.", 'err');
  const wanted = Ref.slug(req.body.slug);
  const code = wanted && !db.prepare('SELECT 1 FROM salespeople WHERE slug=?').get(wanted) ? wanted : Ref.freshSlug(name);
  if (!code) return back(res, '/admin/sales', 'Use letters or numbers in their name.', 'err');
  const id = db.prepare('INSERT INTO salespeople (name, slug, email, phone, created_at) VALUES (?,?,?,?,?)').run(name, code, email, A.clip(req.body.phone, 40), Date.now()).lastInsertRowid;
  audit(req.user.id, 'salesperson_added', 'salesperson', id, `${name} (${code})`);
  back(res, `/admin/sales/${id}`, `${name} has been added. Send them their QR code below.`);
});
r.get('/sales/:id', async (req, res) => {
  const t = getSalesperson(req); if (!t) return res.status(404).send('Not found');
  const st = salesStats(t.slug), link = Ref.link(t.slug);
  const enq = db.prepare('SELECT * FROM enquiries WHERE referred_by=? ORDER BY created_at DESC').all(t.slug);
  const cust = db.prepare("SELECT * FROM users WHERE role='customer' AND referred_by=? ORDER BY created_at DESC").all(t.slug);
  res.send(adm(req, t.name, html`<div class="top"><div><p class="sub"><a href="/admin/sales">Sales team</a></p><h1>${t.name}${t.active ? '' : html` <span class="badge b-mute">Inactive</span>`}</h1>
    <p class="sub">${[t.email, t.phone].filter(Boolean).join(' · ') || 'No contact details'} · added ${fmtDate(t.created_at)}</p></div></div>
  <div class="statgrid">
    <div class="stat"><div class="l">Sign-ups</div><div class="v">${st.enq}</div><div class="d flat">${st.month} this month</div></div>
    <div class="stat"><div class="l">Customers</div><div class="v">${st.cust}</div></div>
    <div class="stat"><div class="l">On trial / free</div><div class="v">${st.trial}</div></div>
    <div class="stat"><div class="l">Paying</div><div class="v">${st.live}</div></div></div>
  <div class="grid g2" style="align-items:start">
  <div class="card"><h2>Their QR code</h2>
    <div class="refqr">${raw(await salesQr(t.slug))}<p><b>Scan to start your free trial</b><br><span class="hint">What's Tappenin'? · with ${t.name}</span></p></div>
    <div class="row" style="margin-top:14px;justify-content:center"><a class="btn sm" href="/admin/sales/${t.id}/qr.png" download="qr-${t.slug}.png">Download QR (PNG)</a><a class="btn sm ghost" href="/admin/sales/${t.id}/card" target="_blank" rel="noopener">Print a card</a></div>
    <p class="hint" style="margin-top:14px">Or send them the link:</p><div class="copy"><input id="sl" readonly value="${link}"><button class="btn sm ghost" type="button" data-copy="sl">Copy</button></div></div>
  <div class="card"><h2>Details</h2>
    <form method="post" action="/admin/sales/${t.id}">${csrfField(req)}<div class="fgrid">
      <div class="f full"><label for="sn">Name</label><input id="sn" name="name" value="${t.name}" required maxlength="80"></div>
      <div class="f"><label for="se">Email</label><input id="se" type="email" name="email" value="${t.email}" maxlength="200"></div>
      <div class="f"><label for="sp">Phone</label><input id="sp" type="tel" name="phone" value="${t.phone}" maxlength="40"></div>
      <label class="check f full"><input type="checkbox" name="active" value="1" ${t.active ? 'checked' : ''}><span>Active <span class="hint">untick when they stop selling. Their QR code keeps working and sign-ups are still credited to them.</span></span></label></div>
      <button class="btn sm">Save details</button></form>
    <p class="hint" style="margin-top:12px">Their link code is <span class="mono">${t.slug}</span>. It stays the same if you change their name, so printed QR codes keep working.</p></div></div>
  <div class="card"><h2>Sign-ups from their QR code</h2>
    ${enq.length ? html`<div class="scroll"><table><thead><tr><th>Received</th><th>From</th><th>Business</th><th>Status</th><th></th></tr></thead><tbody>
    ${enq.map(e => html`<tr><td style="white-space:nowrap">${fmtDateTime(e.created_at)}</td><td><b>${e.name}</b><br><a href="mailto:${e.email}">${e.email}</a>${e.phone ? html`<br><a href="tel:${e.phone}">${e.phone}</a>` : ''}</td>
      <td>${e.business_name || html`<span class="hint">–</span>`}${e.business_type ? html`<br><span class="hint">${e.business_type}</span>` : ''}</td><td><span class="badge ${ENQ_STATUS[e.status] ? ENQ_STATUS[e.status][1] : 'b-mute'}">${ENQ_STATUS[e.status] ? ENQ_STATUS[e.status][0] : e.status}</span></td>
      <td class="n">${e.kind === 'register' && e.status !== 'won' ? html`<a class="btn sm" href="/admin/customers/new?enquiry=${e.id}">Add as customer</a>` : ''}</td></tr>`)}</tbody></table></div>` : html`<div class="empty">No sign-ups yet.</div>`}</div>
  <div class="card"><h2>Their customers</h2>
    ${cust.length ? html`<div class="scroll"><table><thead><tr><th>Customer</th><th>Status</th><th>Plan</th><th class="sm-hide">Joined</th></tr></thead><tbody>
    ${cust.map(u => html`<tr><td><a href="/admin/customers/${u.id}"><b>${u.business_name || u.name || '(no name)'}</b></a><br><span class="hint">${u.email}</span></td><td>${badge(u)}</td>
      <td>${u.billing_exempt ? 'Billed manually' : u.plan_name || (u.subscription_status ? billing.SUB_LABEL[u.subscription_status] : '–')}</td><td class="sm-hide">${fmtDate(u.created_at)}</td></tr>`)}</tbody></table></div>` : html`<div class="empty">No customers yet. When you add one of their sign-ups as a customer, it shows here.</div>`}</div>`));
});
r.post('/sales/:id', (req, res) => {
  const t = getSalesperson(req); if (!t) return res.status(404).send('Not found');
  const name = A.clip(req.body.name, 80), email = A.clip(req.body.email, 200);
  if (!name) return back(res, `/admin/sales/${t.id}`, 'Add their name.', 'err');
  if (email && !A.validEmail(email)) return back(res, `/admin/sales/${t.id}`, "That email address doesn't look right.", 'err');
  db.prepare('UPDATE salespeople SET name=?, email=?, phone=?, active=? WHERE id=?').run(name, email, A.clip(req.body.phone, 40), req.body.active ? 1 : 0, t.id);
  audit(req.user.id, 'salesperson_updated', 'salesperson', t.id, name);
  back(res, `/admin/sales/${t.id}`, 'Saved.');
});
r.get('/sales/:id/qr.png', async (req, res) => {
  const t = getSalesperson(req); if (!t) return res.status(404).send('Not found');
  res.set({ 'Content-Type': 'image/png', 'Content-Disposition': `attachment; filename="qr-${t.slug}.png"` });
  res.send(await QRCode.toBuffer(Ref.link(t.slug), { type: 'png', margin: 2, width: 1000 }));
});
// A printable card: QR code, the salesperson's name and a short line for the business owner.
r.get('/sales/:id/card', async (req, res) => {
  const t = getSalesperson(req); if (!t) return res.status(404).send('Not found');
  res.send(`<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QR card · ${esc(t.name)}</title>
<style>@page{size:A6;margin:0}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#eee}
.card{width:105mm;height:148mm;margin:10mm auto;background:#F7F472;color:#141414;box-sizing:border-box;padding:10mm 9mm;display:flex;flex-direction:column;align-items:center;text-align:center;border-radius:4mm}
.card img{width:28mm;margin-bottom:6mm}.q{background:#fff;padding:4mm;border-radius:4mm;border:1mm solid #141414}.q svg{display:block;width:62mm;height:62mm}
h1{font-size:19pt;line-height:1.1;margin:7mm 0 2mm}p{margin:0;font-size:10.5pt}.by{margin-top:auto;font-size:9.5pt;font-weight:700}
.tip{text-align:center;font-size:13px;color:#444}@media print{body{background:none}.card{margin:0;border-radius:0}.tip{display:none}}</style></head><body>
<p class="tip">Print on A6, or on A4 and trim. <button onclick="print()">Print</button></p>
<div class="card"><img src="/static/wordmark.png" alt="What's Tappenin'?" onerror="this.remove()"><div class="q">${await salesQr(t.slug, 400)}</div>
<h1>Scan for your free trial</h1><p>Tap-to-review cards for your counter and tables. Scan with your phone camera and fill in the short form.</p>
<div class="by">Your contact: ${esc(t.name)}${t.phone ? ' · ' + esc(t.phone) : ''}</div></div></body></html>`);
});

r.get('/audit', (req, res) => {
  const rows = db.prepare('SELECT a.*, u.email actor FROM audit a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.ts DESC LIMIT 300').all();
  res.send(adm(req, 'Activity log', html`<div class="top"><div><h1>Activity log</h1><p class="sub">Latest 300 events: sign-ins, changes, payments and admin actions.</p></div></div>
  <div class="card"><div class="scroll"><table><thead><tr><th>When</th><th>Who</th><th>What</th><th>Target</th><th>Detail</th></tr></thead><tbody>
  ${rows.map(l => html`<tr><td style="white-space:nowrap">${fmtDateTime(l.ts)}</td><td>${l.actor || (l.actor_id ? '#' + l.actor_id : 'System / Stripe')}</td><td><b>${l.action.replace(/_/g, ' ')}</b></td>
    <td>${l.target_type === 'user' && l.target_id ? html`<a href="/admin/customers/${l.target_id}">customer #${l.target_id}</a>` : l.target_type === 'tag' && l.target_id ? html`<a href="/admin/tags/${l.target_id}">tag #${l.target_id}</a>` : l.target_type}</td><td class="hint">${l.detail}</td></tr>`)}
  </tbody></table></div></div>`));
});

module.exports = r;
