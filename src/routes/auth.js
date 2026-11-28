const express = require('express');
const { db, audit } = require('../db');
const A = require('../auth');
const { html } = require('../html');
const { authPage } = require('../layout');
const mail = require('../mail');
const cfg = require('../config');

const r = express.Router();
const safeNext = n => (typeof n === 'string' && /^\/(?!\/)/.test(n) ? n : '');
const home = u => (u.role === 'admin' ? '/admin' : '/app');
const err = m => m ? html`<div class="flash err" role="alert">${m}</div>` : '';
const ok = m => m ? html`<div class="flash ok" role="status">${m}</div>` : '';

function loginForm(req, { error = '', email = '' } = {}) {
  const note = req.query.cancelled ? 'This account has been cancelled. Contact us if you think this is a mistake.' : '';
  return authPage('Sign in', html`<h1>Sign in</h1><p class="sub" style="margin-bottom:18px">Manage your tags, pages and billing.</p>
    ${err(error || note)}${ok(req.query.reset ? 'Password updated. You can sign in now.' : '')}
    <form method="post" action="/login">
      <input type="hidden" name="next" value="${safeNext(req.query.next || req.body?.next)}">
      <div class="f"><label for="e">Email</label><input id="e" type="email" name="email" value="${email}" autocomplete="email" required></div>
      <div class="f"><label for="p">Password</label><input id="p" type="password" name="password" autocomplete="current-password" required></div>
      <button class="btn">Sign in</button>
    </form>
    <p class="alt"><a href="/forgot">Forgot password?</a>${cfg.ALLOW_SIGNUP ? html` · <a href="/signup">Create an account</a>` : ''}</p>`);
}

r.get('/login', (req, res) => req.user ? res.redirect(home(req.user)) : res.send(loginForm(req)));

r.post('/login', (req, res) => {
  const email = A.clip(req.body.email, 200).toLowerCase();
  if (A.limited('login:' + req.ip, 20, 15 * 60e3) || A.limited('login:' + email, 8, 15 * 60e3))
    return res.status(429).send(loginForm(req, { error: 'Too many attempts. Please wait 15 minutes and try again.', email }));
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (!u || !A.checkPassword(String(req.body.password || ''), u.password_hash))
    return res.status(401).send(loginForm(req, { error: "That email and password don't match.", email }));
  if (u.account_status === 'cancelled' && u.role !== 'admin')
    return res.status(403).send(loginForm(req, { error: 'This account has been cancelled. Contact us if you think this is a mistake.', email }));
  A.startSession(res, u.id);
  audit(u.id, 'login', 'user', u.id);
  res.redirect(safeNext(req.body.next) || home(u));
});

r.post('/logout', (req, res) => { A.endSession(req, res); res.redirect('/login'); });

function signupForm({ error = '', b = {} } = {}) {
  return authPage('Create account', html`<h1>Create your account</h1><p class="sub" style="margin-bottom:18px">Set up and manage your What's Tappenin'? tags.</p>${err(error)}
    <form method="post" action="/signup">
      <div class="f"><label for="n">Your name</label><input id="n" name="name" value="${b.name || ''}" autocomplete="name" required></div>
      <div class="f"><label for="bn">Business name</label><input id="bn" name="business_name" required value="${b.business_name || ''}" autocomplete="organization"></div>
      <div class="f"><label for="e">Email</label><input id="e" type="email" name="email" value="${b.email || ''}" autocomplete="email" required></div>
      <div class="f"><label for="p">Password <span class="hint">at least 10 characters</span></label><input id="p" type="password" name="password" autocomplete="new-password" required></div>
      <label class="check f"><input type="checkbox" name="terms" value="1" required><span>I agree to the customer terms and have read the privacy policy.</span></label>
      <button class="btn">Create account</button>
    </form><p class="alt">Already have an account? <a href="/login">Sign in</a></p>`);
}
r.get('/signup', (req, res) => cfg.ALLOW_SIGNUP ? res.send(signupForm()) : res.redirect('/login'));
r.post('/signup', (req, res) => {
  if (!cfg.ALLOW_SIGNUP) return res.redirect('/login');
  const b = req.body, email = A.clip(b.email, 200).toLowerCase();
  if (A.limited('signup:' + req.ip, 10, 60 * 60e3)) return res.status(429).send(signupForm({ error: 'Too many sign-ups from here. Try again later.', b }));
  const problem = !A.clip(b.name) ? 'Please add your name.' : !A.clip(b.business_name) ? 'Please add your business name.' : !A.validEmail(email) ? 'Please enter a valid email.' : A.passwordProblem(b.password) || (!b.terms ? 'Please accept the terms.' : '');
  if (problem) return res.status(400).send(signupForm({ error: problem, b }));
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return res.status(400).send(signupForm({ error: 'An account with that email already exists. Try signing in.', b }));
  const info = db.prepare('INSERT INTO users (email, password_hash, name, business_name, created_at) VALUES (?,?,?,?,?)')
    .run(email, A.hashPassword(b.password), A.clip(b.name, 120), A.clip(b.business_name, 120), Date.now());
  audit(info.lastInsertRowid, 'signup', 'user', info.lastInsertRowid);
  A.startSession(res, info.lastInsertRowid);
  res.redirect('/app/billing?ok=' + encodeURIComponent('Welcome! Choose a plan to activate your tags.'));
});

