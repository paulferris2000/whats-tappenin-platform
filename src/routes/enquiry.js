// Website enquiry forms (whatstappenin.com) post here. Saved to the database, shown in the
// admin portal, and emailed to ENQUIRY_TO when email sending is configured.
const express = require('express');
const multer = require('multer');
const { db, audit } = require('../db');
const cfg = require('../config');
const A = require('../auth');
const mail = require('../mail');
const R = require('../referral');

const r = express.Router();
const none = multer({ limits: { fields: 40, fieldSize: 8000, files: 0 } }).none();
const clip = (v, n) => String(Array.isArray(v) ? v.join(', ') : (v ?? '')).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);

function cors(req, res) {
  const o = req.headers.origin;
  if (o && cfg.SITE_ORIGINS.includes(o)) { res.set({ 'Access-Control-Allow-Origin': o, Vary: 'Origin', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Accept, Content-Type' }); return true; }
  return false;
}
r.options('/', (req, res) => { cors(req, res); res.sendStatus(204); });
r.post('/', (req, res, next) => {
  const allowed = cors(req, res);
  const o = req.headers.origin;
  if (o && !allowed) return res.status(403).json({ ok: false, error: 'origin' });
  const ct = req.headers['content-type'] || '';
  const parse = ct.startsWith('multipart/') ? none : express.urlencoded({ extended: false, limit: '50kb' });
  parse(req, res, async err => {
    if (err) return res.status(400).json({ ok: false, error: 'bad_form' });
    const b = req.body || {};
    if (clip(b.company_website, 200)) return res.json({ ok: true }); // honeypot: pretend success
    if (A.limited('enq:' + req.ip, 8, 60 * 60e3)) return res.status(429).json({ ok: false, error: 'too_many' });
    const e = {
      kind: b.business_type !== undefined || b.products !== undefined ? 'register' : 'contact',
      name: clip(b.full_name || b.name, 120), email: clip(b.email, 200).toLowerCase(),
      business_name: clip(b.business_name, 160), business_type: clip(b.business_type, 80),
      products: clip(b.products, 300), message: clip(b.message, 4000),
      marketing_consent: /^(yes|on|true)$/i.test(clip(b.marketing_consent, 10)) ? 1 : 0,
      consent_wording: clip(b.consent_wording, 300),
      phone: clip(b.phone, 40), referred_by: R.slug(clip(b.ref, 60)),
    };
    if (!e.name || !A.validEmail(e.email)) return res.status(400).json({ ok: false, error: 'missing_fields' });
    const id = db.prepare(`INSERT INTO enquiries (kind,name,email,business_name,business_type,products,message,marketing_consent,consent_wording,phone,referred_by,created_at)
      VALUES (@kind,@name,@email,@business_name,@business_type,@products,@message,@marketing_consent,@consent_wording,@phone,@referred_by,@created_at)`).run({ ...e, created_at: Date.now() }).lastInsertRowid;
    audit(null, 'enquiry_received', 'enquiry', id, e.email);
    res.json({ ok: true });
    // Email in the background so the visitor isn't kept waiting.
    const text = [
      `New ${e.kind === 'register' ? 'register-interest' : 'contact'} enquiry from the website`, '',
      `Name: ${e.name}`, `Email: ${e.email}`, e.phone ? `Phone: ${e.phone}` : null,
      e.referred_by ? `Referred by: ${R.label(e.referred_by)}` : null,
      e.business_name ? `Business: ${e.business_name}` : null, e.business_type ? `Business type: ${e.business_type}` : null,
      e.products ? `Interested in: ${e.products}` : null, `Marketing emails: ${e.marketing_consent ? 'yes, opted in' : 'no'}`,
      '', e.message ? `Message:\n${e.message}` : '(no message)', '',
      `See all enquiries: ${cfg.BASE_URL}/admin/enquiries`,
    ].filter(x => x !== null).join('\n');
    const ok = await mail.send(cfg.ENQUIRY_TO, `New enquiry: ${e.name}${e.business_name ? ' – ' + e.business_name : ''}`, text, { replyTo: e.email });
    if (ok) db.prepare('UPDATE enquiries SET emailed=1 WHERE id=?').run(id);
  });
});
module.exports = r;
