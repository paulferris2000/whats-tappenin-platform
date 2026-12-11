// Sales referrals: a friend shares whatstappenin.com/?ref=jamie and sign-ups are credited to them.
const cfg = require('./config');
// Turn whatever was typed into a short code: "Jamie O'Neill" -> "jamie-oneill".
const slug = v => String(v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
// For showing: "jamie-oneill" -> "Jamie Oneill".
const label = s => slug(s).split('-').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
const site = () => cfg.HOMEPAGE_URL || 'https://whatstappenin.com';
const link = s => `${site()}/?ref=${slug(s)}#register`;
module.exports = { slug, label, link };
