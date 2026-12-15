// Forms on hosted pages: the customer adds questions in the page editor, visitors tap a button
// and fill them in, and the answers land in the customer's portal (Responses) and inbox.
const { html, raw } = require('./html');
const { clip, validEmail } = require('./auth');
const cfg = require('./config');

const TYPES = {
  text: 'Short answer',
  long: 'Long answer',
  number: 'Number',
  email: 'Email',
  phone: 'Phone',
  date: 'Date',
  check: 'Tick box',
  choice: 'Pick from a list',
};
const MAX_Q = 15;
// A sensible start, so the form works as soon as it's switched on.
const STARTER = [
  { label: 'Name', type: 'text', req: true },
  { label: 'Email', type: 'email', req: true },
  { label: 'Phone', type: 'phone', req: false },
  { label: 'Message', type: 'long', req: false },
];
const asList = v => Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : [];
const isOn = d => !!(d && d.form && d.form.on && (d.form.q || []).length);
const btnLabel = f => (f && f.label) || 'Fill in our form';

// ---------- page editor ----------
function parseDef(d, b, errors) {
  if (!b.form_present) return;
  const q = asList(b.form_q).map(x => {
    const type = TYPES[x && x.type] ? x.type : 'text';
    const opts = type === 'choice' ? String(clip(x && x.opts, 800)).split(/[,\n]/).map(s => s.trim().slice(0, 80)).filter(Boolean).slice(0, 20) : [];
    return { label: clip(x && x.label, 120), type, req: x && x.req === '1', opts };
  }).filter(x => x.label).slice(0, MAX_Q);
  d.form = {
    on: b.form_on === '1', label: clip(b.form_label, 40), title: clip(b.form_title, 80), intro: clip(b.form_intro, 500),
    thanks: clip(b.form_thanks, 300), email: b.form_email === '1', q,
  };
  if (d.form.on && !q.length) errors.push('Add at least one question to your form, or switch the form off.');
  if (d.form.on) q.filter(x => x.type === 'choice' && x.opts.length < 2).forEach(x => errors.push(`Add at least two choices for "${x.label}", separated by commas.`));
}

function editor(d = {}) {
  const f = d.form || { email: true, q: STARTER }, on = !!f.on;
  const qs = (f.q || []).length ? f.q.slice(0, MAX_Q) : [{}];
  const row = (x, i) => html`<div class="rep-item xbi ffq"><div class="xbi-top"><span class="xbi-n">Question</span><span class="rep-move"><button type="button" data-rep-up aria-label="Move this question up" title="Move up">↑</button><button type="button" data-rep-down aria-label="Move this question down" title="Move down">↓</button></span><button type="button" class="xbi-x" data-rep-remove aria-label="Remove this question" title="Remove">×</button></div>
    <div class="ff-grid"><div class="f"><label for="f-form_q-${i}-label">Question</label><input id="f-form_q-${i}-label" name="form_q[${i}][label]" value="${x.label || ''}" placeholder="e.g. Your name" maxlength="120"></div>
    <div class="f"><label for="f-form_q-${i}-type">Answer type</label><select id="f-form_q-${i}-type" name="form_q[${i}][type]" data-ff-type>${Object.entries(TYPES).map(([k, n]) => html`<option value="${k}" ${(x.type || 'text') === k ? 'selected' : ''}>${n}</option>`)}</select></div></div>
    <div class="f ff-opts" ${x.type === 'choice' ? '' : 'hidden'}><label for="f-form_q-${i}-opts">Choices <span class="hint">separated by commas</span></label><input id="f-form_q-${i}-opts" name="form_q[${i}][opts]" value="${(x.opts || []).join(', ')}" placeholder="e.g. Morning, Afternoon, Evening"></div>
    <label class="check ff-req"><input type="checkbox" name="form_q[${i}][req]" value="1" ${x.req ? 'checked' : ''}><span>Must be filled in</span></label></div>`;
  return html`<details class="box f full form-box" ${on ? 'open' : ''}><summary><b>Form</b> <span class="hint">${on ? 'on' : 'optional'}: a button that opens a form, e.g. Request a quote</span></summary>
    <input type="hidden" name="form_present" value="1"><div class="fgrid" style="margin-top:12px">
    <label class="check f full"><input type="checkbox" name="form_on" value="1" ${on ? 'checked' : ''}><span><b>Show a form button on this page</b><br><span class="hint">People tap it, fill in your questions and press Send. You'll find their answers under Responses.</span></span></label>
    <div class="f"><label for="f-form_label">Button text</label><input id="f-form_label" name="form_label" value="${f.label || ''}" placeholder="e.g. Request a quote" maxlength="40"></div>
    <div class="f"><label for="f-form_title">Form title <span class="hint">optional</span></label><input id="f-form_title" name="form_title" value="${f.title || ''}" placeholder="Same as the button" maxlength="80"></div>
    <div class="f full"><label for="f-form_intro">A line above the questions <span class="hint">optional</span></label><textarea id="f-form_intro" name="form_intro" placeholder="e.g. Tell us what you need and we'll get back to you within a day.">${f.intro || ''}</textarea></div></div>
    <span class="lbl xb-h" style="margin-top:6px">Questions <span class="hint">up to ${MAX_Q}</span></span>
    <div class="rep xbs ffs" data-max="${MAX_Q}">${qs.map(row)}<template>${row({}, '__i__')}</template>
    <button type="button" class="btn sm ghost rep-add" data-rep-add>+ Add a question</button><p class="hint rep-full" hidden>That's the most questions a form can have (${MAX_Q}).</p></div>
    <div class="fgrid" style="margin-top:12px"><div class="f full"><label for="f-form_thanks">Message after they press Send <span class="hint">optional</span></label><input id="f-form_thanks" name="form_thanks" value="${f.thanks || ''}" placeholder="Thanks! We'll be in touch soon." maxlength="300"></div>
    <label class="check f full"><input type="checkbox" name="form_email" value="1" ${f.email ? 'checked' : ''}><span>Email me each new response</span></label></div></details>`;
}

