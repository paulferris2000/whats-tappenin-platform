// Monthly performance email: taps, review clicks, best spot and (when Google is connected) new reviews.
const { db, audit } = require('./db');
const cfg = require('./config');
const A = require('./auth');
const mail = require('./mail');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = x => Number(x || 0).toLocaleString('en-GB');
const TZ = 'Europe/London';

// [start, end) of the calendar month before `now`, in UK time, plus a key and a label.
function lastMonth(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: 'numeric' }).formatToParts(now).map(p => [p.type, p.value]));
  let y = Number(parts.year), m = Number(parts.month) - 1; // m: this month, 1-based → previous month index
  if (m === 0) { m = 12; y -= 1; }
  const start = ukMidnight(y, m, 1), end = m === 12 ? ukMidnight(y + 1, 1, 1) : ukMidnight(y, m + 1, 1);
  const prevStart = m === 1 ? ukMidnight(y - 1, 12, 1) : ukMidnight(y, m - 1, 1);
  const label = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { key: `${y}-${String(m).padStart(2, '0')}`, start, end, prevStart, label };
}
function ukMidnight(y, m, d) {
  const guess = Date.UTC(y, m - 1, d);
  const off = new Date(guess).toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false });
  return guess - (Number(off) % 24) * 36e5; // 00:00 or 01:00 UK → subtract the BST hour
}

function data(user, period) {
  const { start, end, prevStart } = period;
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const taps = one('SELECT COUNT(*) c FROM taps WHERE user_id=? AND ts>=? AND ts<?', user.id, start, end).c;
  const tapsPrev = one('SELECT COUNT(*) c FROM taps WHERE user_id=? AND ts>=? AND ts<?', user.id, prevStart, start).c;
  const clicks = db.prepare(`SELECT target, COUNT(*) c FROM clicks WHERE user_id=? AND ts>=? AND ts<? AND target IN ('google','tripadvisor','other') GROUP BY target`).all(user.id, start, end);
  const reviewClicks = clicks.reduce((a, x) => a + x.c, 0);
  const best = db.prepare(`SELECT t.label, t.code, t.product, COUNT(*) c FROM taps x JOIN tags t ON t.id=x.tag_id WHERE x.user_id=? AND x.ts>=? AND x.ts<? GROUP BY t.id ORDER BY c DESC LIMIT 3`).all(user.id, start, end);
  const quiet = db.prepare(`SELECT t.label, t.code FROM tags t WHERE t.user_id=? AND t.enabled=1 AND NOT EXISTS (SELECT 1 FROM taps x WHERE x.tag_id=t.id AND x.ts>=? AND x.ts<?) LIMIT 5`).all(user.id, start, end);
  const google = db.prepare(`SELECT s.id, s.label FROM review_sources s WHERE s.user_id=? AND s.platform='google' AND s.external_id LIKE 'accounts/%'`).all(user.id).map(s => {
    const at = ts => db.prepare('SELECT count, rating FROM review_snapshots WHERE source_id=? AND ts<? ORDER BY ts DESC LIMIT 1').get(s.id, ts);
    const a = at(start) || db.prepare('SELECT count, rating FROM review_snapshots WHERE source_id=? AND ts>=? ORDER BY ts ASC LIMIT 1').get(s.id, start), b = at(end);
    return a && b ? { label: s.label, gained: b.count - a.count, total: b.count, ratingFrom: a.rating, ratingTo: b.rating } : null;
  }).filter(Boolean);
  return { taps, tapsPrev, clicks, reviewClicks, rate: taps ? Math.round(reviewClicks / taps * 100) : 0, best, quiet, google };
}

