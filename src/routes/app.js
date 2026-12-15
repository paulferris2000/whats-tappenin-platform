const express = require('express');
const TT = require('../tagtypes');
const Pd = require('../period');
const G = require('../guides');
const S = require('../settings');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { db, audit } = require('../db');
const A = require('../auth');
const { html, num, fmtDate, fmtDateTime } = require('../html');
const { page, csrfField } = require('../layout');
const { barChart, lineChart, change, DAY } = require('../charts');
const stats = require('../stats');
const P = require('../pages');
const reviews = require('../reviews');
const D = require('../design');
const cfg = require('../config');

const r = express.Router();
r.use(A.requireLogin);

const back = (res, to, msg, kind = 'ok') => res.redirect(`${to}${to.includes('?') ? '&' : '?'}${kind}=${encodeURIComponent(msg)}`);
const tagUrl = code => `${cfg.TAP_BASE_URL}/t/${code}`;
const PLATFORM = { google: 'Google', tripadvisor: 'Tripadvisor', other: 'Other' };

function accessBanner(u) {
  const a = A.access(u);
  if (a.ok && a.reason !== 'grace') return '';
  const msg = {
    grace: 'Your last payment failed. Please update your card to keep your tags working.',
    frozen: `Your account is frozen, so your tags show an "unavailable" page.${u.status_reason ? ' Reason: ' + u.status_reason : ''} Contact us to resolve this.`,
    unpaid: 'Your subscription is unpaid, so your tags currently show an "unavailable" page. Update your billing to switch them back on.',
    no_subscription: 'Choose a plan to activate your tags. Until then they show an "unavailable" page.',
  }[a.reason] || '';
  return msg ? html`<div class="flash warn">${msg} ${['unpaid', 'grace', 'no_subscription'].includes(a.reason) ? html`<a href="/app/billing">Go to billing →</a>` : ''}</div>` : '';
}

// "Find my review link" in the page editor: search Google for the business. 40 searches an hour per account.
const findHits = new Map();
r.get('/places', async (req, res) => {
  if (!reviews.placesAvailable()) return res.status(404).json({ ok: false, error: 'Search is not switched on.' });
  const now = Date.now(), h = (findHits.get(req.user.id) || []).filter(t => t > now - 3600e3);
  if (h.length >= 40) return res.status(429).json({ ok: false, error: 'Too many searches. Try again in a while, or paste the link.' });
  h.push(now); findHits.set(req.user.id, h);
  try { res.json({ ok: true, places: await reviews.findPlaces(req.query.q) }); }
  catch (e) { res.status(502).json({ ok: false, error: "Couldn't search Google just now. Try again, or paste the link." }); }
});
// After picking their business: how many Google reviews it has right now.
r.get('/places/info', async (req, res) => {
  if (!reviews.placesAvailable() || !reviews.isPlaceId(req.query.id)) return res.status(404).json({ ok: false });
  try { const v = await reviews.googlePlaceLive(String(req.query.id)); res.json({ ok: true, name: v.name, rating: v.rating, count: v.count }); }
  catch { res.status(502).json({ ok: false }); }
});

// ---------- dashboard (also reused by admin for a single customer) ----------
// Five stars filled to the rating, e.g. 4.7 = four and most of the fifth.
const starsHtml = r => html`<span class="gstars" style="--p:${Math.max(0, Math.min(100, (Number(r) || 0) / 5 * 100)).toFixed(0)}%" role="img" aria-label="${Number(r).toFixed(1)} out of 5 stars">★★★★★</span>`;
function reviewSummary(x, { chart = false } = {}) {
  const title = html`<b>${PLATFORM[x.platform]}${x.label ? ' · ' + x.label : ''}</b>`;
  if (x.platform === 'tripadvisor' || reviews.isGoogleLink(x)) {
    const src = PLATFORM[x.platform];
    if (x.live) return html`<div style="margin-bottom:14px"><div class="row" style="justify-content:space-between">${title}<span class="rv-live">${x.live.rating ? html`${starsHtml(x.live.rating)} <b>${x.live.rating.toFixed(1)}</b> · ` : ''}${num(x.live.count)} reviews</span></div>
      <p class="hint" style="margin:4px 0 0">Live from ${src}${x.live.name && x.platform === 'google' ? ' · ' + x.live.name : ''}${x.live.url ? html` · <a href="${x.live.url}" target="_blank" rel="noopener">View listing</a>` : ''}</p></div>`;
    return html`<div style="margin-bottom:14px"><div class="row" style="justify-content:space-between">${title}<span class="hint">${x.liveError === 'off' ? 'Live stats switching on soon' : x.external_id ? `Couldn't reach ${src} just now` : 'Not connected'}</span></div></div>`;
  }
  return html`<div style="margin-bottom:14px"><div class="row" style="justify-content:space-between">${title}
    <span>${x.latest ? html`${x.latest.rating ? html`${starsHtml(x.latest.rating)} <b>${Number(x.latest.rating).toFixed(1)}</b> · ` : ''}${num(x.latest.count)} reviews <span class="${x.gained > 0 ? 'up' : 'flat'}" style="font-weight:700">${x.gained > 0 ? `+${x.gained}` : ''}</span>` : html`<span class="hint">Waiting for the first update</span>`}</span></div>
    ${chart ? lineChart(x.points) : ''}</div>`;
}

async function dashboardBody(userId, period = Pd.fromQuery({}), { setupDone = true } = {}) {
  const s = stats.summary(userId, period);
  const tags = stats.tagTable(userId, period);
  const vs = Pd.vsText(period), pl = period.label.toLowerCase().startsWith('last') || period.label.startsWith('This') || period.label === 'All time' ? period.label.toLowerCase() : period.label;
  // Dashboard review numbers are Google only for now (Tripadvisor stays on the Reviews screen).
  const srcs = (await reviews.withLive(stats.reviewSources(userId).filter(x => x.platform === 'google')));
  const reviewsOn = reviews.reviewsOn();
  const tc = period.allTime ? { cls: 'flat', text: 'since your first tap' } : change(s.taps, s.tapsPrev, vs), rc = period.allTime ? { cls: 'flat', text: 'since your first tap' } : change(s.reviewClicks, s.reviewClicksPrev, vs);
  const gained = srcs.reduce((a, x) => a + (x.platform === 'google' && !reviews.isGoogleLink(x) ? (x.gained || 0) : 0), 0);
  const hasAutoGoogle = srcs.some(x => x.platform === 'google' && !reviews.isGoogleLink(x) && x.latest);
  const totalReviews = srcs.reduce((a, x) => a + (x.live && !(hasAutoGoogle && x.platform === 'google') ? x.live.count : x.platform === 'google' && x.latest ? x.latest.count : 0), 0);
  const hasData = srcs.some(x => x.live || (x.platform === 'google' && x.latest));
  const rated = srcs.filter(x => x.live && x.live.rating && x.live.count);
  const avgRating = rated.length ? rated.reduce((a, x) => a + x.live.rating * x.live.count, 0) / rated.reduce((a, x) => a + x.live.count, 0) : 0;
  const conv = s.taps ? Math.round((s.reviewClicks / s.taps) * 100) : 0;
  if (!s.allTimeTaps) return html`${setupDone ? welcomeCard(userId) : ''}${tagList(tags, period, userId)}`;
  return html`
  <div class="statgrid">
    <div class="stat"><div class="l">Taps · ${pl}</div><div class="v">${num(s.taps)}</div><div class="d ${tc.cls}">${tc.text}</div></div>
    <div class="stat"><div class="l">Review button clicks · ${pl}</div><div class="v">${num(s.reviewClicks)}</div><div class="d ${rc.cls}">${rc.text}</div></div>
    ${reviewsOn ? html`<div class="stat"><div class="l">Google reviews</div><div class="v">${hasData ? num(totalReviews) : '–'}</div><div class="d flat">${hasData ? (hasAutoGoogle ? html`<span class="${gained > 0 ? 'up' : 'flat'}">${gained > 0 ? '+' : ''}${num(gained)} on Google this month</span>` : avgRating ? html`${starsHtml(avgRating)} ${avgRating.toFixed(1)} rating` : 'live from Google & Tripadvisor') : html`<a href="/app/reviews">Connect your reviews</a>`}</div></div>
    ` : ''}<div class="stat"><div class="l">Tap to review rate</div><div class="v">${s.taps ? conv + '%' : '–'}</div><div class="d flat">of taps led to a review click</div></div>
  </div>
  <p class="hint statnote">Review clicks are people who pressed a review button on your page. Google and Tripadvisor don't tell us whether they finished writing one${reviewsOn ? ', so your live review count is shown separately' : ''}.</p>
  <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:8px"><h2>${period.bucket === 'month' ? 'Monthly' : 'Daily'} activity</h2>
    <span class="row hint"><span style="display:inline-block;width:12px;height:12px;background:#F2D93B;border-radius:3px"></span>Taps <span style="display:inline-block;width:12px;height:12px;background:#141414;border-radius:3px;margin-left:8px"></span>Review clicks</span></div>
    ${barChart(s.tapSeries, { second: s.clickSeries, name: 'Taps', name2: 'Review clicks', detail: stats.breakdown(userId, period) })}
  </div>
  ${reviewsOn ? html`<div class="card"><h2>Reviews</h2>
    ${srcs.length ? srcs.map(x => reviewSummary(x)) : html`<p class="hint">Your Google rating and review count appear here automatically. <a href="/app/reviews">Connect Google</a>.</p>`}
    ${s.byPlatform.length ? html`<p class="hint">Review clicks (${pl}): ${s.byPlatform.map(b => `${PLATFORM[b.target] || b.target} ${num(b.n)}`).join(' · ')}</p>` : ''}
  </div>` : ''}
  ${wentCard(stats.whereWent({ userId, from: period.start, to: period.end }), period.allTime ? 'all time' : period.label.toLowerCase())}
  ${tagList(tags, period, userId)}`;
}