// ---------- public ----------
const button = (page, d, tagCode = '') => isOn(d)
  ? html`<a class="b alt" href="/p/${page.public_id}/form${tagCode ? '?t=' + encodeURIComponent(tagCode) : ''}">${btnLabel(d.form)}</a>` : '';

function input(q, i, v) {
  const n = 'q' + i, id = 'fq' + i, req = q.req ? raw(' required') : '';
  const val = v === undefined ? '' : v;
  switch (q.type) {
    case 'long': return html`<textarea id="${id}" name="${n}" maxlength="2000" rows="4"${req}>${val}</textarea>`;
    case 'number': return html`<input id="${id}" name="${n}" type="number" step="any" inputmode="decimal" value="${val}"${req}>`;
    case 'email': return html`<input id="${id}" name="${n}" type="email" autocomplete="email" maxlength="200" value="${val}"${req}>`;
    case 'phone': return html`<input id="${id}" name="${n}" type="tel" autocomplete="tel" maxlength="40" value="${val}"${req}>`;
    case 'date': return html`<input id="${id}" name="${n}" type="date" value="${val}"${req}>`;
    case 'choice': return html`<select id="${id}" name="${n}"${req}><option value="">Choose…</option>${q.opts.map(o => html`<option${o === val ? raw(' selected') : ''}>${o}</option>`)}</select>`;
    default: return html`<input id="${id}" name="${n}" type="text" maxlength="200" value="${val}" ${/name/i.test(q.label) ? raw('autocomplete="name"') : ''}${req}>`;
  }
}

function formHtml(page, d, { owner = {}, values = {}, errors = [], tagCode = '' } = {}) {
  const f = d.form, who = owner.business_name || d.business || d.title || d.property || d.company || d.name || 'this business';
  return html`<form class="fm" method="post" action="/p/${page.public_id}/form${tagCode ? '?t=' + encodeURIComponent(tagCode) : ''}">
    ${errors.length ? html`<div class="fm-err" role="alert">${errors.map(e => html`<div>${e}</div>`)}</div>` : ''}
    ${f.q.map((q, i) => q.type === 'check'
      ? html`<label class="fm-check"><input type="checkbox" name="q${i}" value="Yes" ${values['q' + i] ? 'checked' : ''}${q.req ? raw(' required') : ''}><span>${q.label}${q.req ? html` <i class="fm-req">*</i>` : ''}</span></label>`
      : html`<div class="fm-f"><label for="fq${i}">${q.label}${q.req ? html` <i class="fm-req">*</i>` : ''}</label>${input(q, i, values['q' + i])}</div>`)}
    <div class="fm-hp" aria-hidden="true"><label>Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label></div>
    <button class="b" type="submit">Send</button>
    <p class="fm-note">Your answers go to ${who}, so they can reply to you. <a href="/privacy">Privacy</a></p></form>`;
}

