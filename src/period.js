// Date ranges for dashboards: presets, a given month or year, or a custom range (UK time).
const TZ = 'Europe/London';
const DAY = 864e5;

function ukMidnight(y, m, d) {
  const guess = Date.UTC(y, m - 1, d);
  const h = Number(new Date(guess).toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false })) % 24;
  return guess - h * 36e5; // 00:00 UK = 23:00 UTC the day before in summer
}
function ukParts(ts) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date(ts)).map(x => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day) };
}
const addMonths = (y, m, k) => { const t = (y * 12 + (m - 1)) + k; return [Math.floor(t / 12), (t % 12) + 1]; };
const monthName = (y, m) => new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayLabel = ts => new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ });

const PRESETS = [['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['this-month', 'This month'], ['last-month', 'Last month'], ['this-year', 'This year'], ['all', 'All time']];

// q: req.query. earliest: first data timestamp (for "all time").
function fromQuery(q = {}, { now = Date.now(), earliest = null } = {}) {
  const t = ukParts(now), tomorrow = ukMidnight(t.y, t.m, t.d) + DAY + 2 * 36e5; // a little past midnight is fine: no future data
  const todayStart = ukMidnight(t.y, t.m, t.d);
  let start, end, label, key = '', preset = '';
  const m = /^(\d{4})-(\d{2})$/.exec(String(q.m || '')), y = /^(\d{4})$/.exec(String(q.y || ''));
  const f = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(q.from || '')), to = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(q.to || ''));
  if (m && +m[2] >= 1 && +m[2] <= 12) {
    const [ny, nm] = addMonths(+m[1], +m[2], 1);
    start = ukMidnight(+m[1], +m[2], 1); end = ukMidnight(ny, nm, 1); label = monthName(+m[1], +m[2]); key = 'm';
  } else if (y) {
    start = ukMidnight(+y[1], 1, 1); end = ukMidnight(+y[1] + 1, 1, 1); label = String(+y[1]); key = 'y';
  } else if (f && to) {
    start = ukMidnight(+f[1], +f[2], +f[3]); end = ukMidnight(+to[1], +to[2], +to[3] + 1);
    if (end <= start) [start, end] = [end - DAY, start + DAY];
    label = `${dayLabel(start)} – ${dayLabel(end - 12 * 36e5)}`; key = 'custom';
  } else {
    preset = PRESETS.some(p => p[0] === q.p) ? q.p : '30d'; key = 'p';
    end = todayStart + DAY;
    if (preset === '7d') start = end - 7 * DAY;
    else if (preset === '30d') start = end - 30 * DAY;
    else if (preset === '90d') start = end - 90 * DAY;
    else if (preset === 'this-month') start = ukMidnight(t.y, t.m, 1);
    else if (preset === 'last-month') { const [py, pm] = addMonths(t.y, t.m, -1); start = ukMidnight(py, pm, 1); end = ukMidnight(t.y, t.m, 1); }
    else if (preset === 'this-year') start = ukMidnight(t.y, 1, 1);
    else { const e = earliest ? ukParts(earliest) : t; start = ukMidnight(e.y, e.m, 1); }
    label = PRESETS.find(p => p[0] === preset)[1];
  }
  if (end > tomorrow) end = Math.max(start + DAY, todayStart + DAY); // don't draw empty future days
  const span = end - start;
  const bucket = span > 93 * DAY ? 'month' : 'day';
  const isFixedMonth = key === 'm' || preset === 'last-month' || preset === 'this-month';
  let prevStart = start - span, prevEnd = start;
  if (isFixedMonth) { const s = ukParts(start + 12 * 36e5); const [py, pm] = addMonths(s.y, s.m, -1); prevStart = ukMidnight(py, pm, 1); prevEnd = start; }
  if (key === 'y' || preset === 'this-year') { const s = ukParts(start + 12 * 36e5); prevStart = ukMidnight(s.y - 1, 1, 1); prevEnd = key === 'y' ? start : prevStart + (end - start); }
  const qs = key === 'm' ? `m=${q.m}` : key === 'y' ? `y=${q.y}` : key === 'custom' ? `from=${q.from}&to=${q.to}` : `p=${preset}`;
  return { start, end, prevStart, prevEnd, label, bucket, preset, key, qs, allTime: preset === 'all', isDefault: key === 'p' && preset === '30d',
    month: key === 'm' ? q.m : '', year: key === 'y' ? q.y : '', from: key === 'custom' ? q.from : '', to: key === 'custom' ? q.to : '' };
}

