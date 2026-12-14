// Monthly performance email: taps, review clicks, best spot and (when Google is connected) new reviews.
const { db, audit } = require('./db');
const cfg = require('./config');
const A = require('./auth');
const mail = require('./mail');
const sig = require('./signature');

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
  const P = require('./period');
  const weeks = [];
  { let { y, m, d } = P.ukParts(start + 12 * 36e5);
    for (let i = 0; i < 6; i++) {
      const a = P.ukMidnight(y, m, d); if (a >= end) break;
      const nx = new Date(Date.UTC(y, m - 1, d + 7)); const b = Math.min(end, P.ukMidnight(nx.getUTCFullYear(), nx.getUTCMonth() + 1, nx.getUTCDate()));
      const lastDay = new Date(b - 12 * 36e5).toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'Europe/London' });
      const mon = new Date(a + 12 * 36e5).toLocaleDateString('en-GB', { month: 'short', timeZone: 'Europe/London' });
      weeks.push({ label: `${d}–${lastDay} ${mon}`,
        taps: one('SELECT COUNT(*) c FROM taps WHERE user_id=? AND ts>=? AND ts<?', user.id, a, b).c,
        clicks: one(`SELECT COUNT(*) c FROM clicks WHERE user_id=? AND ts>=? AND ts<? AND target IN ('google','tripadvisor','other')`, user.id, a, b).c });
      y = nx.getUTCFullYear(); m = nx.getUTCMonth() + 1; d = nx.getUTCDate();
    } }
  return { weeks, taps, tapsPrev, clicks, reviewClicks, rate: taps ? Math.round(reviewClicks / taps * 100) : 0, best, quiet, google };
}

// Live Google rating and review count for listings connected by search or link (Google's terms
// let us show these, not store them, so they are fetched when the report is built).
async function liveGoogle(user) {
  const reviews = require('./reviews');
  if (!reviews.placesAvailable()) return [];
  const list = db.prepare("SELECT * FROM review_sources WHERE user_id=? AND platform='google' AND external_id LIKE 'place:%' ORDER BY id LIMIT 5").all(user.id);
  try { await reviews.withLive(list); } catch { return []; }
  return list.filter(x => x.live).map(x => ({ name: x.live.name, rating: x.live.rating, count: x.live.count }));
}