// Forgot / reset password
r.get('/forgot', (req, res) => res.send(authPage('Reset password', req.query.sent
  ? html`<h1>Check your email</h1>
    <div class="flash ok" role="status">If that email has an account, we've sent it a link to reset your password.</div>
    <p>The link works for 2 hours. It can take a minute to arrive, so check your spam or junk folder too.</p>
    <p class="alt"><a href="/forgot">Try a different email</a> · <a href="/login">Back to sign in</a></p>`
  : html`<h1>Reset your password</h1>
  ${mail.enabled() ? html`<p class="sub" style="margin-bottom:18px">Enter the email you sign in with and we'll send you a reset link.</p><form method="post" action="/forgot" data-busy="Sending…"><div class="f"><label for="e">Email</label><input id="e" type="email" name="email" autocomplete="email" required></div><button class="btn">Send reset link</button></form>`
    : html`<p>Please contact us${cfg.SUPPORT_EMAIL ? html` at <b>${cfg.SUPPORT_EMAIL}</b>` : ''} and we'll send you a secure reset link.</p>`}
  <p class="alt"><a href="/login">Back to sign in</a></p>`)));
r.post('/forgot', (req, res) => {
  const email = A.clip(req.body.email, 200).trim().toLowerCase();
  if (A.limited('forgot:' + req.ip, 10, 60 * 60e3)) console.log('Password reset: too many requests from one address');
  else {
    const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    if (u && u.account_status !== 'cancelled') {
      const t = A.createToken(u.id, 'reset', 2);
      // Send in the background so the page responds straight away.
      mail.send(u.email, `Reset your ${cfg.BRAND} password`, `Hi ${u.name || ''},\n\nUse this link to set a new password (valid for 2 hours):\n${cfg.BASE_URL}/reset/${t}\n\nIf you didn't ask for this, you can ignore this email.`)
        .then(sent => console.log(`Password reset: email ${sent ? 'sent' : 'NOT sent'} for user ${u.id}`));
    } else console.log('Password reset: no active account for that email');
  }
  res.redirect('/forgot?sent=1');
});

function setPasswordPage(kind, t, error = '') {
  return authPage(kind === 'invite' ? 'Set up your account' : 'New password', html`<h1>${kind === 'invite' ? 'Set up your account' : 'Choose a new password'}</h1>
    <p class="sub" style="margin-bottom:18px">${kind === 'invite' ? 'Choose a password to finish setting up.' : 'Use at least 10 characters.'}</p>${err(error)}
    <form method="post" action="/${kind}/${t}"><div class="f"><label for="p">New password</label><input id="p" type="password" name="password" autocomplete="new-password" required></div><button class="btn">Save password</button></form>`);
}
for (const kind of ['reset', 'invite']) {
  r.get(`/${kind}/:t`, (req, res) => A.findToken(req.params.t, kind) ? res.send(setPasswordPage(kind, req.params.t))
    : res.status(400).send(authPage('Link expired', html`<h1>This link has expired</h1><p>Ask for a new one${kind === 'reset' ? html` from the <a href="/forgot">reset page</a>` : ''}.</p>`)));
  r.post(`/${kind}/:t`, (req, res) => {
    const tk = A.findToken(req.params.t, kind);
    if (!tk) return res.redirect(`/${kind}/${encodeURIComponent(req.params.t)}`);
    const problem = A.passwordProblem(req.body.password);
    if (problem) return res.status(400).send(setPasswordPage(kind, req.params.t, problem));
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(A.hashPassword(req.body.password), tk.user_id);
    A.useToken(tk.id);
    A.endAllSessions(tk.user_id);
    audit(tk.user_id, kind === 'invite' ? 'invite_accepted' : 'password_reset', 'user', tk.user_id);
    A.startSession(res, tk.user_id);
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(tk.user_id);
    res.redirect(home(u));
  });
}

module.exports = r;
