const express = require('express');
const path = require('path');
const fs = require('fs');
const { db } = require('../db');
const { access } = require('../auth');
const { renderPage, clickTarget, vcard, noticePage, publicShell } = require('../pages');
const { html } = require('../html');
const cfg = require('../config');
const P = require('../pages');

const r = express.Router();

const BOT = /bot|crawl|spider|preview|facebookexternalhit|slack|whatsapp|telegram|discord|curl|wget|python|headless/i;
const device = ua => /iphone|ipad|ipod|ios/i.test(ua) ? 'ios' : /android/i.test(ua) ? 'android' : 'other';
const noStore = res => res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });

function unavailable(res) {
  noStore(res);
  return res.status(200).send(noticePage('Temporarily unavailable', "This link isn't available right now. Please try again later."));
}

// The URL written onto every NFC tag: /t/CODE
r.get('/t/:code', async (req, res) => {
  const code = String(req.params.code || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 16);
  const tag = db.prepare('SELECT * FROM tags WHERE code=?').get(code);
  noStore(res);
  if (!tag) return res.status(404).send(noticePage('Link not found', "We couldn't find this tag. Check you've tapped a What's Tappenin'? product."));
  const ua0 = req.get('user-agent') || '';
  if (!BOT.test(ua0)) db.prepare('UPDATE tags SET last_seen_at=?, last_seen_device=? WHERE id=?').run(Date.now(), device(ua0), tag.id);
  if (!tag.user_id) {
    return res.send(noticePage('Ready to set up', `This tag (code ${tag.code}) is brand new and hasn't been set up yet.`,
      require('../settings').selfActivation() ? { status: html`<a class="b" href="/app/claim?code=${tag.code}">Activate this tag</a>` } : {}));
  }
  const owner = db.prepare('SELECT * FROM users WHERE id=?').get(tag.user_id);
  if (!tag.enabled || !access(owner).ok) return unavailable(res);

  const ua = req.get('user-agent') || '';
  // The owner's and our own visits (signed in on this phone) don't count as taps.
  const own = req.user && (req.user.role === 'admin' || req.user.id === tag.user_id);
  // Switching language reloads the page: that's the same visit, not a new tap.
  if (!BOT.test(ua) && !own && !req.query.lang) db.prepare('INSERT INTO taps (tag_id, user_id, ts, device) VALUES (?,?,?,?)').run(tag.id, tag.user_id, Date.now(), device(ua));

  if (tag.mode === 'page' && tag.page_id) {
    const p = db.prepare('SELECT * FROM pages WHERE id=? AND user_id=?').get(tag.page_id, tag.user_id);
    if (p && P.directUrl(p)) return res.redirect(302, P.directUrl(p));
    if (p) return res.send(await guestLang(p, renderPage(p, { tagCode: tag.code, lang: req.query.lang }), req.query.lang));
  }
  if (tag.mode === 'url' && tag.target_url) return res.redirect(302, tag.target_url);
  return res.send(noticePage('Coming soon', "This tag is active but hasn't been pointed anywhere yet."));
});

// Hosted page by its own link (for sharing or previewing). Not counted as a tap.
r.get('/p/:pid', async (req, res) => {
  const p = db.prepare('SELECT * FROM pages WHERE public_id=?').get(req.params.pid);
  noStore(res);
  if (!p) return res.status(404).send(noticePage('Page not found', "This page doesn't exist."));
  const owner = db.prepare('SELECT * FROM users WHERE id=?').get(p.user_id);
  const isOwnerPreview = req.user && (req.user.id === p.user_id || req.user.role === 'admin');
  if (!access(owner).ok && !isOwnerPreview) return unavailable(res);
  res.send(await guestLang(p, renderPage(p, { lang: req.query.lang }), req.query.lang));
});

