// Sales referrals: a friend shares whatstappenin.com/?ref=jamie and sign-ups are credited to them.
const cfg = require('./config');
// Turn whatever was typed into a short code: "Jamie O'Neill" -> "jamie-oneill".
const slug = v => String(v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
// For showing: "jamie-oneill" -> "Jamie Oneill".
const label = s => slug(s).split('-').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
const site = () => cfg.HOMEPAGE_URL || 'https://whatstappenin.com';
const link = s => `${site()}/?ref=${slug(s)}#register`;
// A salesperson's name for a link code, falling back to the code made readable.
function name(s) {
  const code = slug(s); if (!code) return '';
  const row = require('./db').db.prepare('SELECT name FROM salespeople WHERE slug=?').get(code);
  return row ? row.name : label(code);
}
// A new, unused link code for a person: first name, then full name, then a number.
function freshSlug(fullName) {
  const { db } = require('./db');
  const taken = c => !c || db.prepare('SELECT 1 FROM salespeople WHERE slug=?').get(c);
  const first = slug(String(fullName).trim().split(/\s+/)[0]), full = slug(fullName);
  if (!taken(first)) return first;
  if (!taken(full)) return full;
  for (let n = 2; ; n++) if (!taken(`${first}-${n}`)) return `${first}-${n}`;
}
module.exports = { slug, label, link, name, freshSlug };
