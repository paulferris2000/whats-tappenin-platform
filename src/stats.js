// Analytics queries shared by the customer and admin dashboards.
const { db } = require('./db');
const { dailySeries, DAY } = require('./charts');
const P = require('./period');

const DAYS = 30;
const where = userId => userId == null ? ['1=1', []] : ['user_id=?', [userId]];

function daily(table, userId, days = DAYS) {
  const [w, p] = where(userId);
  const since = Date.now() - days * DAY;
  const rows = db.prepare(`SELECT strftime('%Y-%m-%d', ts/1000, 'unixepoch') d, COUNT(*) n FROM ${table} WHERE ${w} AND ts>=? GROUP BY d`).all(...p, since);
  return dailySeries(rows, days);
}
function count(table, userId, from, to, extra = '') {
  const [w, p] = where(userId);
  return db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE ${w} AND ts>=? AND ts<? ${extra}`).get(...p, from, to).n;
}

function summary(userId, period = P.fromQuery({})) {
  const { start: a, end: now, prevStart: b, prevEnd: bEnd } = period;
  const reviewClicks = "AND target IN ('google','tripadvisor','other')";
  const [w, p] = where(userId);
  const k = P.keyExpr(period);
  const bucketed = (table, extra = '') => P.series(db.prepare(`SELECT ${k} k, COUNT(*) n FROM ${table} WHERE ${w} AND ts>=? AND ts<? ${extra} GROUP BY k`).all(...p, a, now), period);
  return {
    taps: count('taps', userId, a, now), tapsPrev: count('taps', userId, b, bEnd),
    reviewClicks: count('clicks', userId, a, now, reviewClicks), reviewClicksPrev: count('clicks', userId, b, bEnd, reviewClicks),
    allTimeTaps: db.prepare(`SELECT COUNT(*) n FROM taps WHERE ${w}`).get(...p).n,
    tapSeries: bucketed('taps'),
    clickSeries: bucketed('clicks', reviewClicks),
    devices: db.prepare(`SELECT device, COUNT(*) n FROM taps WHERE ${w} AND ts>=? AND ts<? GROUP BY device ORDER BY n DESC`).all(...p, a, now),
    byPlatform: db.prepare(`SELECT target, COUNT(*) n FROM clicks WHERE ${w} AND ts>=? AND ts<? ${reviewClicks} GROUP BY target ORDER BY n DESC`).all(...p, a, now),
  };
}
// What makes up each bar of the activity chart, keyed like the series ('YYYY-MM-DD' or 'YYYY-MM').
// For one customer: top tags; across everyone: top customers. Plus review sites and phones.
function breakdown(userId, period) {
  const { start: a, end: b } = period;
  const kx = P.keyExpr(period, 'x.ts');
  const who = userId == null
    ? db.prepare(`SELECT ${kx} k, COALESCE(NULLIF(TRIM(u.business_name),''), u.name, u.email) g, COUNT(*) n FROM taps x JOIN users u ON u.id=x.user_id WHERE x.ts>=? AND x.ts<? GROUP BY k, g`).all(a, b)
    : db.prepare(`SELECT ${kx} k, COALESCE(NULLIF(t.label,''), t.code) g, COUNT(*) n FROM taps x JOIN tags t ON t.id=x.tag_id WHERE x.user_id=? AND x.ts>=? AND x.ts<? GROUP BY k, g`).all(userId, a, b);
  const [w, p] = where(userId == null ? null : userId);
  const sites = db.prepare(`SELECT ${P.keyExpr(period)} k, target g, COUNT(*) n FROM clicks WHERE ${w} AND ts>=? AND ts<? AND target IN ('google','tripadvisor','other') GROUP BY k, g`).all(...p, a, b);
  const phones = db.prepare(`SELECT ${P.keyExpr(period)} k, device g, COUNT(*) n FROM taps WHERE ${w} AND ts>=? AND ts<? GROUP BY k, g`).all(...p, a, b);
  const SITE = { google: 'Google', tripadvisor: 'Tripadvisor', other: 'Other sites' }, PHONE = { ios: 'iPhone', android: 'Android', other: 'Other' };
  const group = rows => { const m = new Map(); for (const r of rows) { if (!m.has(r.k)) m.set(r.k, []); m.get(r.k).push(r); } m.forEach(v => v.sort((x, y) => y.n - x.n)); return m; };
  const W = group(who), S = group(sites), Ph = group(phones), out = {};
  for (const k of new Set([...W.keys(), ...S.keys(), ...Ph.keys()])) {
    const lines = [], top = W.get(k) || [];
    if (top.length) lines.push(`${userId == null ? 'Top customers' : 'Top tags'}: ${top.slice(0, 3).map(r => `${r.g} ${r.n}`).join(' · ')}${top.length > 3 ? ` · +${top.length - 3} more` : ''}`);
    if (S.get(k)) lines.push(`Review clicks: ${S.get(k).map(r => `${SITE[r.g] || r.g} ${r.n}`).join(' · ')}`);
    const ph = Ph.get(k); if (ph) { const t = ph.reduce((s, r) => s + r.n, 0); lines.push(`Phones: ${ph.map(r => `${PHONE[r.g] || r.g} ${Math.round(r.n / t * 100)}%`).join(' · ')}`); }
    out[k] = lines;
  }
  return out;
}

// "Where people went after tapping": clicks on page buttons, grouped Reviews / Socials / Other.
// For a customer (or one tag) it lists what their pages in use actually offer, even at 0 clicks,
// plus anything clicked; across all customers it lists only what was clicked.
function whereWent({ userId = null, tagId = null, from, to }) {
  const PG = require('./pages'), ICONS = require('./socialicons');
  const cond = [], args = [];
  if (userId != null) { cond.push('user_id=?'); args.push(userId); }
  if (tagId != null) { cond.push('tag_id=?'); args.push(tagId); }
  const clicked = db.prepare(`SELECT target, page_id, COUNT(*) n FROM clicks WHERE ${cond.concat('ts>=? AND ts<?').join(' AND ')} GROUP BY target, page_id`).all(...args, from, to);
  const pages = tagId != null ? db.prepare('SELECT p.* FROM tags t JOIN pages p ON p.id=t.page_id WHERE t.id=?').all(tagId)
    : userId != null ? db.prepare('SELECT p.* FROM pages p WHERE p.user_id=? AND EXISTS (SELECT 1 FROM tags t WHERE t.page_id=p.id)').all(userId) : [];
  const all = userId == null && tagId == null;
  const pageCache = new Map(pages.map(p => [p.id, p]));
  const pageOf = id => { if (!pageCache.has(id)) pageCache.set(id, db.prepare('SELECT * FROM pages WHERE id=?').get(id) || null); return pageCache.get(id); };
  const data = p => { try { return JSON.parse((p && p.data) || '{}'); } catch { return {}; } };
  const rows = new Map();
  const add = (key, group, label, n, extra = {}) => { const r = rows.get(key) || { group, label, n: 0, ...extra }; r.n += n; rows.set(key, r); };
  const describe = (target, p) => {
    if (target === 'google') return ['google', 'Reviews', 'Google'];
    if (target === 'tripadvisor') return ['tripadvisor', 'Reviews', 'Tripadvisor'];
    if (target === 'other') { const l = all ? 'Other review sites' : (data(p).other_label || 'Other review site'); return ['other:' + l, 'Reviews', l]; }
    const sm = /^social-(\w+)$/.exec(target); if (sm && ICONS[sm[1]]) return ['social:' + sm[1], 'Socials', ICONS[sm[1]].name, { icon: sm[1] }];
    const xm = /^extra(?:-(\d+))?$/.exec(target);
    if (xm) { const l = all ? 'Extra buttons' : ((PG.reviewButtons(data(p))[xm[1] ? +xm[1] : 0] || {}).label || 'Extra button'); return ['link:' + l, 'Other', l]; }
    if (target === 'website') return ['website', 'Other', 'Website'];
    const lm = /^link-(\d+)$/.exec(target); if (lm) { const l = all ? 'Link buttons' : (((data(p).links || [])[+lm[1]] || {}).label || 'Link button'); return ['link:' + l, 'Other', l]; }
    return null;
  };
  for (const p of pages) {
    const d = data(p), k = PG.kind(p);
    if (k === 'reviews') { if (d.google_url) add('google', 'Reviews', 'Google', 0); if (d.tripadvisor_url) add('tripadvisor', 'Reviews', 'Tripadvisor', 0); PG.reviewButtons(d).forEach(x => { const l = x.label || 'Extra button'; add('link:' + l, 'Other', l, 0); }); }
    if (k === 'guide') { if (d.google_url) add('google', 'Reviews', 'Google', 0); if (d.tripadvisor_url) add('tripadvisor', 'Reviews', 'Tripadvisor', 0); }
    if (k === 'card' && d.website) add('website', 'Other', 'Website', 0);
    if (k === 'links') (d.links || []).forEach(l => l && l.label && add('link:' + l.label, 'Other', l.label, 0));
    for (const s of PG.SOCIALS) if ((d.socials || {})[s]) add('social:' + s, 'Socials', ICONS[s].name, 0, { icon: s });
  }
  for (const c of clicked) { const x = describe(c.target, pageOf(c.page_id)); if (x) add(x[0], x[1], x[2], c.n, x[3] || {}); }
  return ['Reviews', 'Socials', 'Other'].map(g => ({ group: g, rows: [...rows.values()].filter(r => r.group === g).sort((a, b) => b.n - a.n) })).filter(g => g.rows.length);
}

// First tap for a user (or anyone), so "All time" knows where to start.
const firstTap = userId => { const [w, p] = where(userId); return (db.prepare(`SELECT MIN(ts) t FROM taps WHERE ${w}`).get(...p) || {}).t || null; };

function tagTable(userId, period = null) {
  const a = period ? period.start : Date.now() - DAYS * DAY, b = period ? period.end : Date.now() + DAY;
  return db.prepare(`SELECT t.*, p.name page_name,
      (SELECT COUNT(*) FROM taps x WHERE x.tag_id=t.id AND x.ts>=? AND x.ts<?) taps30,
      (SELECT COUNT(*) FROM taps x WHERE x.tag_id=t.id) taps_all,
      (SELECT MAX(ts) FROM taps x WHERE x.tag_id=t.id) last_tap,
      (SELECT COUNT(*) FROM clicks c WHERE c.tag_id=t.id AND c.ts>=? AND c.ts<? AND c.target IN ('google','tripadvisor','other')) reviews30
    FROM tags t LEFT JOIN pages p ON p.id=t.page_id WHERE t.user_id=? ORDER BY taps30 DESC, t.id`).all(a, b, a, b, userId);
}

// Review count sources with latest value and value ~30 days ago
function reviewSources(userId) {
  const a = Date.now() - DAYS * DAY;
  return db.prepare('SELECT * FROM review_sources WHERE user_id=? ORDER BY platform, id').all(userId).map(s => {
    const latest = db.prepare('SELECT * FROM review_snapshots WHERE source_id=? ORDER BY ts DESC LIMIT 1').get(s.id);
    const before = db.prepare('SELECT * FROM review_snapshots WHERE source_id=? AND ts<=? ORDER BY ts DESC LIMIT 1').get(s.id, a)
      || db.prepare('SELECT * FROM review_snapshots WHERE source_id=? ORDER BY ts ASC LIMIT 1').get(s.id);
    const points = db.prepare('SELECT ts, count FROM review_snapshots WHERE source_id=? AND ts>=? ORDER BY ts').all(s.id, Date.now() - 180 * DAY);
    return { ...s, latest, before, gained: latest && before ? latest.count - before.count : 0, since: before ? before.ts : null, points };
  });
}

module.exports = { whereWent, breakdown, firstTap, summary, tagTable, reviewSources, DAYS };
