// Analytics queries shared by the customer and admin dashboards.
const { db } = require('./db');
const { dailySeries, DAY } = require('./charts');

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

function summary(userId) {
  const now = Date.now(), a = now - DAYS * DAY, b = now - 2 * DAYS * DAY;
  const reviewClicks = "AND target IN ('google','tripadvisor','other')";
  const [w, p] = where(userId);
  return {
    taps: count('taps', userId, a, now), tapsPrev: count('taps', userId, b, a),
    reviewClicks: count('clicks', userId, a, now, reviewClicks), reviewClicksPrev: count('clicks', userId, b, a, reviewClicks),
    allTimeTaps: db.prepare(`SELECT COUNT(*) n FROM taps WHERE ${w}`).get(...p).n,
    tapSeries: daily('taps', userId),
    clickSeries: (() => {
      const rows = db.prepare(`SELECT strftime('%Y-%m-%d', ts/1000, 'unixepoch') d, COUNT(*) n FROM clicks WHERE ${w} AND ts>=? ${reviewClicks} GROUP BY d`).all(...p, a);
      return dailySeries(rows, DAYS);
    })(),
    devices: db.prepare(`SELECT device, COUNT(*) n FROM taps WHERE ${w} AND ts>=? GROUP BY device ORDER BY n DESC`).all(...p, a),
    byPlatform: db.prepare(`SELECT target, COUNT(*) n FROM clicks WHERE ${w} AND ts>=? ${reviewClicks} GROUP BY target ORDER BY n DESC`).all(...p, a),
  };
}

function tagTable(userId) {
  const a = Date.now() - DAYS * DAY;
  return db.prepare(`SELECT t.*, p.name page_name,
      (SELECT COUNT(*) FROM taps x WHERE x.tag_id=t.id AND x.ts>=?) taps30,
      (SELECT COUNT(*) FROM taps x WHERE x.tag_id=t.id) taps_all,
      (SELECT MAX(ts) FROM taps x WHERE x.tag_id=t.id) last_tap,
      (SELECT COUNT(*) FROM clicks c WHERE c.tag_id=t.id AND c.ts>=? AND c.target IN ('google','tripadvisor','other')) reviews30
    FROM tags t LEFT JOIN pages p ON p.id=t.page_id WHERE t.user_id=? ORDER BY taps30 DESC, t.id`).all(a, a, userId);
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

module.exports = { summary, tagTable, reviewSources, DAYS };
