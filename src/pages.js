// Hosted page templates: field definitions, form parsing and public rendering.
const { html, raw, esc } = require('./html');
const { cleanUrl, clip, validEmail } = require('./auth');
const cfg = require('./config');
const F = require('./forms');

const TEMPLATES = {
  reviews: { name: 'Review page', desc: 'Gets you more Google and Tripadvisor reviews. Good for cafés, restaurants, barbers and shops.' },
  links: { name: 'Links page', desc: 'Several buttons on one page, e.g. sign up, timetable, booking and Instagram. Good for gyms, salons and shops.' },
  guide: { name: 'Guest guide', desc: 'Wi-Fi, check-in, house rules and local tips in one place. Good for holiday lets, glamping and B&Bs.' },
  card: { name: 'Digital business card', desc: 'Your contact details with a "Save contact" button. Good for meeting people in person.' },
  direct: { name: 'Straight to a link', desc: 'No page: the tag opens one web address, e.g. a booking site or a PDF menu. Taps are still counted.' },
};
// "What kind of business are you?" on Create a page: suggests a page type and fills in a friendly starting point.
// Only wording that is true for any business of that kind: no made-up details. Link buttons start without
// an address (dropped on save if left empty) and guide sections without text (hidden from guests until written).
const BUSINESS_TYPES = {
  cafe: { label: 'Café', page: 'reviews', msg: 'Thanks for calling in! Enjoyed your visit? We\'d love a quick review.', links: ['Order online', 'Opening hours'] },
  restaurant: { label: 'Restaurant or bar', page: 'reviews', msg: 'Thanks for dining with us! We\'d love to hear what you thought.', links: ['Book a table', 'Order online'] },
  barber: { label: 'Barber or salon', page: 'reviews', msg: 'Thanks for coming in! Happy with the result? We\'d love a quick review.', links: ['Book an appointment', 'Price list'] },
  shop: { label: 'Shop', page: 'reviews', msg: 'Thanks for shopping with us! We\'d love to hear what you thought.', links: ['Shop online', 'Opening hours'] },
  gym: { label: 'Gym or fitness', page: 'links', msg: 'Thanks for training with us! We\'d love to hear what you think.', links: ['Join now', 'Class timetable', 'Book a class'] },
  hotel: { label: 'Hotel or B&B', page: 'guide', msg: 'Thanks for staying with us! We\'d love to hear about your stay.', links: ['Book your next stay'] },
  stay: { label: 'Holiday let or glamping', page: 'guide', msg: 'Thanks for staying with us! We\'d love to hear about your stay.', links: ['Book your next stay'] },
};
const GUIDE_SECTIONS = ['House rules', 'Heating and hot water', 'Bins and recycling', 'Local tips'];
function typeSeed(template, type) {
  const t = BUSINESS_TYPES[type]; if (!t) return {};
  if (template === 'reviews') return { message: t.msg };
  if (template === 'links') return { links: t.links.map(label => ({ label, url: '' })) };
  if (template === 'guide') return { sections: GUIDE_SECTIONS.map(title => ({ title, body: '' })) };
  return {};
}
// The four main page types, in the order they are offered. "Straight to a link" is a small option under them.
const CHOICES = ['reviews', 'links', 'guide', 'card'];
// "Straight to a link" is stored as a links page with direct:true (no schema change needed).
const REAL = ['reviews', 'card', 'guide', 'links'];
// Small drawing of each page type for the "Create a page" cards.
const SKETCH = {
  reviews: '<i class="sk-hero"></i><i class="sk-stars">★★★★★</i><i class="sk-btn"></i><i class="sk-btn alt"></i>',
  card: '<i class="sk-face"></i><i class="sk-line"></i><i class="sk-line short"></i><i class="sk-btn"></i><i class="sk-btn alt"></i>',
  guide: '<i class="sk-hero"></i><i class="sk-box"></i><i class="sk-box"></i><i class="sk-box"></i>',
  links: '<i class="sk-hero"></i><i class="sk-btn"></i><i class="sk-btn alt"></i><i class="sk-btn alt"></i><i class="sk-btn alt"></i>',
  direct: '<i class="sk-arrow">→</i><i class="sk-line"></i><i class="sk-line short"></i>',
};
const typeSketch = k => raw(`<span class="sketch" aria-hidden="true">${SKETCH[k] || ''}</span>`);
// A sensible starting name, so nobody has to invent one before they can begin.
function defaultName(template, user = {}, taken = []) {
  const biz = (user.business_name || '').trim();
  const base = { reviews: biz ? `${biz} reviews` : 'Review page', card: user.name ? `${user.name.split(' ')[0]}'s card` : 'Business card', guide: 'Guest guide', links: biz ? `${biz} links` : 'Links page', direct: 'Link' }[template] || 'New page';
  let name = base.slice(0, 74), n = 2;
  while (taken.includes(name)) name = `${base.slice(0, 74)} ${n++}`;
  return name;
}
const kind = p => { if (p.template !== 'links') return p.template; try { return JSON.parse(p.data || '{}').direct ? 'direct' : 'links'; } catch { return 'links'; } };
const typeName = p => (TEMPLATES[kind(p)] || { name: p.template }).name;
const dbTemplate = k => (k === 'direct' ? 'links' : k);
const directUrl = p => { if (kind(p) !== 'direct') return ''; const l = (JSON.parse(p.data || '{}').links || [])[0]; return (l && l.url) || ''; };
const ICONS = require('./socialicons');
const SOCIALS = ['instagram', 'facebook', 'tiktok', 'linkedin', 'x', 'youtube', 'whatsapp', 'threads', 'pinterest', 'snapchat'];
const SOCIAL_NAMES = Object.fromEntries(SOCIALS.map(k => [k, ICONS[k].name]));
// Where an @username goes for platforms that use one.
const HANDLE_URL = { instagram: 'https://www.instagram.com/', tiktok: 'https://www.tiktok.com/@', x: 'https://x.com/', youtube: 'https://www.youtube.com/@', threads: 'https://www.threads.net/@', pinterest: 'https://www.pinterest.com/', snapchat: 'https://www.snapchat.com/add/', facebook: 'https://www.facebook.com/' };
// Accepts a full link, an @username, or (WhatsApp) a phone number.
function socialUrl(k, v) {
  const t = clip(v, 300).trim();
  if (!t) return '';
  if (k === 'whatsapp' && /^\+?[\d\s()-]{7,}$/.test(t)) { let n = t.replace(/\D/g, ''); if (n.startsWith('0')) n = '44' + n.slice(1); return 'https://wa.me/' + n; }
  const h = /^@?([\w.\-]{1,60})$/.exec(t);
  if (HANDLE_URL[k] && h && (t.startsWith('@') || !t.includes('.'))) return HANDLE_URL[k] + h[1];
  return cleanUrl(t);
}

const hex = v => /^#[0-9a-fA-F]{6}$/.test(v || '') ? v : '#F7F472';
const asList = v => Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : [];

// Optional Wi-Fi box on review and links pages (e.g. a café's guest Wi-Fi).
function parseWifi(d, b) { d.wifi_name = clip(b.wifi_name, 120); d.wifi_password = clip(b.wifi_password, 120); }

// Optional menu behind a "See our menu" button: one list of headings and dishes, in order.
function parseMenu(d, b, errors) {
  // A row is a dish, or a sub-heading inside a section (e.g. "Hot drinks" under Drinks): { t: 's', s }.
  const dish = r => (r && (r.t === 's' || r.sub !== undefined)) ? { t: 's', s: clip(r.s !== undefined ? r.s : r.sub, 40) }
    : { name: clip(r && r.name, 80), price: clip(r && r.price, 20), desc: clip(r && r.desc, 300), diet: clip(r && r.diet, 40) };
  const filled = r => r.t === 's' ? r.s : r.name || r.price || r.desc || r.diet;
  let rows = [];
  if (b.menu) {
    // The editor sends sections, each with its dishes: menu[0][h], menu[0][items][0][name]…
    asList(b.menu).slice(0, 30).forEach(sec => {
      const h = clip(sec && sec.h, 40), items = asList(sec && sec.items).map(dish).filter(filled);
      if (!h && !items.length) return;
      if (h || rows.length) rows.push({ t: 'h', h: h || 'More' });
      rows.push(...items);
    });
  } else {
    rows = asList(b.menu_rows).map(r => (r && r.t === 'h') ? { t: 'h', h: clip(r.h, 40) } : dish(r)).filter(r => r.t === 'h' ? r.h : filled(r));
  }
  d.menu_rows = rows.slice(0, 150);
  d.menu_note = clip(b.menu_note, 300);
  d.menu_label = clip(b.menu_label, 40);
  if (d.menu_rows.some(r => !r.t && !r.name)) errors.push('Every dish on the menu needs a name.');
}
const hasMenu = d => (d.menu_rows || []).some(r => !r.t);

const MAX_XB = 5;
// A review page's extra buttons. Pages saved before there could be several have just other_label / other_url.
const reviewButtons = d => Array.isArray(d.buttons) ? d.buttons : (d.other_url ? [{ label: d.other_label || 'Find out more', url: d.other_url }] : []);
// Click target for extra button i: the first keeps its old name so earlier clicks still count for it.
const xbTarget = i => i ? 'extra-' + i : 'extra';

