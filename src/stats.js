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

module.exports = { breakdown, firstTap, summary, tagTable, reviewSources, DAYS };