// "Where people went after tapping" card (dashboard, tag screen, admin overview).
function wentCard(groups, sub, { title = 'Where people went after tapping' } = {}) {
  const ICONS = require('../socialicons');
  if (!groups.length) return '';
  const total = groups.reduce((a, g) => a + g.rows.reduce((s, r) => s + r.n, 0), 0);
  const max = Math.max(1, ...groups.flatMap(g => g.rows.map(r => r.n)));
  const colour = (g, r) => g === 'Reviews' ? '#F2D93B' : r.icon ? (ICONS[r.icon].hex === '#000000' ? '#141414' : ICONS[r.icon].hex) : '#9A9A90';
  return html`<div class="card"><div class="row" style="justify-content:space-between;align-items:baseline;margin-bottom:4px"><h2>${title}</h2><span class="hint">${sub}</span></div>
    <p class="hint" style="margin:0 0 4px">${num(total)} click${total === 1 ? '' : 's'} on the buttons on ${title.includes('this tag') ? 'its page' : 'your pages'}.</p>
    ${groups.map(g => html`<div class="went-g">${g.group} · ${num(g.rows.reduce((s, r) => s + r.n, 0))}</div>
      ${g.rows.map(r => html`<div class="went-r"><span>${r.icon ? html`<svg viewBox="0 0 24 24" fill="${colour(g.group, r)}" aria-hidden="true"><path d="${ICONS[r.icon].path}"/></svg>` : ''}${r.label}</span><span class="bar"><i style="width:${r.n ? Math.max(3, r.n / max * 100) : 0}%;background:${colour(g.group, r)}"></i></span><b>${num(r.n)}</b></div>`)}`)}
    ${(() => { const so = groups.some(g => g.group === 'Socials'), ot = groups.some(g => g.group === 'Other');
      return so || ot ? html`<p class="hint" style="margin:10px 0 0">${so && ot ? 'Social and other clicks' : so ? 'Social clicks' : 'These clicks'} show visits${so ? ', not follows' : ''}. They don't count towards review numbers.</p>` : ''; })()}</div>`;
}

// Setup checklist for new accounts: one clear next step at a time.
function setupSteps(u) {
  const a = A.access(u);
  const nTags = db.prepare('SELECT COUNT(*) n FROM tags WHERE user_id=?').get(u.id).n;
  const nPages = db.prepare('SELECT COUNT(*) n FROM pages WHERE user_id=?').get(u.id).n;
  const live = !!db.prepare("SELECT 1 FROM tags WHERE user_id=? AND enabled=1 AND ((mode='page' AND page_id IS NOT NULL) OR (mode='url' AND target_url<>'')) LIMIT 1").get(u.id);
  const steps = [];
  if (a.reason === 'no_subscription') steps.push({ title: 'Choose your plan', text: 'Your tags show an "unavailable" page until you choose a plan.', done: false, href: '/app/billing', btn: 'Choose a plan' });
  steps.push(S.canActivate(u)
    ? { title: 'Activate your tags', text: 'Enter the tag code and activation code from the card in your box.', done: nTags > 0, href: '/app/claim', btn: 'Activate a tag' }
    : { title: 'Your tags', text: nTags ? 'Your tags are linked to your account.' : "We'll link your tags to your account before they arrive.", done: nTags > 0 });
  steps.push({ title: 'Make your page', text: 'Pick a page type and fill it in. You\'ll see it on a phone as you type.', done: nPages > 0, href: '/app/pages/new', btn: 'Make a page' });
  steps.push({ title: 'Point your tag at it', text: 'Choose which page each tag opens.', done: live, href: '/app/tags', btn: 'Open My tags' });
  return steps;
}
function setupCard(steps) {
  const open = steps.findIndex(x => !x.done && x.href), cur = open >= 0 ? open : steps.findIndex(x => !x.done);
  return html`<div class="card setup"><h2>Let's get you set up</h2><p class="hint">${cur + 1 > 1 ? `${cur} of ${steps.length} done. ` : ''}Next: ${steps[cur].title.toLowerCase()}.</p>
    <ol class="setup-steps">${steps.map((x, i) => html`<li class="${x.done ? 'done' : i === cur ? 'now' : ''}"><span class="dot" aria-hidden="true">${x.done ? '✓' : i + 1}</span><div><b>${x.title}</b>${x.done ? html` <span class="hint">done</span>` : !x.href && i !== cur ? html`<p class="hint">${x.text}</p>` : ''}
      ${i === cur ? html`<p class="hint">${x.text}</p>${x.href ? html`<a class="btn sm" href="${x.href}">${x.btn}</a>` : ''}` : ''}</div></li>`)}</ol>
    <p class="hint" style="margin:12px 0 0">Stuck? The <a href="/app/guides/getting-started">setup guide</a> walks you through it.</p></div>`;
}

// Friendly first view once a tag is live but nothing tapped yet.
function welcomeCard(userId) {
  const pg = db.prepare("SELECT p.public_id, p.name FROM tags t JOIN pages p ON p.id=t.page_id WHERE t.user_id=? AND t.mode='page' ORDER BY t.id LIMIT 1").get(userId);
  return html`<div class="card welcome"><h2>Your tags are live 🎉</h2>
    <p>Tap one with your own phone to check it opens the right thing. As soon as a customer taps one of your tags, you'll see it here: every tap, every review click, and which spot works best.</p>
    <div class="row">${pg ? html`<a class="btn" href="/p/${pg.public_id}" target="_blank" rel="noopener">See your ${pg.name.toLowerCase().includes('review') ? 'review page' : 'page'}</a>` : ''}<a class="btn ghost" href="/app/tags">My tags</a></div>
    <ol><li>Put your tag where happy customers pay or chat: by the till or on tables.</li><li>When someone says they loved it, point to the tag: "Tap there to leave us a review."</li><li>Your own visits while signed in aren't counted, so your numbers stay real.</li></ol></div>`;
}

