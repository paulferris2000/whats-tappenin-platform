// "Design" panel shown on tag screens: theme, accent colour and logo for the page a tag opens.
const { db, audit } = require('./db');
const { html } = require('./html');
const { csrfField } = require('./layout');
const P = require('./pages');
const A = require('./auth');

const safeRet = r => (typeof r === 'string' && /^\/(app|admin)\/(tags|customers)\/[\w/]+$/.test(r) ? r : '');

function designCard(req, { tag, page, base, editHref, ret, createAction }) {
  if (tag.mode === 'page' && page) {
    const d = JSON.parse(page.data || '{}');
    return html`<div class="card"><div class="row" style="justify-content:space-between;margin-bottom:10px"><h2>Design</h2><a class="btn sm ghost" href="/p/${page.public_id}" target="_blank" rel="noopener">Preview</a></div>
      <p class="hint" style="margin-top:-4px">This tag opens <b>${page.name}</b> (${P.TEMPLATES[page.template].name}). <a href="${editHref}">Edit the page's wording →</a></p>
      <form method="post" action="${base}/style">${csrfField(req)}<input type="hidden" name="ret" value="${ret}">
        <div class="fgrid">${P.themePicker(d, { logo: page.logo })}</div><button class="btn sm">Save design</button></form>
      <div style="border-top:1px solid var(--line);margin-top:16px;padding-top:14px"><h3 style="margin-bottom:8px">Logo</h3>
        ${page.logo ? html`<img src="/u/${page.logo}" alt="" style="max-width:100px;max-height:100px;border-radius:12px;margin-bottom:10px">` : html`<p class="hint">PNG, JPG or WebP, up to 2 MB. Shown at the top of the page.</p>`}
        <form method="post" action="${base}/logo?_csrf=${req.session.csrf}&ret=${encodeURIComponent(ret)}" enctype="multipart/form-data" class="row"><input type="file" name="logo" accept="image/png,image/jpeg,image/webp" required><button class="btn sm">Upload</button>${P.logoMatchFields()}</form>
        ${page.logo ? html`<form method="post" action="${base}/logo/remove" style="margin-top:8px">${csrfField(req)}<input type="hidden" name="ret" value="${ret}"><button class="btn sm ghost">Remove logo</button></form>` : ''}</div></div>`;
  }
  if (!createAction) return html`<div class="card"><h2>Design</h2><p class="hint">Assign this tag to a customer first. Then you can choose its theme, colours and logo here.</p></div>`;
  const hasLink = tag.mode === 'url' && tag.target_url;
  return html`<div class="card"><h2>Design</h2>
    <p class="hint" style="margin-top:-4px">${hasLink ? html`This tag goes straight to <b>${tag.target_url.replace(/^https?:\/\//, '').slice(0, 50)}</b>. Give it a branded page with your theme and logo instead.` : "This tag doesn't have a page yet. Pick what it should show and a theme, and we'll create the page for you."}</p>
    <form method="post" action="${createAction}">${csrfField(req)}
      <div class="f"><label for="dt">Page type</label><select id="dt" name="template">
        ${hasLink ? html`<option value="from_link">Branded page with a button to my current link</option>` : ''}
        <option value="reviews">Review page (Google / Tripadvisor)</option><option value="guide">Guest guide (Airbnb / hotel)</option><option value="links">Links page</option><option value="card">Contact card</option></select></div>
      <div class="fgrid">${P.themePicker({})}</div>
      <button class="btn">Create page with this design</button></form>
    <p class="hint" style="margin-top:10px">You can add your logo and fill in the wording straight after.</p></div>`;
}

function applyStyle(page, body) {
  const d = JSON.parse(page.data || '{}');
  d.theme = P.themeKey(body.theme);
  d.accent = P.hex(body.accent);
  db.prepare('UPDATE pages SET data=?, updated_at=? WHERE id=?').run(JSON.stringify(d), Date.now(), page.id);
}

// Create a page from a tag's web address and point the tag at it.
function convertTag(tag, owner, actorId) {
  const url = tag.target_url;
  let template = 'links', data = { title: owner.business_name || owner.name || 'Welcome', links: [{ label: 'Continue', url }] };
  if (/google\.|g\.page|goo\.gl/i.test(url)) { template = 'reviews'; data = { business: owner.business_name, google_url: url }; }
  else if (/tripadvisor\./i.test(url)) { template = 'reviews'; data = { business: owner.business_name, tripadvisor_url: url }; }
  const name = template === 'reviews' ? 'Review page' : (tag.label || 'Link page');
  const id = db.prepare('INSERT INTO pages (public_id, user_id, template, name, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
    .run(A.randomCode(10).toLowerCase(), owner.id, template, name, JSON.stringify(data), Date.now(), Date.now()).lastInsertRowid;
  db.prepare("UPDATE tags SET mode='page', page_id=? WHERE id=?").run(id, tag.id);
  audit(actorId, 'tag_converted_to_page', 'tag', tag.id, `${template} page ${id}`);
  return id;
}

// Apply the colours the browser picked out of an uploaded logo (if the owner left "match" ticked).
function matchLogoColours(page, body) {
  if (!body || body.use_colours !== '1' || !/^#[0-9a-fA-F]{6}$/.test(body.logo_accent || '')) return false;
  const fresh = db.prepare('SELECT data FROM pages WHERE id=?').get(page.id);
  const d = JSON.parse((fresh && fresh.data) || '{}');
  d.accent = body.logo_accent.toUpperCase();
  d.theme = P.themeKey(body.logo_theme);
  d.logo_light = body.logo_light === '1';
  db.prepare('UPDATE pages SET data=?, updated_at=? WHERE id=?').run(JSON.stringify(d), Date.now(), page.id);
  return true;
}

// Create a page for a tag (from its current link, or a fresh template) with the chosen design.
function createDesignedPage(tag, owner, body, actorId) {
  let pageId;
  if (body.template === 'from_link' && tag.mode === 'url' && tag.target_url) pageId = convertTag(tag, owner, actorId);
  else {
    const template = P.TEMPLATES[body.template] ? body.template : 'reviews';
    const seed = template === 'reviews' ? { business: owner.business_name } : template === 'card' ? { name: owner.name, company: owner.business_name, email: owner.email, phone: owner.phone } : template === 'guide' ? {} : { title: owner.business_name };
    const name = (tag.label ? tag.label + ' – ' : '') + P.TEMPLATES[template].name;
    pageId = db.prepare('INSERT INTO pages (public_id, user_id, template, name, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
      .run(A.randomCode(10).toLowerCase(), owner.id, template, name.slice(0, 80), JSON.stringify(seed), Date.now(), Date.now()).lastInsertRowid;
    db.prepare("UPDATE tags SET mode='page', page_id=? WHERE id=?").run(pageId, tag.id);
    audit(actorId, 'tag_page_created', 'tag', tag.id, template);
  }
  applyStyle(db.prepare('SELECT * FROM pages WHERE id=?').get(pageId), body);
  return pageId;
}

module.exports = { designCard, applyStyle, convertTag, createDesignedPage, safeRet, matchLogoColours };