// Returns { data, errors[] }
function parseForm(template, b) {
  const errors = [];
  const url = (v, label) => {
    const u = cleanUrl(v);
    if (u === null) { errors.push(`${label} isn't a valid web address.`); return ''; }
    return u;
  };
  const d = { accent: hex(b.accent), theme: themeKey(b.theme), logo_light: b.logo_light === '1' };
  d.socials = {};
  for (const k of SOCIALS) {
    const u = socialUrl(k, (b.socials || {})[k]);
    if (u === null) errors.push(`${SOCIAL_NAMES[k]} isn't a valid link or username.`);
    d.socials[k] = u || '';
  }
  // Which saved socials are switched off on this page (only when the form shows the Show ticks).
  d.socials_hidden = b.socials_present ? SOCIALS.filter(k => d.socials[k] && !(b.socials_show || {})[k]) : [];
  if (template === 'direct') {
    d.direct = true;
    const u = url(b.url, 'Link');
    if (!u && !errors.length) errors.push('Add the web address this tag should open.');
    d.links = u ? [{ label: 'Open', url: u }] : [];
    return { data: d, errors };
  }
  d.game = b.game === '1';
  parseMenu(d, b, errors);
  F.parseDef(d, b, errors);
  if (template === 'reviews') {
    d.business = clip(b.business, 80);
    d.message = clip(b.message, 300);
    d.google_url = url(b.google_url, 'Google review link');
    d.tripadvisor_url = url(b.tripadvisor_url, 'Tripadvisor review link');
    // Up to MAX_XB extra buttons (gift vouchers, booking, menu…), in the order the customer set.
    // Older forms and pages sent a single other_label / other_url: still accepted.
    const raw = b.buttons !== undefined ? asList(b.buttons) : [{ label: b.other_label, url: b.other_url }];
    d.buttons = [];
    raw.forEach((x, i) => {
      const label = clip(x && x.label, 40), u = url(x && x.url, `Link for the ${label ? `"${clip(label, 30)}"` : 'extra'} button`);
      if (label && !u && !errors.length) errors.push(`Add a link for the "${label}" button, or remove it.`);
      if (u && !label) errors.push('Add the words for each extra button, e.g. "Gift vouchers".');
      if (label && u) d.buttons.push({ label, url: u });
    });
    if (d.buttons.length > MAX_XB) errors.push(`A review page can have up to ${MAX_XB} extra buttons.`);
    d.buttons = d.buttons.slice(0, MAX_XB);
    // the first one is also kept under its old names, for anything that still reads them
    d.other_label = d.buttons[0] ? d.buttons[0].label : '';
    d.other_url = d.buttons[0] ? d.buttons[0].url : '';
    if (!d.google_url && !d.tripadvisor_url && !d.buttons.length) errors.push('Add a Google or Tripadvisor review link, or an extra button.');
    // Optional "Save our contact" button: adds the business to the customer's phone contacts.
    d.save_contact = b.save_contact ? '1' : '';
    for (const k of ['sc_name', 'sc_phone', 'sc_address']) d[k] = clip(b[k], 120);
    d.sc_email = clip(b.sc_email, 200);
    d.sc_website = url(b.sc_website, 'Website for your contact');
    if (d.sc_email && !validEmail(d.sc_email)) errors.push("The email for your contact doesn't look right.");
    if (d.save_contact && !d.sc_phone && !d.sc_email) errors.push('Add a phone number or email for the Save our contact button, or switch it off.');
    parseWifi(d, b);
  } else if (template === 'card') {
    for (const k of ['name', 'title', 'company', 'phone', 'phone2', 'address']) d[k] = clip(b[k], 120);
    d.bio = clip(b.bio, 500);
    d.email = clip(b.email, 200);
    if (d.email && !validEmail(d.email)) errors.push("That email address doesn't look right.");
    d.website = url(b.website, 'Website');
    d.layout = CARD_LAYOUTS[b.layout] ? b.layout : 'classic';
    if (!d.name) errors.push('Add a name.');
  } else if (template === 'guide') {
    for (const k of ['property', 'wifi_name', 'wifi_password', 'checkin', 'checkout', 'contact_phone']) d[k] = clip(b[k], 120);
    d.welcome = clip(b.welcome, 800);
    d.contact_email = clip(b.contact_email, 200);
    if (d.contact_email && !validEmail(d.contact_email)) errors.push("That contact email doesn't look right.");
    d.wifi_pos = b.wifi_pos === 'after' ? 'after' : '';
    d.no_lang = b.lang_btn ? '' : '1';
    d.sections = asList(b.sections).map(s => ({ title: clip(s && s.title, 80), body: clip(s && s.body, 2000) })).filter(s => s.title || s.body).slice(0, 12);
    d.google_url = url(b.google_url, 'Google review link');
    d.tripadvisor_url = url(b.tripadvisor_url, 'Tripadvisor review link');
    if (!d.property) errors.push('Add the property name.');
  } else if (template === 'links') {
    d.title = clip(b.title, 80);
    d.subtitle = clip(b.subtitle, 300);
    d.links = asList(b.links).map(l => ({ label: clip(l && l.label, 60), url: url(l && l.url, `Link "${clip(l && l.label, 30) || 'untitled'}"`) })).filter(l => l.label && l.url).slice(0, 15);
    if (!d.title) errors.push('Add a title.');
    parseWifi(d, b);
  }
  return { data: d, errors };
}

// ---------- editor form ----------
function field(name, label, value, { type = 'text', hint = '', full = false, area = false, placeholder = '' } = {}) {
  const id = 'f-' + name.replace(/[^\w]/g, '-');
  return html`<div class="f ${full ? 'full' : ''}"><label for="${id}">${label}${hint ? html` <span class="hint">${hint}</span>` : ''}</label>
    ${area ? html`<textarea id="${id}" name="${name}" placeholder="${placeholder}">${value || ''}</textarea>`
      : html`<input id="${id}" type="${type}" name="${name}" value="${value || ''}" placeholder="${placeholder}">`}</div>`;
}