// Zero-filled buckets between start and end. rows: [{k, n}] keyed 'YYYY-MM-DD' or 'YYYY-MM' (UK dates).
function series(rows, period) {
  const map = new Map(rows.map(r => [r.k, r.n])), out = [];
  if (period.bucket === 'month') {
    let { y, m } = ukParts(period.start + 12 * 36e5);
    for (let i = 0; i < 400; i++) {
      const ts = ukMidnight(y, m, 1); if (ts >= period.end) break;
      const k = `${y}-${String(m).padStart(2, '0')}`; out.push({ d: k, n: map.get(k) || 0, month: true });
      [y, m] = addMonths(y, m, 1);
    }
  } else {
    let { y, m, d } = ukParts(period.start + 12 * 36e5);
    for (let i = 0; i < 400; i++) {
      if (ukMidnight(y, m, d) >= period.end - 60e3) break;
      const k = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      out.push({ d: k, n: map.get(k) || 0 });
      const nx = new Date(Date.UTC(y, m - 1, d + 1)); y = nx.getUTCFullYear(); m = nx.getUTCMonth() + 1; d = nx.getUTCDate();
    }
  }
  return out;
}
// SQL expression giving the UK date/month key for a ms timestamp column (uses the offset at the period's start).
function keyExpr(period, col = 'ts') {
  const off = Number(new Date(period.start + 12 * 36e5).toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false })) - new Date(period.start + 12 * 36e5).getUTCHours();
  const fmt = period.bucket === 'month' ? '%Y-%m' : '%Y-%m-%d';
  return `strftime('${fmt}', ${col}/1000 + ${((off + 24) % 24) * 3600}, 'unixepoch')`;
}
// Comparison wording for the previous period.
function vsText(period) {
  if (period.key === 'm' || period.preset === 'last-month') return 'the month before';
  if (period.preset === 'this-month') return 'last month';
  if (period.key === 'y') return 'the year before';
  if (period.preset === 'this-year') return 'last year to date';
  if (period.allTime) return 'before';
  if (period.preset === '7d') return 'previous 7 days';
  if (period.preset === '90d') return 'previous 90 days';
  if (period.key === 'custom') return 'the period before';
  return 'previous 30 days';
}
// The picker shown above a dashboard. base: the page's path. earliest: first data timestamp.
function bar(period, base, earliest, extra = '') {
  const { html } = require('./html');
  const t = ukParts(Date.now()), e = earliest ? ukParts(earliest) : t;
  const months = []; let [y, m] = [t.y, t.m];
  for (let i = 0; i < 120; i++) { months.push([`${y}-${String(m).padStart(2, '0')}`, monthName(y, m)]); if (y < e.y || (y === e.y && m <= e.m)) break; [y, m] = addMonths(y, m, -1); }
  const years = []; for (let yy = t.y; yy >= Math.min(e.y, t.y); yy--) years.push(String(yy));
  const sep = base.includes('?') ? '&' : '?';
  const link = q => base + sep + q + extra;
  return html`<div class="period card">
    <div class="period-top"><div><span class="hint">Showing</span><h2>${period.label}</h2></div>${!period.isDefault ? html`<a class="btn sm ghost" href="${base}${extra ? sep + extra.replace(/^&/, '') : ''}">Reset</a>` : ''}</div>
    <div class="chips" role="group" aria-label="Quick ranges">${PRESETS.map(([k, l]) => html`<a class="chip ${period.preset === k ? 'on' : ''}" href="${link('p=' + k)}">${l}</a>`)}</div>
    <div class="period-pick">
      <form method="get" action="${base}">${extra ? extraFields(extra) : ''}<label class="sr" for="pm">Jump to a month</label><select id="pm" name="m" onchange="this.form.submit()"><option value="">Jump to a month…</option>${months.map(([v, l]) => html`<option value="${v}" ${period.month === v ? 'selected' : ''}>${l}</option>`)}</select><noscript><button class="btn sm">Go</button></noscript></form>
      <form method="get" action="${base}">${extra ? extraFields(extra) : ''}<label class="sr" for="py">Jump to a year</label><select id="py" name="y" onchange="this.form.submit()"><option value="">Year…</option>${years.map(v => html`<option value="${v}" ${period.year === v ? 'selected' : ''}>${v}</option>`)}</select><noscript><button class="btn sm">Go</button></noscript></form>
      <details class="period-custom" ${period.key === 'custom' ? 'open' : ''}><summary>Custom dates</summary>
        <form method="get" action="${base}" class="row">${extra ? extraFields(extra) : ''}<label>From <input type="date" name="from" value="${period.from}" required></label><label>To <input type="date" name="to" value="${period.to}" required></label><button class="btn sm">Show</button></form></details>
    </div></div>`;
}
function extraFields(extra) {
  const { html } = require('./html');
  return [...new URLSearchParams(extra.replace(/^&/, ''))].map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`);
}
module.exports = { vsText, bar, fromQuery, series, keyExpr, PRESETS, ukMidnight, ukParts, DAY };
