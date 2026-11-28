const { html, num } = require('./html');

const DAY = 864e5;
const dayKey = ts => new Date(ts).toISOString().slice(0, 10);

// Build a zero-filled daily series for the last `days` days from rows of {d:'YYYY-MM-DD', n}.
function dailySeries(rows, days) {
  const map = new Map(rows.map(r => [r.d, r.n]));
  const out = [];
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  for (let i = days - 1; i >= 0; i--) {
    const d = dayKey(today.getTime() - i * DAY);
    out.push({ d, n: map.get(d) || 0 });
  }
  return out;
}

const label = d => d.length === 7 ? new Date(d + '-15T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }) : new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// Bar chart of daily counts. Optional second series drawn as an overlaid darker bar.
function barChart(series, { second = null, name = 'Taps', name2 = '' } = {}) {
  const W = 720, H = 220, pl = 36, pr = 8, pt = 12, pb = 26;
  const max = Math.max(1, ...series.map(s => s.n), ...(second || []).map(s => s.n));
  const nice = max <= 5 ? 5 : Math.ceil(max / 4) * 4;
  const bw = (W - pl - pr) / series.length;
  const y = v => pt + (H - pt - pb) * (1 - v / nice);
  const ticks = [0, nice / 2, nice];
  const every = Math.ceil(series.length / 6);
  const total = series.reduce((a, s) => a + s.n, 0);
  return html`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${name}: ${num(total)} over ${series.length} ${series[0] && series[0].month ? 'months' : 'days'}">
    ${ticks.map(t => html`<line x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}" stroke="#E4E2D3"/><text x="${pl - 6}" y="${y(t) + 4}" text-anchor="end" font-size="11" fill="#77776c">${num(t)}</text>`)}
    ${series.map((s, i) => html`<rect x="${pl + i * bw + bw * 0.15}" y="${y(s.n)}" width="${bw * 0.7}" height="${Math.max(0, H - pb - y(s.n))}" rx="${Math.min(3, bw * 0.2)}" fill="#F2D93B"><title>${label(s.d)}: ${num(s.n)} ${name.toLowerCase()}</title></rect>`)}
    ${second ? second.map((s, i) => html`<rect x="${pl + i * bw + bw * 0.3}" y="${y(s.n)}" width="${bw * 0.4}" height="${Math.max(0, H - pb - y(s.n))}" rx="2" fill="#141414"><title>${label(s.d)}: ${num(s.n)} ${name2.toLowerCase()}</title></rect>`) : ''}
    ${series.map((s, i) => i % every === 0 ? html`<text x="${pl + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle" font-size="11" fill="#77776c">${label(s.d)}</text>` : '')}
  </svg>`;
}

// Line chart for review counts over time: points [{ts, count}]
function lineChart(points, { color = '#141414' } = {}) {
  if (points.length < 2) return '';
  const W = 720, H = 220, pl = 56, pr = 12, pt = 14, pb = 26;
  const xs = points.map(p => p.ts), vs = points.map(p => p.count);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  let lo = Math.min(...vs), hi = Math.max(...vs);
  if (hi === lo) { hi += 1; lo = Math.max(0, lo - 1); }
  const x = t => pl + (W - pl - pr) * ((t - x0) / Math.max(1, x1 - x0));
  const y = v => pt + (H - pt - pb) * (1 - (v - lo) / (hi - lo));
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.ts).toFixed(1)} ${y(p.count).toFixed(1)}`).join(' ');
  const fmt = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return html`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Review count from ${num(points[0].count)} to ${num(points[points.length - 1].count)}">
    ${[lo, (lo + hi) / 2, hi].map(t => html`<line x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}" stroke="#E4E2D3"/><text x="${pl - 6}" y="${y(t) + 4}" text-anchor="end" font-size="15" fill="#77776c">${num(Math.round(t))}</text>`)}
    <path d="${d}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
    ${points.map(p => html`<circle cx="${x(p.ts)}" cy="${y(p.count)}" r="3.5" fill="${color}"><title>${fmt(p.ts)}: ${num(p.count)} reviews</title></circle>`)}
    <text x="${pl}" y="${H - 8}" font-size="15" fill="#77776c">${fmt(x0)}</text>
    <text x="${W - pr}" y="${H - 8}" text-anchor="end" font-size="15" fill="#77776c">${fmt(x1)}</text>
  </svg>`;
}

function change(now, before, vs = 'previous 30 days') {
  if (!before && !now) return { cls: 'flat', text: 'No change' };
  if (!before) return { cls: 'up', text: 'New this period' };
  const p = Math.round(((now - before) / before) * 100);
  if (p === 0) return { cls: 'flat', text: `Same as ${vs}` };
  return { cls: p > 0 ? 'up' : 'down', text: `${p > 0 ? '▲' : '▼'} ${Math.abs(p)}% vs ${vs}` };
}

module.exports = { dailySeries, barChart, lineChart, change, DAY };