// Checks what a visitor sent. Returns { answers: [{q, type, a}], errors, values, replyTo }.
function readAnswers(f, body) {
  const errors = [], values = {}, answers = [];
  let replyTo = '';
  f.q.forEach((q, i) => {
    let v = body['q' + i];
    v = String(Array.isArray(v) ? v[0] : (v ?? '')).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, q.type === 'long' ? 2000 : 200);
    if (q.type === 'check') v = v ? 'Yes' : '';
    values['q' + i] = v;
    if (!v) { if (q.req) errors.push(q.type === 'check' ? `Please tick "${q.label}".` : `Please fill in "${q.label}".`); answers.push({ q: q.label, type: q.type, a: q.type === 'check' ? 'No' : '' }); return; }
    if (q.type === 'email' && !validEmail(v)) errors.push(`"${q.label}" doesn't look like an email address.`);
    if (q.type === 'number' && !/^-?\d+([.,]\d+)?$/.test(v)) errors.push(`"${q.label}" needs to be a number.`);
    if (q.type === 'phone' && !/^\+?[\d\s()-]{6,}$/.test(v)) errors.push(`"${q.label}" doesn't look like a phone number.`);
    if (q.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) errors.push(`"${q.label}" needs a date.`);
    if (q.type === 'choice' && !q.opts.includes(v)) errors.push(`Please choose an option for "${q.label}".`);
    if (q.type === 'email' && !replyTo && validEmail(v)) replyTo = v;
    answers.push({ q: q.label, type: q.type, a: v });
  });
  return { answers, errors, values, replyTo };
}

// Dates are stored as typed (2026-05-04) and shown the UK way.
const showAnswer = x => x.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(x.a) ? x.a.split('-').reverse().join('/') : x.a;

function emailText(owner, page, f, answers) {
  return [`Someone filled in "${btnLabel(f)}" on your page ${page.name}.`, '',
    ...answers.map(x => `${x.q}: ${showAnswer(x) || '–'}`), '',
    `See all your responses: ${cfg.BASE_URL}/app/responses`].join('\n');
}

// Spreadsheet download. Cells that start like a formula are made plain text.
function csv(rows) {
  const cols = [];
  rows.forEach(r => r.answers.forEach(x => { if (!cols.includes(x.q)) cols.push(x.q); }));
  const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const d2 = ts => new Date(ts).toLocaleString('en-GB', { timeZone: 'Europe/London' });
  const lines = [['Received', 'Page', 'Form', ...cols].map(cell).join(',')];
  rows.forEach(r => { const m = Object.fromEntries(r.answers.map(x => [x.q, showAnswer(x)])); lines.push([d2(r.created_at), r.page_name, r.form_label, ...cols.map(c => m[c] ?? '')].map(cell).join(',')); });
  return '﻿' + lines.join('\r\n') + '\r\n';
}

const CSS = `
.fm-f{margin-top:16px}.fm-f:first-child,.fm-err+.fm-f{margin-top:0}
.fm label{display:block;font-weight:700;margin-bottom:6px}
.fm input:not([type=checkbox]),.fm textarea,.fm select{width:100%;font:inherit;font-size:16px;padding:12px 14px;border-radius:12px;border:1.5px solid var(--line);background:var(--bg);color:var(--ink);-webkit-appearance:none;appearance:none}
.fm select{background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);background-position:calc(100% - 20px) 52%,calc(100% - 15px) 52%;background-size:5px 5px;background-repeat:no-repeat;padding-right:36px}
.fm input:focus,.fm textarea:focus,.fm select:focus{outline:none;border-color:var(--ink)}
.fm-check{display:flex!important;gap:10px;align-items:flex-start;font-weight:600!important;margin-top:16px}.fm-check input{width:22px;height:22px;flex:none;margin:1px 0 0;accent-color:var(--btn)}
.fm-req{font-style:normal;color:#C2410C}
.fm .b{margin-top:22px}
.fm-note{margin:12px 0 0;font-size:13px;color:var(--muted);text-align:center}.fm-note a{color:var(--muted)}
.fm-err{background:#FBE4E1;color:#7A1C12;border-radius:12px;padding:10px 14px;margin-bottom:16px;font-weight:600;font-size:15px}
.fm-hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.fm-done{text-align:center}.fm-tick{width:64px;height:64px;border-radius:50%;background:#3BB273;color:#fff;display:grid;place-items:center;margin:4px auto 12px}.fm-tick svg{width:32px;height:32px}
`;

module.exports = { TYPES, MAX_Q, STARTER, isOn, btnLabel, parseDef, editor, button, formHtml, readAnswers, showAnswer, emailText, csv, CSS };