function build(user, period = lastMonth(), override = null, { googleNow = [] } = {}) {
  const d = { googleNow, ...(override || data(user, period)) };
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
    ...d.googleNow.map(x => `Google reviews${x.name ? ' (' + x.name + ')' : ''}: ${x.rating ? x.rating.toFixed(1) + ' stars, ' : ''}${n(x.count)} reviews right now`),
    'Week by week:', ...d.weeks.map(w => `  ${w.label}: ${n(w.taps)} taps, ${n(w.clicks)} review clicks`), '',
    d.best.length ? `Busiest spot: ${spot(d.best[0])} (${n(d.best[0].c)} taps)` : null,
    d.quiet.length ? `No taps this month: ${d.quiet.map(spot).join(', ')}. Worth moving these somewhere more visible?` : null,
    '', `See your full dashboard: ${cfg.BASE_URL}/app`, '',
    'Thanks,', sig.text(), '',
    `Don't want these emails? Turn them off in your account: ${cfg.BASE_URL}/app/account`,
  ].filter(x => x !== null);
  const stat = (label, value, sub) => `<td style="padding:14px 16px;background-color:#ffffff;border:1px solid #E4E2D3;border-radius:14px;vertical-align:top;width:50%"><div style="font-size:13px;color:#5d5d55;font-weight:600">${esc(label)}</div><div style="font-size:${/^[-+\d.,%–\s]+$/.test(String(value)) ? 30 : 20}px;font-weight:800;margin-top:4px;color:#141414">${esc(value)}</div>${sub ? `<div style="font-size:13px;color:#5d5d55;margin-top:2px">${esc(sub)}</div>` : ''}</td>`;
  // Dark mode: phone mail apps (Gmail above all) recolour an email's backgrounds and text, but never
  // its pictures. So every brand-coloured part with no text on it (logo band, yellow strip, chart bars,
  // colour keys, signature logo and divider) is a small image from /static, and everything with text
  // is plain colour that the app can flip as a whole, keeping text readable in light and dark mode.
  const img = name => `${esc(cfg.BASE_URL)}/static/${name}`;
  const px = (name, w, h, extra = '') => `<img src="${img(`email-px-${name}.png`)}" width="${w}" height="${h}" alt="" style="display:block;width:${w}${String(w).endsWith('%') ? '' : 'px'};height:${h}px;border:0;${extra}">`;
  const wmax = Math.max(1, ...d.weeks.map(w => w.taps));
  const bar = (v, name, h) => { const pct = Math.max(v ? 2 : 0, Math.round(v / wmax * 100)); return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${pct ? `<td width="${pct}%" style="font-size:0;line-height:0">${px(name, '100%', h, 'border-radius:4px')}</td>` : ''}<td style="font-size:0;line-height:0">&nbsp;</td></tr></table>`; };
  const weekly = d.weeks.length ? `<tr><td style="padding:8px 8px 0"><div style="background-color:#fff;border:1px solid #E4E2D3;border-radius:14px;padding:14px 16px">
<div style="font-weight:800;margin-bottom:4px">Week by week</div>
<div style="font-size:12px;color:#5d5d55;margin-bottom:10px"><img src="${img('email-px-taps.png')}" width="10" height="10" alt="" style="display:inline-block;width:10px;height:10px;border:0;border-radius:2px;vertical-align:-1px"> Taps &nbsp; <img src="${img('email-px-clicks.png')}" width="10" height="10" alt="" style="display:inline-block;width:10px;height:10px;border:0;border-radius:2px;vertical-align:-1px"> Review clicks</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${d.weeks.map(w => `<tr><td style="font-size:13px;color:#5d5d55;padding:6px 10px 6px 0;white-space:nowrap;width:78px;vertical-align:middle">${esc(w.label)}</td><td style="padding:6px 0;vertical-align:middle">${bar(w.taps, 'taps', 14)}<div style="height:3px;font-size:0;line-height:0">&nbsp;</div>${bar(w.clicks, 'clicks', 6)}</td><td style="font-size:13px;font-weight:700;padding:6px 0 6px 10px;text-align:right;white-space:nowrap;width:64px;vertical-align:middle">${n(w.taps)}<br><span style="font-weight:400;color:#5d5d55;font-size:12px">${n(w.clicks)} clicks</span></td></tr>`).join('')}</table></div></td></tr>` : '';
  const starRow = r => { const f = Math.max(0, Math.min(5, Math.round(r))); return `<span style="color:#E2A400">${'★'.repeat(f)}</span><span style="color:#D6D3C4">${'★'.repeat(5 - f)}</span>`; };
  const googleNowHtml = d.googleNow.length ? `<tr><td style="padding:8px 8px 0"><div style="background-color:#fff;border:1px solid #E4E2D3;border-radius:14px;padding:14px 16px">
<div style="font-weight:800;margin-bottom:8px;color:#141414">Your Google reviews</div>
${d.googleNow.map(x => `<div style="padding:4px 0"><span style="font-size:22px;letter-spacing:2px;line-height:1">${x.rating ? starRow(x.rating) : ''}</span> <span style="font-size:22px;font-weight:800;color:#141414">${x.rating ? x.rating.toFixed(1) : ''}</span><span style="font-size:15px;color:#141414">${x.rating ? ' · ' : ''}<b>${n(x.count)}</b> review${x.count === 1 ? '' : 's'}</span>${x.name && d.googleNow.length > 1 ? `<div style="font-size:13px;color:#5d5d55">${esc(x.name)}</div>` : ''}</div>`).join('')}
<div style="font-size:12px;color:#5d5d55;margin-top:6px">Live from Google when this report was sent.</div></div></td></tr>` : '';
  const html = `<!DOCTYPE html><html><head><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"></head><body class="body" bgcolor="#F7F6EF" style="margin:0;background-color:#F7F6EF;font-family:Arial,Helvetica,sans-serif;color:#141414">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#F7F6EF" style="background-color:#F7F6EF"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td><img src="${img('email-header.png')}" width="560" alt="What's Tappenin'?" style="display:block;width:100%;max-width:560px;height:auto;border:0;font-size:22px;font-weight:800;color:#141414"></td></tr>
<tr><td style="padding:18px 14px 2px"><div style="font-size:14px;font-weight:700;color:#5d5d55">${esc(biz)} · ${esc(period.label)}</div><div style="font-size:26px;font-weight:800;margin-top:4px;line-height:1.2;color:#141414">${esc(headline)} last month</div></td></tr>
<tr><td style="padding:16px 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="8"><tr>
${stat('Taps', n(d.taps), changeTxt)}${stat('Review button clicks', n(d.reviewClicks), d.clicks.map(c => `${P[c.target]} ${n(c.c)}`).join(' · '))}</tr><tr>
${stat('Tap to review rate', d.taps ? d.rate + '%' : '–', 'of taps led to a review click')}${d.google.length ? stat('New Google reviews', '+' + n(g.gained), d.google.map(x => `rating ${x.ratingFrom ?? '–'} → ${x.ratingTo ?? '–'}`).join(' · ')) : stat('Busiest spot', d.best.length ? spot(d.best[0]) : '–', d.best.length ? n(d.best[0].c) + ' taps' : 'no taps yet')}</tr></table></td></tr>
${googleNowHtml}${weekly}
${d.best.length > 1 || d.google.length ? `<tr><td style="padding:8px 8px 0"><div style="background-color:#fff;border:1px solid #E4E2D3;border-radius:14px;padding:14px 16px"><div style="font-weight:800;margin-bottom:6px">Top spots</div>${d.best.map((t, i) => `<div style="font-size:14px;padding:4px 0">${i + 1}. ${esc(spot(t))} <span style="color:#5d5d55">– ${n(t.c)} taps</span></div>`).join('') || '<div style="font-size:14px;color:#5d5d55">No taps yet.</div>'}</div></td></tr>` : ''}
${d.quiet.length ? `<tr><td style="padding:8px 8px 0"><div style="background-color:#FFF1D6;border-radius:14px;padding:14px 16px;font-size:14px"><b>Tip:</b> ${esc(d.quiet.map(spot).join(', '))} had no taps this month. Try moving ${d.quiet.length === 1 ? 'it' : 'them'} somewhere customers pause, like the till or the table.</div></td></tr>` : ''}
<tr><td align="center" style="padding:22px 8px 8px"><a href="${esc(cfg.BASE_URL)}/app" style="display:inline-block;background-color:#141414;color:#ffffff;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:999px">See your dashboard</a></td></tr>
<tr><td style="padding:14px 8px 0"><div style="background-color:#ffffff;border:1px solid #E4E2D3;border-radius:14px;padding:16px 18px"><div style="font-size:14px;color:#55554C;margin:0 0 12px">Thanks,</div>${sig.html()}</div></td></tr>
<tr><td style="padding:16px 8px;font-size:12px;color:#5d5d55;text-align:center">You get this because you have a What's Tappenin'? account. <a href="${esc(cfg.BASE_URL)}/app/account" style="color:#5d5d55">Turn off monthly reports</a>.<br>What's Tappenin'?, Belfast, UK · ${esc(cfg.SUPPORT_EMAIL)}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text: lines.join('\n'), html, data: d };
}

