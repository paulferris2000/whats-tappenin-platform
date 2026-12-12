// Book a call from the website (cross-origin, no session), and the cancel link from the confirmation email.
const express = require('express');
const multer = require('multer');
const { db, audit } = require('../db');
const cfg = require('../config');
const A = require('../auth');
const B = require('../booking');
const { html, esc } = require('../html');

const none = multer({ limits: { fields: 20, fieldSize: 4000, files: 0 } }).none();
const clip = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
function cors(req, res) {
  const o = req.headers.origin;
  if (o && cfg.SITE_ORIGINS.includes(o)) { res.set({ 'Access-Control-Allow-Origin': o, Vary: 'Origin', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Accept, Content-Type' }); return true; }
  return false;
}

const api = express.Router();
api.options('/', (req, res) => { cors(req, res); res.sendStatus(204); });
api.get('/', (req, res) => { cors(req, res); res.set('Cache-Control', 'no-store').json({ ok: true, tz: B.TZ, minutes: 20, days: B.slots() }); });
api.post('/', (req, res) => {
  const o = req.headers.origin;
  if (!cors(req, res) && o) return res.status(403).json({ ok: false, error: 'origin' });
  const ct = req.headers['content-type'] || '';
  const parse = ct.startsWith('multipart/') ? none : express.urlencoded({ extended: false, limit: '20kb' });
  parse(req, res, err => {
    if (err) return res.status(400).json({ ok: false, error: 'bad_form' });
    const b = req.body || {};
    if (clip(b.company_website, 200)) return res.json({ ok: true }); // honeypot
    if (A.limited('book:' + req.ip, 6, 60 * 60e3)) return res.status(429).json({ ok: false, error: 'too_many' });
    const d = { starts_at: Number(b.starts_at), name: clip(b.full_name || b.name, 120), email: clip(b.email, 200).toLowerCase(), phone: clip(b.phone, 40), business_name: clip(b.business_name, 160), message: clip(b.message, 2000) };
    if (!d.name || !A.validEmail(d.email) || d.phone.replace(/\D/g, '').length < 7 || !Number.isFinite(d.starts_at)) return res.status(400).json({ ok: false, error: 'missing_fields' });
    const r = B.book(d);
    if (!r.ok) return res.status(409).json(r);
    const bk = r.booking;
    // Also shows in Enquiries, so every lead is in one list.
    db.prepare(`INSERT INTO enquiries (kind,name,email,phone,business_name,products,message,consent_wording,created_at) VALUES ('register',?,?,?,?,?,?,?,?)`)
      .run(bk.name, bk.email, bk.phone, bk.business_name, `Booked a call: ${B.when(bk.starts_at)}`, bk.message, 'call booking: reply about the booked call (legitimate interests)', Date.now());
    audit(null, 'call_booked', 'booking', bk.id, bk.email);
    res.json({ ok: true, when: B.when(bk.starts_at) });
    B.notify(bk, 'booked').catch(e => console.error('Booking email failed:', e.message));
  });
});

// Cancel link (the token in the link is the secret, so no sign-in).
const pageShell = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;background:#0f0f0f;color:#f4f1e8;display:grid;place-items:center;min-height:100vh;padding:20px;box-sizing:border-box}main{max-width:440px;background:#1a1a1a;border:1px solid #2c2c2c;border-radius:18px;padding:28px}h1{font-size:1.4rem;margin:0 0 10px}a{color:#F7F472}button,.b{display:inline-block;margin-top:14px;border:0;border-radius:999px;padding:12px 20px;font:600 15px system-ui;background:#F7F472;color:#141414;cursor:pointer;text-decoration:none}</style></head><body><main>${body}</main></body></html>`;
const web = express.Router();
const find = t => /^[\w-]{20,40}$/.test(t) ? db.prepare('SELECT * FROM bookings WHERE token=?').get(t) : null;
web.get('/cancel/:token', (req, res) => {
  const b = find(req.params.token);
  res.set('Referrer-Policy', 'no-referrer');
  if (!b) return res.status(404).send(pageShell('Not found', '<h1>We couldn\'t find that booking.</h1><p>Reply to your confirmation email and we\'ll sort it out.</p>'));
  if (b.status !== 'booked' || b.starts_at < Date.now()) return res.send(pageShell('Call', `<h1>${b.status === 'cancelled' ? 'This call is cancelled.' : 'This call has already happened.'}</h1><p><a class="b" href="https://whatstappenin.com/#book">Book another time</a></p>`));
  res.send(pageShell('Cancel your call', String(html`<h1>Cancel your call?</h1><p>${B.when(b.starts_at)} (UK time), with What's Tappenin'.</p><form method="post"><button>Yes, cancel it</button></form><p style="margin-top:18px"><a href="https://whatstappenin.com">Keep it</a></p>`)));
});
web.post('/cancel/:token', (req, res) => {
  const b = find(req.params.token);
  if (!b || b.status !== 'booked' || b.starts_at < Date.now()) return res.redirect(303, req.originalUrl);
  const c = B.cancel(b);
  audit(null, 'call_cancelled', 'booking', b.id, b.email);
  B.notify(c, 'cancelled', 'them').catch(e => console.error('Booking email failed:', e.message));
  res.send(pageShell('Cancelled', '<h1>Your call is cancelled.</h1><p>Thanks for letting us know.</p><p><a class="b" href="https://whatstappenin.com/#book">Book another time</a></p>'));
});

module.exports = { api, web };