// Guest guides can be read in another language (?lang=fr). Names and Wi-Fi details stay as written.
async function guestLang(p, out, lang) {
  const T = require('../translate');
  if (p.template !== 'guide' || !T.pick(lang)) return out;
  const d = JSON.parse(p.data || '{}');
  if (d.no_lang) return out;
  return T.translatePage(out, lang, [d.property, d.wifi_name, d.wifi_password, d.contact_phone, d.contact_email, d.checkin, d.checkout, p.name]);
}

// ---------- forms on hosted pages ----------
const F = require('../forms');
function formPage(req, res) {
  const p = db.prepare('SELECT * FROM pages WHERE public_id=?').get(req.params.pid);
  noStore(res);
  if (!p) { res.status(404).send(noticePage('Page not found', "This page doesn't exist.")); return null; }
  const owner = db.prepare('SELECT * FROM users WHERE id=?').get(p.user_id);
  const d = JSON.parse(p.data || '{}');
  const isOwner = req.user && (req.user.id === p.user_id || req.user.role === 'admin');
  if (!access(owner).ok && !isOwner) { unavailable(res); return null; }
  if (!F.isOn(d)) { res.status(404).send(noticePage('Form not available', "This form isn't taking answers at the moment.")); return null; }
  return { p, d, owner, tagCode: String(req.query.t || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 16) };
}
const formShell = (p, d, inner) => {
  const logo = p.logo ? html`<img src="/u/${p.logo}" alt="" class="${d.logo_light ? 'on-dark' : ''}">` : '';
  const f = d.form;
  return publicShell(f.title || F.btnLabel(f), d.accent, html`<div class="hero">${logo}<h1>${f.title || F.btnLabel(f)}</h1>${f.intro ? html`<p>${f.intro}</p>` : ''}</div>
    <div class="wrap"><div class="card">${inner}</div></div>`, { theme: d.theme });
};
r.get('/p/:pid/form', (req, res) => {
  const x = formPage(req, res); if (!x) return;
  res.send(formShell(x.p, x.d, F.formHtml(x.p, x.d, { owner: x.owner, tagCode: x.tagCode })));
});
r.post('/p/:pid/form', (req, res) => {
  const x = formPage(req, res); if (!x) return;
  const { p, d, owner, tagCode } = x, f = d.form, b = req.body || {};
  const thanks = () => res.send(formShell(p, d, html`<div class="fm-done" role="status"><div class="fm-tick"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>
    <h2>Sent</h2><p style="margin:0 0 18px;color:var(--muted)">${f.thanks || "Thanks! We'll be in touch soon."}</p><a class="b alt" href="/p/${p.public_id}">Back</a></div>`));
  if (String(b.website || '').trim()) return thanks(); // filled in by a bot: pretend it worked
  if (require('../auth').limited('form:' + req.ip + ':' + p.id, 10, 60 * 60e3)) return res.status(429).send(formShell(p, d, html`<p>You've sent this form a few times already. Please try again later.</p>`));
  const { answers, errors, values, replyTo } = F.readAnswers(f, b);
  if (errors.length) return res.status(400).send(formShell(p, d, F.formHtml(p, d, { owner, values, errors, tagCode })));
  const tag = tagCode ? db.prepare('SELECT id FROM tags WHERE code=? AND user_id=?').get(tagCode, p.user_id) : null;
  const id = db.prepare('INSERT INTO form_responses (user_id, page_id, tag_id, page_name, form_label, answers, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(p.user_id, p.id, tag ? tag.id : null, p.name, F.btnLabel(f), JSON.stringify(answers), Date.now()).lastInsertRowid;
  thanks();
  // Tell the owner in the background so the visitor isn't kept waiting.
  if (f.email && owner && owner.email) {
    require('../mail').send(owner.email, `New response: ${F.btnLabel(f)}`, F.emailText(owner, p, f, answers), replyTo ? { replyTo } : {})
      .then(ok => { if (ok) db.prepare('UPDATE form_responses SET emailed=1 WHERE id=?').run(id); }).catch(() => {});
  }
});

r.get('/p/:pid/contact.vcf', (req, res) => {
  const p = db.prepare("SELECT * FROM pages WHERE public_id=? AND template IN ('card','reviews')").get(req.params.pid);
  if (!p || (p.template === 'reviews' && !JSON.parse(p.data || '{}').save_contact)) return res.status(404).send('Not found');
  const owner = db.prepare('SELECT * FROM users WHERE id=?').get(p.user_id);
  if (!access(owner).ok) return unavailable(res);
  const pd = JSON.parse(p.data), name = (pd.name || pd.sc_name || pd.business || 'contact').replace(/[^\w\- ]/g, '').trim() || 'contact';
  res.set({ 'Content-Type': 'text/vcard; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.vcf"`, 'Cache-Control': 'no-store' });
  res.send(vcard(p));
});

// Tracked outbound clicks from hosted pages (review buttons, links)
r.get('/go/:pid/:target', (req, res) => {
  const p = db.prepare('SELECT * FROM pages WHERE public_id=?').get(req.params.pid);
  if (!p) return res.status(404).send(noticePage('Page not found', "This page doesn't exist."));
  const owner = db.prepare('SELECT * FROM users WHERE id=?').get(p.user_id);
  if (!access(owner).ok) return unavailable(res);
  const target = String(req.params.target).slice(0, 40);
  const url = clickTarget(p, target);
  if (!url) return res.redirect(302, '/p/' + p.public_id);
  const ua = req.get('user-agent') || '';
  const own = req.user && (req.user.role === 'admin' || req.user.id === p.user_id);
  if (!BOT.test(ua) && !own) {
    const tag = req.query.t ? db.prepare('SELECT id FROM tags WHERE code=? AND user_id=?').get(String(req.query.t).toUpperCase(), p.user_id) : null;
    db.prepare('INSERT INTO clicks (page_id, user_id, tag_id, target, ts) VALUES (?,?,?,?,?)').run(p.id, p.user_id, tag ? tag.id : null, target, Date.now());
  }
  noStore(res);
  res.redirect(302, url);
});

// Uploaded logos
r.get('/u/:file', (req, res) => {
  const f = String(req.params.file);
  if (!/^[\w-]+\.(png|jpg|webp)$/.test(f)) return res.status(404).end();
  const fp = path.join(cfg.DATA_DIR, 'uploads', f);
  if (!fs.existsSync(fp)) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(fp, { headers: { 'X-Content-Type-Options': 'nosniff' } });
});

// Privacy notice for people who tap tags / visit hosted pages
r.get('/privacy', (req, res) => {
  res.send(publicShell('Privacy', '#F7F472', html`<div class="hero"><h1>Privacy</h1><p>For people who tap a ${cfg.BRAND} tag or visit a page hosted by us.</p></div>
  <div class="wrap"><div class="card sec">
    <h2>What we record</h2><p>When you tap a tag or click a button on one of these pages, we record the date and time, which tag or button it was, and whether the phone is iPhone, Android or other. We don't record your IP address, location, name or any other information that identifies you, and we don't use cookies or tracking on these pages.</p>
  </div><div class="card sec"><h2>Why</h2><p>So the business that owns the tag can see how often it's used (for example, how many people tapped to leave a review). Our lawful basis is legitimate interests.</p></div>
  <div class="card sec"><h2>Forms</h2><p>Some pages have a form. If you fill one in, your answers are sent to the business that owns the page so they can reply to you. We keep them for that business until it deletes them, and we don't use them for anything else.</p></div>
  <div class="card sec"><h2>The business's own content</h2><p>Each page is created by the business that owns the tag. If you follow a link to another site (such as Google or Tripadvisor), that site's privacy policy applies.</p></div>
  <div class="card sec"><h2>Contact</h2><p>${cfg.SUPPORT_EMAIL ? html`Questions? Email ${cfg.SUPPORT_EMAIL}.` : 'See the contact details on our main website.'} You can also complain to the Information Commissioner's Office at ico.org.uk.</p></div></div>`));
});

module.exports = r;