async function send(user, period = lastMonth(), to = user.email) {
  const r = build(user, period, null, { googleNow: await liveGoogle(user) });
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
// Made-up numbers for a sample email that shows what the report looks like.
function sample(period = lastMonth()) {
  const user = { business_name: 'Harbour Kitchen (sample)', name: 'Sample', email: '' };
  const weeks = [[96, 34], [118, 45], [131, 52], [164, 66], [61, 24]];
  const P = require('./period'); const s = P.ukParts(period.start + 12 * 36e5);
  const mon = new Date(period.start + 12 * 36e5).toLocaleDateString('en-GB', { month: 'short', timeZone: TZ });
  const daysIn = Math.round((period.end - period.start) / 864e5);
  const w = weeks.map(([t, c], i) => ({ label: `${1 + i * 7}–${Math.min(daysIn, 7 + i * 7)} ${mon}`, taps: t, clicks: c })).filter((x, i) => 1 + i * 7 <= daysIn);
  const taps = w.reduce((a, x) => a + x.taps, 0), reviewClicks = w.reduce((a, x) => a + x.clicks, 0);
  const d = { weeks: w, taps, tapsPrev: 452, clicks: [{ target: 'google', c: Math.round(reviewClicks * 0.7) }, { target: 'tripadvisor', c: reviewClicks - Math.round(reviewClicks * 0.7) }],
    reviewClicks, rate: Math.round(reviewClicks / taps * 100), best: [{ label: 'Front counter', c: 142 }, { label: 'Table 4', c: 97 }, { label: 'Window seat', c: 81 }],
    quiet: [{ label: 'Takeaway bag sticker' }], google: [], googleNow: [{ name: 'Harbour Kitchen', rating: 4.7, count: 132 }] };
  void s;
  const r = build(user, period, d);
  return { ...r, subject: '[Sample] ' + r.subject };
}
module.exports = { liveGoogle, sample, lastMonth, build, send, sendDue, startScheduler };
