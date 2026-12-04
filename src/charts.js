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
// Drawn twice: a wide version for desktop and a taller, larger-text version for phones.
// Round a chart's top up to 2, 4, 5, 6, 8 or 10 × a power of ten, so the halfway line is a round number too.
function niceMax(v) {
  if (v <= 4) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const k of [1, 1.2, 1.4, 1.6, 1.8, 2, 2.4, 3, 4, 5, 6, 7, 8, 10]) if (k * p >= v) return k * p;
  return 10 * p;
}
const DESK = { W: 720, H: 220, pl: 36, pr: 8, pt: 12, pb: 26, fs: 11, labels: 6 };
const PHONE = { W: 340, H: 240, pl: 30, pr: 4, pt: 12, pb: 26, fs: 12, labels: 4 };
function barSvg(series, { second, name, name2, detail }, D, cls) {
  const { W, H, pl, pr, pt, pb, fs, labels } = D;
  const max = Math.max(1, ...series.map(s => s.n), ...(second || []).map(s => s.n));
  const nice = niceMax(max);
  const bw = (W - pl - pr) / series.length;
  const y = v => pt + (H - pt - pb) * (1 - v / nice);
  const ticks = [0, nice / 2, nice];
  const every = Math.ceil(series.length / labels);
  const total = series.reduce((a, s) => a + s.n, 0);
  const short = v => v >= 10000 ? (v / 1000).toFixed(0) + 'k' : v >= 1000 ? (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : num(v);
  return html`<svg class="chart ${cls}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${name}: ${num(total)} over ${series.length} ${series[0] && series[0].month ? 'months' : 'days'}">
    ${ticks.map(t => html`<line x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}" stroke="#E4E2D3"/><text x="${pl - 5}" y="${y(t) + 4}" text-anchor="end" font-size="${fs}" fill="#77776c">${short(t)}</text>`)}
    ${series.map((s, i) => html`<rect x="${pl + i * bw + bw * 0.12}" y="${y(s.n)}" width="${bw * 0.76}" height="${Math.max(0, H - pb - y(s.n))}" rx="${Math.min(3, bw * 0.2)}" fill="#F2D93B"><title>${label(s.d)}: ${num(s.n)} ${name.toLowerCase()}</title></rect>`)}
    ${second ? second.map((s, i) => html`<rect x="${pl + i * bw + bw * 0.28}" y="${y(s.n)}" width="${bw * 0.44}" height="${Math.max(0, H - pb - y(s.n))}" rx="${Math.min(2, bw * 0.15)}" fill="#141414"><title>${label(s.d)}: ${num(s.n)} ${name2.toLowerCase()}</title></rect>`) : ''}
    ${detail ? series.map((s, i) => { const c = second && second[i] ? second[i].n : 0;
      const tip = [label(s.d), `${num(s.n)} ${name.toLowerCase()}${second ? ` · ${num(c)} ${name2.toLowerCase()}` : ''}`].concat(s.n || c ? detail[s.d] || [] : []).join('\n');
      return html`<rect class="hit" x="${pl + i * bw}" y="${pt}" width="${bw}" height="${H - pt - pb}" fill="transparent" data-tip="${tip}" tabindex="0" aria-label="${tip.replace(/\n/g, '. ')}"/>`; }) : ''}
    ${series.map((s, i) => i % every === 0 ? html`<text x="${pl + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle" font-size="${fs}" fill="#77776c">${label(s.d)}</text>` : '')}
  </svg>`;
}
function barChart(series, { second = null, name = 'Taps', name2 = '', detail = null } = {}) {
  const o = { second, name, name2, detail };
  return html`${barSvg(series, o, DESK, 'chart-lg')}${barSvg(series, o, PHONE, 'chart-sm')}`;
}

// Line chart for review counts over time: points [{ts, count}]
function lineSvg(points, color, D, cls) {
  const { W, H, pl, pr, pt, pb, fs } = D;
  const xs = points.map(p => p.ts), vs = points.map(p => p.count);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  let lo = Math.min(...vs), hi = Math.max(...vs);
  if (hi === lo) { hi += 1; lo = Math.max(0, lo - 1); }
  const x = t => pl + (W - pl - pr) * ((t - x0) / Math.max(1, x1 - x0));
  const y = v => pt + (H - pt - pb) * (1 - (v - lo) / (hi - lo));
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.ts).toFixed(1)} ${y(p.count).toFixed(1)}`).join(' ');
  const fmt = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return html`<svg class="chart ${cls}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Review count from ${num(points[0].count)} to ${num(points[points.length - 1].count)}">
    ${[lo, (lo + hi) / 2, hi].map(t => html`<line x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}" stroke="#E4E2D3"/><text x="${pl - 6}" y="${y(t) + 4}" text-anchor="end" font-size="${fs}" fill="#77776c">${num(Math.round(t))}</text>`)}
    <path d="${d}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
    ${points.map(p => html`<circle cx="${x(p.ts)}" cy="${y(p.count)}" r="3.5" fill="${color}"><title>${fmt(p.ts)}: ${num(p.count)} reviews</title></circle>`)}
    <text x="${pl}" y="${H - 8}" font-size="${fs}" fill="#77776c">${fmt(x0)}</text>
    <text x="${W - pr}" y="${H - 8}" text-anchor="end" font-size="${fs}" fill="#77776c">${fmt(x1)}</text>
  </svg>`;
}
function lineChart(points, { color = '#141414' } = {}) {
  if (points.length < 2) return '';
  return html`${lineSvg(points, color, { W: 720, H: 220, pl: 56, pr: 12, pt: 14, pb: 26, fs: 15 }, 'chart-lg')}${lineSvg(points, color, { W: 340, H: 220, pl: 44, pr: 8, pt: 12, pb: 26, fs: 12 }, 'chart-sm')}`;
}

function change(now, before, vs = 'previous 30 days') {
  if (!before && !now) return { cls: 'flat', text: 'No change' };
  if (!before) return { cls: 'up', text: 'New this period' };
  const p = Math.round(((now - before) / before) * 100);
  if (p === 0) return { cls: 'flat', text: `Same as ${vs}` };
  return { cls: p > 0 ? 'up' : 'down', text: `${p > 0 ? '▲' : '▼'} ${Math.abs(p)}% vs ${vs}` };
}

module.exports = { dailySeries, barChart, lineChart, change, DAY };