// Per-tag numbers: compact rows on phones, a table on bigger screens.
function tagList(tags, period, userId) {
  const sub = period.allTime ? 'all time' : period.label.toLowerCase();
  return html`<div class="card"><h2>Your tags</h2>
    ${tags.length ? html`<div class="only-sm">${tags.map(t => html`<a class="tagrow" href="/app/tags/${t.id}"><span><b>${t.label || 'Untitled tag'}</b><span class="hint">${t.mode === 'page' ? (t.page_name || 'Not set up yet') : (t.target_url ? 'Web link' : 'Not set up yet')}${t.last_tap ? ' · last tap ' + fmtDate(t.last_tap) : ''}</span></span>
      <span class="nums"><b>${num(t.taps30)}</b> taps<br><span class="hint">${num(t.reviews30)} review clicks</span></span></a>`)}<p class="hint" style="margin:8px 0 0">Numbers for ${sub}.</p></div>
    <div class="only-lg scroll"><table><thead><tr><th>Tag</th><th>Goes to</th><th class="n">Taps</th><th class="n">Review clicks</th><th class="n sm-hide">All time</th><th class="sm-hide">Last tap</th></tr></thead><tbody>
      ${tags.map(t => html`<tr><td><b>${t.label || 'Untitled tag'}</b><br><span class="mono hint">${t.code}</span></td>
        <td>${t.mode === 'page' ? (t.page_name || html`<span class="hint">No page</span>`) : (t.target_url ? html`<span class="hint">${t.target_url.replace(/^https?:\/\//, '').slice(0, 40)}</span>` : html`<span class="hint">Not set</span>`)}</td>
        <td class="n">${num(t.taps30)}</td><td class="n">${num(t.reviews30)}</td><td class="n">${num(t.taps_all)}</td><td>${t.last_tap ? fmtDateTime(t.last_tap) : '–'}</td></tr>`)}
    </tbody></table></div>` : html`<div class="empty">No tags yet. ${S.canActivate(db.prepare("SELECT self_activation FROM users WHERE id=?").get(userId)) ? html`<a href="/app/claim">Activate your first tag</a>.` : html`We'll link your tags to your account before they arrive.`}</div>`}
  </div>`;
}

r.get('/', async (req, res) => {
  const u = req.user;
  res.send(page(req, 'Dashboard', html`
    <div class="top"><div><h1>Hello${u.name ? ', ' + u.name.split(' ')[0] : ''}</h1><p class="sub">Here's how your tags are doing.</p></div>
      ${S.canActivate(req.user) ? html`<a class="btn ghost" href="/app/claim">Activate a tag</a>` : ''}</div>
    ${(() => { const n = db.prepare('SELECT COUNT(*) n FROM form_responses WHERE user_id=? AND read_at IS NULL').get(u.id).n; return n ? html`<a class="flash ok newresp" href="/app/responses">You have ${n} new form ${n === 1 ? 'response' : 'responses'}. <u>See ${n === 1 ? 'it' : 'them'}</u></a>` : ''; })()}
    ${(() => { const steps = setupSteps(u); req._setupDone = steps.every(x => x.done); return req._setupDone ? accessBanner(u) : html`${A.access(u).reason === 'no_subscription' ? '' : accessBanner(u)}${setupCard(steps)}`; })()}${(() => { const first = stats.firstTap(u.id); req._period = Pd.fromQuery(req.query, { earliest: first }); return first ? Pd.bar(req._period, '/app', first) : ''; })()}${await dashboardBody(u.id, req._period, { setupDone: req._setupDone })}`));
});

// ---------- guides ----------
r.get('/guides', (req, res) => {
  res.send(page(req, 'Guides', html`<div class="top"><div><h1>Guides</h1><p class="sub">Step-by-step help for everything in your portal.</p></div></div>
    <div class="card guide-hero"><div><h2>New here?</h2><p class="hint">Get your first tag live in about five minutes.</p></div><a class="btn" href="/app/guides/getting-started">Start the setup guide</a></div>
    ${G.GROUPS.filter(g => g !== 'Start here').map(g => html`<h2 class="guide-group">${g}</h2><div class="guide-grid">${G.list(S.canActivate(req.user), reviews.reviewsOn()).filter(x => x.group === g).map(x => html`<a class="card guide-card" href="/app/guides/${x.slug}"><b>${x.title}</b><span class="hint">${x.intro}</span><span class="guide-meta">${x.steps.length} steps · ${x.time}</span></a>`)}</div>`)}`));
});
r.get('/guides/:slug', (req, res) => {
  const L = G.list(S.canActivate(req.user), reviews.reviewsOn()), g = L.find(x => x.slug === req.params.slug); if (!g) return res.status(404).send('Not found');
  const i = L.indexOf(g), prev = L[i - 1], next = L[i + 1];
  res.send(page(req, g.title, html`<div class="top"><div><p class="sub"><a href="/app/guides">Guides</a> › ${g.group}</p><h1>${g.title}</h1><p class="sub">${g.intro} · ${g.time}</p></div></div>
    <div class="card" style="max-width:760px"><ol class="steps">${g.steps.map(([t, d, link]) => html`<li><div><b>${t}</b><p>${d}</p>${link ? html`<a class="btn sm ghost" href="${link[0]}">${link[1]} →</a>` : ''}</div></li>`)}</ol>
    ${g.tip ? html`<div class="flash warn" style="margin:8px 0 0">Tip: ${g.tip}</div>` : ''}</div>
    <div class="row" style="max-width:760px;justify-content:space-between;margin-top:6px">${prev ? html`<a class="btn ghost" href="/app/guides/${prev.slug}">← ${prev.title}</a>` : html`<span></span>`}${next ? html`<a class="btn ghost" href="/app/guides/${next.slug}">${next.title} →</a>` : html`<a class="btn ghost" href="/app/guides">All guides</a>`}</div>`));
});

// ---------- tags ----------
r.get('/tags', (req, res) => {
  const all = stats.tagTable(req.user.id);
  const okAccess = A.access(req.user).ok;
  all.forEach(t => { t.status = TT.tagStatus({ ...t, user_id: req.user.id }, okAccess); });
  const type = String(req.query.type || '').slice(0, 60), view = ['live', 'setup', 'off'].includes(req.query.view) ? req.query.view : '';
  const typeCounts = {}; all.forEach(t => { const k = t.product || 'Untyped'; typeCounts[k] = (typeCounts[k] || 0) + 1; });
  const tags = all.filter(t => (!type || (t.product || 'Untyped') === type) && (!view || t.status === view));
  const qs = (o) => { const p = new URLSearchParams(); const m = { type, view, ...o }; for (const k in m) if (m[k]) p.set(k, m[k]); const s = p.toString(); return '/app/tags' + (s ? '?' + s : ''); };
  const setupN = all.filter(t => t.status === 'setup').length;
  res.send(page(req, 'My tags', html`<div class="top"><div><h1>My tags</h1><p class="sub">Your NFC tags and how each one is doing. Open a tag to choose what it opens.</p></div><div class="row"><a class="btn ghost" href="/app/tags/identify">Which tag is this?</a>${S.canActivate(req.user) ? (require('../plans').info(req.user).left > 0 ? html`<a class="btn" href="/app/claim">Activate a tag</a>` : html`<a class="btn" href="/app/billing?add=1#add-tags">Add more tags</a>`) : ''}</div></div>
    ${accessBanner(req.user)}
    ${setupN ? html`<div class="flash warn">${setupN} tag${setupN === 1 ? ' needs' : 's need'} setting up. <a href="${qs({ view: 'setup' })}">Show ${setupN === 1 ? 'it' : 'them'}</a></div>` : ''}
    ${all.length > 1 ? html`<div class="chips">
      <a class="chip ${!type ? 'on' : ''}" href="${qs({ type: '' })}">All types <b>${all.length}</b></a>
      ${Object.keys(typeCounts).sort().map(k => html`<a class="chip ${type === k ? 'on' : ''}" href="${qs({ type: k })}">${k} <b>${typeCounts[k]}</b></a>`)}
      <span class="chipsep"></span>
      ${[['', 'Any status'], ['live', 'Live'], ['setup', 'Needs setup'], ['off', 'Switched off']].map(([v, l]) => html`<a class="chip ${view === v ? 'on' : ''}" href="${qs({ view: v })}">${l}</a>`)}
    </div>` : ''}
    <div class="card">${tags.length ? html`<div class="scroll"><table><thead><tr><th>Tag</th><th>Type</th><th>Opens</th><th>Status</th><th class="n">Taps, last 30 days</th><th></th></tr></thead><tbody>
    ${tags.map(t => html`<tr><td><b>${t.label || 'Untitled tag'}</b><br><span class="mono hint">${t.code}</span></td>
      <td>${t.product ? html`<span class="badge b-mute">${t.product}</span>` : html`<span class="hint">–</span>`}</td>
      <td>${t.mode === 'page' ? (t.page_name || html`<span class="hint">Not set up yet</span>`) : (t.target_url || html`<span class="hint">Not set up yet</span>`)}</td>
      <td><span class="badge ${TT.STATUS[t.status].cls}">${TT.STATUS[t.status].label}</span></td>
      <td class="n">${num(t.taps30)}</td><td class="n"><a class="btn sm ghost" href="/app/tags/${t.id}">Edit</a></td></tr>`)}
    </tbody></table></div>` : all.length ? html`<div class="empty">No tags match. <a href="/app/tags">Show all</a></div>` : (S.canActivate(req.user) ? html`<div class="empty">You haven't activated any tags yet.<br><br><a class="btn" href="/app/claim">Activate a tag</a></div>` : html`<div class="empty">You don't have any tags yet. We link them to your account before they arrive. Need some? Email <a href="mailto:info@whatstappenin.com">info@whatstappenin.com</a>.</div>`)}</div>`));
});

r.get('/tags/identify', (req, res) => res.send(page(req, 'Which tag is this?', D.identifyPage(req, { pollUrl: '/app/tags/identify.json', back: '/app/tags', title: 'Which tag is this?' }))));
r.get('/tags/identify.json', (req, res) => {
  const since = Math.max(Number(req.query.since) || 0, Date.now() - 10 * 60e3);
  const rows = db.prepare('SELECT id, code, label, product, last_seen_at, last_seen_device FROM tags WHERE user_id=? AND last_seen_at > ? ORDER BY last_seen_at DESC LIMIT 10').all(req.user.id, since);
  res.set('Cache-Control', 'no-store').json({ now: Date.now(), tags: rows.map(t => ({ code: t.code, label: t.label, type: t.product, owner: '', device: t.last_seen_device, at: t.last_seen_at, href: `/app/tags/${t.id}` })) });
});

const ownTag = (req) => db.prepare('SELECT * FROM tags WHERE id=? AND user_id=?').get(Number(req.params.id), req.user.id);

function tagForm(req, t) {
  return html`<form method="post">${csrfField(req)}
    <div class="f"><label for="label">Name <span class="hint">just for you, e.g. "Table 4" or "Front desk"</span></label><input id="label" name="label" value="${t.label}" maxlength="80"></div>
    <label class="check f"><input type="checkbox" name="enabled" value="1" ${t.enabled ? 'checked' : ''}><span>Tag switched on</span></label>
    <button class="btn">Save changes</button></form>`;
}

r.get('/tags/:id', (req, res) => {
  const t = ownTag(req); if (!t) return res.status(404).send('Not found');
  const pg = t.mode === 'page' && t.page_id ? db.prepare('SELECT * FROM pages WHERE id=? AND user_id=?').get(t.page_id, req.user.id) : null;
  const since = Date.now() - 30 * DAY;
  const st = {
    taps: db.prepare('SELECT COUNT(*) n FROM taps WHERE tag_id=? AND ts>=?').get(t.id, since).n,
    clicks: db.prepare("SELECT COUNT(*) n FROM clicks WHERE tag_id=? AND ts>=? AND target IN ('google','tripadvisor','other')").get(t.id, since).n,
    all: db.prepare('SELECT COUNT(*) n FROM taps WHERE tag_id=?').get(t.id).n,
    last: db.prepare('SELECT MAX(ts) t FROM taps WHERE tag_id=?').get(t.id).t,
  };
  const dest = pg ? html`<b>${pg.name}</b> <span class="hint">(${P.typeName(pg)}${P.directUrl(pg) ? ': ' + P.directUrl(pg).replace(/^https?:\/\//, '').slice(0, 50) : ''})</span>` : t.mode === 'url' && t.target_url ? html`<b>${t.target_url.replace(/^https?:\/\//, '').slice(0, 60)}</b>` : html`<span class="down">Nothing yet</span>`;
  const openHref = pg ? (P.directUrl(pg) || `/p/${pg.public_id}`) : t.mode === 'url' && t.target_url ? t.target_url : '';
  res.send(page(req, t.label || t.code, html`<div class="top"><div><h1>${t.label || 'Untitled tag'}</h1><p class="sub">${t.enabled ? 'Switched on' : html`<span class="down">Switched off</span>`} · <span class="mono">${t.code}</span></p></div><a class="btn ghost" href="/app/tags">All tags</a></div>
    <div class="tagstats">
      <div class="stat"><div class="l">Taps · last 30 days</div><div class="v">${num(st.taps)}</div></div>
      <div class="stat"><div class="l">Review clicks · last 30 days</div><div class="v">${num(st.clicks)}</div></div>
      <div class="stat"><div class="l">Taps · all time</div><div class="v">${num(st.all)}</div></div>
      <div class="stat"><div class="l">Last tap</div><div class="v" style="font-size:18px;white-space:normal">${st.last ? fmtDateTime(st.last) : 'Not yet'}</div></div>
    </div>
    <div class="card"><div class="row" style="justify-content:space-between"><div><span class="hint">When tapped, this opens</span><br>${dest}</div>
      <div class="row">${openHref ? html`<a class="btn sm ghost" href="${openHref}" target="_blank" rel="noopener">Open it</a>` : ''}${pg ? html`<a class="btn sm" href="/app/pages/${pg.id}">Edit page</a>` : ''}</div></div>
      ${(() => { const mine = db.prepare('SELECT id, name, template, data FROM pages WHERE user_id=? ORDER BY updated_at DESC').all(req.user.id);
        if (!mine.length) return html`<p class="hint" style="margin:10px 0 12px">You don't have any pages yet. Create one and this tag will open it.</p><div class="row"><a class="btn sm" href="/app/pages/new?tag=${t.id}">Create a page for it</a></div>`;
        return html`<form method="post" action="/app/tags/${t.id}/opens" class="opens">${csrfField(req)}<label for="opens" class="lbl">${pg ? 'Change what it opens' : 'Choose what it opens'}</label>
          <div class="row"><select id="opens" name="page_id">${pg ? '' : html`<option value="">Choose a page…</option>`}${mine.map(x => html`<option value="${x.id}" ${pg && pg.id === x.id ? 'selected' : ''}>${x.name} (${P.typeName(x)})</option>`)}</select><button class="btn sm">Save</button></div>
          <p class="hint" style="margin:8px 0 0">Or <a href="/app/pages/new?tag=${t.id}">create a new page</a> for this tag. Your own visits while signed in aren't counted as taps.</p></form>`; })()}</div>
    ${wentCard(stats.whereWent({ userId: req.user.id, tagId: t.id, from: since, to: Date.now() + 60e3 }), 'last 30 days', { title: 'Where people went from this tag' })}
    <details class="box card"><summary><b>Rename or switch off</b></summary><div style="margin-top:14px">${tagForm(req, t)}</div></details>
    <details class="box card"><summary><b>Tag link</b> <span class="hint">for reprogramming the chip</span></summary>
      <p class="hint" style="margin-top:12px">This is the address stored on the chip. It never changes.</p>
      <div class="copy"><input id="tl" readonly value="${tagUrl(t.code)}"><button class="btn sm ghost" type="button" data-copy="tl">Copy</button></div></details>`));
});

r.post('/tags/:id', (req, res) => {
  const t = ownTag(req); if (!t) return res.status(404).send('Not found');
  db.prepare('UPDATE tags SET label=?, enabled=? WHERE id=?').run(A.clip(req.body.label, 80), req.body.enabled ? 1 : 0, t.id);
  audit(req.user.id, 'tag_updated', 'tag', t.id, `${A.clip(req.body.label, 80)}${req.body.enabled ? '' : ' (off)'}`);
  back(res, `/app/tags/${t.id}`, 'Saved.');
});

r.post('/tags/:id/opens', (req, res) => {
  const t = ownTag(req); if (!t) return res.status(404).send('Not found');
  const pg = db.prepare('SELECT id, name FROM pages WHERE id=? AND user_id=?').get(Number(req.body.page_id), req.user.id);
  if (!pg) return back(res, `/app/tags/${t.id}`, 'Choose one of your pages.', 'err');
  db.prepare("UPDATE tags SET mode='page', page_id=?, target_url='' WHERE id=?").run(pg.id, t.id);
  audit(req.user.id, 'tag_pointed', 'tag', t.id, `page ${pg.id}`);
  back(res, `/app/tags/${t.id}`, `Saved. This tag now opens ${pg.name}.`);
});

r.post('/tags/:id/design-page', (req, res) => D.handleCreate(req, res, {
  upload, imageExt, getTag: () => ownTag(req), getOwner: () => req.user, ret: t => `/app/tags/${t.id}`, actorId: req.user.id,
  done: (to, msg, kind) => back(res, to, msg, kind),
}));
r.post('/pages/:id/style', (req, res) => {
  const p = ownPage(req); if (!p) return res.status(404).send('Not found');
  D.applyStyle(p, req.body);
  back(res, D.safeRet(req.body.ret) || `/app/pages/${p.id}`, 'Design saved. It\'s live now.');
});

// ---------- claim a tag ----------
const claimOff = (req, res) => res.status(403).send(page(req, 'Activate a tag', html`<div class="top"><div><h1>Activate a tag</h1></div></div>
  <div class="card" style="max-width:560px"><p>We set up your tags for you, so there's nothing to activate. Need more tags, or one isn't working? Email <a href="mailto:info@whatstappenin.com">info@whatstappenin.com</a> and we'll sort it.</p><a class="btn ghost" href="/app/tags">Back to My tags</a></div>`));
r.get('/claim', (req, res, next) => S.canActivate(req.user) ? next() : claimOff(req, res));
r.post('/claim', (req, res, next) => S.canActivate(req.user) ? next() : claimOff(req, res));
r.get('/claim', (req, res) => res.send(page(req, 'Activate a tag', html`<div class="top"><div><h1>Activate a tag</h1><p class="sub">Enter the tag code and activation code from the card that came with your product.</p></div></div>
  <div class="card" style="max-width:560px"><form method="post" action="/app/claim">${csrfField(req)}
    <div class="f"><label for="c">Tag code</label><input id="c" name="code" value="${String(req.query.code || '').slice(0, 16)}" placeholder="e.g. 7K3QX9B" required autocapitalize="characters"></div>
    <div class="f"><label for="k">Activation code</label><input id="k" name="claim" placeholder="e.g. HQ4M-8ZTR" required autocapitalize="characters"></div>
    <button class="btn">Activate</button></form></div>`)));

r.post('/claim', (req, res) => {
  if (A.limited('claim:' + req.user.id, 10, 15 * 60e3)) return back(res, '/app/claim', 'Too many attempts. Please wait a few minutes.', 'err');
  const code = A.clip(req.body.code, 16).toUpperCase().replace(/[^0-9A-Z]/g, '');
  const claim = A.clip(req.body.claim, 20).toUpperCase().replace(/[^0-9A-Z]/g, '');
  const t = db.prepare('SELECT * FROM tags WHERE code=?').get(code);
  const ok = t && t.claim_code.replace(/-/g, '').length === claim.length &&
    crypto.timingSafeEqual(Buffer.from(t.claim_code.replace(/-/g, '')), Buffer.from(claim));
  if (!ok) return back(res, '/app/claim?code=' + encodeURIComponent(code), "Those codes don't match. Check them and try again.", 'err');
  if (t.user_id && t.user_id !== req.user.id) return back(res, '/app/claim', 'This tag is already linked to another account. Contact us if you think this is wrong.', 'err');
  if (!t.user_id) {
    const lim = require('../plans').info(req.user);
    if (lim.left <= 0) return back(res, '/app/claim', `Your plan includes ${lim.limit} tag${lim.limit === 1 ? '' : 's'}, and they're all in use. Add more under Settings, Plan & billing, then activate this one.`, 'err');
  }
  db.prepare('UPDATE tags SET user_id=?, assigned_at=? WHERE id=?').run(req.user.id, Date.now(), t.id);
  audit(req.user.id, 'tag_claimed', 'tag', t.id, t.code);
  back(res, `/app/tags/${t.id}`, 'Tag activated! Now choose where it should go.');
});

// ---------- pages ----------
const ownPage = req => db.prepare('SELECT * FROM pages WHERE id=? AND user_id=?').get(Number(req.params.id), req.user.id);

r.get('/pages', (req, res) => {
  const list = db.prepare('SELECT p.*, (SELECT COUNT(*) FROM tags t WHERE t.page_id=p.id) tags FROM pages p WHERE user_id=? ORDER BY updated_at DESC').all(req.user.id);
  res.send(page(req, 'Pages', html`<div class="top"><div><h1>Pages</h1><p class="sub">What your tags open: review pages, business cards, guest guides, links. Tick tags on a page to use it.</p></div><a class="btn" href="/app/pages/new">New page</a></div>
  <div class="card">${list.length ? html`<div class="scroll"><table><thead><tr><th>Page</th><th>Type</th><th class="n">Tags using it</th><th>Updated</th><th></th></tr></thead><tbody>
  ${list.map(p => html`<tr><td><b>${p.name}</b></td><td>${P.typeName(p)}</td><td class="n">${p.tags}</td><td>${fmtDate(p.updated_at)}</td>
    <td class="n"><a class="btn sm ghost" href="/p/${p.public_id}" target="_blank" rel="noopener">View</a> <a class="btn sm" href="/app/pages/${p.id}">Edit</a></td></tr>`)}</tbody></table></div>`
    : html`<div class="empty">No pages yet. Create a page, then tick which tags open it.</div>`}</div>`));
});

r.get('/pages/new', (req, res) => res.send(page(req, 'New page', html`<div class="top"><h1>Create a page</h1></div>
  <p class="sub" style="margin:-8px 0 18px">Tap the kind of page you want. You can change everything on the next screen.</p>
  <form method="post" action="/app/pages/new" data-btype-form>${csrfField(req)}${Number(req.query.tag) ? html`<input type="hidden" name="tag" value="${Number(req.query.tag)}">` : ''}
  <div class="btypes"><span class="lbl">What kind of business are you? <span class="hint">We'll suggest a page and fill in a starting point.</span></span>
  <div class="bt-list">${Object.entries(P.BUSINESS_TYPES).map(([k, t]) => html`<label class="bt"><input type="radio" name="business_type" value="${k}" data-page="${t.page}"><span>${t.label}</span></label>`)}<label class="bt"><input type="radio" name="business_type" value="" data-page="" checked><span>Something else</span></label></div></div>
  <div class="ptypes">
  ${P.CHOICES.map(k => [k, P.TEMPLATES[k]]).map(([k, t]) => html`<button class="ptype" name="template" value="${k}">${P.typeSketch(k)}<span><b>${t.name}</b><span class="best" hidden>Best for you</span><span class="hint">${t.desc}</span></span></button>`)}
  </div><p class="ptype-skip">Don't need a page? <button class="skipbtn" name="template" value="direct">Make the tag open one web address instead</button> <span class="hint">e.g. your booking site or a PDF menu</span></p></form>`)));

r.post('/pages/new', (req, res) => {
  const template = P.TEMPLATES[req.body.template] ? req.body.template : null;
  if (!template) return back(res, '/app/pages/new', 'Choose a type of page.', 'err');
  const name = A.clip(req.body.name, 80) || P.defaultName(template, req.user, db.prepare('SELECT name FROM pages WHERE user_id=?').all(req.user.id).map(x => x.name));
  if (db.prepare('SELECT COUNT(*) n FROM pages WHERE user_id=?').get(req.user.id).n >= 100) return back(res, '/app/pages', 'Page limit reached.', 'err');
  const seed = { ...(template === 'reviews' ? { business: req.user.business_name } : template === 'card' ? { name: req.user.name, company: req.user.business_name, email: req.user.email } : template === 'guide' ? { property: req.user.business_name } : template === 'direct' ? { direct: true, links: [] } : { title: req.user.business_name }),
    ...P.typeSeed(template, String(req.body.business_type || '')) };
  const info = db.prepare('INSERT INTO pages (public_id, user_id, template, name, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
    .run(A.randomCode(10).toLowerCase(), req.user.id, P.dbTemplate(template), name, JSON.stringify(P.withSavedSocials(db, req.user.id, seed)), Date.now(), Date.now());
  const forTag = Number(req.body.tag) ? db.prepare('SELECT id FROM tags WHERE id=? AND user_id=?').get(Number(req.body.tag), req.user.id) : null;
  if (forTag) db.prepare("UPDATE tags SET mode='page', page_id=?, target_url='' WHERE id=?").run(info.lastInsertRowid, forTag.id);
  audit(req.user.id, 'page_created', 'page', info.lastInsertRowid, template);
  res.redirect(`/app/pages/${info.lastInsertRowid}${template === 'direct' ? '' : '?setup=1'}`);
});

function pageEditor(req, p, data, errors = [], qr = '', { restored = false } = {}) {
  const sx = P.hasPreview(p), wz = sx && !errors.length && req.query.setup === '1';
  const logoUrls = { up: `/app/pages/${p.id}/logo?_csrf=${req.session.csrf}`, rm: `/app/pages/${p.id}/logo/remove`, photoUp: `/app/pages/${p.id}/photo?_csrf=${req.session.csrf}`, photoRm: `/app/pages/${p.id}/photo/remove` };
  return page(req, p.name, html`<div class="top"><div><h1>${p.name}</h1><p class="sub">${P.typeName(p)}</p></div>
    <div class="row"><a class="btn ghost" href="/p/${p.public_id}" target="_blank" rel="noopener">${P.hasPreview(p) ? 'View live page' : 'Preview'}</a><a class="btn ghost" href="/app/pages">All pages</a></div></div>
    ${errors.length ? html`<div class="flash err">${errors.map(e => html`${e}<br>`)}</div>` : ''}
    ${restored ? html`<div class="flash warn" role="status">Your unsaved changes are back. Press <b>Save</b> to keep them.</div>` : ''}
    ${qr ? html`<div class="card livecheck"><div class="lc-qr">${require('../html').raw(qr)}</div><div><h2>See it on your phone</h2><p>Point your phone camera at this code to open your page, exactly as customers will see it.</p><p class="hint">No phone handy? <a href="/p/${p.public_id}" target="_blank" rel="noopener">Open it here</a>. Once your tag is on the counter, tapping it opens the same page.</p></div></div>` : ''}
    ${P.hasPreview(p) ? P.previewToggle() : ''}
    <div class="grid gmain">
    <div class="edcol">
    <div class="card"><form method="post" action="/app/pages/${p.id}" data-draft="wt-draft-${p.id}-${p.updated_at}" data-restore="/app/pages/${p.id}/restore" ${restored ? 'data-restored' : ''} ${P.hasPreview(p) ? html`data-preview="/app/pages/${p.id}/preview"` : ''} ${sx ? html`class="wz" data-wizard data-mode="${wz ? 'setup' : 'edit'}"` : ''}>${csrfField(req)}
      ${wz ? html`<input type="hidden" name="wizard" value="1"><div class="wz-top"><ol class="wz-prog" aria-label="Steps"></ol><a href="/app/pages" class="wz-exit">Finish later</a></div><div class="wz-bar" aria-hidden="true"><i></i></div>` : sx ? html`<div class="wz-top"><ol class="wz-prog" aria-label="Sections"></ol></div>` : ''}
      <div class="f wz-name"><label for="pn">Page name <span class="hint">just for you</span></label><input id="pn" name="page_name" value="${p.name}" maxlength="80"></div>
      ${sx ? P.editorSteps(P.kind(p), data, { logo: p.logo, photo: p.photo, logoUrls }) : P.editorFields(P.kind(p), data, { logo: p.logo, photo: p.photo, logoUrls })}
      ${(() => { const tags = db.prepare('SELECT * FROM tags WHERE user_id=? ORDER BY id').all(req.user.id);
        const list = tags.length ? html`<input type="hidden" name="tags_present" value="1"><div class="f full" style="margin-top:6px"><span class="lbl" style="font-weight:700;font-size:14px;display:block;margin-bottom:6px">Tags that open this page</span>
          ${tags.map(t => html`<label class="check"><input type="checkbox" name="tag" value="${t.id}" ${t.mode === 'page' && t.page_id === p.id ? 'checked' : ''}><span><b>${t.label || 'Untitled tag'}</b> <span class="mono hint">${t.code}</span></span></label>`)}</div>` : '';
        return sx ? html`<section class="wz-step" data-title="${wz ? 'Connect your tag' : 'Tags'}"><h2 class="wz-h">${wz ? 'Connect your tag' : 'Tags'}</h2><p class="hint wz-hint">${tags.length ? (wz ? 'Tick the tags that should open this page. Then press Save and go live.' : 'Tick the tags that should open this page.') : "You don't have any tags on your account yet. Save the page now, and you can point a tag at it once your tags arrive."}</p>${list}
          <p class="hint" style="margin-top:12px">After saving, tap the tag with your own phone to check it opens your page.</p></section>` : list; })()}
      ${sx ? html`<div class="wz-nav"><button type="button" class="btn ghost" data-wz-back>Back</button><button type="button" class="btn ${wz ? '' : 'ghost'}" data-wz-next>Next</button><button class="btn" data-wz-save ${wz ? 'hidden' : ''}>${wz ? 'Save and go live' : 'Save page'}</button><button type="button" class="btn ghost mob-only" data-seg="preview">Preview</button></div>` : ''}
      <div class="savebar"><button class="btn">Save page</button>${P.hasPreview(p) ? html`<button type="button" class="btn ghost mob-only" data-seg="preview">Preview</button>` : html`<a class="btn ghost" href="/p/${p.public_id}" target="_blank" rel="noopener">Preview</a>`}</div></form></div>
      <details class="box card" ${sx ? 'data-wz-first' : ''}><summary><b>Share this page online</b> <span class="hint">optional: a link for social media or messages</span></summary><div style="margin-top:12px">
      <div class="copy"><input id="pl" readonly value="${cfg.BASE_URL}/p/${p.public_id}"><button class="btn sm ghost" type="button" data-copy="pl">Copy</button></div>
      <p class="hint" style="margin-top:8px">Your tags already open this page, so you don't need this for them. Visits through this link aren't counted as taps.</p></div></details>
      <form method="post" action="/app/pages/${p.id}/delete" class="del-link" ${sx ? 'data-wz-first' : ''} data-confirm="Delete this page? Tags using it will show 'Coming soon' until you point them elsewhere.">${csrfField(req)}<button class="linkbtn">Delete this page</button></form>
    </div>
    ${P.hasPreview(p) ? html`<div class="prevcol">${P.previewPane()}</div>` : ''}</div>`);
}

r.get('/pages/:id', async (req, res) => {
  const p = ownPage(req); if (!p) return res.status(404).send('Not found');
  // Just finished the step-by-step setup: a QR code so they can see the page on their own phone straight away.
  const qr = req.query.live === '1' && P.hasPreview(p) ? await require('qrcode').toString(`${cfg.BASE_URL}/p/${p.public_id}`, { type: 'svg', margin: 1, width: 180 }).catch(() => '') : '';
  res.send(pageEditor(req, p, JSON.parse(p.data), [], qr));
});
r.post('/pages/:id', (req, res) => {
  const p = ownPage(req); if (!p) return res.status(404).send('Not found');
  const { data, errors } = P.parseForm(P.kind(p), req.body);
  const name = A.clip(req.body.page_name, 80) || p.name;
  if (errors.length) return res.status(400).send(pageEditor(req, { ...p, name }, data, errors));
  db.prepare('UPDATE pages SET name=?, data=?, updated_at=? WHERE id=?').run(name, JSON.stringify(data), Date.now(), p.id);
  reviews.trackFromReviewLink(req.user.id, data.google_url);
  if (req.body.tags_present) pointTags(req.user.id, p.id, req.body.tag);
  audit(req.user.id, 'page_updated', 'page', p.id);
  if (req.body.wizard) return back(res, `/app/pages/${p.id}?live=1`, 'Your page is live. You can change anything here at any time.');
  const sec = /^\d{1,2}$/.test(String(req.body.sec || '')) ? `#s${req.body.sec}` : '';
  res.redirect(`/app/pages/${p.id}?ok=${encodeURIComponent('Page saved. Changes are live.')}${sec}`);
});
// Ticked tags open this page; unticked ones that used it lose their destination.
function pointTags(userId, pageId, ticked) {
  const chosen = new Set([].concat(ticked || []).map(Number));
  let n = 0;
  db.transaction(() => {
    for (const t of db.prepare('SELECT * FROM tags WHERE user_id=?').all(userId)) {
      if (chosen.has(t.id)) { db.prepare("UPDATE tags SET mode='page', page_id=? WHERE id=?").run(pageId, t.id); n++; }
      else if (t.mode === 'page' && t.page_id === pageId) db.prepare('UPDATE tags SET page_id=NULL WHERE id=?').run(t.id);
    }
  })();
  return n;
}
// Brings back changes kept in the browser (see the draft script in layout.js). Nothing is saved until they press Save.
r.post('/pages/:id/restore', (req, res) => {
  const p = ownPage(req); if (!p) return res.status(404).send('Not found');
  const { data } = P.parseForm(P.kind(p), req.body);
  res.send(pageEditor(req, { ...p, name: A.clip(req.body.page_name, 80) || p.name }, data, [], '', { restored: true }));
});
r.post('/pages/:id/preview', (req, res) => {
  const p = ownPage(req); if (!p) return res.status(404).send('Not found');
  res.set('Cache-Control', 'no-store').type('html').send(P.previewHtml(p, req.body));
});
r.post('/pages/:id/tags', (req, res) => {
  const p = ownPage(req); if (!p) return res.status(404).send('Not found');
  const n = pointTags(req.user.id, p.id, req.body.tag);
  audit(req.user.id, 'tags_pointed', 'page', p.id, `${n} tag(s)`);
  back(res, `/app/pages/${p.id}`, `${n} tag${n === 1 ? '' : 's'} now open this page.`);
});
r.post('/pages/:id/delete', (req, res) => {
  const p = ownPage(req); if (!p) return res.status(404).send('Not found');
  db.prepare('DELETE FROM pages WHERE id=?').run(p.id);
  if (p.logo) fs.rm(path.join(cfg.DATA_DIR, 'uploads', p.logo), () => {});
  if (p.photo) fs.rm(path.join(cfg.DATA_DIR, 'uploads', p.photo), () => {});
  audit(req.user.id, 'page_deleted', 'page', p.id, p.name);
  back(res, '/app/pages', 'Page deleted.');
});

const wantsJson = req => /json/.test(req.get('accept') || '');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });
function imageExt(buf) {
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 12 && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'webp';
  return null;
}
r.post('/pages/:id/logo', (req, res) => {
  upload.single('logo')(req, res, err => {
    req.body = { ...(req.body || {}), _csrf: req.query._csrf };
    if (!A.csrfOk(req)) return res.status(403).send('This form has expired. Refresh and try again.');
    const p = ownPage(req); if (!p) return res.status(404).send('Not found');
    const to = D.safeRet(req.query.ret) || `/app/pages/${p.id}`;
    const fail = msg => wantsJson(req) ? res.status(400).json({ ok: false, error: msg }) : back(res, to, msg, 'err');
    if (err) return fail(err.code === 'LIMIT_FILE_SIZE' ? 'That image is over 2 MB.' : 'Upload failed.');
    const ext = req.file && imageExt(req.file.buffer);
    if (!ext) return fail('Please upload a PNG, JPG or WebP image.');
    const name = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(cfg.DATA_DIR, 'uploads', name), req.file.buffer);
    if (p.logo) fs.rm(path.join(cfg.DATA_DIR, 'uploads', p.logo), () => {});
    db.prepare('UPDATE pages SET logo=?, updated_at=? WHERE id=?').run(name, Date.now(), p.id);
    audit(req.user.id, 'logo_uploaded', 'page', p.id);
    if (wantsJson(req)) return res.json({ ok: true, logo: `/u/${name}` });
    const matched = D.matchLogoColours(p, req.body);
    back(res, to, matched ? 'Logo updated, and the page colours now match it.' : 'Logo updated.');
  });
});
// Colours matched to a just-uploaded logo: saved straight away, like the logo itself (no need to press Save).
r.post('/pages/:id/colours', (req, res) => {
  const p = ownPage(req); if (!p) return res.status(404).json({ ok: false });
  res.json({ ok: D.matchLogoColours(p, { ...req.body, use_colours: '1' }) });
});
// Headshot for business cards: uploads straight away, like the logo.
r.post('/pages/:id/photo', (req, res) => {
  upload.single('logo')(req, res, err => {
    req.body = { ...(req.body || {}), _csrf: req.query._csrf };
    if (!A.csrfOk(req)) return res.status(403).json({ ok: false, error: 'This form has expired. Refresh and try again.' });
    const p = ownPage(req); if (!p) return res.status(404).json({ ok: false, error: 'Not found' });
    res.json(savePhoto(p, req, err));
  });
});
r.post('/pages/:id/photo/remove', (req, res) => {
  const p = ownPage(req); if (!p) return res.status(404).json({ ok: false });
  removePhoto(p); res.json({ ok: true });
});
function savePhoto(p, req, err) {
  if (err) return { ok: false, error: err.code === 'LIMIT_FILE_SIZE' ? 'That image is over 2 MB.' : 'Upload failed.' };
  const ext = req.file && imageExt(req.file.buffer);
  if (!ext) return { ok: false, error: 'Please upload a PNG, JPG or WebP image.' };
  const name = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(cfg.DATA_DIR, 'uploads', name), req.file.buffer);
  if (p.photo) fs.rm(path.join(cfg.DATA_DIR, 'uploads', p.photo), () => {});
  db.prepare('UPDATE pages SET photo=?, updated_at=? WHERE id=?').run(name, Date.now(), p.id);
  audit(req.user.id, 'photo_uploaded', 'page', p.id);
  return { ok: true, logo: `/u/${name}` };
}
function removePhoto(p) {
  if (p.photo) fs.rm(path.join(cfg.DATA_DIR, 'uploads', p.photo), () => {});
  db.prepare('UPDATE pages SET photo=NULL WHERE id=?').run(p.id);
}
r.post('/pages/:id/logo/remove', (req, res) => {
  const p = ownPage(req); if (!p) return res.status(404).send('Not found');
  if (p.logo) fs.rm(path.join(cfg.DATA_DIR, 'uploads', p.logo), () => {});
  db.prepare('UPDATE pages SET logo=NULL WHERE id=?').run(p.id);
  if (wantsJson(req)) return res.json({ ok: true });
  back(res, D.safeRet(req.body.ret) || `/app/pages/${p.id}`, 'Logo removed.');
});

// ---------- review tracking ----------
function googleCard(req) {
  if (!reviews.available()) return '';
  const g = reviews.connection(req.user.id);
  if (!g) return html`<div class="card"><h2>Track your Google review growth</h2>
    <p>Want a chart of new Google reviews over time? Connect the Google account that manages your Google Business Profile. We'll save your review count once a day, so your growth chart and "new reviews" figure update by themselves.</p>
    <p class="hint">We only read your review count and rating. We never post, reply or change anything on your profile, and you can disconnect at any time.</p>
    <form method="post" action="/app/google/connect">${csrfField(req)}<button class="btn">Connect Google Business Profile</button></form></div>`;
  return html`<div class="card"><div class="row" style="justify-content:space-between"><h2>Google Business Profile</h2><span class="badge b-ok">Updating daily</span></div>
    <p class="hint">Connected ${fmtDate(g.connected_at)}${g.last_synced_at ? html` · last checked ${fmtDateTime(g.last_synced_at)}` : ''}</p>
    ${g.last_error ? html`<div class="flash err">${g.last_error}</div>` : ''}
    <div class="row"><a class="btn sm" href="/app/reviews/google">Choose locations</a>
    <form method="post" action="/app/google/disconnect" data-confirm="Disconnect Google? Your review history is kept, but it will stop updating automatically.">${csrfField(req)}<button class="btn sm ghost">Disconnect</button></form>
    ${g.last_error ? html`<form method="post" action="/app/google/connect">${csrfField(req)}<button class="btn sm ghost">Reconnect</button></form>` : ''}</div></div>`;
}
const isAuto = x => x.platform === 'google' && /^accounts\//.test(x.external_id);

r.get('/reviews', async (req, res) => {
  if (!reviews.reviewsOn()) return res.redirect('/app');
  const srcs = await reviews.withLive(stats.reviewSources(req.user.id));
  const google = srcs.filter(x => x.platform === 'google' && !reviews.isGoogleLink(x)), glink = srcs.filter(x => reviews.isGoogleLink(x)), ta = srcs.filter(x => x.platform === 'tripadvisor');
  res.send(page(req, 'Reviews', html`<div class="top"><div><h1>Reviews</h1><p class="sub">Connect your Google and Tripadvisor listings once. Your ratings and review counts then update by themselves.</p></div></div>
  ${reviews.placesAvailable() || glink.length ? html`<div class="card"><h2>Google</h2>
    ${glink.map(x => html`<div style="padding:12px 0;border-bottom:1px solid var(--line)"><div class="row" style="justify-content:space-between">
      <span>${x.live ? html`${x.live.rating ? html`${starsHtml(x.live.rating)} <b>${x.live.rating.toFixed(1)}</b> · ` : ''}<b>${num(x.live.count)}</b> reviews${x.live.name ? html` · ${x.live.name}` : ''}${x.live.address ? html`<br><span class="hint">${x.live.address}</span>` : ''}` : html`<span class="hint">${x.liveError === 'off' ? 'Saved. Your live Google rating will appear here once Google is switched on.' : x.liveError && x.liveError.startsWith('We couldn') ? x.liveError : "Couldn't reach Google just now. Try again later."}</span>`}</span>
      <form method="post" action="/app/reviews/${x.id}/delete" data-confirm="Remove this Google listing?">${csrfField(req)}<button class="btn sm ghost">Remove</button></form></div>
      ${x.live ? html`<p class="hint" style="margin:6px 0 0">Live from Google${x.live.url ? html` · <a href="${x.live.url}" target="_blank" rel="noopener">View on Google Maps</a>` : ''} · <span class="copy" style="display:inline-flex;vertical-align:middle"><input id="rv${x.id}" readonly value="${x.live.reviewUrl}" style="width:220px;padding:4px 8px;font-size:12px"><button class="btn sm ghost" type="button" data-copy="rv${x.id}">Copy review link</button></span></p>` : ''}</div>`)}
    ${reviews.placesAvailable() ? html`<form method="post" action="/app/reviews/google-link" style="margin-top:14px">${csrfField(req)}<input type="hidden" name="link" value="">
      <div class="gfind" data-gfind="/app/places" data-gfind-connect><label class="lbl" for="gq">${glink.length ? 'Add another Google listing' : 'Search for your business'}</label>
      <div class="gfind-row"><input id="gq" data-gfind-q placeholder="Business name and town, e.g. The Hatch Banbridge" maxlength="200" autocomplete="off"><button class="btn" type="button" data-gfind-go>Search</button></div>
      <div data-gfind-res aria-live="polite"></div></div></form>
    <details style="margin-top:12px"><summary class="hint" style="cursor:pointer">Or paste your Google Maps link instead</summary>
    <form method="post" action="/app/reviews/google-link" style="margin-top:14px">${csrfField(req)}
      <div class="f"><label for="gl">${glink.length ? 'Add another Google listing' : 'Your Google link'} <span class="hint">search your business on Google Maps, tap Share and copy the link. Your Google review link or "Business name, Town" works too</span></label>
      <input id="gl" name="link" placeholder="https://maps.app.goo.gl/…" required maxlength="2000"></div>
      <button class="btn">${glink.length ? 'Add listing' : 'Connect Google'}</button></form></details>` : html`<form method="post" action="/app/reviews/google-link" style="margin-top:14px">${csrfField(req)}
      <div class="f"><label for="gl">${glink.length ? 'Add another Google listing' : 'Your Google link'} <span class="hint">search your business on Google Maps, tap Share and copy the link. Your Google review link or "Business name, Town" works too</span></label>
      <input id="gl" name="link" placeholder="https://maps.app.goo.gl/…" required maxlength="2000"></div>
      <button class="btn">${glink.length ? 'Add listing' : 'Connect Google'}</button></form>`}
    <p class="hint" style="margin-top:12px">Your Google rating and review count are fetched live each time you look.</p></div>` : ''}
  ${googleCard(req)}
  ${google.map(x => html`<div class="card"><div class="row" style="justify-content:space-between"><h2>Google${x.label ? ' · ' + x.label : ''}</h2>
    <div class="row">${isAuto(x) ? html`<span class="badge b-ok">Automatic</span>` : html`<span class="badge b-mute">Not connected</span>`}
    <form method="post" action="/app/reviews/${x.id}/delete" data-confirm="Stop tracking this listing and delete its history?">${csrfField(req)}<button class="btn sm ghost">Remove</button></form></div></div>
    <p>${x.latest ? html`${x.latest.rating ? html`${starsHtml(x.latest.rating)} <b>${Number(x.latest.rating).toFixed(1)}</b> · ` : ''}<b>${num(x.latest.count)}</b> reviews · ${x.gained >= 0 ? '+' : ''}${num(x.gained)} since ${fmtDate(x.since)} <span class="hint">(updated ${fmtDateTime(x.latest.ts)})</span>` : html`<span class="hint">Waiting for the first update.</span>`}</p>
    ${x.last_error ? html`<div class="flash err">Couldn't update automatically: ${x.last_error}</div>` : ''}
    ${isAuto(x) ? html`<form method="post" action="/app/reviews/${x.id}/refresh" style="margin-top:10px">${csrfField(req)}<button class="btn sm">Check now</button></form>` : ''}</div>`)}
  ${reviews.taAvailable() || ta.length ? html`<div class="card"><h2>Tripadvisor</h2>
    ${ta.map(x => html`<div style="padding:12px 0;border-bottom:1px solid var(--line)"><div class="row" style="justify-content:space-between">
      <span>${x.live ? html`${x.live.rating ? html`${starsHtml(x.live.rating)} <b>${x.live.rating.toFixed(1)}</b> · ` : ''}<b>${num(x.live.count)}</b> reviews${x.live.name ? html` · ${x.live.name}` : ''}` : html`<span class="hint">${x.liveError === 'off' ? 'Saved. Live stats will appear here once Tripadvisor is switched on.' : "Couldn't reach Tripadvisor just now. Try again later."}</span>`}</span>
      <form method="post" action="/app/reviews/${x.id}/delete" data-confirm="Remove this Tripadvisor listing?">${csrfField(req)}<button class="btn sm ghost">Remove</button></form></div>
      ${x.live ? html`<p class="hint" style="margin:6px 0 0">Live from Tripadvisor${x.live.url ? html` · <a href="${x.live.url}" target="_blank" rel="noopener">View listing</a>` : ''}</p>` : ''}</div>`)}
    <form method="post" action="/app/reviews/tripadvisor" style="margin-top:14px">${csrfField(req)}
      <div class="f"><label for="ta">${ta.length ? 'Add another Tripadvisor listing' : 'Your Tripadvisor listing link'} <span class="hint">open your business on tripadvisor.co.uk and copy the address from your browser</span></label>
      <input id="ta" name="link" placeholder="https://www.tripadvisor.co.uk/Restaurant_Review-g186470-d1234567-Reviews-….html" required></div>
      <button class="btn">${ta.length ? 'Add listing' : 'Connect Tripadvisor'}</button></form>
    <p class="hint" style="margin-top:12px">Your Tripadvisor rating and review count are fetched live each time you look. Nothing to update by hand.</p></div>` : ''}
  <p class="hint">Every tap on "Review us on Google" or "Review us on Tripadvisor" is also counted on your dashboard.</p>`));
});

r.post('/reviews/google-link', async (req, res) => {
  const raw = String(req.body.link || '').trim().slice(0, 2000);
  if (raw.length < 3) return back(res, '/app/reviews', 'Paste your Google Maps link, or type your business name and town.', 'err');
  if (/^https?:\/\//i.test(raw)) { let h = ''; try { h = new URL(raw).hostname; } catch {} if (!reviews.GOOGLE_HOST.test(h)) return back(res, '/app/reviews', "That isn't a Google link. Open your business on Google Maps, tap Share and copy the link.", 'err'); }
  if (db.prepare('SELECT COUNT(*) n FROM review_sources WHERE user_id=?').get(req.user.id).n >= 50) return back(res, '/app/reviews', 'Listing limit reached.', 'err');
  if (A.limited('glink:' + req.user.id, 20, 60 * 60e3)) return back(res, '/app/reviews', 'Too many tries. Please wait a little.', 'err');
  let ext;
  if (!reviews.placesAvailable()) ext = 'pending:' + raw;
  else {
    let id = '';
    try { id = await reviews.resolveGooglePlace(raw); } catch (e) { return back(res, '/app/reviews', "Couldn't reach Google just now. Please try again.", 'err'); }
    if (!id) return back(res, '/app/reviews', "We couldn't find that business on Google. Try the Share link from Google Maps.", 'err');
    ext = 'place:' + id;
  }
  if (db.prepare("SELECT 1 FROM review_sources WHERE user_id=? AND platform='google' AND external_id=?").get(req.user.id, ext)) return back(res, '/app/reviews', 'That listing is already connected.', 'err');
  db.prepare("INSERT INTO review_sources (user_id, platform, external_id, label) VALUES (?, 'google', ?, '')").run(req.user.id, ext);
  audit(req.user.id, 'google_link_connected', 'user', req.user.id, ext.slice(0, 200));
  let name = '';
  if (ext.startsWith('place:')) { try { name = (await reviews.googlePlaceLive(ext.slice(6))).name; } catch {} }
  back(res, '/app/reviews', name ? `Google connected: ${name}.` : 'Google listing saved.');
});
r.post('/reviews/tripadvisor', (req, res) => {
  const id = reviews.parseTripadvisorId(req.body.link);
  if (!id) return back(res, '/app/reviews', "That doesn't look like a Tripadvisor listing link. It should contain something like -d1234567-.", 'err');
  if (db.prepare("SELECT 1 FROM review_sources WHERE user_id=? AND platform='tripadvisor' AND external_id=?").get(req.user.id, id)) return back(res, '/app/reviews', 'That listing is already connected.', 'err');
  if (db.prepare('SELECT COUNT(*) n FROM review_sources WHERE user_id=?').get(req.user.id).n >= 50) return back(res, '/app/reviews', 'Listing limit reached.', 'err');
  db.prepare("INSERT INTO review_sources (user_id, platform, external_id, label) VALUES (?, 'tripadvisor', ?, '')").run(req.user.id, id);
  audit(req.user.id, 'tripadvisor_connected', 'user', req.user.id, id);
  back(res, '/app/reviews', 'Tripadvisor connected.');
});
const ownSource = req => db.prepare('SELECT * FROM review_sources WHERE id=? AND user_id=?').get(Number(req.params.id), req.user.id);
r.post('/reviews/:id/refresh', async (req, res) => {
  const s = ownSource(req); if (!s) return res.status(404).send('Not found');
  if (A.limited('rv:' + s.id, 5, 60 * 60e3)) return back(res, '/app/reviews', 'Please wait a little before checking again.', 'err');
  const ok = await reviews.refresh(s);
  back(res, '/app/reviews', ok ? 'Updated from Google.' : "Couldn't update. See the message on the listing.", ok ? 'ok' : 'err');
});
r.post('/reviews/:id/delete', (req, res) => {
  const s = ownSource(req); if (!s) return res.status(404).send('Not found');
  db.prepare('DELETE FROM review_sources WHERE id=?').run(s.id);
  back(res, '/app/reviews', 'Listing removed.');
});

// ---------- Google Business Profile connection ----------
r.post('/google/connect', (req, res) => {
  if (!reviews.available()) return back(res, '/app/reviews', "Google tracking isn't switched on yet.", 'err');
  res.redirect(303, reviews.startAuth(req.user.id));
});
r.get('/google/callback', async (req, res) => {
  if (req.query.error) return back(res, '/app/reviews', req.query.error === 'access_denied' ? 'Google connection cancelled.' : 'Google connection failed. Please try again.', 'err');
  if (!reviews.checkState(req.query.state, req.user.id)) return back(res, '/app/reviews', 'That Google sign-in link expired. Please try connecting again.', 'err');
  try { await reviews.finishAuth(req.user.id, String(req.query.code || '')); }
  catch (e) { return back(res, '/app/reviews', "Couldn't connect Google: " + e.message, 'err'); }
  res.redirect('/app/reviews/google');
});
r.get('/reviews/google', async (req, res) => {
  if (!reviews.connection(req.user.id)) return res.redirect('/app/reviews');
  let locs, error = '';
  try { locs = await reviews.listLocations(req.user.id); } catch (e) { locs = []; error = e.message; }
  const tracked = new Set(db.prepare("SELECT external_id FROM review_sources WHERE user_id=? AND platform='google'").all(req.user.id).map(x => x.external_id));
  const manual = db.prepare("SELECT COUNT(*) n FROM review_sources WHERE user_id=? AND platform='google' AND external_id=''").get(req.user.id).n;
  res.send(page(req, 'Choose Google locations', html`<div class="top"><div><h1>Choose locations to track</h1><p class="sub">These are the businesses your Google account manages.</p></div><a class="btn ghost" href="/app/reviews">Back</a></div>
  ${error ? html`<div class="flash err">Couldn't load your Google locations: ${error}</div>` : ''}
  <div class="card" style="max-width:760px">${locs.length ? html`<form method="post" action="/app/reviews/google">${csrfField(req)}
    ${locs.map(l => html`<label class="check f"><input type="checkbox" name="loc" value="${l.name}" ${tracked.has(l.name) ? 'checked disabled' : ''}><span><b>${l.title}</b>${l.address ? html`<br><span class="hint">${l.address}</span>` : ''}${tracked.has(l.name) ? html` <span class="badge b-ok">Tracking</span>` : ''}</span></label>`)}
    ${manual ? html`<p class="hint">Your existing manual Google history will carry on into the first location you choose.</p>` : ''}
    <button class="btn">Track selected</button></form>`
    : error ? '' : html`<p>We couldn't find any Business Profile locations on this Google account. Make sure you signed in with the account that owns or manages your verified Google Business Profile.</p>`}</div>`));
});
r.post('/reviews/google', async (req, res) => {
  if (!reviews.connection(req.user.id)) return res.redirect('/app/reviews');
  const chosen = [].concat(req.body.loc || []).map(String).slice(0, 50);
  let locs;
  try { locs = await reviews.listLocations(req.user.id); } catch (e) { return back(res, '/app/reviews', "Couldn't reach Google: " + e.message, 'err'); }
  const valid = new Map(locs.map(l => [l.name, l]));
  let added = 0;
  for (const name of chosen) {
    const l = valid.get(name); if (!l) continue;
    if (db.prepare("SELECT 1 FROM review_sources WHERE user_id=? AND platform='google' AND external_id=?").get(req.user.id, name)) continue;
    const reuse = db.prepare("SELECT id FROM review_sources WHERE user_id=? AND platform='google' AND external_id='' ORDER BY id LIMIT 1").get(req.user.id);
    let id;
    if (reuse) { db.prepare('UPDATE review_sources SET external_id=?, label=? WHERE id=?').run(name, A.clip(l.title, 60), reuse.id); id = reuse.id; }
    else id = db.prepare('INSERT INTO review_sources (user_id, platform, external_id, label) VALUES (?,?,?,?)').run(req.user.id, 'google', name, A.clip(l.title, 60)).lastInsertRowid;
    await reviews.refresh(db.prepare('SELECT * FROM review_sources WHERE id=?').get(id));
    added++;
  }
  back(res, '/app/reviews', added ? `Now tracking ${added} location${added > 1 ? 's' : ''} automatically.` : 'No new locations selected.');
});
r.post('/google/disconnect', async (req, res) => {
  await reviews.disconnect(req.user.id);
  back(res, '/app/reviews', 'Google disconnected. Your history is kept.');
});

// ---------- form responses ----------
const F = require('../forms');
const respRows = (userId, pageId, limit) => db.prepare(`SELECT * FROM form_responses WHERE user_id=? ${pageId ? 'AND page_id=?' : ''} ORDER BY created_at DESC, id DESC ${limit ? 'LIMIT ' + Number(limit) : ''}`)
  .all(...[userId, pageId].filter(Boolean)).map(x => ({ ...x, answers: (() => { try { return JSON.parse(x.answers); } catch { return []; } })() }));
// Pages that have a form switched on, or have had responses: used for the filter and the empty message.
function formPages(userId) {
  const on = db.prepare('SELECT id, name, data FROM pages WHERE user_id=?').all(userId).filter(p => { try { return F.isOn(JSON.parse(p.data || '{}')); } catch { return false; } });
  const used = db.prepare('SELECT DISTINCT p.id, p.name FROM form_responses r JOIN pages p ON p.id=r.page_id WHERE r.user_id=?').all(userId);
  const all = new Map(); [...on, ...used].forEach(p => all.set(p.id, { id: p.id, name: p.name, on: on.some(x => x.id === p.id) }));
  return [...all.values()];
}
const answerHtml = x => {
  const v = F.showAnswer(x);
  if (!v) return html`<span class="hint">–</span>`;
  if (x.type === 'email') return html`<a href="mailto:${v}">${v}</a>`;
  if (x.type === 'phone') return html`<a href="tel:${v.replace(/[^\d+]/g, '')}">${v}</a>`;
  return html`<span class="ans">${v}</span>`;
};
r.get('/responses', (req, res) => {
  const pages = formPages(req.user.id), pid = pages.some(p => p.id === Number(req.query.page)) ? Number(req.query.page) : 0;
  const show = Math.min(1000, Math.max(50, Number(req.query.n) || 50));
  const rows = respRows(req.user.id, pid, show + 1), more = rows.length > show, list = rows.slice(0, show);
  const unread = db.prepare('SELECT COUNT(*) n FROM form_responses WHERE user_id=? AND read_at IS NULL').get(req.user.id).n;
  const q = (extra = {}) => { const o = { ...(pid ? { page: pid } : {}), ...extra }; const s = new URLSearchParams(o).toString(); return s ? '?' + s : ''; };
  res.send(page(req, 'Responses', html`<div class="top"><div><h1>Responses</h1><p class="sub">What people sent through the forms on your pages. Newest first.</p></div>
    <div class="row">${list.length ? html`<a class="btn ghost" href="/app/responses.csv${q()}">Download spreadsheet</a>` : ''}${unread ? html`<form method="post" action="/app/responses/read-all${q()}">${csrfField(req)}<button class="btn">Mark all as read</button></form>` : ''}</div></div>
    ${pages.length > 1 ? html`<div class="chips"><a class="chip ${pid ? '' : 'on'}" href="/app/responses">All pages</a>${pages.map(p => html`<a class="chip ${pid === p.id ? 'on' : ''}" href="/app/responses?page=${p.id}">${p.name}</a>`)}</div>` : ''}
    ${list.length ? html`<div class="resps">${list.map(x => html`<div class="card resp ${x.read_at ? '' : 'new'}" id="r${x.id}"><div class="resp-h"><div><b>${x.form_label}</b>${x.read_at ? '' : html` <span class="badge new-b">New</span>`}<br><span class="hint">${x.page_name} · ${fmtDateTime(x.created_at)}</span></div>
      <div class="row resp-acts"><form method="post" action="/app/responses/${x.id}/${x.read_at ? 'unread' : 'read'}${q()}">${csrfField(req)}<button class="btn sm ghost">${x.read_at ? 'Mark as unread' : 'Mark as read'}</button></form>
      <form method="post" action="/app/responses/${x.id}/delete${q()}" data-confirm="Delete this response? This can't be undone.">${csrfField(req)}<button class="btn sm ghost resp-del">Delete</button></form></div></div>
      <dl class="resp-a">${x.answers.map(a => html`<div><dt>${a.q}</dt><dd>${answerHtml(a)}</dd></div>`)}</dl></div>`)}</div>
      ${more ? html`<p style="text-align:center"><a class="btn ghost" href="/app/responses${q({ n: show + 50 })}">Show more</a></p>` : ''}`
    : html`<div class="card"><div class="empty">${pages.some(p => p.on) ? 'No responses yet. When someone fills in your form, it shows up here and we email you.' : html`No forms yet. Open one of your <a href="/app/pages">pages</a>, find <b>Form</b> under Anything else, and switch it on. People tap the button, fill it in, and their answers show up here.`}</div></div>`}`));
});
r.get('/responses.csv', (req, res) => {
  const pages = formPages(req.user.id), pid = pages.some(p => p.id === Number(req.query.page)) ? Number(req.query.page) : 0;
  const name = pid ? pages.find(p => p.id === pid).name.replace(/[^\w\- ]/g, '').trim() || 'form' : 'all';
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="responses-${name}.csv"`, 'Cache-Control': 'no-store' });
  res.send(F.csv(respRows(req.user.id, pid)));
});
const respBack = req => '/app/responses' + (Number(req.query.page) ? '?page=' + Number(req.query.page) : '');
r.post('/responses/read-all', (req, res) => {
  db.prepare('UPDATE form_responses SET read_at=? WHERE user_id=? AND read_at IS NULL').run(Date.now(), req.user.id);
  back(res, respBack(req), 'All responses marked as read.');
});
r.post('/responses/:id/:act(read|unread|delete)', (req, res) => {
  const x = db.prepare('SELECT id FROM form_responses WHERE id=? AND user_id=?').get(Number(req.params.id), req.user.id);
  if (!x) return res.status(404).send('Not found');
  if (req.params.act === 'delete') {
    db.prepare('DELETE FROM form_responses WHERE id=?').run(x.id);
    audit(req.user.id, 'form_response_deleted', 'form_response', x.id);
    return back(res, respBack(req), 'Response deleted.');
  }
  db.prepare('UPDATE form_responses SET read_at=? WHERE id=?').run(req.params.act === 'read' ? Date.now() : null, x.id);
  res.redirect(respBack(req) + '#r' + x.id);
});

// ---------- account ----------
r.get('/account', (req, res) => {
  const u = req.user;
  res.send(page(req, 'Account', html`<div class="top"><h1>Account</h1></div><div class="grid g2">
  <div class="card"><h2>Your details</h2><form method="post" action="/app/account">${csrfField(req)}
    <div class="f"><label for="n">Name</label><input id="n" name="name" value="${u.name}" maxlength="120"></div>
    <div class="f"><label for="b">Business name</label><input id="b" name="business_name" value="${u.business_name}" maxlength="120"></div>
    <div class="f"><label for="ph">Phone</label><input id="ph" type="tel" name="phone" value="${u.phone}" maxlength="40"></div>
    <div class="f"><label for="e">Email</label><input id="e" type="email" name="email" value="${u.email}" required></div>
    <button class="btn">Save</button></form></div>
  <div class="card"><h2>Change password</h2><form method="post" action="/app/account/password">${csrfField(req)}
    <div class="f"><label for="cp">Current password</label><input id="cp" type="password" name="current" autocomplete="current-password" required></div>
    <div class="f"><label for="np">New password <span class="hint">at least 10 characters</span></label><input id="np" type="password" name="password" autocomplete="new-password" required></div>
    <button class="btn">Update password</button></form>
    <p class="hint" style="margin-top:16px">Want your account and data deleted? Contact us and we'll remove it.</p></div>
  <div class="card"><h2>Monthly report</h2><p class="hint">On the 1st of each month we email you last month's taps, review clicks, busiest spots and, once Google is connected, your new reviews.</p>
    <form method="post" action="/app/account/report">${csrfField(req)}<label class="check f"><input type="checkbox" name="monthly_report" value="1" ${u.monthly_report ? 'checked' : ''}><span>Email me a monthly report</span></label>
    <div class="row"><button class="btn sm">Save</button><a class="btn sm ghost" href="/app/report" target="_blank" rel="noopener">Preview last month's report</a></div></form></div></div>`));
});
r.post('/account/report', (req, res) => {
  db.prepare('UPDATE users SET monthly_report=? WHERE id=?').run(req.body.monthly_report ? 1 : 0, req.user.id);
  back(res, '/app/account', req.body.monthly_report ? 'Monthly reports switched on.' : 'Monthly reports switched off.');
});
r.get('/report', (req, res) => {
  const R = require('../report');
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'");
  res.send(R.build(req.user).html);
});
r.post('/account', (req, res) => {
  const email = A.clip(req.body.email, 200).toLowerCase();
  if (!A.validEmail(email)) return back(res, '/app/account', 'Enter a valid email.', 'err');
  const clash = db.prepare('SELECT id FROM users WHERE email=? AND id<>?').get(email, req.user.id);
  if (clash) return back(res, '/app/account', 'That email is already used by another account.', 'err');
  db.prepare('UPDATE users SET name=?, business_name=?, phone=?, email=? WHERE id=?')
    .run(A.clip(req.body.name, 120), A.clip(req.body.business_name, 120), A.clip(req.body.phone, 40), email, req.user.id);
  audit(req.user.id, 'account_updated', 'user', req.user.id);
  back(res, '/app/account', 'Details saved.');
});
r.post('/account/password', (req, res) => {
  if (!A.checkPassword(String(req.body.current || ''), req.user.password_hash)) return back(res, '/app/account', 'Your current password is wrong.', 'err');
  const p = A.passwordProblem(req.body.password); if (p) return back(res, '/app/account', p, 'err');
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(A.hashPassword(req.body.password), req.user.id);
  A.endAllSessions(req.user.id); A.startSession(res, req.user.id);
  audit(req.user.id, 'password_changed', 'user', req.user.id);
  back(res, '/app/account', 'Password updated.');
});

module.exports = { savePhoto, removePhoto, router: r, wentCard, dashboardBody, reviewSummary, accessBanner, tagUrl, upload, imageExt, wantsJson };
