const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db } = require('./db');
const cfg = require('./config');

const SESSION_DAYS = 30;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const token = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

// ---------- passwords ----------
const hashPassword = pw => bcrypt.hashSync(pw, 12);
const checkPassword = (pw, hash) => !!hash && bcrypt.compareSync(pw, hash);
function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Use at least 10 characters.';
  if (pw.length > 200) return 'That password is too long.';
  return '';
}

// ---------- sessions ----------
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('='); if (i < 0) return;
    out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function cookie(res, name, value, maxAgeSec) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
  if (cfg.SECURE_COOKIES) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}
function startSession(res, userId) {
  const t = token();
  db.prepare('INSERT INTO sessions (id, user_id, csrf, expires_at) VALUES (?,?,?,?)')
    .run(sha(t), userId, token(18), Date.now() + SESSION_DAYS * 864e5);
  db.prepare('UPDATE users SET last_login_at=? WHERE id=?').run(Date.now(), userId);
  cookie(res, 'wt_sid', t, SESSION_DAYS * 86400);
}
function endSession(req, res) {
  const t = parseCookies(req).wt_sid;
  if (t) db.prepare('DELETE FROM sessions WHERE id=?').run(sha(t));
  cookie(res, 'wt_sid', '', 0);
}
function endAllSessions(userId) { db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId); }

function loadSession(req, res, next) {
  const t = parseCookies(req).wt_sid;
  req.user = null;
  if (t) {
    const s = db.prepare('SELECT * FROM sessions WHERE id=? AND expires_at>?').get(sha(t), Date.now());
    if (s) {
      req.session = s;
      req.user = db.prepare('SELECT * FROM users WHERE id=?').get(s.user_id) || null;
    }
  }
  res.locals.user = req.user;
  res.locals.csrf = req.session ? req.session.csrf : '';
  next();
}

// ---------- CSRF + origin ----------
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin || origin === 'null') return true;
  try { return new URL(origin).host === req.headers.host || new URL(origin).origin === new URL(cfg.BASE_URL).origin; }
  catch { return false; }
}
// Visitors' forms on hosted pages (/p/…/form) too: the owner may be signed in while testing their own form.
const PUBLIC_FORMS = /^\/(login|signup|forgot|(invite|reset)\/[^/]+|p\/[^/]+\/form)$/;
function csrfOk(req) {
  if (!sameOrigin(req)) return false;
  if (!req.session) return true; // logged-out forms (login/signup) rely on SameSite + origin check
  // Sign-in forms can be opened while someone is already signed in (e.g. the admin testing an invite link
  // in the same browser). They don't carry the session token, so rely on the origin check here too.
  // Invite and reset links are also protected by their own secret token.
  if (PUBLIC_FORMS.test(req.path)) return true;
  const t = (req.body && req.body._csrf) || (req.query && req.query._csrf) || req.headers['x-csrf-token'];
  return typeof t === 'string' && t.length === req.session.csrf.length &&
    crypto.timingSafeEqual(Buffer.from(t), Buffer.from(req.session.csrf));
}
function csrf(req, res, next) {
  if (req.method !== 'POST') return next();
  if (!csrfOk(req)) return res.status(403).send('This form has expired. Go back, refresh the page and try again.');
  next();
}

// ---------- guards ----------
function requireLogin(req, res, next) {
  if (!req.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  if (req.user.account_status === 'cancelled' && req.user.role !== 'admin') {
    endSession(req, res);
    return res.redirect('/login?cancelled=1');
  }
  next();
}
function requireAdmin(req, res, next) {
  if (!req.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  if (req.user.role !== 'admin') return res.status(404).send('Not found');
  next();
}

// ---------- rate limiting (in memory) ----------
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
  arr.push(now); hits.set(key, arr);
  if (hits.size > 50000) hits.clear();
  return arr.length > max;
}

// ---------- one-time tokens (invites, password resets) ----------
function createToken(userId, kind, hours) {
  const t = token();
  db.prepare('INSERT INTO tokens (id, user_id, kind, expires_at) VALUES (?,?,?,?)')
    .run(sha(t), userId, kind, Date.now() + hours * 36e5);
  return t;
}
function findToken(t, kind) {
  if (!t) return null;
  return db.prepare('SELECT * FROM tokens WHERE id=? AND kind=? AND used_at IS NULL AND expires_at>?').get(sha(t), kind, Date.now());
}
const useToken = id => db.prepare('UPDATE tokens SET used_at=? WHERE id=?').run(Date.now(), id);

// ---------- access rules: can this customer's tags work right now? ----------
function access(u) {
  if (!u) return { ok: false, reason: 'missing' };
  if (u.role === 'admin') return { ok: true, reason: 'admin' };
  if (u.account_status === 'cancelled') return { ok: false, reason: 'cancelled' };
  if (u.account_status === 'frozen') return { ok: false, reason: 'frozen' };
  if (u.billing_exempt) return { ok: true, reason: 'exempt' };
  const s = u.subscription_status;
  if (s === 'active' || s === 'trialing') return { ok: true, reason: 'paid' };
  if (s === 'past_due' && u.current_period_end && Date.now() < u.current_period_end + cfg.GRACE_DAYS * 864e5)
    return { ok: true, reason: 'grace' };
  return { ok: false, reason: s ? 'unpaid' : 'no_subscription' };
}
const ACCESS_LABEL = {
  admin: 'Admin', paid: 'Active', exempt: 'Active (billing exempt)', grace: 'Payment overdue (grace period)',
  cancelled: 'Cancelled', frozen: 'Frozen', unpaid: 'Frozen: unpaid', no_subscription: 'Awaiting subscription', missing: '–',
};

// ---------- misc ----------
const ALPHA = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
function randomCode(len) {
  const b = crypto.randomBytes(len); let s = '';
  for (let i = 0; i < len; i++) s += ALPHA[b[i] % 32];
  return s;
}
function cleanUrl(u) {
  u = String(u || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try {
    const p = new URL(u);
    if (!['http:', 'https:'].includes(p.protocol) || !p.hostname.includes('.')) return null;
    return p.toString().slice(0, 2000);
  } catch { return null; }
}
const validEmail = e => typeof e === 'string' && e.length <= 200 && /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(e);
const clip = (v, n = 200) => String(v ?? '').trim().slice(0, n);

module.exports = {
  sha, token, hashPassword, checkPassword, passwordProblem,
  startSession, endSession, endAllSessions, loadSession, csrf, csrfOk,
  requireLogin, requireAdmin, limited, createToken, findToken, useToken,
  access, ACCESS_LABEL, randomCode, cleanUrl, validEmail, clip,
};