function build(user, period = lastMonth()) {
  const d = data(user, period);
  const biz = user.business_name || user.name || 'your business';
  const change = d.tapsPrev ? Math.round((d.taps - d.tapsPrev) / d.tapsPrev * 100) : null;
  const changeTxt = change === null ? '' : change > 0 ? `up ${change}% on the month before` : change < 0 ? `down ${-change}% on the month before` : 'the same as the month before';
  const spot = t => t.label || t.product || t.code;
  const g = d.google.reduce((a, x) => ({ gained: a.gained + x.gained }), { gained: 0 });
  const headline = d.google.length && g.gained > 0 ? `${g.gained} new Google review${g.gained === 1 ? '' : 's'}` : `${n(d.taps)} tap${d.taps === 1 ? '' : 's'}`;
  const subject = `${biz}: ${headline} in ${period.label}`;
  const P = { google: 'Google', tripadvisor: 'Tripadvisor', other: 'other sites' };
  const lines = [
    `Your What's Tappenin'? report for ${period.label}`, '',
    `Taps: ${n(d.taps)}${changeTxt ? ` (${changeTxt})` : ''}`,
    `Review button clicks: ${n(d.reviewClicks)}${d.clicks.length ? ' (' + d.clicks.map(c => `${P[c.target]} ${n(c.c)}`).join(', ') + ')' : ''}`,
    `Tap to review rate: ${d.taps ? d.rate + '%' : '–'}`,
    ...d.google.map(x => `Google${x.label ? ' (' + x.label + ')' : ''}: +${x.gained} reviews, ${n(x.total)} in total, rating ${x.ratingFrom ?? '–'} → ${x.ratingTo ?? '–'}`),
    d.best.length ? `Busiest spot: ${spot(d.best[0])} (${n(d.best[0].c)} taps)` : null,
    d.quiet.length ? `No taps this month: ${d.quiet.map(spot).join(', ')}. Worth moving these somewhere more visible?` : null,
    '', `See your full dashboard: ${cfg.BASE_URL}/app`,
    `Don't want these emails? Turn them off in your account: ${cfg.BASE_URL}/app/account`,
  ].filter(x => x !== null);
  const stat = (label, value, sub) => `<td style="padding:14px 16px;background:#ffffff;border:1px solid #E4E2D3;border-radius:14px;vertical-align:top;width:50%"><div style="font-size:13px;color:#5d5d55;font-weight:600">${esc(label)}</div><div style="font-size:${/^[-+\d.,%–\s]+$/.test(String(value)) ? 30 : 20}px;font-weight:800;margin-top:4px;color:#141414">${esc(value)}</div>${sub ? `<div style="font-size:13px;color:#5d5d55;margin-top:2px">${esc(sub)}</div>` : ''}</td>`;
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#F7F6EF;font-family:Arial,Helvetica,sans-serif;color:#141414">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F6EF"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="background:#141414;color:#F7F472;padding:18px 22px;border-radius:16px 16px 0 0;font-size:18px;font-weight:800">What's Tappenin'?</td></tr>
<tr><td style="background:#F7F472;padding:22px;border-radius:0 0 16px 16px"><div style="font-size:14px;font-weight:700">${esc(biz)} · ${esc(period.label)}</div><div style="font-size:26px;font-weight:800;margin-top:6px;line-height:1.2">${esc(headline)} last month</div></td></tr>
<tr><td style="padding:16px 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="8"><tr>
${stat('Taps', n(d.taps), changeTxt)}${stat('Review button clicks', n(d.reviewClicks), d.clicks.map(c => `${P[c.target]} ${n(c.c)}`).join(' · '))}</tr><tr>
${stat('Tap to review rate', d.taps ? d.rate + '%' : '–', 'of taps led to a review click')}${d.google.length ? stat('New Google reviews', '+' + n(g.gained), d.google.map(x => `rating ${x.ratingFrom ?? '–'} → ${x.ratingTo ?? '–'}`).join(' · ')) : stat('Busiest spot', d.best.length ? spot(d.best[0]) : '–', d.best.length ? n(d.best[0].c) + ' taps' : 'no taps yet')}</tr></table></td></tr>
${d.best.length > 1 || d.google.length ? `<tr><td style="padding:8px 8px 0"><div style="background:#fff;border:1px solid #E4E2D3;border-radius:14px;padding:14px 16px"><div style="font-weight:800;margin-bottom:6px">Top spots</div>${d.best.map((t, i) => `<div style="font-size:14px;padding:4px 0">${i + 1}. ${esc(spot(t))} <span style="color:#5d5d55">– ${n(t.c)} taps</span></div>`).join('') || '<div style="font-size:14px;color:#5d5d55">No taps yet.</div>'}</div></td></tr>` : ''}
${d.quiet.length ? `<tr><td style="padding:8px 8px 0"><div style="background:#FFF1D6;border-radius:14px;padding:14px 16px;font-size:14px"><b>Tip:</b> ${esc(d.quiet.map(spot).join(', '))} had no taps this month. Try moving ${d.quiet.length === 1 ? 'it' : 'them'} somewhere customers pause, like the till or the table.</div></td></tr>` : ''}
<tr><td align="center" style="padding:22px 8px 8px"><a href="${esc(cfg.BASE_URL)}/app" style="display:inline-block;background:#141414;color:#F7F472;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:999px">See your dashboard</a></td></tr>
<tr><td style="padding:16px 8px;font-size:12px;color:#5d5d55;text-align:center">You get this because you have a What's Tappenin'? account. <a href="${esc(cfg.BASE_URL)}/app/account" style="color:#5d5d55">Turn off monthly reports</a>.<br>What's Tappenin'?, Belfast, UK · ${esc(cfg.SUPPORT_EMAIL)}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text: lines.join('\n'), html, data: d };
}

async function send(user, period = lastMonth(), to = user.email) {
  const r = build(user, period);
  return mail.send(to, r.subject, r.text, { html: r.html });
}

// Send last month's report to each customer once, from 9am UK time on the 1st onwards.
async function sendDue(now = new Date()) {
  if (!mail.enabled()) return 0;
  const hourUK = Number(now.toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false })) % 24;
  const dayUK = Number(now.toLocaleString('en-GB', { timeZone: TZ, day: 'numeric' }));
  if (dayUK > 3 || (dayUK === 1 && hourUK < 9)) return 0; // only in the first days of a month, never as a mid-month backfill
  const period = lastMonth(now);
  const users = db.prepare(`SELECT * FROM users WHERE role='customer' AND monthly_report=1 AND last_report_month<>? AND created_at<?
    AND EXISTS (SELECT 1 FROM tags t WHERE t.user_id=users.id)`).all(period.key, period.end);
  let sent = 0;
  for (const u of users) {
    if (!A.access(u).ok) continue;
    if (await send(u, period)) { db.prepare('UPDATE users SET last_report_month=? WHERE id=?').run(period.key, u.id); audit(null, 'monthly_report_sent', 'user', u.id, period.key); sent++; }
    await new Promise(r => setTimeout(r, 500));
  }
  return sent;
}
function startScheduler() {
  setTimeout(() => sendDue().catch(e => console.error('report', e)), 60e3);
  setInterval(() => sendDue().catch(e => console.error('report', e)), 36e5).unref();
}
module.exports = { lastMonth, build, send, sendDue, startScheduler };