function themePicker(d = {}, { logo = '', collapse = false, logoUrls = null } = {}) {
  const v = x => x === 'A' ? hex(d.accent) : x === 'ON' ? onColor(hex(d.accent)) : x;
  const body = html`${logo ? html`<div class="suggest" data-logo="/u/${logo}" hidden><b>Suggested from your logo</b><span class="sws"></span><span class="hint rec"></span><button type="button" class="btn sm" data-apply-suggest>Use my logo's colours</button></div>` : ''}
    <input type="hidden" name="logo_light" value="${d.logo_light ? '1' : ''}"><span class="lbl" style="font-weight:700;font-size:14px;display:block;margin-bottom:8px">Theme</span><div class="themes">
    ${Object.entries(THEMES).map(([k, t]) => html`<label class="theme"><input type="radio" name="theme" value="${k}" ${themeKey(d.theme) === k ? 'checked' : ''}>
      <span class="sw" style="background:${v(t.bg)}"><i style="background:${v(t.hero)}"></i><b style="background:${v(t.card)};border-color:${v(t.cardline)}"><u style="background:${v(t.btn)}"></u><u style="border-color:${v(t.altline)}"></u></b></span>
      <span><b>${t.name}</b><br><span class="hint">${t.desc}</span></span></label>`)}
    </div>
    <div class="acc-pick" data-acc-pick data-logo="${logo ? `/u/${logo}` : ''}" hidden><span class="lbl">Main colour <span class="hint">the two colours used most in your logo. Pick one for your header and buttons.</span></span><div class="acc-opts"></div></div>
    <div class="f" style="margin-top:12px"><label for="f-accent">Accent colour <span class="hint">used by most themes</span></label><input id="f-accent" type="color" name="accent" value="${hex(d.accent)}" style="width:80px;padding:4px"></div>`;
  if (collapse && logoUrls) return html`<details class="box f full" ${logo ? '' : 'open'}><summary><b>Logo, theme and colours</b> <span class="hint"><span data-logo-hint>${logo ? 'Logo added' : 'No logo yet'}</span> · ${THEMES[themeKey(d.theme)].name}</span></summary><div style="margin-top:12px">${logoBlock(logo, logoUrls)}${body}</div></details>`;
  return collapse ? html`<details class="box f full"><summary><b>Theme and colours</b> <span class="hint">${THEMES[themeKey(d.theme)].name}</span></summary><div style="margin-top:12px">${body}</div></details>` : html`<div class="f full">${body}</div>`;
}

// Logo inside the editor: uploads as soon as a file is picked, without leaving the page (see layout.js).
const logoBlock = (logo, { up, rm }) => html`<div class="logo-row" data-logo-box data-up="${up}" data-rm="${rm}">
  <div class="logo-thumb">${logo ? html`<img src="/u/${logo}" alt="">` : html`<span>+</span>`}</div>
  <div class="logo-txt"><b>Your logo</b><p class="hint" data-logo-status>PNG, JPG or WebP, up to 2 MB. It goes on straight away.</p>
    <div class="row"><label class="btn sm ghost">${logo ? 'Change logo' : 'Choose logo'}<input type="file" accept="image/png,image/jpeg,image/webp" data-logo-file hidden></label><button type="button" class="btn sm ghost" data-logo-remove ${logo ? '' : 'hidden'}>Remove</button></div>
    <label class="check" style="margin-top:8px"><input type="checkbox" data-logo-match checked><span>Match the page colours to my logo</span></label></div></div>`;

// Guest guides: lets guests switch language (only when a Google key is set).
const langField = d => require('./translate').available() ? html`<label class="check f full"><input type="checkbox" name="lang_btn" value="1" ${d.no_lang ? '' : 'checked'}><span><b>Language button for guests</b><br><span class="hint">Guests can read your guide in French, Spanish, German and more. Google translates it automatically.</span></span></label>` : html`<input type="hidden" name="lang_btn" value="${d.no_lang ? '' : '1'}">`;

// Review pages: optional "Save our contact" button with the details it saves.
const contactBox = d => html`<details class="box f full"${d.save_contact ? ' open' : ''}><summary><b>Save our contact button</b> <span class="hint">optional: lets customers add your number to their phone</span></summary><div class="fgrid" style="margin-top:12px">
  <label class="check f full"><input type="checkbox" name="save_contact" value="1" ${d.save_contact ? 'checked' : ''}><span><b>Show a "Save our contact" button</b><br><span class="hint">Handy for bookings and repeat customers. Fill in what you'd like saved.</span></span></label>
  ${field('sc_name', 'Contact name', d.sc_name, { hint: 'usually your business name' })}${field('sc_phone', 'Phone', d.sc_phone, { type: 'tel' })}
  ${field('sc_email', 'Email', d.sc_email, { type: 'email', hint: 'optional' })}${field('sc_website', 'Website', d.sc_website, { hint: 'optional', placeholder: 'https://…' })}
  ${field('sc_address', 'Address', d.sc_address, { full: true, hint: 'optional' })}</div></details>`;

// Business card layouts. Each one arranges itself around a photo, a logo, both or neither.
const CARD_LAYOUTS = {
  classic: { name: 'Classic', desc: 'Colour band with a round photo' },
  photo: { name: 'Big photo', desc: 'Your photo or logo fills the top' },
  compact: { name: 'Side by side', desc: 'Photo next to your name, clean and simple' },
};
const layoutPicker = d => html`<div class="f full"><span class="lbl" style="font-weight:700;font-size:14px;display:block;margin-bottom:8px">Layout</span><div class="lays">
  ${Object.entries(CARD_LAYOUTS).map(([k, l]) => html`<label class="lay"><input type="radio" name="layout" value="${k}" ${(CARD_LAYOUTS[d.layout] ? d.layout : 'classic') === k ? 'checked' : ''}>
    <span class="lay-pic lay-${k}" aria-hidden="true"><i></i><em></em><b></b><u></u><u></u></span><span><b>${l.name}</b><br><span class="hint">${l.desc}</span></span></label>`)}</div></div>`;
// Photo and logo side by side: either, both or neither. The card fills the space with whatever is there.
const cardMedia = (photo, logo, urls = {}) => urls.photoUp ? html`<div class="f full"><p class="hint" style="margin:0 0 10px">Add a photo of yourself or your logo. Your card arranges itself around whichever you add. If you add both, your photo goes on the card and your logo sets its colours.</p>
  <div class="media2">${photoBlock(photo, urls)}${logoBlock(logo, urls)}</div></div>` : '';

// Headshot for business cards (shown in a circle). Uses the same instant-upload script as the logo.
const photoBlock = (photo, { photoUp, photoRm } = {}) => photoUp ? html`<div class="logo-row f full" data-logo-box data-kind="photo" data-up="${photoUp}" data-rm="${photoRm}">
  <div class="logo-thumb">${photo ? html`<img src="/u/${photo}" alt="">` : html`<span>+</span>`}</div>
  <div class="logo-txt"><b>Your photo</b> <span class="hint">optional</span><p class="hint" data-logo-status>A friendly head-and-shoulders photo works best. It shows in a circle, and it's saved with your contact.</p>
    <div class="row"><label class="btn sm ghost">${photo ? 'Change photo' : 'Choose photo'}<input type="file" accept="image/png,image/jpeg,image/webp" data-logo-file hidden></label><button type="button" class="btn sm ghost" data-logo-remove ${photo ? '' : 'hidden'}>Remove</button></div></div></div>` : '';

// Extra fields for logo upload forms: lets the browser send the logo's colours with the file.
const logoMatchFields = () => html`<label class="check" style="margin-top:10px"><input type="checkbox" name="use_colours" value="1" checked><span>Match the page to my logo's colours <span class="logo-preview hint"></span></span></label>
  <input type="hidden" name="logo_accent"><input type="hidden" name="logo_theme"><input type="hidden" name="logo_light">`;

// Socials that actually show on a page: has a link and isn't switched off.
const shownSocials = d => { const s = d.socials || {}, off = d.socials_hidden || []; return SOCIALS.filter(k => s[k] && !off.includes(k)); };

function socialFields(d = {}) {
  const s = d.socials || {}, off = d.socials_hidden || [], n = SOCIALS.filter(k => s[k]).length, on = shownSocials(d).length;
  const ph = k => k === 'whatsapp' ? 'Phone number or wa.me link' : k === 'linkedin' ? 'https://www.linkedin.com/company/…' : HANDLE_URL[k] ? '@username or link' : 'https://…';
  const icon = k => raw(`<span class="soc-ic" style="background:${ICONS[k].hex}" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill="#fff" d="${ICONS[k].path}"/></svg></span>`);
  // Every platform has a row so the form always sends it; empty ones stay hidden until picked from "Add".
  return html`<details class="box f full" ${n ? 'open' : ''}><summary><b>Social links</b> <span class="hint" data-soc-sum>${n ? `${on} of ${n} showing` : 'optional'}: their logos show on the page</span></summary>
    <input type="hidden" name="socials_present" value="1">
    <div class="socs" data-socs>${SOCIALS.map(k => { const id = 'f-socials-' + k + '-'; return html`<div class="soc-f" data-soc="${k}" ${s[k] ? '' : 'hidden'}>${icon(k)}
      <div class="soc-main"><label for="${id}">${SOCIAL_NAMES[k]}</label><input id="${id}" type="text" name="socials[${k}]" value="${s[k] || ''}" placeholder="${ph(k)}"></div>
      <label class="soc-show" title="Untick to hide it on this page without losing it"><input type="checkbox" name="socials_show[${k}]" value="1" ${off.includes(k) ? '' : 'checked'}> Show</label>
      <button type="button" class="soc-x" data-soc-clear aria-label="Remove ${SOCIAL_NAMES[k]}" title="Remove">×</button></div>`; })}</div>
    <div class="soc-add"><select data-soc-add aria-label="Add a social link"><option value="">+ Add a social link</option>${SOCIALS.map(k => html`<option value="${k}" ${s[k] ? 'hidden disabled' : ''}>${SOCIAL_NAMES[k]}</option>`)}</select></div>
    <p class="hint soc-tip">Paste a link or an @username. Untick <b>Show</b> to hide one here without losing it. Links you add are filled in for you on new pages.</p></details>`;
}

// Social links from the customer's most recently edited page, to start a new page with.
function savedSocials(db, userId) {
  for (const r of db.prepare('SELECT data FROM pages WHERE user_id=? ORDER BY updated_at DESC').all(userId)) {
    let d; try { d = JSON.parse(r.data || '{}'); } catch { continue; }
    const s = d.socials || {}, ks = SOCIALS.filter(k => s[k]);
    if (ks.length) return Object.fromEntries(ks.map(k => [k, s[k]]));
  }
  return null;
}
const withSavedSocials = (db, userId, seed) => { const s = savedSocials(db, userId); return s && !seed.direct ? { ...seed, socials: s } : seed; };

// "How do I find this?" right under the Google review link box.
// Finds the Google review link from the business name (needs a Places key); otherwise opens a Google search to help.
const googleFind = () => cfg.GOOGLE_PLACES_API_KEY
  ? html`<div class="gfind f full" data-gfind="/app/places"><span class="lbl">Don't know your Google review link? <span class="hint">Search for your business and we'll fill it in.</span></span>
    <div class="gfind-row"><input type="search" data-gfind-q placeholder="Business name and town, e.g. The Hatch Banbridge" aria-label="Business name and town"><button type="button" class="btn sm" data-gfind-go>Find my link</button></div>
    <div class="gfind-res" data-gfind-res aria-live="polite"></div></div>`
  : html`<div class="gfind f full" data-gfind-web><span class="lbl">Don't know your Google review link? <span class="hint">Open Google, then follow the 3 steps below.</span></span>
    <div class="gfind-row"><input type="search" data-gfind-q placeholder="Name and town" aria-label="Business name and town"><button type="button" class="btn sm ghost" data-gfind-web-go>Open Google</button></div></div>`;
const googleHelp = () => html`${googleFind()}<details class="howto f full"><summary>How do I find my Google review link?</summary><ol>
  <li>On a computer, search Google for your business name while signed in to the Google account that manages it.</li>
  <li>In your business panel at the top, click <b>Ask for reviews</b> (sometimes called <b>Get more reviews</b>).</li>
  <li>Copy the link it shows. It usually starts with <b>https://g.page/r/</b>. Paste it in the box above.</li></ol>
  <p class="hint">Connected Google in Reviews? There's a <b>Copy review link</b> button there too. Can't see "Ask for reviews"? You need to be an owner or manager of the profile. <a href="/app/guides/find-google-review-link" target="_blank" rel="noopener">Full guide</a></p></details>`;

function wifiFields(d = {}) {
  const on = d.wifi_name || d.wifi_password;
  return html`<details class="box f full" ${on ? 'open' : ''}><summary><b>Wi-Fi</b> <span class="hint">${on ? 'added' : 'optional'}: show your guest Wi-Fi with a Copy button</span></summary>
    <div class="fgrid" style="margin-top:10px">${field('wifi_name', 'Wi-Fi network', d.wifi_name)}${field('wifi_password', 'Wi-Fi password', d.wifi_password)}</div>
    <p class="hint">Leave both blank to hide it.</p></details>`;
}

const cardFields = d => html`${field('name', 'Full name', d.name)}${field('title', 'Job title', d.title, { hint: 'optional', placeholder: 'e.g. Owner' })}
    ${field('company', 'Company', d.company, { hint: 'optional' })}${field('phone', 'Mobile', d.phone, { type: 'tel', hint: 'optional' })}
    ${field('phone2', 'Office phone', d.phone2, { type: 'tel', hint: 'optional' })}${field('email', 'Email', d.email, { type: 'email', hint: 'optional' })}
    ${field('website', 'Website', d.website, { hint: 'optional' })}${field('address', 'Address', d.address, { hint: 'optional: people can tap it for directions' })}
    ${field('bio', 'About you', d.bio, { full: true, area: true, hint: 'optional: a line or two about what you do' })}`;

// Pieces shared by the full editor and the step-by-step flow for new pages.
const wifiPos = d => html`<div class="f full"><span class="lbl">Where the Wi-Fi shows</span><div class="choice" role="radiogroup" aria-label="Where the Wi-Fi shows">
      <label><input type="radio" name="wifi_pos" value="" ${d.wifi_pos === 'after' ? '' : 'checked'}> Near the top</label>
      <label><input type="radio" name="wifi_pos" value="after" ${d.wifi_pos === 'after' ? 'checked' : ''}> After your sections</label></div></div>`;
const guideReviews = d => html`<details class="box f full" ${d.google_url || d.tripadvisor_url ? 'open' : ''}><summary><b>Review buttons</b> <span class="hint">${d.google_url || d.tripadvisor_url ? 'added' : 'optional'}: ask guests for a review at the end of the guide</span></summary>
    <div class="fgrid" style="margin-top:10px">${field('google_url', 'Google review link', d.google_url, { full: true, placeholder: 'https://g.page/r/…/review' })}${googleHelp()}
    ${field('tripadvisor_url', 'Tripadvisor review link', d.tripadvisor_url, { full: true, placeholder: 'https://www.tripadvisor.co.uk/UserReviewEdit-…' })}</div>
    <p class="hint">Clicks count as review clicks on your dashboard. Google and Tripadvisor don't allow rewards for reviews, so every guest is invited equally.</p></details>`;
function guideSections(d) {
  const secs = (d.sections || []).length ? d.sections.slice(0, 12) : [{}];
  const sec = (s, i) => html`<details class="box rep-item" open><summary><span class="rep-t">${s.title || 'New section'}</span><span class="rep-move"><button type="button" data-rep-up aria-label="Move this section up" title="Move up">↑</button><button type="button" data-rep-down aria-label="Move this section down" title="Move down">↓</button></span></summary><div style="margin-top:10px">
      ${field(`sections[${i}][title]`, 'Title', s.title)}${field(`sections[${i}][body]`, 'Text', s.body, { area: true })}
      <button type="button" class="btn sm ghost" data-rep-remove>Remove section</button></div></details>`;
  return html`<div class="rep" data-max="12">${secs.map(sec)}<template>${sec({}, '__i__')}</template>
    <button type="button" class="btn sm ghost rep-add" data-rep-add>+ Add section</button><p class="hint rep-full" hidden>That's the most sections a page can have (12).</p></div>`;
}
function linkButtons(d) {
  const links = (d.links || []).length ? d.links.slice(0, 15) : [{}];
  const row = (l, i) => html`<div class="fgrid rep-item rep-row">${field(`links[${i}][label]`, 'Button text', l.label)}${field(`links[${i}][url]`, 'Link', l.url, { placeholder: 'https://…' })}<button type="button" class="rep-x" data-rep-remove aria-label="Remove this button" title="Remove">×</button></div>`;
  return html`<div class="rep" data-max="15">${links.map(row)}<template>${row({}, '__i__')}</template>
    <button type="button" class="btn sm ghost rep-add" data-rep-add>+ Add button</button><p class="hint rep-full" hidden>That's the most buttons a page can have (15).</p></div>`;
}

// Menu builder: a box for each section (Drinks, Mains…) holding its dishes. Names are renumbered by layout.js.
function menuSections(d) {
  const secs = [];
  for (const r of d.menu_rows || []) {
    if (r.t === 'h') secs.push({ h: r.h, items: [] });
    else { if (!secs.length) secs.push({ h: '', items: [] }); secs[secs.length - 1].items.push(r); }
  }
  secs.forEach(x => { if (!x.items.length) x.items.push({}); });
  return secs.length ? secs : [{ h: '', items: [{}] }];
}
function menuBuilder(d) {
  const secs = menuSections(d), dishes = secs.reduce((a, x) => a + x.items.filter(r => r.name).length, 0);
  const fold = secs.length > 1 && dishes > 8; // a long menu opens folded, one line per section
  const count = x => { const n = x.items.filter(r => r.name).length; return n === 1 ? '1 dish' : `${n} dishes`; };
  const sub = (r, si, ki) => html`<div class="mb-it mb-sub"><button type="button" class="mb-g" data-mb-grip aria-label="Move this sub-heading: drag it, or press the up and down arrow keys" title="Drag to move">⠿</button><input type="text" class="mb-s" data-f="sub" name="${si === null ? '' : `menu[${si}][items][${ki}][sub]`}" value="${r.s || ''}" placeholder="Sub-heading, e.g. Hot drinks" aria-label="Sub-heading" maxlength="40"><button type="button" class="mb-x" data-mb-del aria-label="Remove this sub-heading" title="Remove this sub-heading">×</button></div>`;
  const item = (r, si, ki) => {
    if (r.t === 's') return sub(r, si, ki);
    const n = f => si === null ? '' : `menu[${si}][items][${ki}][${f}]`, more = !!(r.desc || r.diet);
    return html`<div class="mb-it"><button type="button" class="mb-g" data-mb-grip aria-label="Move this dish: drag it, or press the up and down arrow keys" title="Drag to move">⠿</button><input type="text" class="mb-n" data-f="name" name="${n('name')}" value="${r.name || ''}" placeholder="Dish or drink" aria-label="Dish or drink"><input type="text" class="mb-p" data-f="price" name="${n('price')}" value="${r.price || ''}" placeholder="Price" aria-label="Price" inputmode="decimal"><button type="button" class="${more ? 'mb-d on' : 'mb-d'}" data-mb-details aria-expanded="${more ? 'true' : 'false'}" aria-label="Description or dietary info" title="Description or dietary info">i</button><button type="button" class="mb-x" data-mb-del aria-label="Remove this dish" title="Remove this dish">×</button>
      <div class="mb-more" ${more ? '' : 'hidden'}><input type="text" data-f="desc" name="${n('desc')}" value="${r.desc || ''}" placeholder="Description, e.g. With wheaten bread" aria-label="Description"><input type="text" data-f="diet" name="${n('diet')}" value="${r.diet || ''}" placeholder="V, VG, GF" aria-label="Dietary"></div></div>`;
  };
  const section = (x, si, shut) => html`<div class="${shut ? 'mb-sec shut' : 'mb-sec'}"><div class="mb-sh"><button type="button" class="mb-tg" data-mb-toggle aria-expanded="${shut ? 'false' : 'true'}" aria-label="Show or hide this section's dishes" title="Show or hide dishes">▾</button><input type="text" class="mb-h" name="${si === null ? '' : `menu[${si}][h]`}" value="${x.h || ''}" placeholder="Section name, e.g. Drinks" aria-label="Section name"><button type="button" class="mb-ct" data-mb-toggle tabindex="-1">${count(x)}</button><button type="button" class="mb-ib" data-mb-up aria-label="Move this section up" title="Move section up">↑</button><button type="button" class="mb-ib" data-mb-down aria-label="Move this section down" title="Move section down">↓</button><button type="button" class="mb-x" data-mb-delsec aria-label="Remove this section" title="Remove section">×</button></div>
    <div class="mb-body"><div class="mb-items">${x.items.map((r, ki) => item(r, si, ki))}</div><div class="mb-adds"><button type="button" class="mb-add" data-mb-additem>+ Add dish</button><button type="button" class="mb-add mb-add2" data-mb-addsub>+ Add sub-heading</button></div></div></div>`;
  return html`<div class="mb" data-mb><div class="mb-top" ${secs.length > 1 ? '' : 'hidden'}><button type="button" class="mb-link" data-mb-all>${fold ? 'Open all sections' : 'Fold all sections'}</button></div><div class="mb-secs">${secs.map((x, si) => section(x, si, fold))}</div>
    <template data-sec>${section({ h: '', items: [{}] }, null, false)}</template><template data-it>${item({}, null, null)}</template><template data-sub>${sub({}, null, null)}</template>
    <button type="button" class="btn sm mb-addsec" data-mb-addsec>+ Add a section</button></div>`;
}
const menuIntro = html`<p class="hint" style="margin:0 0 12px">A section for each part of your menu, like Drinks or Mains. Press <b>Enter</b> after a dish to add the next one. Tap <b>i</b> to add a description or dietary info. Use <b>+ Add sub-heading</b> to split a section, e.g. Hot drinks and Cold drinks. Drag <b>⠿</b> to move a dish. Customers tap between your sections.</p>`;
const menuInner = d => html`<div class="fgrid">${field('menu_label', 'Button text', d.menu_label, { hint: 'optional', placeholder: 'See our menu' })}</div>
  ${menuBuilder(d)}<div class="fgrid" style="margin-top:14px">${field('menu_note', 'Note under the menu', d.menu_note, { full: true, hint: 'optional', placeholder: 'e.g. Please tell us about any allergies before you order.' })}</div>`;
// In the step-by-step editor the menu has its own tab; in the one-page editor it folds away like the other extras.
const menuField = (d, { step = false } = {}) => step ? html`<div class="f full menu-box">${menuIntro}${menuInner(d)}</div>`
  : html`<details class="box f full menu-box" ${hasMenu(d) ? 'open' : ''}><summary><b>Menu</b> <span class="hint">${hasMenu(d) ? 'added' : 'optional'}: adds a "${d.menu_label || 'See our menu'}" button</span></summary>${menuIntro}${menuInner(d)}</details>`;

// Optional mini game on the public page, for customers waiting for their order.
// Less-used options fold away so the first visit shows less; open when something in them is filled in.
const moreOptions = (d, what, body, open) => html`<details class="box f full more-opts" ${open ? 'open' : ''}><summary><b>More options</b> <span class="hint">${what}</span></summary><div class="fgrid" style="margin-top:12px">${body}</div></details>`;
const gameField = d => html`<label class="check f full game-opt"><input type="checkbox" name="game" value="1" ${d.game ? 'checked' : ''}><span><b>Mini game</b> <span class="hint">adds a "Bored? Play a quick game" button: a simple match-the-pairs game for customers while they wait</span></span></label>`;

// The review page's extra buttons (e.g. Gift vouchers, Book a table): none until "+ Add a button", up to MAX_XB, movable.
function extraButton(d = {}) {
  const list = reviewButtons(d).slice(0, MAX_XB);
  const row = (x, i) => html`<div class="rep-item xbi"><div class="xbi-top"><span class="xbi-n">Button</span><span class="rep-move"><button type="button" data-rep-up aria-label="Move this button up" title="Move up">↑</button><button type="button" data-rep-down aria-label="Move this button down" title="Move down">↓</button></span><button type="button" class="xbi-x" data-rep-remove aria-label="Remove this button" title="Remove">×</button></div>
    <div class="fgrid">${field(`buttons[${i}][label]`, 'Button text', x.label, { placeholder: 'e.g. Gift vouchers' })}${field(`buttons[${i}][url]`, 'Link', x.url, { placeholder: 'https://…' })}</div></div>`;
  return html`<div class="f full xb"><span class="lbl xb-h">Extra buttons <span class="hint">optional, up to ${MAX_XB}, e.g. gift vouchers or booking. Your menu has its own section.</span></span>
    <div class="rep xbs" data-max="${MAX_XB}">${list.map(row)}<template>${row({}, '__i__')}</template>
    <button type="button" class="btn sm ghost rep-add" data-rep-add>+ Add a button</button><p class="hint rep-full" hidden>That's the most extra buttons a review page can have (${MAX_XB}).</p></div></div>`;
}

// Step-by-step version of the editor for a brand new page: same fields, one step at a time.
function editorSteps(template, d = {}, { logo = '', photo = '', logoUrls = null } = {}) {
  const step = (title, hint, body, { optional = false } = {}) => html`<section class="wz-step" data-title="${title}"><h2 class="wz-h">${title}${optional ? html` <span class="hint">optional</span>` : ''}</h2><p class="hint wz-hint">${hint}</p>${body}</section>`;
  const grid = b => html`<div class="fgrid">${b}</div>`;
  const menuStep = step('Menu', 'Add your menu and customers get a "See our menu" button. Skip this if you don\'t need one.', grid(menuField(d, { step: true })), { optional: true });
  const look = step('Make it yours', 'Add your logo and pick a look. The phone shows each change straight away.', grid(themePicker(d, { logo, collapse: true, logoUrls })));
  if (template === 'reviews') return html`
    ${step('The basics', 'What customers see, and where your review button goes.', grid(html`${field('business', 'Title', d.business, { hint: 'usually your business name' })}
      ${field('message', 'Message', d.message, { full: true, area: true, placeholder: 'Thanks for visiting! We\'d love to hear what you thought.' })}
      ${field('google_url', 'Google review link', d.google_url, { full: true, placeholder: 'https://g.page/r/…/review' })}${googleHelp()}
      ${field('tripadvisor_url', 'Tripadvisor review link', d.tripadvisor_url, { full: true, hint: 'optional', placeholder: 'https://www.tripadvisor.co.uk/UserReviewEdit-…' })}`))}
    ${look}
    ${menuStep}
    ${step('Anything else?', 'Extra buttons, a form, social links and a Save our contact button, plus Wi-Fi and a mini game under More options. All optional: add them any time.', grid(html`${extraButton(d)}${F.editor(d)}${socialFields(d)}${contactBox(d)}${moreOptions(d, 'Wi-Fi and a mini game', html`${wifiFields(d)}${gameField(d)}`, hasWifi(d) || d.game)}`), { optional: true })}`;
  if (template === 'card') return html`
    ${step('Your details', 'What goes on your card. Skip anything you don\'t want to share.', grid(cardFields(d)))}
    ${step('Photo, logo and layout', 'Pick how your card looks. The phone shows each change straight away.', grid(html`${cardMedia(photo, logo, logoUrls || {})}${layoutPicker(d)}`))}
    ${step('Colours', 'Pick a theme and colours for your card.', grid(themePicker(d, { logo, collapse: false })))}
    ${hasMenu(d) ? menuStep : ''}
    ${step('Anything else?', 'A form, social links (they show as logos on your card) and a mini game. All optional.', grid(html`${F.editor(d)}${socialFields(d)}${gameField(d)}`), { optional: true })}`;
  if (template === 'guide') return html`
    ${step('The basics', 'The first thing guests see.', grid(html`${field('property', 'Property name', d.property, { hint: 'e.g. The Robin\'s Nest' })}${field('contact_phone', 'Host phone', d.contact_phone, { type: 'tel', hint: 'optional' })}
      ${field('welcome', 'Welcome message', d.welcome, { full: true, area: true })}${field('contact_email', 'Host email', d.contact_email, { type: 'email', hint: 'optional' })}
      ${langField(d)}`))}
    ${step('Wi-Fi and check-in', 'The things guests ask about most.', grid(html`${field('wifi_name', 'Wi-Fi network', d.wifi_name)}${field('wifi_password', 'Wi-Fi password', d.wifi_password)}${wifiPos(d)}
      ${field('checkin', 'Check-in', d.checkin, { placeholder: 'From 3pm' })}${field('checkout', 'Check-out', d.checkout, { placeholder: 'By 11am' })}`))}
    ${step('Sections', 'House rules, heating, bins, local tips. Use the arrows to change the order. A section only shows to guests once it has some text.', guideSections(d))}
    ${look}
    ${menuStep}
    ${step('Anything else?', 'Review links, a form, social links and a mini game. All optional: add them any time.', grid(html`${guideReviews(d)}${F.editor(d)}${socialFields(d)}${gameField(d)}`), { optional: true })}`;
  if (template === 'links') return html`
    ${step('Title and buttons', 'Add a button for each place you want people to go.', html`${grid(html`${field('title', 'Title', d.title, { hint: 'usually your business name' })}${field('subtitle', 'Subtitle', d.subtitle, { hint: 'optional' })}`)}${linkButtons(d)}`)}
    ${look}
    ${menuStep}
    ${step('Anything else?', 'Wi-Fi, a form, social links and a mini game. All optional: add them any time.', grid(html`${wifiFields(d)}${F.editor(d)}${socialFields(d)}${gameField(d)}`), { optional: true })}`;
  return editorFields(template, d, { logo, logoUrls });
}

function editorFields(template, d = {}, { logo = '', photo = '', logoUrls = null } = {}) {
  const extras = (more = '', { menu = true } = {}) => html`<h3 class="f full ed-h">Optional extras <span class="hint">open any you want to use</span></h3>${more}${menu || hasMenu(d) ? menuField(d) : ''}${F.editor(d)}${socialFields(d)}${gameField(d)}${themePicker(d, { logo, collapse: true, logoUrls })}`;
  const common = extras();
  if (template === 'direct') return html`<div class="fgrid">${field('url', 'Web address the tag opens', ((d.links || [])[0] || {}).url, { full: true, placeholder: 'https://…', hint: 'e.g. a booking page, PDF menu or website' })}</div>
    <p class="hint">Tip: for Google or Tripadvisor reviews, a Review page works better. You'll also see how many people clicked through to review.</p>`;
  if (template === 'reviews') return html`<div class="fgrid">
    ${field('business', 'Title', d.business, { hint: 'usually your business name' })}
    ${field('message', 'Message', d.message, { full: true, area: true, placeholder: 'Thanks for visiting! We\'d love to hear what you thought.' })}
    ${field('google_url', 'Google review link', d.google_url, { full: true, placeholder: 'https://g.page/r/…/review' })}${googleHelp()}
    ${field('tripadvisor_url', 'Tripadvisor review link', d.tripadvisor_url, { full: true, placeholder: 'https://www.tripadvisor.co.uk/UserReviewEdit-…' })}
    ${extraButton(d)}${contactBox(d)}
    ${extras(wifiFields(d))}</div>
    <p class="hint">Google and Tripadvisor don't allow offering rewards for reviews or only asking happy customers, so this page invites everyone equally.</p>`;
  if (template === 'card') {
    return html`<div class="fgrid">
    ${cardMedia(photo, logo, logoUrls || {}) || photoBlock(photo, logoUrls || {})}${layoutPicker(d)}${cardFields(d)}
    ${extras('', { menu: false })}</div>`;
  }
  if (template === 'guide') {
    return html`<div class="fgrid">
    ${field('property', 'Property name', d.property, { hint: 'e.g. The Robin\'s Nest' })}${field('contact_phone', 'Host phone', d.contact_phone, { type: 'tel', hint: 'optional' })}
    ${field('welcome', 'Welcome message', d.welcome, { full: true, area: true })}${langField(d)}
    ${field('wifi_name', 'Wi-Fi network', d.wifi_name)}${field('wifi_password', 'Wi-Fi password', d.wifi_password)}
    ${wifiPos(d)}
    ${field('checkin', 'Check-in', d.checkin, { placeholder: 'From 3pm' })}${field('checkout', 'Check-out', d.checkout, { placeholder: 'By 11am' })}
    ${field('contact_email', 'Host email', d.contact_email, { type: 'email', hint: 'optional' })}
    ${guideReviews(d)}${common}
    </div><h3 style="margin:8px 0 10px">Sections <span class="hint">e.g. House rules, Heating, Bins, Local tips. Use the arrows to change the order.</span></h3>
    ${guideSections(d)}`;
  }
  if (template === 'links') {
    return html`<div class="fgrid">${field('title', 'Title', d.title, { hint: 'usually your business name' })}${field('subtitle', 'Subtitle', d.subtitle, { hint: 'optional' })}</div>
    <h3 style="margin:8px 0 10px">Buttons <span class="hint">in the order they appear</span></h3>
    ${linkButtons(d)}
    <div class="fgrid" style="margin-top:18px">${extras(wifiFields(d))}</div>`;
  }
  return '';
}

// ---------- public rendering ----------
const PUB_CSS = `
@font-face{font-family:"Archivo";src:url(/static/archivo-wdth.woff2) format("woff2");font-weight:100 900;font-stretch:62% 125%;font-display:swap}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 "Archivo",system-ui,-apple-system,sans-serif}
.wrap{max-width:520px;margin:0 auto;padding:0 18px 40px}
.hero{background:var(--hero);padding:36px 18px 56px;text-align:center}
.hero img{max-width:120px;max-height:120px;border-radius:24px;background:#fff;object-fit:contain;margin-bottom:14px;padding:6px}
.hero img.on-dark{background:#141414}
.hero h1{font-size:28px;line-height:1.15;font-stretch:112%;font-weight:800;margin:0;color:var(--heroink)}
.hero p{margin:8px auto 0;max-width:30em;color:var(--heroink);opacity:.85}
.card{background:var(--card);border:1px solid var(--cardline);border-radius:20px;padding:18px;margin-top:-34px;box-shadow:0 18px 40px -26px rgba(0,0,0,.45);position:relative}
.card+.card{margin-top:14px}
.b{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:56px;border-radius:16px;background:var(--btn);color:var(--btnink);font-weight:700;font-size:17px;text-decoration:none;margin-top:10px;border:2px solid var(--btn);cursor:pointer;font-family:inherit}
.b:first-child{margin-top:0}.b.alt{background:transparent;color:var(--ink);border:2px solid var(--altline)}
.b svg{width:22px;height:22px}
.stars{display:flex;justify-content:center;gap:6px;margin:4px 0 14px;color:#F2B705}.stars svg{width:30px;height:30px}
.row{display:flex;justify-content:space-between;gap:14px;padding:12px 2px;border-bottom:1px solid var(--line)}.row:last-child{border:0}
.row span{color:var(--muted)}.row b{text-align:right;overflow-wrap:anywhere}.row a{color:var(--ink)}
h2{font-size:18px;margin:0 0 6px;font-stretch:108%}
.sec p{white-space:pre-line;margin:0;color:var(--ink);opacity:.85}
.secs{padding-top:4px;padding-bottom:4px}
.secs .sec+.sec{border-top:1px solid var(--line)}
.sec summary{list-style:none;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:15px 0;font-weight:700;font-size:17px;cursor:pointer}
.sec summary::-webkit-details-marker{display:none}
.sec summary::after{content:"";flex:none;width:9px;height:9px;border-right:2.5px solid currentColor;border-bottom:2.5px solid currentColor;transform:rotate(45deg);margin:-4px 4px 0;opacity:.6;transition:transform .2s}
.sec[open] summary::after{transform:rotate(-135deg);margin-top:4px}
.sec[open] p{padding-bottom:16px}
.wifi{display:flex;gap:8px;align-items:center}.wifi code{flex:1;font-size:17px;background:var(--soft);padding:10px 12px;border-radius:10px;overflow-wrap:anywhere}
.copyb{border:0;background:var(--btn);color:var(--btnink);border-radius:10px;padding:10px 14px;font-weight:700;cursor:pointer;font-family:inherit}
.soc{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin-top:6px}.soc a{width:48px;height:48px;border-radius:50%;display:grid;place-items:center;text-decoration:none;transition:transform .15s}.soc a:active{transform:scale(.92)}.soc svg{width:24px;height:24px}
.follow h2{text-align:center;font-size:15px;margin:0 0 12px}
.bc-band{background:var(--band,var(--hero));height:170px;display:flex;justify-content:flex-start;align-items:flex-start;padding:16px}
.bc-band .bc-logo{max-height:40px;max-width:96px;object-fit:contain;background:#fff;border-radius:12px;padding:6px 10px}.bc-band .bc-logo.on-dark{background:#141414}
.card.bc{margin-top:-90px;text-align:center;padding:0 20px 22px}
.bc-av{width:132px;height:132px;margin:-0px auto 14px;transform:translateY(-40px);margin-bottom:-26px;border-radius:50%;border:5px solid var(--card);background:var(--card);box-shadow:0 10px 30px -12px rgba(0,0,0,.45);overflow:hidden;display:grid;place-items:center}
.bc-photo{width:100%;height:100%;object-fit:cover}
.bc-av-logo{width:100%;height:100%;display:grid;place-items:center;background:#fff}.bc-av-logo img{max-width:86%;max-height:78%;object-fit:contain}
.bc-init{width:100%;height:100%;display:grid;place-items:center;background:var(--btn);color:var(--btnink);font-size:44px;font-weight:800;font-stretch:112%}
.bc-name{font-size:28px;line-height:1.15;font-stretch:112%;font-weight:800;margin:0}
.bc-role{margin:6px 0 0;font-weight:600}.bc-co{margin:2px 0 0;color:var(--muted)}
.bc-quick{display:flex;justify-content:center;gap:10px;margin:20px 0 18px;flex-wrap:wrap}
.bc-quick a{flex:1 1 0;min-width:64px;max-width:96px;display:flex;flex-direction:column;align-items:center;gap:6px;text-decoration:none;color:var(--ink);font-size:12.5px;font-weight:600}
.bc-quick a span{width:52px;height:52px;border-radius:16px;display:grid;place-items:center;background:var(--soft);color:var(--ink);transition:transform .15s}.bc-quick a:active span{transform:scale(.94)}
.bc-quick svg,.bc-ic svg,.b svg{width:22px;height:22px}
.bc-rows{padding:6px 18px}
.bc-row{display:flex;gap:14px;align-items:center;padding:13px 0;border-bottom:1px solid var(--line);text-decoration:none;color:var(--ink)}.bc-row:last-child{border:0}
.bc-row>span:last-child{display:flex;flex-direction:column;min-width:0;overflow-wrap:anywhere;font-weight:600}.bc-row small{font-weight:500;color:var(--muted);font-size:12.5px}
.bc-ic{flex:0 0 40px;height:40px;border-radius:12px;display:grid;place-items:center;background:var(--soft);color:var(--ink)}
.bc-bio{margin:0;white-space:pre-line;opacity:.85}
.hero.has-lang{padding-top:66px}.lang{position:absolute;top:12px;right:12px;z-index:20;font-size:14px}.lang summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:6px;background:rgba(255,255,255,.94);color:#141414;border-radius:999px;padding:7px 12px;font-weight:700;box-shadow:0 4px 14px -6px rgba(0,0,0,.4)}.lang summary::-webkit-details-marker{display:none}.lang summary svg{width:17px;height:17px}
.lang-l{position:absolute;right:0;top:calc(100% + 6px);background:#fff;border-radius:14px;box-shadow:0 12px 34px -10px rgba(0,0,0,.45);padding:6px;min-width:170px;display:grid}.lang-l a{color:#141414;text-decoration:none;padding:10px 12px;border-radius:10px;font-weight:600}.lang-l a:hover{background:#F2F1EA}.lang-l a[aria-current]{background:#F2F1EA}
.bc-cover{position:relative;max-width:520px;margin:0 auto;height:200px;background:var(--band,var(--hero));display:grid;place-items:center;overflow:hidden}.bc-cover.has-photo{height:min(360px,95vw)}
.bc-cover .bc-photo{position:absolute;inset:0;object-position:50% 22%}
.bc-chip{position:absolute;left:16px;top:16px}.bc-chip .bc-logo,.bc-cmark .bc-logo{max-height:40px;max-width:110px;object-fit:contain;background:#fff;border-radius:12px;padding:6px 10px;display:block}.bc-chip .bc-logo.on-dark,.bc-cmark .bc-logo.on-dark{background:#141414}
.bc-cover-logo{background:#fff;border-radius:24px;padding:20px 26px;box-shadow:0 10px 30px -12px rgba(0,0,0,.45);display:grid;place-items:center;max-width:72%}.bc-cover-logo.on-dark{background:#141414}.bc-cover-logo .bc-logo{max-width:100%;max-height:96px;object-fit:contain;display:block}
.bc-cover-init{width:110px;height:110px;border-radius:50%;display:grid;place-items:center;background:var(--btn);color:var(--btnink);font-size:42px;font-weight:800;font-stretch:112%}
.card.bc.bc-l-photo{margin-top:-30px;position:relative;padding:24px 20px 22px}
.bc-top{padding-top:22px}.card.bc.bc-l-compact{margin-top:0;text-align:left;padding:22px 20px;border-top:6px solid var(--band,var(--hero))}
.bc-cmark{margin-bottom:16px}.bc-cmark .bc-logo{padding:0;background:transparent;max-height:44px;max-width:160px}.bc-cmark.solo{margin-bottom:18px}.bc-cmark.solo .bc-logo{max-height:64px;max-width:min(240px,100%)}.bc-cmark .bc-logo.on-dark{background:#141414;padding:8px 12px}
.bc-head{display:flex;gap:16px;align-items:center}.bc-who{min-width:0}.bc-l-compact .bc-name{font-size:24px;overflow-wrap:anywhere}
.bc-sq{flex:0 0 92px;height:92px;border-radius:24px;overflow:hidden;background:var(--soft);display:grid;place-items:center}.bc-sq.is-logo{background:#fff;border:1px solid var(--line)}.bc-sq.is-logo .bc-logo{max-width:80%;max-height:80%;object-fit:contain}.bc-sq .bc-init{font-size:34px;border-radius:24px}
.bc-l-compact .bc-quick{justify-content:flex-start}
.ov[hidden]{display:none!important}
.mn{position:fixed;inset:0;z-index:50;background:var(--bg);overflow-y:auto;-webkit-overflow-scrolling:touch}
.mn-top{position:sticky;top:0;z-index:2;background:var(--hero);color:var(--heroink);padding:14px 18px 0}
.mn-bar{max-width:520px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:10px}.mn-bar h2{margin:0;font-size:22px;color:var(--heroink)}
.mn-tabs{max-width:520px;margin:0 auto;display:flex;gap:8px;overflow-x:auto;padding:12px 0 14px;scrollbar-width:none}.mn-tabs::-webkit-scrollbar{display:none}
.mn-tabs button{flex:0 0 auto;padding:9px 16px;border-radius:999px;border:2px solid var(--heroink);background:transparent;color:var(--heroink);font:inherit;font-weight:700;font-size:15px;cursor:pointer}
.mn-tabs button[aria-selected=true]{background:var(--heroink);color:var(--hero)}
.mn .wrap{padding-top:16px}.mn .card{margin-top:0}.mn .card+.card{margin-top:14px}.mn-p[hidden]{display:none}
.mn h3{font-size:19px;margin:0 0 2px;font-stretch:108%}
.mi{padding:12px 0;border-bottom:1px solid var(--line)}.mi:last-child{border:0;padding-bottom:2px}
.mi-top{display:flex;justify-content:space-between;align-items:baseline;gap:12px}.mi-top b{font-size:16.5px}.mi-p{font-weight:800;white-space:nowrap}
.mi p{margin:3px 0 0;color:var(--muted);font-size:14.5px}.mi-d{display:inline-block;margin-top:6px;font-size:12px;font-weight:700;letter-spacing:.02em;padding:2px 8px;border-radius:999px;background:var(--soft);color:var(--ink)}
.mi-sub{margin:18px 0 0;padding:0 0 6px;font-size:13px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);border-bottom:2px solid var(--line)}.mi-sub:first-child{margin-top:4px}.mi-sub+.mi{padding-top:10px}
.ghost-b{opacity:.5;border-style:dashed!important;flex-direction:column;gap:2px;cursor:default}.ghost-b small{display:block;font-size:11.5px;font-weight:600;opacity:.9}
.mnote{color:var(--muted);font-size:14.5px;text-align:center;margin:0}
.ov-x{flex:0 0 40px;height:40px;border-radius:50%;border:1px solid var(--line);background:var(--soft);color:var(--ink);font-size:22px;line-height:1;cursor:pointer;font-family:inherit}
.gm{position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.55);display:grid;place-items:center;padding:16px}
.gm-box{background:var(--card);color:var(--ink);border-radius:22px;padding:18px;width:100%;max-width:400px;box-shadow:0 30px 60px -20px rgba(0,0,0,.5)}
.gm-top{display:flex;align-items:center;justify-content:space-between;gap:10px}.gm-top h2{margin:0;font-size:20px}
.gm-stats{display:flex;justify-content:space-between;gap:10px;margin:0 0 12px;padding:8px 12px;border-radius:12px;background:var(--soft);font-size:14px;color:var(--muted)}.gm-stats b{color:var(--ink);font-size:16px;margin-left:4px;font-variant-numeric:tabular-nums}
.gm-sub{margin:4px 0 10px;color:var(--muted);font-size:14px}.gm-sub b{color:var(--ink)}
.gm-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.gm-c{position:relative;aspect-ratio:1;border-radius:14px;border:0;background:var(--btn);color:var(--btnink);cursor:pointer;display:grid;place-items:center;padding:0;font-family:inherit;transition:transform .18s,background .18s}
.gm-c::after{content:"?";font-size:24px;font-weight:800;opacity:.8}.gm-c:active{transform:scale(.94)}
.gm-c .gm-f{display:none;font-size:32px;line-height:1}.gm-c.up{background:var(--soft)}.gm-c.up::after{content:none}.gm-c.up .gm-f{display:block}
.gm-c.ok{box-shadow:inset 0 0 0 3px #3BB273;cursor:default}
.gm-msg{margin:14px 0 0;text-align:center;font-weight:800;font-size:17px}.gm-msg[hidden]{display:none}
.gm-box .b{margin-top:14px}
.foot{text-align:center;font-size:12.5px;color:var(--muted);margin-top:26px}.foot a{color:var(--muted)}
`;

// Page themes. "A" means the page's accent colour, "ON" the readable text colour on it.
const THEMES = {
  classic:  { name: 'Classic',  desc: 'Light page, accent header', bg: '#F7F6EF', card: '#FFFFFF', cardline: '#FFFFFF', ink: '#141414', muted: '#66665C', line: '#ECEBE3', soft: '#F4F3EA', hero: 'A', heroink: 'ON', btn: '#141414', btnink: '#FFFFFF', altline: '#141414' },
  midnight: { name: 'Midnight', desc: 'Dark and premium',          bg: '#0F0F10', card: '#1C1C1E', cardline: '#2A2A2D', ink: '#F4F3EA', muted: '#A9A89F', line: '#2C2C2F', soft: '#2A2A2D', hero: '#0F0F10', heroink: '#F4F3EA', btn: 'A', btnink: 'ON', altline: '#55554F' },
  clean:    { name: 'Clean',    desc: 'All white, minimal',        bg: '#FFFFFF', card: '#FFFFFF', cardline: '#E6E6E6', ink: '#141414', muted: '#6B6B6B', line: '#EEEEEE', soft: '#F4F4F4', hero: '#FFFFFF', heroink: '#141414', btn: 'A', btnink: 'ON', altline: '#D4D4D4' },
  warm:     { name: 'Warm',     desc: 'Cosy, for cafés and stays',  bg: '#F6EFE6', card: '#FFFDF9', cardline: '#EFE4D6', ink: '#2E2219', muted: '#7A6A5C', line: '#EFE4D6', soft: '#F1E7DA', hero: 'A', heroink: 'ON', btn: '#2E2219', btnink: '#FFFDF9', altline: '#2E2219' },
  bold:     { name: 'Bold',     desc: 'Accent colour everywhere',  bg: 'A', card: '#FFFFFF', cardline: '#FFFFFF', ink: '#141414', muted: '#66665C', line: '#ECEBE3', soft: '#F4F3EA', hero: 'A', heroink: 'ON', btn: '#141414', btnink: '#FFFFFF', altline: '#141414' },
};
const themeKey = v => THEMES[v] ? v : 'classic';
function themeVars(theme, accent) {
  const t = THEMES[themeKey(theme)], a = hex(accent), on = onColor(a);
  const val = v => v === 'A' ? a : v === 'ON' ? on : v;
  return ['bg', 'card', 'cardline', 'ink', 'muted', 'line', 'soft', 'hero', 'heroink', 'btn', 'btnink', 'altline'].map(k => `--${k}:${val(t[k])}`).join(';')
    // Business-card band: the theme's header colour, or the accent when the header would vanish into the page.
    + `;--band:${val(t.hero === t.bg ? 'A' : t.hero)}`;
}

function onColor(hexv) {
  const n = parseInt(hexv.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#141414' : '#ffffff';
}
// Simple line icons for the business card.
const ico = d => raw(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`);
const ICON = {
  phone: ico('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>'),
  mail: ico('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>'),
  globe: ico('<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>'),
  pin: ico('<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>'),
  chat: ico('<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.2A8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z"/>'),
  save: ico('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>'),
};
const STAR = raw('<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>');

// Prices always show two decimal places: "5.5" shows as £5.50, "26" as £26.00, "from £55" as from £55.00.
// Anything else (e.g. "£4 / £6", "Market price") shows as typed.
const menuPrice = v => {
  const s = String(v).trim(), m = /^(from\s+)?£?\s*(\d+)(?:\.(\d{1,2}))?$/i.exec(s);
  return m ? `${m[1] || ''}£${m[2]}.${(m[3] || '').padEnd(2, '0')}` : s;
};
function menuGroups(d) {
  const groups = [];
  for (const r of d.menu_rows || []) {
    if (r.t === 'h') groups.push({ h: r.h, items: [] });
    else { if (!groups.length) groups.push({ h: '', items: [] }); groups[groups.length - 1].items.push(r); }
  }
  // A sub-heading with no dishes after it is left out.
  return groups.map(g => ({ ...g, items: g.items.filter((r, i) => !r.t || (g.items[i + 1] && !g.items[i + 1].t)) }))
    .filter(g => g.items.some(r => !r.t));
}
// The menu opens over the page. Each heading is a tab; one shows at a time.
function menuSheet(d) {
  const groups = menuGroups(d), tabs = groups.length > 1;
  const item = it => it.t === 's' ? html`<h4 class="mi-sub">${it.s}</h4>` : html`<div class="mi"><div class="mi-top"><b>${it.name}</b>${it.price ? html`<span class="mi-p">${menuPrice(it.price)}</span>` : ''}</div>${it.desc ? html`<p>${it.desc}</p>` : ''}${it.diet ? html`<span class="mi-d">${it.diet}</span>` : ''}</div>`;
  return html`<div class="mn ov" id="mn" role="dialog" aria-modal="true" aria-labelledby="mn-h" hidden>
  <div class="mn-top"><div class="mn-bar"><h2 id="mn-h">Menu</h2><button type="button" class="ov-x" data-close aria-label="Close the menu">×</button></div>
    ${tabs ? html`<div class="mn-tabs" role="tablist" aria-label="Menu sections">${groups.map((g, i) => html`<button type="button" role="tab" id="mt${i}" aria-controls="mp${i}" aria-selected="${i ? 'false' : 'true'}" data-tab="${i}">${g.h || 'More'}</button>`)}</div>` : html`<div style="height:14px"></div>`}</div>
  <div class="wrap">${groups.map((g, i) => html`<div class="card mn-p" id="mp${i}" ${tabs ? html`role="tabpanel" aria-labelledby="mt${i}"` : ''} ${i && tabs ? 'hidden' : ''}>${!tabs && g.h ? html`<h3>${g.h}</h3>` : ''}${g.items.map(item)}</div>`)}
  ${d.menu_note ? html`<div class="card"><p class="mnote">${d.menu_note}</p></div>` : ''}</div></div>`;
}
const gameDialog = () => html`<div class="gm ov" id="gm" role="dialog" aria-modal="true" aria-labelledby="gm-h" hidden><div class="gm-box">
  <div class="gm-top"><h2 id="gm-h">Match the pairs</h2><button type="button" class="ov-x" data-close aria-label="Close the game">×</button></div>
  <p class="gm-sub">Turn over two cards at a time and find all 6 pairs.</p>
  <div class="gm-stats"><span>Time <b data-gm-time>0:00</b></span><span>Moves <b data-gm-moves>0</b></span></div>
  <div class="gm-grid"></div><p class="gm-msg" role="status" hidden></p>
  <button type="button" class="b alt" data-gm-again>New game</button></div></div>`;
// "See our menu" and "Play a game" buttons, plus what they open. Nothing at all when neither is switched on.
// Menu and game buttons: added to the page's main buttons at the top (or their own card on a guest guide).
const extraBtns = (d, { card = false, fb = '' } = {}) => {
  const menu = hasMenu(d), game = !!d.game;
  if (!menu && !game && !fb) return '';
  const b = html`${fb}${menu ? html`<button type="button" class="b alt" data-open="mn">${d.menu_label || 'See our menu'}</button>` : ''}${game ? html`<button type="button" class="b alt" data-open="gm">Bored? Play a quick game</button>` : ''}`;
  return card ? html`<div class="card">${b}</div>` : b;
};
function pageExtras(d = {}) {
  const menu = hasMenu(d), game = !!d.game, wifi = hasWifi(d);
  if (!menu && !game && !wifi) return '';
  return html`${wifi ? wifiDialog(d) : ''}${menu ? menuSheet(d) : ''}${game ? gameDialog() : ''}<script>${raw(EXTRAS_JS)}</script>`;
}
// Opening and closing, menu tabs, and an original match-the-pairs game (no prizes, nothing to win).
const EXTRAS_JS = `(function(){var last=null;
function open(id,b){var o=document.getElementById(id);if(!o)return;last=b;o.hidden=false;o.scrollTop=0;document.body.style.overflow='hidden';o.dispatchEvent(new Event('wt-open'));var c=o.querySelector('[data-close]');if(c)c.focus()}
function close(o){o.hidden=true;document.body.style.overflow='';if(last)last.focus()}
document.querySelectorAll('[data-open]').forEach(function(b){b.addEventListener('click',function(){open(b.getAttribute('data-open'),b)})});
document.querySelectorAll('.ov').forEach(function(o){o.addEventListener('click',function(e){if(e.target.closest('[data-close]')||(e.target===o&&o.classList.contains('gm')))close(o)})});
document.addEventListener('keydown',function(e){if(e.key==='Escape')document.querySelectorAll('.ov:not([hidden])').forEach(close)});
var mn=document.getElementById('mn');if(mn){var tabs=[].slice.call(mn.querySelectorAll('[data-tab]'));tabs.forEach(function(t){t.addEventListener('click',function(){tabs.forEach(function(x){var on=x===t;x.setAttribute('aria-selected',on?'true':'false');document.getElementById('mp'+x.getAttribute('data-tab')).hidden=!on});t.scrollIntoView({block:'nearest',inline:'center'});mn.scrollTop=0})})}
var o=document.getElementById('gm');if(!o)return;var g=o.querySelector('.gm-grid'),mv=o.querySelector('[data-gm-moves]'),msg=o.querySelector('.gm-msg'),E=['🍕','🍩','🍓','☕','🍔','🧁','🍦','🥐','🍉','🌮','🍪','🥨'],first=null,lock=false,moves=0,found=0,t0=0,tick=null,tm=o.querySelector('[data-gm-time]');
function fmt(ms){var s=Math.floor(ms/1000);return Math.floor(s/60)+':'+('0'+s%60).slice(-2)}
function stop(){clearInterval(tick);tick=null}
function mix(a){for(var i=a.length-1;i>0;i--){var j=Math.floor(Math.random()*(i+1)),t=a[i];a[i]=a[j];a[j]=t}return a}
function deal(){stop();t0=0;tm.textContent='0:00';g.innerHTML='';first=null;lock=false;moves=0;found=0;mv.textContent='0';msg.hidden=true;var p=mix(E.slice()).slice(0,6);mix(p.concat(p)).forEach(function(e){var b=document.createElement('button');b.type='button';b.className='gm-c';b.setAttribute('aria-label','Hidden card');b.setAttribute('data-e',e);b.innerHTML='<span class="gm-f">'+e+'</span>';g.appendChild(b)})}
function hide(b){b.classList.remove('up');b.setAttribute('aria-label','Hidden card')}
g.addEventListener('click',function(ev){var b=ev.target.closest('.gm-c');if(!b||lock||b.classList.contains('up'))return;if(!t0){t0=Date.now();tick=setInterval(function(){tm.textContent=fmt(Date.now()-t0)},250)}b.classList.add('up');b.setAttribute('aria-label',b.getAttribute('data-e'));if(!first){first=b;return}moves++;mv.textContent=moves;if(first.getAttribute('data-e')===b.getAttribute('data-e')){first.classList.add('ok');b.classList.add('ok');first=null;if(++found===6)win();return}lock=true;var a=first;first=null;setTimeout(function(){hide(a);hide(b);lock=false},800)});
function win(){stop();var ms=Date.now()-t0,best=0;tm.textContent=fmt(ms);try{best=+localStorage.getItem('wt-game-best-ms')||0;if(!best||ms<best){localStorage.setItem('wt-game-best-ms',String(ms));best=ms}}catch(e){best=0}msg.textContent='You found them all in '+fmt(ms)+' ('+moves+' moves)!'+(best&&best<ms?' Your best time is '+fmt(best)+'.':best===ms?' Your fastest yet!':'');msg.hidden=false}
o.addEventListener('wt-open',deal);o.querySelector('[data-gm-again]').addEventListener('click',deal)})();`;

function publicShell(title, accent, inner, { desc = '', theme = 'classic', extras = null } = {}) {
  return String(html`<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8"><meta name="format-detection" content="telephone=no, email=no, address=no, date=no"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title>${desc ? html`<meta name="description" content="${desc}">` : ''}
<link rel="icon" href="/static/icon-32.png"><style>${raw(PUB_CSS + F.CSS)}:root{${raw(themeVars(theme, accent))}}</style></head>
<body>${inner}${extras ? pageExtras(extras) : ''}<p class="foot">Powered by <a href="${cfg.BASE_URL}">${cfg.BRAND}</a> · <a href="/privacy">Privacy</a></p>
<script>document.querySelectorAll('[data-copytext]').forEach(b=>b.addEventListener('click',()=>{navigator.clipboard&&navigator.clipboard.writeText(b.dataset.copytext);b.textContent='Copied!';setTimeout(()=>b.textContent='Copy',1500)}))</script></body></html>`);
}

function socialRow(d, go, { card = true } = {}) {
  const ks = shownSocials(d);
  if (!ks.length) return '';
  const row = html`<div class="soc">${ks.map(k => html`<a href="${go('social-' + k)}" aria-label="${SOCIAL_NAMES[k]}" title="${SOCIAL_NAMES[k]}" style="background:${ICONS[k].hex};color:${onColor(ICONS[k].hex)}"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${ICONS[k].path}"/></svg></a>`)}</div>`;
  return card ? html`<div class="card follow"><h2>Follow us</h2>${row}</div>` : row;
}

// Wi-Fi: a button that opens the network and password over the page, so it takes up less room.
const hasWifi = d => !!(d.wifi_name || d.wifi_password);
const WIFI_IC = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true" style="vertical-align:-3px;margin-right:8px"><path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.6 16a5 5 0 0 1 6.8 0"/><circle cx="12" cy="19.3" r="1.3" fill="currentColor" stroke="none"/></svg>';
const wifiBtn = d => hasWifi(d) ? html`<button type="button" class="b alt" data-open="wf">${raw(WIFI_IC)}${d.wifi_password ? 'Wi-Fi password' : 'Wi-Fi'}</button>` : '';
const wifiDialog = d => html`<div class="gm ov" id="wf" role="dialog" aria-modal="true" aria-labelledby="wf-h" hidden><div class="gm-box">
  <div class="gm-top"><h2 id="wf-h">Wi-Fi</h2><button type="button" class="ov-x" data-close aria-label="Close">×</button></div>
  ${d.wifi_name ? html`<div class="row" style="margin-top:10px"><span>Network</span><b>${d.wifi_name}</b></div>` : ''}
  ${d.wifi_password ? html`<div class="wifi" style="margin-top:10px"><code>${d.wifi_password}</code><button class="copyb" data-copytext="${d.wifi_password}">Copy</button></div>` : ''}</div></div>`;

function renderPage(page, { tagCode = '', lang = '' } = {}) {
  const d = JSON.parse(page.data || '{}');
  const logo = page.logo ? html`<img src="/u/${page.logo}" alt="" class="${d.logo_light ? 'on-dark' : ''}">` : '';
  const go = target => `/go/${page.public_id}/${target}${tagCode ? '?t=' + encodeURIComponent(tagCode) : ''}`;
  const fb = F.button(page, d, tagCode);
  if (kind(page) === 'direct') {
    const u = directUrl(page);
    return publicShell(page.name, d.accent, html`<div class="hero"><h1>${page.name}</h1><p>This tag opens a web address.</p></div>
      <div class="wrap"><div class="card">${u ? html`<a class="b" href="${go('link-0')}">Continue</a>` : html`<p>Not set up yet.</p>`}</div></div>`, { extras: d, theme: d.theme });
  }
  if (page.template === 'reviews') {
    const btns = [];
    if (d.google_url) btns.push(html`<a class="b" href="${go('google')}">Review us on Google</a>`);
    else if (d._preview) btns.push(html`<span class="b ghost-b">Review us on Google<small>add your Google link to switch this on</small></span>`);
    if (d.tripadvisor_url) btns.push(html`<a class="b ${btns.length ? 'alt' : ''}" href="${go('tripadvisor')}">Review us on Tripadvisor</a>`);
    reviewButtons(d).forEach((x, i) => btns.push(html`<a class="b ${btns.length ? 'alt' : ''}" href="${go(xbTarget(i))}">${x.label}</a>`));
    return publicShell(`Review ${d.business || ''}`, d.accent, html`
      <div class="hero">${logo}<h1>${d.business || 'Thanks for visiting'}</h1><p>${d.message || "We'd love to hear about your visit."}</p></div>
      <div class="wrap"><div class="card"><div class="stars">${STAR}${STAR}${STAR}${STAR}${STAR}</div>${btns}${saveContactBtn(page, d)}${wifiBtn(d)}${extraBtns(d, { fb })}</div>${socialRow(d, go)}</div>`, { extras: d, theme: d.theme });
  }
  if (page.template === 'card') {
    const tel = v => 'tel:' + String(v).replace(/[^\d+]/g, '');
    const site = d.website && d.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
    const maps = d.address && 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(d.address);
    const wa = shownSocials(d).includes('whatsapp') && go('social-whatsapp');
    const initials = String(d.name || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
    const photo = page.photo ? html`<img class="bc-photo" src="/u/${page.photo}" alt="${d.name}">` : '';
    const mark = page.logo ? html`<img class="bc-logo ${d.logo_light ? 'on-dark' : ''}" src="/u/${page.logo}" alt="${d.company || ''}">` : '';
    const quick = [d.phone && ['Call', tel(d.phone), 'phone'], d.email && ['Email', 'mailto:' + d.email, 'mail'], wa && ['WhatsApp', wa, 'chat'], d.website && ['Website', go('website'), 'globe'], maps && ['Directions', maps, 'pin']].filter(Boolean).slice(0, 4);
    const rows = [d.phone && ['phone', 'Mobile', d.phone, tel(d.phone)], d.phone2 && ['phone', 'Office', d.phone2, tel(d.phone2)], d.email && ['mail', 'Email', d.email, 'mailto:' + d.email], d.website && ['globe', 'Website', site, go('website')], d.address && ['pin', 'Address', d.address, maps]].filter(Boolean);
    const lay = CARD_LAYOUTS[d.layout] ? d.layout : 'classic';
    const who = html`<h1 class="bc-name">${d.name}</h1>
        ${d.title ? html`<p class="bc-role">${d.title}</p>` : ''}${d.company ? html`<p class="bc-co">${d.company}</p>` : ''}`;
    const top = lay === 'photo'
      ? html`<div class="bc-cover ${photo ? 'has-photo' : mark ? 'has-logo' : ''}">${photo ? photo : mark ? html`<span class="bc-cover-logo ${d.logo_light ? 'on-dark' : ''}">${mark}</span>` : html`<span class="bc-cover-init">${initials}</span>`}</div>
      <div class="wrap"><div class="card bc bc-l-photo">${who}`
      : lay === 'compact'
      ? html`<div class="wrap bc-top"><div class="card bc bc-l-compact">${mark && !photo ? html`<div class="bc-cmark solo">${mark}</div>` : ''}
        <div class="bc-head">${photo ? html`<div class="bc-sq">${photo}</div>` : mark ? '' : html`<div class="bc-sq"><span class="bc-init">${initials}</span></div>`}<div class="bc-who">${who}</div></div>`
      : html`<div class="bc-band"></div>
      <div class="wrap"><div class="card bc">
        <div class="bc-av">${photo || (mark ? html`<span class="bc-av-logo">${mark}</span>` : html`<span class="bc-init">${initials}</span>`)}</div>
        ${who}`;
    return publicShell(d.name || 'Contact', d.accent, html`
      ${top}
        ${quick.length ? html`<div class="bc-quick">${quick.map(([l, h, i]) => html`<a href="${h}" ${i === 'pin' || i === 'globe' ? html`target="_blank" rel="noopener"` : ''}><span>${ICON[i]}</span>${l}</a>`)}</div>` : ''}
        <a class="b" href="/p/${page.public_id}/contact.vcf">${ICON.save}Save contact</a>${extraBtns(d, { fb })}
      </div>
      ${rows.length ? html`<div class="card bc-rows">${rows.map(([i, l, v, h]) => html`<a class="bc-row" href="${h}" ${i === 'pin' || i === 'globe' ? html`target="_blank" rel="noopener"` : ''}><span class="bc-ic">${ICON[i]}</span><span><small>${l}</small>${v}</span></a>`)}</div>` : ''}
      ${d.bio ? html`<div class="card"><h2>About</h2><p class="bc-bio">${d.bio}</p></div>` : ''}
      ${shownSocials(d).length ? html`<div class="card follow"><h2>Connect</h2>${socialRow(d, go, { card: false })}</div>` : ''}
      </div>`, { extras: d, theme: d.theme, desc: [d.title, d.company].filter(Boolean).join(' · ') });
  }
  if (page.template === 'guide') {
    const T = require('./translate');
    const langMenu = !d.no_lang && T.available() ? html`<details class="lang"><summary><span aria-hidden="true">${ICON.globe}</span>${T.LANGS[T.pick(lang)] || 'English'}</summary><div class="lang-l">
      ${Object.entries(T.LANGS).map(([k, n]) => html`<a href="?${k === 'en' ? '' : 'lang=' + k}" lang="${k}" ${(T.pick(lang) || 'en') === k ? html`aria-current="true"` : ''}>${n}</a>`)}</div></details>` : '';
    return publicShell(d.property || 'Guest guide', d.accent, html`
      ${langMenu}<div class="hero ${langMenu ? 'has-lang' : ''}">${logo}<h1>${d.property}</h1><p>${d.welcome}</p></div>
      <div class="wrap">
      ${d.wifi_pos !== 'after' && hasWifi(d) ? html`<div class="card">${wifiBtn(d)}${extraBtns(d, { fb })}</div>` : extraBtns(d, { card: true, fb })}
      ${d.checkin || d.checkout ? html`<div class="card">${d.checkin ? html`<div class="row"><span>Check-in</span><b>${d.checkin}</b></div>` : ''}${d.checkout ? html`<div class="row"><span>Check-out</span><b>${d.checkout}</b></div>` : ''}</div>` : ''}
      ${(d.sections || []).some(s => s.body) ? html`<div class="card secs">${d.sections.filter(s => s.body).map(s => html`<details class="sec"><summary>${s.title}</summary><p>${s.body}</p></details>`)}</div>` : ''}
      ${d.wifi_pos === 'after' && hasWifi(d) ? html`<div class="card">${wifiBtn(d)}</div>` : ''}
      ${d.contact_phone || d.contact_email ? html`<div class="card"><h2>Need anything?</h2>
        ${d.contact_phone ? html`<a class="b" href="tel:${d.contact_phone.replace(/[^\d+]/g, '')}">Call your host</a>` : ''}
        ${d.contact_email ? html`<a class="b alt" href="mailto:${d.contact_email}">Email your host</a>` : ''}</div>` : ''}
      ${d.google_url || d.tripadvisor_url ? html`<div class="card"><h2>Enjoyed your stay?</h2><p style="margin:0 0 12px;color:var(--muted)">We'd love to hear what you thought.</p>
        ${d.google_url ? html`<a class="b" href="${go('google')}">Review us on Google</a>` : ''}
        ${d.tripadvisor_url ? html`<a class="b ${d.google_url ? 'alt' : ''}" href="${go('tripadvisor')}">Review us on Tripadvisor</a>` : ''}</div>` : ''}
      ${socialRow(d, go)}</div>`, { extras: d, theme: d.theme });
  }
  // links
  return publicShell(d.title || 'Links', d.accent, html`
    <div class="hero">${logo}<h1>${d.title}</h1>${d.subtitle ? html`<p>${d.subtitle}</p>` : ''}</div>
    <div class="wrap"><div class="card">${(d.links || []).map((l, i) => html`<a class="b ${i ? 'alt' : ''}" href="${go('link-' + i)}">${l.label}</a>`)}${(d._preview && d._waiting || []).map(l => html`<span class="b alt ghost-b">${l}<small>add a link to show this button</small></span>`)}${wifiBtn(d)}${extraBtns(d, { fb })}</div>${socialRow(d, go)}</div>`, { extras: d, theme: d.theme });
}

// Where a /go/ click should land. Returns URL or null.
function clickTarget(page, target) {
  const d = JSON.parse(page.data || '{}');
  const sm = /^social-(\w+)$/.exec(target);
  if (sm) return shownSocials(d).includes(sm[1]) ? d.socials[sm[1]] : null;
  // 'other' is the old name of the extra button: links already shared keep working.
  if (page.template === 'reviews') {
    const xm = /^extra(?:-(\d+))?$/.exec(target), xb = reviewButtons(d);
    if (xm) { const x = xb[xm[1] ? +xm[1] : 0]; return x ? x.url : null; }
    return ({ google: d.google_url, tripadvisor: d.tripadvisor_url, other: d.other_url })[target] || null;
  }
  if (page.template === 'card') {
    if (target === 'website') return d.website || null;
    return null;
  }
  if (page.template === 'guide') return ({ google: d.google_url, tripadvisor: d.tripadvisor_url })[target] || null;
  if (page.template === 'links') { const m = /^link-(\d+)$/.exec(target); return m && d.links && d.links[+m[1]] ? d.links[+m[1]].url : null; }
  return null;
}

const saveContactBtn = (page, d) => d.save_contact && (d.sc_phone || d.sc_email) ? html`<a class="b alt" href="/p/${page.public_id}/contact.vcf">${ICON.save}Save our contact</a>` : '';
function vcard(page) {
  let d = JSON.parse(page.data || '{}');
  const biz = page.template === 'reviews';
  if (biz) d = { name: d.sc_name || d.business || page.name, phone: d.sc_phone, email: d.sc_email, website: d.sc_website, address: d.sc_address };
  const e = s => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const parts = String(d.name || '').trim().split(/\s+/);
  const last = parts.length > 1 ? parts.pop() : '';
  // A business is saved as a company, so its name isn't split into first and last names.
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', biz ? `N:${e(d.name)};;;;` : `N:${e(last)};${e(parts.join(' '))};;;`, `FN:${e(d.name)}`];
  if (biz) lines.push(`ORG:${e(d.name)}`, 'X-ABShowAs:COMPANY');
  if (d.company) lines.push(`ORG:${e(d.company)}`);
  if (d.title) lines.push(`TITLE:${e(d.title)}`);
  if (d.phone) lines.push(`TEL;TYPE=CELL:${e(d.phone)}`);
  if (d.phone2) lines.push(`TEL;TYPE=WORK,VOICE:${e(d.phone2)}`);
  if (d.email) lines.push(`EMAIL;TYPE=INTERNET:${e(d.email)}`);
  if (d.website) lines.push(`URL:${e(d.website)}`);
  if (d.address) lines.push(`ADR;TYPE=WORK:;;${e(d.address)};;;;`);
  if (d.bio) lines.push(`NOTE:${e(d.bio)}`);
  // Include the headshot (or the logo) so the contact saves with a picture. Phones read JPEG and PNG.
  const pic = [page.photo, page.logo].find(f => f && /\.(jpg|png)$/.test(f));
  if (pic) {
    try {
      const buf = require('fs').readFileSync(require('path').join(cfg.DATA_DIR, 'uploads', pic));
      if (buf.length <= 400 * 1024) {
        const b64 = buf.toString('base64'), first = `PHOTO;ENCODING=b;TYPE=${pic.endsWith('png') ? 'PNG' : 'JPEG'}:`;
        const folded = (first + b64).match(/.{1,74}/g);
        lines.push(folded[0], ...folded.slice(1).map(x => ' ' + x));
      }
    } catch { /* picture missing: save the contact without it */ }
  }
  lines.push('END:VCARD');
  return lines.join('\r\n');
}

function noticePage(title, message, { status = '' } = {}) {
  return publicShell(title, '#F7F472', html`<div class="hero"><h1>${title}</h1><p>${message}</p></div>
    <div class="wrap"><div class="card" style="text-align:center">${status}</div></div>`);
}

// Live preview while editing: renders unsaved form data exactly as the public page, with links switched off.
function previewHtml(page, body) {
  const { data } = parseForm(kind(page), body || {});
  // Preview only: show buttons that are still waiting for a link, faded, so the phone isn't empty while setting up.
  data._preview = true;
  data._waiting = asList((body || {}).links).filter(l => l && String(l.label || '').trim() && !String(l.url || '').trim()).map(l => clip(l.label, 60)).slice(0, 15);
  if (kind(page) === 'guide' && !data.property) data.property = 'Your property name';
  return renderPage({ ...page, data: JSON.stringify(data) })
    .replace('</head>', '<style>a,button{cursor:default}</style></head>')
    .replace('</body>', '<script>document.addEventListener("click",function(e){var a=e.target.closest("a");if(a)e.preventDefault()},true)</script></body>');
}
const hasPreview = page => kind(page) !== 'direct';
const previewPane = () => html`<div class="card livep"><div class="livep-h"><b>Live preview</b><span class="hint">updates as you type</span></div>
  <div class="ph"><iframe title="Live preview of your page" data-live sandbox="allow-same-origin allow-scripts"></iframe></div>
  <p class="hint livep-note">This is how it looks on a phone. Remember to save to make your changes live.</p></div>`;
const previewToggle = () => html`<div class="seg" role="group" aria-label="Edit or preview"><button type="button" class="on" data-seg="edit">Edit</button><button type="button" data-seg="preview">Preview</button></div>`;

module.exports = { CARD_LAYOUTS, CHOICES, BUSINESS_TYPES, typeSeed, editorSteps, savedSocials, withSavedSocials, shownSocials, typeSketch, defaultName, previewHtml, hasPreview, previewPane, previewToggle, SOCIALS, kind, typeName, dbTemplate, directUrl, REAL, hex, THEMES, themeKey, themePicker, logoMatchFields, TEMPLATES, parseForm, editorFields, renderPage, clickTarget, reviewButtons, vcard, noticePage, publicShell };
