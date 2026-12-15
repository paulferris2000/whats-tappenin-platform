// End-to-end test: node test/smoke.js   (uses a throwaway database)
const os = require('os'), fs = require('fs'), path = require('path'), assert = require('assert');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-'));
Object.assign(process.env, { DATA_DIR: dir, PORT: '0', STRIPE_SECRET_KEY: 'sk_test_dummy', STRIPE_WEBHOOK_SECRET: 'whsec_test', STRIPE_PRICES: 'Monthly:price_m,Yearly:price_y', STRIPE_EXTRA_TAG_PRICES: 'price_xm,price_xy', STRIPE_TAG_SETUP_PRICE: 'price_setup', GRACE_DAYS: '7', GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', APP_SECRET: 'test-secret-1234567890', TRIPADVISOR_API_KEY: 'ta-key' });

// Simulate Google's servers. Everything else goes to the real local server.
const realFetch = globalThis.fetch;
const google = { calls: [], reviews: 212, revoked: false, failRefresh: false };
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (!/googleapis\.com|accounts\.google\.com|tripadvisor\.com|goo\.gl/.test(u)) return realFetch(url, opts);
  google.calls.push(u);
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  if (u.startsWith('https://oauth2.googleapis.com/token')) {
    const b = new URLSearchParams(opts.body);
    if (b.get('grant_type') === 'authorization_code') return b.get('code') === 'good' ? json({ access_token: 'at1', refresh_token: 'rt-secret-value' }) : json({ error: 'invalid_grant' }, 400);
    if (google.failRefresh) return json({ error: 'invalid_grant' }, 400);
    return b.get('refresh_token') === 'rt-secret-value' ? json({ access_token: 'at2' }) : json({ error: 'invalid_grant' }, 400);
  }
  if (u.startsWith('https://api.content.tripadvisor.com/api/v1/location/1234567/details')) {
    return u.includes('key=ta-key') ? json({ name: 'The Corner Café', rating: '4.5', num_reviews: '117', web_url: 'https://www.tripadvisor.co.uk/Restaurant_Review-g1-d1234567-Reviews-x.html' }) : json({ error: { message: 'bad key' } }, 401);
  }
  if (u.startsWith('https://maps.app.goo.gl/')) return new Response('', { status: 302, headers: { location: 'https://www.google.com/maps/place/The+Corner+Caf%C3%A9/@54.597,-5.930,17z/data=x' } });
  if (u.startsWith('https://places.googleapis.com/')) {
    const h = opts.headers || {};
    if (h['X-Goog-Api-Key'] !== 'places-key') return json({ error: { message: 'API key not valid' } }, 400);
    if (u.endsWith('places:searchText')) { const b = JSON.parse(opts.body); google.lastSearch = b; return json(/corner/i.test(b.textQuery) ? { places: [{ id: 'ChIJcornercafe1234567' }] } : {}); }
    if (u.includes('/v1/places/ChIJcornercafe1234567') || u.includes('/v1/places/ChIJdirectid12345678')) return json({ displayName: { text: 'The Corner Café' }, formattedAddress: '1 Main St, Belfast', rating: 4.7, userRatingCount: 389, googleMapsUri: 'https://maps.google.com/?cid=1' });
    return json({ error: { message: 'not found' } }, 404);
  }
  if (u.startsWith('https://translation.googleapis.com/')) {
    if ((opts.headers || {})['X-Goog-Api-Key'] !== 'places-key') return json({ error: { message: 'API key not valid' } }, 400);
    const b = JSON.parse(opts.body); google.translated = (google.translated || 0) + b.q.length;
    return json({ data: { translations: b.q.map(q => ({ translatedText: '[' + b.target + '] ' + q })) } });
  }
  if (u.startsWith('https://oauth2.googleapis.com/revoke')) { google.revoked = true; return json({}); }
  const auth = (opts.headers || {}).authorization;
  if (!/^Bearer at[12]$/.test(auth || '')) return json({ error: { message: 'Unauthenticated' } }, 401);
  if (u.includes('mybusinessaccountmanagement')) return json({ accounts: [{ name: 'accounts/111' }] });
  if (u.includes('mybusinessbusinessinformation')) return json({ locations: [{ name: 'locations/222', title: 'The Corner Café', storefrontAddress: { addressLines: ['1 Main St'], locality: 'Belfast', postalCode: 'BT1 1AA' } }] });
  if (u.includes('mybusiness.googleapis.com/v4/accounts/111/locations/222/reviews')) return json({ averageRating: 4.6, totalReviewCount: google.reviews });
  return json({ error: { message: 'not found' } }, 404);
};

(async () => {
  const app = require('../src/server');
  const { db } = require('../src/db');
  const A = require('../src/auth');
  const server = app.listen(0); await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  process.env.BASE_URL = base;
  const stripe = require('stripe')('sk_test_dummy');
  let passed = 0; const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ✓', m); };

  class Client {
    constructor() { this.cookie = ''; }
    async req(p, { method = 'GET', form, body: rawBody, headers = {} } = {}) {
      const h = { ...headers, cookie: this.cookie, 'user-agent': headers['user-agent'] || 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' };
      let body; if (rawBody) { body = rawBody.toString(); h['content-type'] = 'application/x-www-form-urlencoded'; } else if (form) { body = new URLSearchParams(form).toString(); h['content-type'] = 'application/x-www-form-urlencoded'; }
      const res = await fetch(base + p, { method, headers: h, body, redirect: 'manual' });
      const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      for (const c of sc) { const [kv] = c.split(';'); if (kv.startsWith('wt_sid=')) this.cookie = kv.endsWith('=') ? '' : kv; }
      res.text_ = await res.text(); return res;
    }
    async csrf(p = '/app/account') { const r = await this.req(p); const m = /name="_csrf" value="([^"]+)"/.exec(r.text_); return m && m[1]; }
    async post(p, form, from) { return this.req(p, { method: 'POST', form: { ...form, _csrf: await this.csrf(from) } }); }
  }

  const SET = require('../src/settings');
  ok(SET.selfActivation() === false, 'customer self-activation is off by default');
  SET.set('self_activation', '1');
  console.log('Auth & admin');
  const adminId = db.prepare("INSERT INTO users (email, name, role, password_hash, created_at) VALUES ('admin@test.co.uk','Admin','admin',?,?)").run(A.hashPassword('correct horse battery'), Date.now()).lastInsertRowid;
  const admin = new Client();
  let r = await admin.req('/login', { method: 'POST', form: { email: 'admin@test.co.uk', password: 'wrong password!' } });
  ok(r.status === 401, 'wrong password rejected');
  r = await admin.req('/login', { method: 'POST', form: { email: 'admin@test.co.uk', password: 'correct horse battery' } });
  ok(r.status === 302 && r.headers.get('location') === '/admin', 'admin signs in to admin portal');
  r = await admin.req('/admin/tags/generate', { method: 'POST', form: { count: 3, product: 'Table tag', batch: 'TEST1' } });
  ok(r.status === 403, 'POST without CSRF token is refused');
  r = await admin.post('/admin/tags/generate', { count: 3, product: 'Table tag', batch: 'TEST1' }, '/admin/tags');
  ok(r.status === 302, 'tag batch generated');
  const tags = db.prepare("SELECT * FROM tags WHERE batch='TEST1'").all();
  ok(tags.length === 3 && /^[0-9A-Z]{7}$/.test(tags[0].code), '3 tags with 7-character codes');
  r = await admin.req('/admin/tags/export.csv?batch=TEST1');
  ok(r.status === 200 && r.text_.includes(`/t/${tags[0].code}`) && r.text_.includes(tags[0].claim_code), 'CSV export has NFC URLs and activation codes');
  r = await admin.req(`/t/${tags[2].code}`);
  ok(r.text_.includes('Activate this tag'), 'unassigned tag shows activation page');

  console.log('Customer onboarding');
  r = await admin.post('/admin/customers/new', { name: 'Sam Café', business_name: 'The Corner Café', email: 'sam@cafe.test' }, '/admin/customers/new');
  const invite = /value="(http[^"]+\/invite\/[^"]+)"/.exec(r.text_)[1].replace(/^https?:\/\/[^/]+/, '');
  ok(invite.startsWith('/invite/'), 'admin gets an invite link');
  const cust = new Client();
  r = await cust.req(invite, { method: 'POST', form: { password: 'short' } });
  ok(r.status === 400, 'weak password rejected');
  r = await cust.req(invite, { method: 'POST', form: { password: 'a much longer password' } });
  ok(r.status === 302 && r.headers.get('location') === '/app', 'customer sets password and lands in portal');
  r = await new Client().req(invite, { method: 'POST', form: { password: 'a much longer password' } });
  ok(r.status === 302 && r.headers.get('location').startsWith('/invite/'), 'invite link cannot be reused');
  {
    const r2 = await admin.post('/admin/customers/new', { name: 'Test Two', business_name: 'Test Two Ltd', email: 'two@cafe.test' }, '/admin/customers/new');
    const inv2 = /value="(http[^"]+\/invite\/[^"]+)"/.exec(r2.text_)[1].replace(/^https?:\/\/[^/]+/, '');
    const adm2 = new Client();
    await adm2.req('/login', { method: 'POST', form: { email: 'admin@test.co.uk', password: 'correct horse battery' } });
    ok((await adm2.req('/admin')).status === 200, 'second admin browser signed in');
    const g2 = await adm2.req(inv2);
    ok(g2.status === 200, 'admin can open an invite link while signed in');
    const p2 = await adm2.req(inv2, { method: 'POST', form: { password: 'another long password' } });
    ok(p2.status === 302 && p2.headers.get('location') === '/app', 'invite works in a browser already signed in as admin');
    const ev = await new Client().req(inv2.replace(/\/invite\/.*/, '/invite/x'), { method: 'POST', headers: { origin: 'https://evil.example' }, form: { password: 'another long password' } });
    ok(ev.status === 403, 'sign-in forms still reject other websites');
  }
  const custId = db.prepare("SELECT id FROM users WHERE email='sam@cafe.test'").get().id;
  {
    const f = await new Client().req('/forgot', { method: 'POST', form: { email: ' Sam@Cafe.test ' } });
    ok(f.status === 302 && f.headers.get('location') === '/forgot?sent=1', 'forgot password responds straight away');
    const fg = await new Client().req('/forgot?sent=1');
    ok(fg.text_.includes('Check your email') && !fg.text_.includes('name="email"'), 'forgot password shows a clear "check your email" screen');
    ok(db.prepare("SELECT COUNT(*) n FROM tokens t JOIN users u ON u.id=t.user_id WHERE u.email='sam@cafe.test' AND t.kind='reset'").get().n === 1, 'reset link created for the account (email matched ignoring case and spaces)');
  }
  r = await cust.req('/app');
  ok(r.status === 200 && r.text_.includes('No tags yet'), 'brand-new customer with no tags can open their dashboard');
  r = await admin.req(`/admin/customers/${custId}`);
  ok(r.status === 200, 'admin can open a customer with no tags');

  r = await cust.post('/app/claim', { code: tags[0].code, claim: 'WRONG-CODE' }, '/app/claim');
  ok(r.headers.get('location').includes('err='), 'wrong activation code rejected');
  r = await cust.post('/app/claim', { code: tags[0].code.toLowerCase(), claim: tags[0].claim_code.toLowerCase() }, '/app/claim');
  ok(r.headers.get('location') === `/app/tags/${tags[0].id}?ok=Tag%20activated!%20Now%20choose%20where%20it%20should%20go.`, 'customer activates tag (case-insensitive)');

  console.log('Pages & destinations');
  r = await cust.post('/app/pages/new', { template: 'reviews', name: 'Reviews' }, '/app/pages/new');
  const pageId = parseInt(r.headers.get('location').split('/').pop());
  r = await cust.post(`/app/pages/${pageId}`, { page_name: 'Reviews', business: 'The Corner Café', google_url: 'javascript:alert(1)' }, `/app/pages/${pageId}`);
  ok(r.status === 400, 'unsafe review link rejected');
  r = await cust.post(`/app/pages/${pageId}`, { page_name: 'Reviews', business: 'The <Corner> Café', message: 'Thanks!', google_url: 'https://g.page/r/test/review', tripadvisor_url: 'www.tripadvisor.co.uk/UserReviewEdit-g1-d2', accent: '#F7F472' }, `/app/pages/${pageId}`);
  ok(r.status === 302, 'review page saved');
  r = await cust.post(`/app/tags/${tags[0].id}`, { label: 'Table 4', enabled: '1' }, `/app/tags/${tags[0].id}`);
  ok(r.status === 302 && db.prepare('SELECT label FROM tags WHERE id=?').get(tags[0].id).label === 'Table 4', 'tag renamed from the tag screen');
  r = await cust.post(`/app/pages/${pageId}/tags`, { tag: String(tags[0].id) }, `/app/pages/${pageId}`);
  ok(r.status === 302 && db.prepare('SELECT page_id FROM tags WHERE id=?').get(tags[0].id).page_id === pageId, 'tag pointed at review page from the page');

  console.log('Billing & freezing');
  r = await cust.req(`/t/${tags[0].code}`);
  ok(r.text_.includes('Temporarily unavailable'), 'no subscription → tag shows unavailable page');
  db.prepare("UPDATE users SET stripe_customer_id='cus_test' WHERE id=?").run(custId);
  const hook = async (type, obj, id = 'evt_' + Math.random().toString(36).slice(2)) => {
    const payload = JSON.stringify({ id, type, data: { object: obj } });
    const sig = stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_test' });
    return fetch(base + '/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': sig }, body: payload });
  };
  const sub = (status, endSec) => ({ id: 'sub_1', object: 'subscription', customer: 'cus_test', status, items: { data: [{ current_period_end: endSec, price: { id: 'price_m' } }] } });
  const bad = await fetch(base + '/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=bad' }, body: '{}' });
  ok(bad.status === 400, 'webhook with bad signature rejected');
  const future = Math.floor(Date.now() / 1000) + 30 * 86400;
  r = await hook('customer.subscription.updated', sub('active', future), 'evt_same');
  ok(r.status === 200 && db.prepare('SELECT subscription_status s, plan_name p FROM users WHERE id=?').get(custId).s === 'active', 'signed webhook activates subscription');
  r = await hook('customer.subscription.updated', sub('active', future), 'evt_same');
  ok((await r.json()).duplicate === true, 'duplicate webhook ignored');
  const visitor = new Client();
  r = await visitor.req(`/t/${tags[0].code}`);
  ok(r.status === 200 && r.text_.includes('Review us on Google') && r.text_.includes('The &lt;Corner&gt; Café'), 'paid → tap opens review page (content escaped)');
  r = await visitor.req(`/t/${tags[0].code}`, { headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 14)' } });
  await visitor.req(`/t/${tags[0].code}`, { headers: { 'user-agent': 'facebookexternalhit/1.1' } });
  ok(db.prepare('SELECT COUNT(*) n FROM taps WHERE tag_id=?').get(tags[0].id).n === 2, 'taps logged, link-preview bots ignored');
  r = await cust.req(`/t/${tags[0].code}`); await admin.req(`/t/${tags[0].code}`);
  ok(r.status === 200 && db.prepare('SELECT COUNT(*) n FROM taps WHERE tag_id=?').get(tags[0].id).n === 2, "the owner's and admin's own visits aren't counted");
  const pid = db.prepare('SELECT public_id FROM pages WHERE id=?').get(pageId).public_id;
  r = await visitor.req(`/go/${pid}/google?t=${tags[0].code}`);
  ok(r.status === 302 && r.headers.get('location') === 'https://g.page/r/test/review', 'review button redirects to Google');
  ok(db.prepare("SELECT COUNT(*) n FROM clicks WHERE target='google' AND tag_id=?").get(tags[0].id).n === 1, 'review click tracked against the tag');
  r = await visitor.req(`/go/${pid}/evil`);
  ok(r.headers.get('location') === `/p/${pid}`, 'unknown click target cannot redirect elsewhere');

  await hook('customer.subscription.updated', sub('past_due', Math.floor(Date.now() / 1000) - 2 * 86400));
  r = await cust.req(`/t/${tags[0].code}`);
  ok(r.text_.includes('Review us on Google'), 'payment overdue 2 days → still works (grace period)');
  await hook('customer.subscription.updated', sub('past_due', Math.floor(Date.now() / 1000) - 10 * 86400));
  r = await cust.req(`/t/${tags[0].code}`);
  ok(r.text_.includes('Temporarily unavailable'), 'overdue past grace period → frozen automatically');
  await hook('customer.subscription.deleted', sub('canceled', future));
  r = await cust.req('/app');
  ok(r.text_.includes('subscription is unpaid'), 'customer sees unpaid banner');
  await hook('customer.subscription.updated', sub('active', future));

  r = await admin.post(`/admin/customers/${custId}/status`, { status: 'frozen', reason: 'Testing' }, `/admin/customers/${custId}`);
  r = await cust.req(`/t/${tags[0].code}`);
  ok(r.text_.includes('Temporarily unavailable'), 'admin freeze → tag unavailable');
  r = await cust.req('/app');
  ok(r.text_.includes('Reason: Testing'), 'frozen customer sees reason');
  await admin.post(`/admin/customers/${custId}/status`, { status: 'active' }, `/admin/customers/${custId}`);
  r = await cust.req(`/t/${tags[0].code}`);
  ok(r.text_.includes('Review us on Google'), 'admin reactivate → tag works again');

  console.log('Reviews & dashboards');
  // review history (as written by the automatic Google sync)
  const srcId = db.prepare("INSERT INTO review_sources (user_id, platform, external_id, label) VALUES (?, 'google', '', 'Main')").run(custId).lastInsertRowid;
  db.prepare('INSERT INTO review_snapshots (source_id, ts, count) VALUES (?,?,?)').run(srcId, Date.now() - 35 * 864e5, 120);
  db.prepare('INSERT INTO review_snapshots (source_id, ts, rating, count) VALUES (?,?,?,?)').run(srcId, Date.now(), 4.7, 134);
  r = await cust.req('/app');
  ok(r.status === 200 && r.text_.includes('+14') && r.text_.includes('Table 4'), 'customer dashboard shows +14 new reviews and per-tag taps');
  for (const p of ['/app/tags', '/app/pages', `/app/pages/${pageId}`, '/app/reviews', '/app/billing', '/app/account', `/p/${pid}`]) {
    r = await cust.req(p); ok(r.status === 200, `customer page ${p} renders`);
  }
  for (const p of ['/admin', '/admin/customers', '/admin/customers?f=live', `/admin/customers/${custId}`, '/admin/tags', `/admin/tags/${tags[0].id}`, '/admin/audit']) {
    r = await admin.req(p); ok(r.status === 200, `admin page ${p.split('?')[0]} renders`);
  }
  r = await cust.req('/admin');
  ok(r.status === 404, 'customers cannot open the admin portal');
  r = await cust.req('/admin/pages');
  ok(r.status === 404, 'customers cannot open the admin pages list');
  r = await admin.req('/admin');
  ok(r.text_.includes('href="/admin/pages"') && r.text_.includes('Preview customer portal'), 'admin menu has Pages and the renamed customer preview link');
  r = await admin.req('/admin/pages');
  ok(r.status === 200 && r.text_.includes(`/admin/customers/${custId}/pages/${pageId}`), 'admin pages list shows customer pages with an edit link');
  r = await admin.post('/app/pages/new', { template: 'card', name: 'Admin-made card' }, '/app/pages/new');
  const strayId = parseInt(r.headers.get('location').split('/').pop());
  r = await admin.req('/admin/pages?f=admin');
  ok(r.text_.includes('Admin-made card') && r.text_.includes('Admin:'), 'pages made under an admin login are flagged as not with a customer');
  r = await admin.post(`/admin/pages/${strayId}/move`, { user_id: String(custId) }, '/admin/pages');
  ok(r.status === 302 && db.prepare('SELECT user_id FROM pages WHERE id=?').get(strayId).user_id === custId, 'admin can move a page to a customer');
  r = await cust.req('/app/pages');
  ok(r.text_.includes('Admin-made card'), 'moved page shows in the customer portal');
  r = await admin.post(`/admin/pages/${strayId}/move`, { user_id: String(db.prepare("SELECT id FROM users WHERE role='admin'").get().id) }, '/admin/pages');
  ok(db.prepare('SELECT user_id FROM pages WHERE id=?').get(strayId).user_id === custId, 'pages can only be moved to customers');
  db.prepare('DELETE FROM pages WHERE id=?').run(strayId);

  console.log('Google Business Profile connection');
  r = await cust.post('/app/google/connect', {}, '/app/reviews');
  const authUrl = new URL(r.headers.get('location'));
  ok(r.status === 303 && authUrl.host === 'accounts.google.com' && authUrl.searchParams.get('access_type') === 'offline', 'Connect Google sends owner to Google sign-in');
  const state = authUrl.searchParams.get('state');
  r = await cust.req(`/app/google/callback?code=good&state=forged`);
  ok(r.headers.get('location').includes('expired'), 'forged OAuth state rejected');
  r = await cust.req(`/app/google/callback?code=good&state=${encodeURIComponent(state)}`);
  ok(r.headers.get('location') === '/app/reviews/google', 'Google callback stores connection');
  const stored = db.prepare('SELECT refresh_token FROM google_accounts WHERE user_id=?').get(custId).refresh_token;
  ok(!stored.includes('rt-secret-value'), 'Google refresh token is encrypted in the database');
  r = await cust.req(`/app/google/callback?code=good&state=${encodeURIComponent(state)}`);
  ok(r.headers.get('location').includes('expired'), 'OAuth state cannot be reused');
  r = await cust.req('/app/reviews/google');
  ok(r.text_.includes('The Corner Café') && r.text_.includes('Belfast'), 'owner sees their Google locations');
  r = await cust.post('/app/reviews/google', { loc: 'accounts/111/locations/222' }, '/app/reviews/google');
  const gsrc = db.prepare("SELECT * FROM review_sources WHERE user_id=? AND external_id='accounts/111/locations/222'").get(custId);
  ok(gsrc && gsrc.id === srcId, 'existing manual Google history carries on into the connected location');
  ok(db.prepare('SELECT count FROM review_snapshots WHERE source_id=? ORDER BY ts DESC LIMIT 1').get(gsrc.id).count === 212, 'review count fetched from Google on connect');
  r = await cust.post('/app/reviews/google', { loc: 'accounts/999/locations/1' }, '/app/reviews/google');
  ok(!db.prepare("SELECT 1 FROM review_sources WHERE external_id='accounts/999/locations/1'").get(), "can't track a location the Google account doesn't manage");
  google.reviews = 215;
  db.prepare('UPDATE review_sources SET last_checked_at=? WHERE id=?').run(Date.now() - 25 * 36e5, gsrc.id);
  await require('../src/reviews').refreshDue();
  ok(db.prepare('SELECT count FROM review_snapshots WHERE source_id=? ORDER BY ts DESC LIMIT 1').get(gsrc.id).count === 215, 'daily sync picks up new reviews');
  google.failRefresh = true;
  await cust.post(`/app/reviews/${gsrc.id}/refresh`, {}, '/app/reviews');
  ok(/reconnect/i.test(db.prepare('SELECT last_error FROM review_sources WHERE id=?').get(gsrc.id).last_error), 'expired Google access is recorded');
  google.failRefresh = false;
  r = await cust.req('/app/reviews');
  ok(!r.text_.includes('action="/app/reviews/google-link"') && r.text_.includes('/app/google/connect'), 'Google link box is hidden until a Google key is set');
  {
    const cfg = require('../src/config');
    cfg.GOOGLE_PLACES_API_KEY = 'places-key';
    r = await cust.req('/app/reviews');
    ok(r.text_.includes('action="/app/reviews/google-link"'), 'Google link box appears once a Google key is set');
    ok(/data-gfind-connect/.test(r.text_) && r.text_.includes('Search for your business') && r.text_.includes('Or paste your Google Maps link instead'), 'Reviews screen offers a business search, with paste as a fallback');
    cfg.GOOGLE_PLACES_API_KEY = '';
    const ta = cfg.TRIPADVISOR_API_KEY; cfg.TRIPADVISOR_API_KEY = '';
    r = await cust.req('/app/reviews');
    ok(r.status === 302 && r.headers.get('location') === '/app', 'Reviews page is hidden when no review keys are set');
    r = await cust.req('/app');
    ok(r.status === 200 && !r.text_.includes('href="/app/reviews"') && !r.text_.includes('Review clicks by site'), 'dashboard drops Reviews from the menu and hides review clicks by site');
    ok(!r.text_.includes('Phones used'), 'dashboard hides phones used');
    {
      const navs = (r.text_.match(/<div class="navs">([\s\S]*?)<\/div>/) || [])[1] || '', cog = (r.text_.match(/<details class="cog[\s\S]*?<\/details>/) || [])[0] || '';
      ok(['/app/billing', '/app/account'].every(h => !navs.includes(`href="${h}"`) && cog.includes(`href="${h}"`)), 'Billing and Account sit under the settings cog, not the main menu');
      ok(!navs.includes('href="/app/guides"') && cog.includes('href="/app/guides"') && cog.includes('>Help<'), 'Help sits under the settings cog');
    }
    r = await cust.req('/app/guides');
    ok(!r.text_.includes('Connect Google and Tripadvisor'), 'review guide hidden when reviews are off');
    r = await cust.req('/app/guides/getting-started');
    ok(r.status === 200 && !r.text_.includes('Connect your reviews'), 'getting-started skips the reviews step when reviews are off');
    r = await cust.req('/app/guides/connect-your-reviews');
    ok(r.status === 404, 'review guide link is a 404 when reviews are off');
    cfg.TRIPADVISOR_API_KEY = ta;
  }
  { const cfg = require('../src/config'); const id = cfg.GOOGLE_CLIENT_ID; cfg.GOOGLE_CLIENT_ID = ''; const r2 = await cust.req('/app/reviews'); cfg.GOOGLE_CLIENT_ID = id;
    ok(!r2.text_.includes('/app/google/connect') && !/coming soon/i.test(r2.text_), 'growth section stays hidden until Google access is set up'); }
  r = await cust.post('/app/google/disconnect', {}, '/app/reviews');
  ok(google.revoked && !db.prepare('SELECT 1 FROM google_accounts WHERE user_id=?').get(custId) && db.prepare('SELECT COUNT(*) n FROM review_snapshots WHERE source_id=?').get(gsrc.id).n >= 3, 'disconnect revokes access and keeps history');

  console.log('Admin builds pages for a customer');
  r = await admin.post(`/admin/customers/${custId}/pages/new`, { template: 'card', name: "Sam's card" }, `/admin/customers/${custId}/pages/new`);
  const apId = parseInt(r.headers.get('location').split('/').pop());
  ok(r.status === 302 && db.prepare('SELECT user_id FROM pages WHERE id=?').get(apId).user_id === custId, 'admin creates a contact card owned by the customer');
  r = await admin.req(`/admin/customers/${custId}/pages/${apId}`);
  const tok = /name="_csrf" value="([^"]+)"/.exec(r.text_)[1];
  r = await admin.req(`/admin/customers/${custId}/pages/${apId}`, { method: 'POST', form: { _csrf: tok, page_name: "Sam's card", name: 'Sam Kelly', email: 'bad-email' } });
  ok(r.status === 400, 'admin page editor validates input');
  const fd = new URLSearchParams({ _csrf: tok, page_name: "Sam's card", name: 'Sam Kelly', title: 'Owner', company: 'The Corner Café', phone: '+44 28 9000 0001' });
  r = await admin.req(`/admin/customers/${custId}/pages/${apId}`, { method: 'POST', form: Object.fromEntries(fd) });
  const saved = db.prepare('SELECT * FROM pages WHERE id=?').get(apId);
  ok(JSON.parse(saved.data).title === 'Owner' && JSON.parse(saved.data).name === 'Sam Kelly' && saved.name === "Sam's card", 'admin edits the card; page name and person name stay separate');
  r = await admin.post(`/admin/customers/${custId}/pages/${apId}/tags`, { tag: String(tags[0].id) }, `/admin/customers/${custId}/pages/${apId}`);
  const t0 = db.prepare('SELECT * FROM tags WHERE id=?').get(tags[0].id);
  ok(t0.mode === 'page' && t0.page_id === apId, 'admin points the customer\'s tag at the new card');
  r = await cust.req(`/t/${tags[0].code}`);
  ok(r.text_.includes('Save contact') && r.text_.includes('Owner'), 'tapping the tag opens the card the admin built');
  r = await cust.req('/app/pages');
  ok(r.text_.includes("Sam&#39;s card"), 'customer sees the admin-built page in their portal');
  r = await admin.req(`/admin/customers/${custId}`);
  ok(r.text_.includes('Their pages') && r.text_.includes('Their tags'), 'customer page lists their pages and tags for the admin');
  const otherId = db.prepare("SELECT id FROM users WHERE email='admin@test.co.uk'").get().id;
  r = await admin.req(`/admin/customers/${otherId}/pages/${apId}`);
  ok(r.status === 404, 'page can only be edited under the customer who owns it');
  await admin.post(`/admin/customers/${custId}/pages/${apId}/tags`, { tag: '' }, `/admin/customers/${custId}/pages/${apId}`);
  await cust.post(`/app/pages/${pageId}/tags`, { tag: String(tags[0].id) }, `/app/pages/${pageId}`);

  console.log('Themes');
  await cust.post(`/app/pages/${pageId}`, { page_name: 'Reviews', business: 'The Corner Café', google_url: 'https://g.page/r/test/review', theme: 'midnight', accent: '#FF6B4A' }, `/app/pages/${pageId}`);
  r = await cust.req(`/t/${tags[0].code}`);
  ok(r.text_.includes('--bg:#0F0F10') && r.text_.includes('--btn:#FF6B4A'), 'chosen theme and accent colour apply to the live page');
  await cust.post(`/app/pages/${pageId}`, { page_name: 'Reviews', business: 'The Corner Café', google_url: 'https://g.page/r/test/review', theme: '</style><script>', accent: 'red' }, `/app/pages/${pageId}`);
  r = await cust.req(`/t/${tags[0].code}`);
  ok(r.text_.includes('--bg:#F7F6EF') && !r.text_.includes('</style><script>'), 'unknown theme or colour falls back safely');
  r = await cust.req(`/app/pages/${pageId}`);
  ok((r.text_.match(/name="theme"/g) || []).length === 5, 'editor offers 5 themes');

  console.log('Tripadvisor live stats');
  r = await cust.post('/app/reviews/tripadvisor', { link: 'https://www.tripadvisor.co.uk/something-else' }, '/app/reviews');
  ok(r.headers.get('location').includes('err='), 'non-Tripadvisor link rejected');
  r = await cust.post('/app/reviews/tripadvisor', { link: 'https://www.tripadvisor.co.uk/Restaurant_Review-g186470-d1234567-Reviews-The_Corner_Cafe-Belfast.html' }, '/app/reviews');
  const taSrc = db.prepare("SELECT * FROM review_sources WHERE user_id=? AND platform='tripadvisor'").get(custId);
  ok(taSrc && taSrc.external_id === '1234567', 'Tripadvisor listing ID taken from the pasted link');
  r = await cust.req('/app');
  ok(!r.text_.includes('Live from Tripadvisor') && r.text_.includes('Google reviews'), 'dashboard review numbers are Google only for now');
  r = await cust.req('/app/reviews');
  ok(/117<\/b> reviews/.test(r.text_), 'Tripadvisor rating and count still show on the Reviews screen');
  ok(db.prepare('SELECT COUNT(*) n FROM review_snapshots WHERE source_id=?').get(taSrc.id).n === 0, 'Tripadvisor numbers are never stored');
  r = await cust.req('/app/reviews');
  ok(!r.text_.includes('Add reading') && !r.text_.includes('Total reviews'), 'no manual review entry anywhere');
  r = await cust.post('/app/reviews/tripadvisor', { link: '1234567' }, '/app/reviews');
  ok(r.headers.get('location').includes('already'), "same listing can't be added twice");

  console.log('Design from the tag screen');
  r = await cust.req(`/app/tags/${tags[0].id}`);
  ok(!r.text_.includes('name="theme"') && r.text_.includes(`href="/app/pages/${pageId}"`) && r.text_.includes('Taps · last 30 days'), 'tag screen leads with its numbers and sends design changes to the page editor');
  r = await cust.post(`/app/pages/${pageId}/style`, { theme: 'warm', accent: '#2E7D5B', ret: `/app/tags/${tags[0].id}` }, `/app/tags/${tags[0].id}`);
  ok(r.headers.get('location').startsWith(`/app/tags/${tags[0].id}`) && JSON.parse(db.prepare('SELECT data FROM pages WHERE id=?').get(pageId).data).theme === 'warm', 'theme changed from the tag screen and returns there');
  r = await cust.post(`/app/pages/${pageId}/style`, { theme: 'clean', ret: 'https://evil.example/' }, `/app/tags/${tags[0].id}`);
  ok(r.headers.get('location').startsWith(`/app/pages/${pageId}`), 'unsafe return address ignored');
  // URL tag -> branded page
  db.prepare("UPDATE tags SET user_id=?, mode='url', target_url='https://g.page/r/abc/review', page_id=NULL WHERE id=?").run(custId, tags[1].id);
  r = await cust.req(`/app/tags/${tags[1].id}`);
  ok(r.text_.includes('g.page/r/abc/review') && !r.text_.includes('name="theme"') && !r.text_.includes('name="target_url"'), 'tag screen shows where an old web-address tag goes but has no destination form');
  r = await cust.post(`/app/tags/${tags[1].id}/design-page`, { template: 'from_link', theme: 'warm', accent: '#2E7D5B' }, `/app/tags/${tags[1].id}`);
  const t1 = db.prepare('SELECT * FROM tags WHERE id=?').get(tags[1].id);
  const newPg = db.prepare('SELECT * FROM pages WHERE id=?').get(t1.page_id);
  ok(t1.mode === 'page' && newPg.template === 'reviews' && JSON.parse(newPg.data).google_url === 'https://g.page/r/abc/review' && JSON.parse(newPg.data).theme === 'warm', 'converted to a review page with the same Google link and chosen theme');
  // brand-new tag with no destination
  db.prepare("UPDATE tags SET user_id=?, mode='url', target_url='', page_id=NULL WHERE id=?").run(custId, tags[2].id);
  r = await cust.req(`/app/tags/${tags[2].id}`);
  ok(r.text_.includes(`href="/app/pages/new?tag=${tags[2].id}"`) && r.text_.includes('Nothing yet'), 'a tag with nothing set up points to Pages to choose what it opens');
  {
    const anyPage = db.prepare('SELECT id, name FROM pages WHERE user_id=? LIMIT 1').get(custId);
    ok(r.text_.includes(`action="/app/tags/${tags[2].id}/opens"`) && r.text_.includes(`<option value="${anyPage.id}"`), 'tag screen lets you choose one of your pages');
    let q = await cust.post(`/app/tags/${tags[2].id}/opens`, { page_id: String(anyPage.id) }, `/app/tags/${tags[2].id}`);
    const tt = db.prepare('SELECT mode, page_id FROM tags WHERE id=?').get(tags[2].id);
    ok(q.status === 302 && tt.mode === 'page' && tt.page_id === anyPage.id, 'choosing a page on the tag screen points the tag at it');
    const other = db.prepare("SELECT id FROM pages WHERE user_id<>? LIMIT 1").get(custId);
    if (other) { await cust.post(`/app/tags/${tags[2].id}/opens`, { page_id: String(other.id) }, `/app/tags/${tags[2].id}`); ok(db.prepare('SELECT page_id FROM tags WHERE id=?').get(tags[2].id).page_id === anyPage.id, "can't point a tag at someone else's page"); }
    db.prepare("UPDATE tags SET mode='url', target_url='', page_id=NULL WHERE id=?").run(tags[2].id);
  }
  r = await cust.req(`/app/pages/new?tag=${tags[2].id}`);
  ok(r.text_.includes(`name="tag" value="${tags[2].id}"`), 'new page remembers which tag it is for');
  r = await cust.post('/app/pages/new', { template: 'guide', name: 'Guest guide', tag: String(tags[2].id) }, `/app/pages/new?tag=${tags[2].id}`);
  const t2 = db.prepare('SELECT * FROM tags WHERE id=?').get(tags[2].id), p2 = db.prepare('SELECT * FROM pages WHERE id=?').get(t2.page_id);
  ok(t2.mode === 'page' && p2 && p2.template === 'guide', 'creating a page from a tag points that tag at it');
  {
    const PGm = require('../src/pages');
    const g = PGm.parseForm('guide', { property: 'Sea View', google_url: 'https://g.page/r/xyz/review', tripadvisor_url: 'https://www.tripadvisor.co.uk/x' });
    ok(!g.errors.length && g.data.google_url === 'https://g.page/r/xyz/review', 'guest guide accepts Google and Tripadvisor review links');
    const gp = { ...p2, data: JSON.stringify(g.data) };
    const out = PGm.renderPage(gp, { tagCode: 'ABC' });
    ok(out.includes('Enjoyed your stay?') && out.includes(`/go/${p2.public_id}/google?t=ABC`) && out.includes('Review us on Tripadvisor'), 'guest guide shows review buttons that are tracked');
    ok(PGm.clickTarget(gp, 'google') === 'https://g.page/r/xyz/review' && PGm.clickTarget(gp, 'tripadvisor') === 'https://www.tripadvisor.co.uk/x', 'guest guide review clicks go to the right site');
    ok(!PGm.renderPage({ ...p2, data: JSON.stringify({ property: 'Sea View' }) }).includes('Enjoyed your stay?'), 'guest guide hides the review card when no links are set');
    const lk = PGm.parseForm('links', { title: 'Willow & Crumb', links: [{ label: 'Menu', url: 'https://example.com/menu' }], wifi_name: 'Willow-Guest', wifi_password: 'crumbs2026' });
    const lo = PGm.renderPage({ ...p2, template: 'links', data: JSON.stringify(lk.data) });
    ok(!lk.errors.length && lo.includes('Willow-Guest') && lo.includes('data-copytext="crumbs2026"'), 'links page can show Wi-Fi with a Copy button');
    const rv = PGm.parseForm('reviews', { business: 'Café', google_url: 'https://g.page/r/xyz/review', wifi_password: 'latte' });
    ok(PGm.renderPage({ ...p2, template: 'reviews', data: JSON.stringify(rv.data) }).includes('data-copytext="latte"'), 'review page can show Wi-Fi');
    ok(!PGm.renderPage({ ...p2, template: 'links', data: JSON.stringify({ title: 'X', links: [] }) }).includes('<h2>Wi-Fi</h2>'), 'Wi-Fi box hidden when blank');
    { const sf = String(PGm.editorFields('reviews', { socials: { instagram: 'https://instagram.com/x' } }));
      ok(sf.includes('data-soc-add') && (sf.match(/name="socials\[\w+\]"/g) || []).length === PGm.SOCIALS.length && /data-soc="instagram" >/.test(sf) && /data-soc="tiktok" hidden/.test(sf), 'social links show only the ones added, with an Add a social link menu for the rest'); }
    { const e0 = String(PGm.editorFields('reviews', {})), e1 = String(PGm.editorFields('reviews', { other_label: 'Gifts', other_url: 'https://x.test' }));
      ok(!/name="buttons\[\d+\]\[label\]"/.test(e0) && e0.includes('data-rep-add') && e0.includes('buttons[__i__][url]') && e0.includes('data-max="5"'), 'no extra buttons until "+ Add a button", up to 5');
      ok((e1.match(/name="buttons\[\d+\]\[label\]"/g) || []).length === 1 && e1.includes('value="Gifts"') && e1.includes('data-rep-up') && e1.includes('data-rep-down'), 'a page saved with one extra button shows it, with move up and down'); }
    { const mk = n => Object.fromEntries([...Array(n)].map((_, i) => [i, { label: 'B' + i, url: 'https://b' + i + '.test' }]));
      const r5 = PGm.parseForm('reviews', { business: 'X', google_url: 'https://g.page/r/x/review', buttons: mk(5) });
      ok(!r5.errors.length && r5.data.buttons.length === 5 && r5.data.other_label === 'B0', 'review page takes 5 extra buttons');
      ok(PGm.parseForm('reviews', { business: 'X', google_url: 'https://g.page/r/x/review', buttons: mk(6) }).errors.some(e => /up to 5/.test(e)), 'but not 6');
      ok(!PGm.parseForm('reviews', { business: 'X', buttons: { 0: { label: 'Book', url: 'https://book.test' } } }).errors.length, 'extra buttons alone are enough for a review page');
      ok(PGm.parseForm('reviews', { business: 'X', google_url: 'https://g.page/r/x/review', buttons: { 0: { label: '', url: '' } } }).data.buttons.length === 0, 'an emptied button row is just dropped');
      const html5 = PGm.renderPage({ ...p2, template: 'reviews', public_id: 'rv5', data: JSON.stringify(r5.data) });
      ok([0, 1, 2, 3, 4].every(i => html5.includes('>B' + i + '</a>')) && html5.indexOf('>B3<') < html5.indexOf('>B4<') && html5.includes('/go/rv5/extra"') && html5.includes('/go/rv5/extra-4"'), 'all 5 show, in order, each with its own link');
      const pg = { template: 'reviews', data: JSON.stringify(r5.data) };
      ok(PGm.clickTarget(pg, 'extra') === 'https://b0.test/' && PGm.clickTarget(pg, 'extra-3') === 'https://b3.test/' && PGm.clickTarget(pg, 'extra-5') === null, 'each extra button goes to its own link');
      const old = { template: 'reviews', data: JSON.stringify({ business: 'X', other_label: 'Old', other_url: 'https://old.test' }) };
      ok(PGm.clickTarget(old, 'extra') === 'https://old.test' && PGm.clickTarget(old, 'other') === 'https://old.test' && PGm.renderPage({ ...p2, ...old }).includes('>Old</a>'), 'pages saved with the old single button still work'); }
    ok(PGm.editorFields('links', {}).toString().includes('name="wifi_password"') && PGm.editorFields('reviews', {}).toString().includes('name="wifi_name"'), 'links and review editors have Wi-Fi fields');
    ok(PGm.renderPage({ ...p2, data: JSON.stringify({ property: 'Sea View', wifi_name: 'SeaNet' }) }).includes('SeaNet'), 'guest guide still shows Wi-Fi');
    const ge = String(PGm.editorFields('guide', { property: 'X', sections: [{ title: 'Bins', body: 'Tuesday' }] }));
    ok((ge.match(/name="sections\[\d+\]\[title\]"/g) || []).length === 1 && ge.includes('data-rep-add') && ge.includes('sections[__i__][title]'), 'guide editor shows only saved sections, with an Add section button');
    const le = String(PGm.editorFields('links', { title: 'X', links: [{ label: 'Menu', url: 'https://example.com' }, { label: 'Book', url: 'https://example.com/b' }] }));
    ok((le.match(/name="links\[\d+\]\[label\]"/g) || []).length === 2 && le.includes('+ Add button'), 'links editor shows only saved buttons, with an Add button');
    ok((String(PGm.editorFields('links', { title: 'X' })).match(/name="links\[\d+\]\[label\]"/g) || []).length === 1, 'new links page starts with one empty button');
    const gap = PGm.parseForm('links', { title: 'X', links: { 0: { label: 'A', url: 'https://a.example' }, 3: { label: 'B', url: 'https://b.example' } } });
    ok(gap.data.links.length === 2 && gap.data.links[1].label === 'B', 'removing a button in the middle still saves the rest in order');
  }
  r = await cust.req(`/app/tags/${tags[2].id}`);
  ok(r.text_.includes(`href="/app/pages/${t2.page_id}"`) && r.text_.includes('Edit page'), 'after creating, the tag links to its page for theme and logo');
  r = await admin.req(`/admin/tags/${tags[1].id}`);
  ok(r.text_.includes('What it opens') && r.text_.includes(`/admin/customers/${custId}/pages/${newPg.id}`) && !r.text_.includes('name="target_url"') && !r.text_.includes('name="theme"'), 'admin tag screen shows what it opens and links to the page editor');
  r = await admin.post(`/admin/customers/${custId}/pages/${newPg.id}/style`, { theme: 'midnight', accent: '#FF6B4A', ret: `/admin/tags/${tags[1].id}` }, `/admin/tags/${tags[1].id}`);
  ok(JSON.parse(db.prepare('SELECT data FROM pages WHERE id=?').get(newPg.id).data).theme === 'midnight', 'admin page style route still works');

  console.log('Logo colour matching');
  {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const tok = await cust.csrf(`/app/tags/${tags[0].id}`);
    const fd = new FormData();
    fd.append('use_colours', '1'); fd.append('logo_accent', '#2e7d5b'); fd.append('logo_theme', 'bold'); fd.append('logo_light', '');
    fd.append('logo', new Blob([png], { type: 'image/png' }), 'logo.png');
    const res = await fetch(base + `/app/pages/${pageId}/logo?_csrf=${encodeURIComponent(tok)}&ret=${encodeURIComponent('/app/tags/' + tags[0].id)}`, { method: 'POST', headers: { cookie: cust.cookie }, body: fd, redirect: 'manual' });
    const pd = JSON.parse(db.prepare('SELECT data FROM pages WHERE id=?').get(pageId).data);
    ok(res.status === 302 && res.headers.get('location').startsWith(`/app/tags/${tags[0].id}`) && pd.accent === '#2E7D5B' && pd.theme === 'bold', 'uploading a logo matches the page colours and theme to it');
    const fd2 = new FormData(); fd2.append('logo_accent', '#000000'); fd2.append('logo_theme', 'clean');
    fd2.append('logo', new Blob([png], { type: 'image/png' }), 'logo.png');
    await fetch(base + `/app/pages/${pageId}/logo?_csrf=${encodeURIComponent(tok)}`, { method: 'POST', headers: { cookie: cust.cookie }, body: fd2, redirect: 'manual' });
    ok(JSON.parse(db.prepare('SELECT data FROM pages WHERE id=?').get(pageId).data).theme === 'bold', 'unticking "match" leaves the design alone');
    r = await cust.req(`/app/pages/${pageId}`);
    ok(r.text_.includes('Suggested from your logo'), 'theme picker offers suggestions once a logo exists');
  }

  console.log('Tag search when assigning');
  r = await admin.post('/admin/tags/generate', { count: 2, product: 'Table tag', batch: 'PICK' }, '/admin/tags');
  const pick = db.prepare("SELECT code FROM tags WHERE batch='PICK'").all().map(x => x.code);
  r = await admin.req(`/admin/customers/${custId}`);
  ok(r.text_.includes('data-filter') && r.text_.includes(`value="${pick[0]}"`), 'assign card has a searchable list of unassigned tags');
  const tk = /name="_csrf" value="([^"]+)"/.exec(r.text_)[1];
  const body = new URLSearchParams([['_csrf', tk], ['tag_codes', pick[0]], ['tag_codes', pick[1]], ['tags', '']]);
  r = await fetch(base + `/admin/customers/${custId}/assign`, { method: 'POST', headers: { cookie: admin.cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString(), redirect: 'manual' });
  ok(db.prepare("SELECT COUNT(*) n FROM tags WHERE batch='PICK' AND user_id=?").get(custId).n === 2, 'ticked tags are assigned to the customer');
  r = await admin.post(`/admin/customers/${custId}/link`, { kind: 'invite' }, `/admin/customers/${custId}`);
  ok(r.status === 200 && /\/invite\/[\w-]{20,}/.test(r.text_), 'admin can create a fresh invite link for a customer');

  console.log('Isolation');
  const other = new Client();
  await other.req('/signup', { method: 'POST', form: { name: 'Other', business_name: 'Other Ltd', email: 'other@test.co.uk', password: 'another long password', terms: '1' } });
  r = await other.req(`/app/tags/${tags[0].id}`);
  ok(r.status === 404, "another customer can't open someone else's tag");
  r = await other.post('/app/claim', { code: tags[0].code, claim: tags[0].claim_code }, '/app/claim');
  ok(r.headers.get('location').includes('already%20linked'), "can't claim a tag that belongs to someone else");

  console.log('Card page & vCard');
  r = await cust.post('/app/pages/new', { template: 'card', name: 'Card' }, '/app/pages/new');
  const cardId = parseInt(r.headers.get('location').split('/').pop());
  await cust.post(`/app/pages/${cardId}`, { page_name: 'Card', name: 'Sam Smith' }, `/app/pages/${cardId}`);
  db.prepare('UPDATE pages SET data=? WHERE id=?').run(JSON.stringify({ name: 'Sam Smith', phone: '+44 28 9000 0000', email: 'sam@cafe.test', company: 'Corner, Café' }), cardId);
  const cpid = db.prepare('SELECT public_id FROM pages WHERE id=?').get(cardId).public_id;
  r = await cust.req(`/p/${cpid}/contact.vcf`);
  ok(r.status === 200 && r.text_.includes('FN:Sam Smith') && r.text_.includes('ORG:Corner\\, Café'), 'vCard download works and escapes commas');
  r = await cust.req(`/p/${cpid}`);
  ok(r.text_.includes('bc-init') && r.text_.includes('>SS<'), 'a card with no photo or logo shows initials');
  {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const tok = await cust.csrf(`/app/pages/${cardId}`);
    const fd = new FormData(); fd.append('logo', new Blob([png], { type: 'image/png' }), 'me.png');
    let res = await fetch(base + `/app/pages/${cardId}/photo?_csrf=${encodeURIComponent(tok)}`, { method: 'POST', headers: { cookie: cust.cookie, accept: 'application/json' }, body: fd });
    let j = await res.json();
    ok(res.status === 200 && j.ok && db.prepare('SELECT photo FROM pages WHERE id=?').get(cardId).photo, 'card photo uploads straight away');
    db.prepare('UPDATE pages SET data=? WHERE id=?').run(JSON.stringify({ name: 'Sam Smith', phone: '+44 7700 900000', phone2: '+44 28 9000 0000', email: 'sam@cafe.test' }), cardId);
    r = await cust.req(`/p/${cpid}`);
    ok(r.text_.includes('bc-photo') && r.text_.includes('Office') && r.text_.includes('tel:+442890000000'), 'card shows the photo and office phone');
    r = await cust.req(`/p/${cpid}/contact.vcf`);
    ok(r.text_.includes('PHOTO;ENCODING=b;TYPE=PNG:') && r.text_.includes('TEL;TYPE=WORK,VOICE:+44 28 9000 0000') && r.text_.split('\r\n').every(l => l.length <= 75), 'saved contact includes the photo and office phone');
    q = await cust.req(`/app/pages/${cardId}`);
    ok(q.text_.includes('data-kind="photo"') && q.text_.includes('name="phone2"'), 'card editor asks for a photo and office phone');
    res = await fetch(base + `/app/pages/${cardId}/photo/remove`, { method: 'POST', headers: { cookie: cust.cookie, accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: tok }) });
    j = await res.json();
    ok(j.ok && !db.prepare('SELECT photo FROM pages WHERE id=?').get(cardId).photo, 'card photo can be removed');
  }

  console.log('Tag sections, types & bulk actions');
  {
    await admin.post('/admin/tags/generate', { count: '3', product: 'Table tag', batch: 'BULKTEST' }, '/admin/tags');
    const bt = db.prepare("SELECT * FROM tags WHERE batch='BULKTEST' ORDER BY id").all();
    ok(bt.length === 3, 'batch of typed tags generated');
    let r2 = await admin.req('/admin/tags?view=stock&type=Table%20tag');
    ok(r2.status === 200 && r2.text_.includes(bt[0].code) && r2.text_.includes('Stock by type'), 'stock view filters by type and shows stock summary');
    r2 = await admin.req('/admin/tags?view=live');
    ok(r2.status === 200 && !r2.text_.includes(bt[0].code), 'live view hides unassigned stock');
    const tk2 = await admin.csrf('/admin/tags');
    const bulk = (action, extra = {}, ids = bt.map(x => x.id)) => admin.req('/admin/tags/bulk', { method: 'POST', body: new URLSearchParams([['_csrf', tk2], ['action', action], ['ret', '/admin/tags?view=stock'], ...Object.entries(extra), ...ids.map(i => ['ids', String(i)])]) });
    r2 = await bulk('type', { ptype: 'Wall tag' });
    ok(db.prepare("SELECT COUNT(*) c FROM tags WHERE batch='BULKTEST' AND product='Wall tag'").get().c === 3, 'bulk change type');
    r2 = await bulk('type', { ptype: 'Nonsense' });
    ok(r2.headers.get('location').includes('err='), 'bulk type rejects unknown types');
    r2 = await bulk('export');
    ok(r2.status === 200 && r2.text_.includes(bt[1].code), 'bulk export CSV');
    r2 = await bulk('assign', { email: 'sam@cafe.test' }, [bt[0].id]);
    ok(db.prepare('SELECT user_id FROM tags WHERE id=?').get(bt[0].id).user_id === custId, 'bulk assign to customer');
    r2 = await bulk('delete');
    ok(db.prepare("SELECT COUNT(*) c FROM tags WHERE batch='BULKTEST'").get().c === 1 && r2.headers.get('location').includes('skipped'), 'bulk delete only removes unused stock');
    r2 = await admin.post(`/admin/tags/${bt[0].id}`, { owner_email: 'sam@cafe.test', label: 'Table 9', product: 'Wall tag', target_url: '', enabled: '1' }, `/admin/tags/${bt[0].id}`);
    ok(db.prepare('SELECT product FROM tags WHERE id=?').get(bt[0].id).product === 'Wall tag', 'tag type editable on the tag screen');
    r2 = await cust.req('/app/tags?view=setup');
    ok(r2.status === 200 && r2.text_.includes(bt[0].code) && r2.text_.includes('Needs setup'), 'customer sees type and needs-setup section');
    r2 = await cust.req('/app/tags?type=Wall%20tag');
    ok(r2.status === 200 && r2.text_.includes(bt[0].code) && !r2.text_.includes(tags[0].code + '<'), 'customer type filter');
    r2 = await admin.req('/admin/tags');
    ok(r2.text_.includes('href="/admin/tags/new"'), 'tags screen has a Create tags button');
    r2 = await admin.req(`/admin/tags/new?customer=${custId}`);
    ok(r2.status === 200 && new RegExp(`<option value="${custId}" selected`).test(r2.text_), 'create page pre-selects the business');
    r2 = await admin.post('/admin/tags/generate', { count: '1', product: 'Wall tag', assign_to: String(custId), label: 'Front door' }, '/admin/tags/new');
    const one = db.prepare("SELECT * FROM tags WHERE label='Front door'").get();
    ok(one && one.user_id === custId && one.product === 'Wall tag' && r2.headers.get('location').startsWith(`/admin/tags/${one.id}`), 'create a single tag straight onto a business, then open it');
    r2 = await admin.post('/admin/tags/generate', { count: '3', product: 'Table tag', assign_to: String(custId), label: 'Table', batch: 'TABLES' }, '/admin/tags/new');
    ok(db.prepare("SELECT label FROM tags WHERE batch='TABLES' ORDER BY id").all().map(x => x.label).join() === 'Table 1,Table 2,Table 3', 'several tags get numbered labels');
    await admin.post('/admin/customers/new', { name: 'Jo Bloggs', business_name: 'Harbour Hotel', email: 'jo@harbour.test' }, '/admin/customers/new');
    r2 = await admin.req('/admin/tags');
    ok(/<option value="\d+"[^>]*>Harbour Hotel · 0 tags<\/option>/.test(r2.text_), 'new customers with no tags appear in the filter, by business name');
    const joId = db.prepare("SELECT id FROM users WHERE email='jo@harbour.test'").get().id;
    await admin.post('/admin/tags/generate', { count: '1', product: 'Hotel room tag', batch: 'SPARE' }, '/admin/tags');
    const spare = db.prepare("SELECT id FROM tags WHERE user_id IS NULL LIMIT 1").get().id;
    await bulk('assign', { assign_to: String(joId) }, [spare]);
    ok(db.prepare('SELECT user_id FROM tags WHERE id=?').get(spare).user_id === joId, 'bulk assign by choosing the business');
    r2 = await admin.post('/admin/customers/new', { name: 'No Biz', email: 'nobiz@test.co' }, '/admin/customers/new');
    ok(r2.headers.get('location').includes('err=') && !db.prepare("SELECT 1 FROM users WHERE email='nobiz@test.co'").get(), 'business name required for new customers');
    await admin.post(`/admin/customers/${joId}/details`, { business_name: 'Harbour Hotel Bangor', name: 'Jo Bloggs', phone: '' }, `/admin/customers/${joId}`);
    ok(db.prepare('SELECT business_name FROM users WHERE id=?').get(joId).business_name === 'Harbour Hotel Bangor', 'admin can edit a business name');
    r2 = await admin.req('/admin/tags/bulk', { method: 'POST', body: new URLSearchParams([['_csrf', tk2], ['action', 'on'], ['ret', 'https://evil.test/'], ['ids', String(bt[0].id)]]) });
    ok(!r2.headers.get('location').startsWith('https://evil'), 'bulk return address can\'t leave the admin');
  }

  console.log('Logo first, identify, delete');
  {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await admin.post('/admin/tags/generate', { count: '1', product: 'Table tag', assign_to: String(custId), label: 'Logo first' }, '/admin/tags/new');
    const lt = db.prepare("SELECT * FROM tags WHERE label='Logo first'").get();
    let x = await cust.req(`/app/tags/${lt.id}`);
    ok(!x.text_.includes('1. Your logo') && x.text_.includes(`/app/pages/new?tag=${lt.id}`), 'new tag sends you to Pages instead of a design panel');
    const tok = await cust.csrf(`/app/tags/${lt.id}`);
    const fd = new FormData(); fd.append('template', 'reviews'); fd.append('theme', 'bold'); fd.append('accent', '#123456'); fd.append('logo_light', '');
    fd.append('logo', new Blob([png], { type: 'image/png' }), 'logo.png');
    x = await fetch(base + `/app/tags/${lt.id}/design-page?_csrf=${encodeURIComponent(tok)}`, { method: 'POST', headers: { cookie: cust.cookie }, body: fd, redirect: 'manual' });
    const lt2 = db.prepare('SELECT * FROM tags WHERE id=?').get(lt.id), lp = lt2.page_id && db.prepare('SELECT * FROM pages WHERE id=?').get(lt2.page_id);
    ok(lp && lp.logo && JSON.parse(lp.data).theme === 'bold' && x.headers.get('location').includes('logo'), 'page created with logo and theme in one go');
    const fd2 = new FormData(); fd2.append('template', 'reviews'); fd2.append('logo', new Blob([Buffer.from('not an image')], { type: 'image/png' }), 'x.png');
    await admin.post('/admin/tags/generate', { count: '1', product: 'Sticker', assign_to: String(custId), label: 'Bad logo' }, '/admin/tags/new');
    const bt2 = db.prepare("SELECT * FROM tags WHERE label='Bad logo'").get();
    x = await fetch(base + `/app/tags/${bt2.id}/design-page?_csrf=${encodeURIComponent(tok)}`, { method: 'POST', headers: { cookie: cust.cookie }, body: fd2, redirect: 'manual' });
    ok(x.headers.get('location').includes('err=') && !db.prepare('SELECT page_id FROM tags WHERE id=?').get(bt2.id).page_id, 'non-image logo rejected, nothing created');

    const t0 = Date.now() - 1000;
    await new Client().req(`/t/${lt.code}`);
    x = await cust.req(`/app/tags/identify.json?since=${t0}`);
    ok(JSON.parse(x.text_).tags.some(t => t.code === lt.code), 'customer identify shows the tag just tapped');
    const stock = db.prepare('SELECT * FROM tags WHERE user_id IS NULL LIMIT 1').get() || (await admin.post('/admin/tags/generate', { count: '1' }, '/admin/tags/new'), db.prepare('SELECT * FROM tags WHERE user_id IS NULL LIMIT 1').get());
    x = await new Client().req(`/t/${stock.code}`);
    ok(x.text_.includes(stock.code), 'unactivated tag shows its code when tapped');
    x = await admin.req(`/admin/tags/identify.json?since=${t0}`);
    const ids = JSON.parse(x.text_).tags.map(t => t.code);
    ok(ids.includes(stock.code) && ids.includes(lt.code), 'admin identify shows stock and customer tags');
    x = await cust.req(`/app/tags/identify.json?since=${t0}`);
    ok(!JSON.parse(x.text_).tags.some(t => t.code === stock.code), "customers only see their own tags in identify");
    x = await cust.req('/app/tags/identify');
    ok(x.status === 200 && x.text_.includes('data-identify="/app/tags/identify.json"'), 'identify page renders');

    x = await admin.post(`/admin/tags/${lt.id}/delete`, { confirm: 'WRONG' }, `/admin/tags/${lt.id}`);
    ok(db.prepare('SELECT 1 FROM tags WHERE id=?').get(lt.id) && x.headers.get('location').includes('err='), 'deleting a used tag needs the code typed');
    x = await admin.post(`/admin/tags/${lt.id}/delete`, { confirm: lt.code.toLowerCase() }, `/admin/tags/${lt.id}`);
    ok(!db.prepare('SELECT 1 FROM tags WHERE id=?').get(lt.id), 'admin can delete a tag');
    x = await new Client().req(`/t/${lt.code}`);
    ok(x.status === 404, 'deleted tag link stops working');
    x = await cust.post(`/admin/tags/${bt2.id}/delete`, {}, '/app/tags');
    ok(db.prepare('SELECT 1 FROM tags WHERE id=?').get(bt2.id), "customers can't delete tags");
  }

  console.log('Website enquiries');
  {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ full_name: 'Aoife Byrne', email: 'Aoife@Cafe.test', business_name: 'Harbour Kitchen', business_type: 'Restaurant or caf\u00e9', products: 'Google & Tripadvisor reviews', message: 'Can we get 8 table tags?', marketing_consent: 'yes', company_website: '' })) fd.append(k, v);
    let x = await fetch(base + '/api/enquiry', { method: 'POST', headers: { origin: 'https://whatstappenin.com', accept: 'application/json' }, body: fd });
    ok(x.status === 200 && x.headers.get('access-control-allow-origin') === 'https://whatstappenin.com', 'website form posts an enquiry (CORS allowed)');
    const row = db.prepare("SELECT * FROM enquiries WHERE email='aoife@cafe.test'").get();
    ok(row && row.business_name === 'Harbour Kitchen' && row.marketing_consent === 1 && row.kind === 'register', 'enquiry saved with consent');
    const bad = new FormData(); bad.append('full_name', 'X'); bad.append('email', 'x@y.test');
    x = await fetch(base + '/api/enquiry', { method: 'POST', headers: { origin: 'https://evil.test' }, body: bad });
    ok(x.status === 403, 'other websites cannot post enquiries');
    const bot = new FormData(); bot.append('full_name', 'Bot'); bot.append('email', 'bot@spam.test'); bot.append('company_website', 'http://spam');
    x = await fetch(base + '/api/enquiry', { method: 'POST', headers: { origin: 'https://whatstappenin.com' }, body: bot });
    ok(x.status === 200 && !db.prepare("SELECT 1 FROM enquiries WHERE email='bot@spam.test'").get(), 'honeypot silently drops bots');
    const miss = new FormData(); miss.append('full_name', 'No Email');
    x = await fetch(base + '/api/enquiry', { method: 'POST', headers: { origin: 'https://whatstappenin.com' }, body: miss });
    ok(x.status === 400, 'missing email rejected');
    x = await admin.req('/admin/enquiries');
    ok(x.status === 200 && x.text_.includes('Harbour Kitchen') && x.text_.includes('Can we get 8 table tags?'), 'admin sees enquiries');
    await admin.post(`/admin/enquiries/${row.id}`, { status: 'contacted' }, '/admin/enquiries');
    ok(db.prepare('SELECT status FROM enquiries WHERE id=?').get(row.id).status === 'contacted', 'admin can update enquiry status');
    x = await admin.req('/admin/enquiries.csv');
    ok(x.text_.includes('aoife@cafe.test'), 'enquiries export');
    x = await cust.req('/admin/enquiries');
    ok(x.status !== 200 || !x.text_.includes('Harbour Kitchen'), 'customers cannot see enquiries');
  }

  console.log('Monthly report');
  {
    const R = require('../src/report');
    const now = new Date(); const lm = R.lastMonth(now);
    const tg = db.prepare('SELECT id FROM tags WHERE user_id=? LIMIT 1').get(custId);
    for (let i = 0; i < 5; i++) db.prepare('INSERT INTO taps (tag_id,user_id,ts,device) VALUES (?,?,?,?)').run(tg.id, custId, lm.start + 3600e3 * (i + 1), 'ios');
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(custId);
    const rep = R.build(u, lm);
    ok(rep.data.taps >= 5 && rep.subject.includes(lm.label) && rep.html.includes('See your dashboard') && rep.text.includes('Turn them off'), 'report counts last month and has an opt-out');
    ok(!rep.html.includes('<script'), 'report email has no scripts');
    ok(rep.html.includes('/static/email-sig-logo.png') && rep.html.includes('/static/email-header.png') && rep.text.includes('Thanks,'), 'report email ends with the team signature');
    let x = await cust.req('/app/report');
    ok(x.status === 200 && x.text_.includes(lm.label), 'customer can preview their report');
    await cust.post('/app/account/report', {}, '/app/account');
    ok(db.prepare('SELECT monthly_report FROM users WHERE id=?').get(custId).monthly_report === 0, 'customer can switch reports off');
    await cust.post('/app/account/report', { monthly_report: '1' }, '/app/account');
    x = await admin.req(`/admin/customers/${custId}/report`);
    ok(x.status === 200 && x.text_.includes(lm.label), 'admin can preview a customer report');
    ok(await R.sendDue(now) === 0, 'nothing is sent while email is off');
    db.prepare('UPDATE users SET created_at=? WHERE id=?').run(lm.start - 86400e3, custId);
    const mail = require('../src/mail'); const sentTo = [];
    const orig = { enabled: mail.enabled, send: mail.send };
    mail.enabled = () => true; mail.send = async (to, subj) => { sentTo.push([to, subj]); return true; };
    const n1 = await R.sendDue(new Date(lm.end + 2 * 86400e3)); const n2 = await R.sendDue(new Date(lm.end + 2 * 86400e3));
    mail.enabled = orig.enabled; mail.send = orig.send;
    ok(n1 >= 1 && n2 === 0 && sentTo.some(([to]) => to === 'sam@cafe.test'), 'report sent once per month to active customers');
    ok(await R.sendDue(new Date(lm.end + 3600e3)) === 0, 'not sent before 9am on the 1st');
  }

  console.log('Google by link');
  {
    const cfg = require('../src/config'); const R = require('../src/reviews');
    cfg.GOOGLE_PLACES_API_KEY = '';
    let x = await cust.req('/app/reviews');
    ok(!x.text_.includes('action="/app/reviews/google-link"'), 'no Google link box without a Google key');
    x = await cust.post('/app/reviews/google-link', { link: 'https://evil.example/maps/place/x' }, '/app/reviews');
    ok(x.headers.get('location').includes('err='), 'non-Google links refused');
    x = await cust.post('/app/reviews/google-link', { link: 'https://maps.app.goo.gl/abc123' }, '/app/reviews');
    const pend = db.prepare("SELECT * FROM review_sources WHERE user_id=? AND external_id LIKE 'pending:%'").get(custId);
    ok(pend, 'link saved even before Google is switched on');
    cfg.GOOGLE_PLACES_API_KEY = 'places-key';
    x = await cust.req('/app/reviews');
    ok(x.text_.includes('<b>389</b> reviews') && db.prepare('SELECT external_id FROM review_sources WHERE id=?').get(pend.id).external_id === 'place:ChIJcornercafe1234567', 'saved link resolves to the place and shows live rating');
    ok(google.lastSearch && google.lastSearch.locationBias, 'short link followed and map position used');
    x = await cust.post('/app/reviews/google-link', { link: 'https://search.google.com/local/writereview?placeid=ChIJdirectid12345678' }, '/app/reviews');
    ok(db.prepare("SELECT 1 FROM review_sources WHERE external_id='place:ChIJdirectid12345678'").get() && decodeURIComponent(x.headers.get('location')).includes('Corner Café'), 'review link with place ID connects directly');
    x = await cust.post('/app/reviews/google-link', { link: 'The Corner Cafe, Belfast' }, '/app/reviews');
    ok(x.headers.get('location').includes('already'), 'business name search works and duplicates are caught');
    x = await cust.post('/app/reviews/google-link', { link: 'Nowhere At All' }, '/app/reviews');
    ok(x.headers.get('location').includes('err='), 'unknown business gives a clear error');
    const dash = await cust.req('/app');
    ok(dash.text_.includes('Live from Google'), 'dashboard shows live Google rating');
    ok(!db.prepare("SELECT 1 FROM review_snapshots s JOIN review_sources r ON r.id=s.source_id WHERE r.external_id LIKE 'place:%'").get(), 'Google link ratings are never stored');
    await R.disconnect(custId);
    ok(db.prepare("SELECT COUNT(*) c FROM review_sources WHERE external_id LIKE 'place:%'").get().c === 2, "disconnecting a Google account doesn't wipe pasted links");
  }

  console.log('Dashboard periods');
  {
    const P = require('../src/period');
    const tg = db.prepare('SELECT id FROM tags WHERE user_id=? LIMIT 1').get(custId);
    const jul = P.ukMidnight(2025, 7, 10);
    for (let i = 0; i < 4; i++) db.prepare('INSERT INTO taps (tag_id,user_id,ts,device) VALUES (?,?,?,?)').run(tg.id, custId, jul + i * 3600e3, 'android');
    let x = await cust.req('/app?m=2025-07');
    ok(x.status === 200 && x.text_.includes('July 2025') && /Taps · July 2025<\/div><div class="v">4</.test(x.text_), 'customer can jump to a month');
    x = await cust.req('/app?y=2025');
    ok(x.text_.includes('Monthly activity') && /Taps · 2025<\/div><div class="v">(\d+)</.exec(x.text_)[1] >= 4, 'year view groups by month');
    x = await cust.req('/app?from=2025-07-09&to=2025-07-11');
    ok(/<div class="v">4</.test(x.text_) && x.text_.includes('9 Jul 2025'), 'custom date range');
    x = await cust.req('/app?p=all');
    ok(x.status === 200 && x.text_.includes('All time') && x.text_.includes('Jul 25</text>'), 'all time starts at the first tap');
    x = await cust.req('/app?m=bad&y=nope');
    ok(x.status === 200 && x.text_.includes('Last 30 days'), 'bad input falls back to last 30 days');
    x = await cust.req('/app');
    ok(!x.text_.includes('Jump to a month') && !x.text_.includes('Custom dates') && !x.text_.includes('Last 90 days') && x.text_.includes('Last month'), 'only the quick period buttons are shown');
    x = await admin.req('/admin?m=2025-07');
    ok(x.status === 200 && x.text_.includes('July 2025'), 'admin overview has the period picker');
    x = await admin.req(`/admin/customers/${custId}?y=2025`);
    ok(x.status === 200 && x.text_.includes('Monthly activity'), 'admin customer view has the period picker');
    const oct = P.fromQuery({ m: '2026-10' }); ok(P.series([], oct).length === 31, 'October has 31 days despite the clock change');
  }

  console.log('Sample report');
  {
    const R = require('../src/report'); const smp = R.sample();
    ok(smp.subject.startsWith('[Sample]') && smp.html.includes('Week by week') && smp.html.includes('Front counter'), 'sample report builds');
    let x = await admin.req('/admin/report-sample');
    ok(x.status === 200 && x.text_.includes('Week by week'), 'admin can preview the sample');
    const mail = require('../src/mail'); const orig = { e: mail.enabled, s: mail.send }; const sent = [];
    mail.enabled = () => true; mail.send = async (to, subj) => { sent.push([to, subj]); return true; };
    x = await admin.post('/admin/report-sample', {}, '/admin');
    mail.enabled = orig.e; mail.send = orig.s;
    ok(sent.length === 1 && sent[0][0] === 'info@whatstappenin.com' && sent[0][1].startsWith('[Sample]'), 'sample emailed to info@');
    x = await cust.post('/admin/report-sample', {}, '/app');
    ok(sent.length === 1, 'customers cannot send samples');
  }

  console.log('Self-activation switch');
  {
    let x = await admin.post('/admin/settings', {}, '/admin/settings');
    ok(!SET.selfActivation(), 'admin can switch self-activation off');
    x = await cust.req('/app');
    ok(!x.text_.includes('href="/app/claim"'), 'no Activate buttons on the dashboard when off');
    x = await cust.req('/app/tags');
    ok(!x.text_.includes('href="/app/claim"'), 'no Activate buttons on My tags when off');
    x = await cust.req('/app/claim');
    ok(x.status === 403 && x.text_.includes('We set up your tags for you'), 'activate page explains tags are set up for them');
    const st = db.prepare('SELECT * FROM tags WHERE user_id IS NULL LIMIT 1').get() || (await admin.post('/admin/tags/generate', { count: '1' }, '/admin/tags/new'), db.prepare('SELECT * FROM tags WHERE user_id IS NULL LIMIT 1').get());
    x = await cust.post('/app/claim', { code: st.code, claim_code: st.claim_code }, '/app/claim');
    ok(!db.prepare('SELECT user_id FROM tags WHERE id=?').get(st.id).user_id, 'customers cannot claim tags when off');
    x = await new Client().req(`/t/${st.code}`);
    ok(!x.text_.includes('/app/claim'), 'unset-up tag page has no Activate link when off');
    x = await cust.req('/app/guides');
    ok(!x.text_.includes('/app/guides/activate-a-tag'), 'activation guide hidden when off');
    x = await cust.req('/app/guides/getting-started');
    ok(x.text_.includes('Your tags are already set up'), 'getting started explains tags arrive set up');
    x = await cust.req('/app/guides/activate-a-tag');
    ok(x.status === 404, 'activation guide unavailable when off');
    await admin.post(`/admin/customers/${custId}/activation`, { self_activation: '1' }, `/admin/customers/${custId}`);
    x = await cust.req('/app/tags');
    ok(x.text_.includes('href="/app/claim"'), 'a single customer can be allowed while the default is off');
    x = await admin.req('/admin/customers');
    ok(x.text_.includes('Can activate tags'), 'customers list shows who can activate');
    await admin.post(`/admin/customers/${custId}/activation`, { self_activation: '' }, `/admin/customers/${custId}`);
    ok(db.prepare('SELECT self_activation FROM users WHERE id=?').get(custId).self_activation === null, 'customer can go back to the default');
    await admin.post('/admin/settings', { self_activation: '1' }, '/admin/settings');
    ok(SET.selfActivation(), 'admin can switch it back on');
    x = await cust.req('/app/tags');
    ok(x.text_.includes('href="/app/claim"'), 'Activate buttons return when on');
    x = await cust.post('/admin/settings', { self_activation: '0' }, '/app');
    ok(SET.selfActivation(), 'customers cannot change settings');
  }

  console.log('Guides');
  {
    let g = await cust.req('/app/guides');
    ok(g.status === 200 && g.text_.includes('href="/app/guides"') && g.text_.includes('Connect Google and Tripadvisor'), 'guides index lists guides and is in the menu');
    const G = require('../src/guides');
    for (const x of G.GUIDES) { g = await cust.req('/app/guides/' + x.slug); if (g.status !== 200 || !g.text_.includes('<ol class="steps">')) throw new Error('guide failed: ' + x.slug); }
    ok(true, `all ${G.GUIDES.length} guides render with numbered steps`);
    const links = G.GUIDES.flatMap(x => x.steps.filter(st => st[2]).map(st => st[2][0]));
    for (const l of [...new Set(links)]) { g = await cust.req(l); if (g.status !== 200) throw new Error('guide link broken: ' + l + ' ' + g.status); }
    ok(true, 'every button in the guides opens a working screen');
    g = await cust.req('/app/guides/nope');
    ok(g.status === 404, 'unknown guide is a 404');
    g = await new Client().req('/app/guides');
    ok(g.status === 302, 'guides need sign-in');
  }

  console.log('Quick setup');
  {
    await admin.post('/admin/tags/generate', { count: 2, product: 'Table tag', batch: 'QS1' }, '/admin/tags');
    const qs = db.prepare("SELECT * FROM tags WHERE batch='QS1' ORDER BY id").all();
    let q = await admin.post('/admin/customers/new', { name: 'Bad', business_name: 'Bad Link Ltd', email: 'bad@qs.test', google_url: 'javascript:alert(1)', tag_codes: qs.map(t => t.code) }, '/admin/customers/new');
    ok(!db.prepare("SELECT 1 FROM users WHERE email='bad@qs.test'").get() && !db.prepare('SELECT user_id FROM tags WHERE id=?').get(qs[0].id).user_id, 'a bad review link stops quick setup before anything is created');
    q = await admin.post('/admin/customers/new', { name: 'Jo', business_name: 'Banbridge Bakes', email: 'jo@qs.test', google_url: 'https://g.page/r/qs/review', billing_exempt: '1', tag_codes: qs.map(t => t.code) }, '/admin/customers/new');
    const qu = db.prepare("SELECT * FROM users WHERE email='jo@qs.test'").get();
    const qp = db.prepare('SELECT * FROM pages WHERE user_id=?').all(qu.id);
    ok(qp.length === 1 && qp[0].template === 'reviews' && JSON.parse(qp[0].data).google_url === 'https://g.page/r/qs/review', 'quick setup creates the review page');
    ok(db.prepare("SELECT COUNT(*) n FROM tags WHERE user_id=? AND mode='page' AND page_id=?").get(qu.id, qp[0].id).n === 2, 'quick setup points the new tags at it');
    ok(qs.every(t => q.text_.includes(`/t/${t.code}`)) && q.text_.includes('Write these links onto the chips'), 'result shows the chip links to write');
    let cp = await admin.req(`/admin/customers/${qu.id}`);
    ok(cp.text_.includes('Setup checklist') && cp.text_.includes('Never tapped:') && cp.text_.includes('2 to do'), 'checklist flags untested tags and the pending invite');
    for (const t of qs) await new Client().req(`/t/${t.code}`);
    cp = await admin.req(`/admin/customers/${qu.id}`);
    ok(!cp.text_.includes('Never tapped:') && cp.text_.includes('1 to do'), 'tapping each tag ticks it off the checklist');
    ok(cp.text_.indexOf('Their tags') < cp.text_.indexOf('Their dashboard'), 'tags and pages come before the dashboard');
  }
  {
    const pid = db.prepare("SELECT id FROM pages WHERE user_id=? AND template='reviews'").get(custId).id;
    let q = await cust.req(`/app/pages/${pid}`);
    ok(q.text_.includes('Tags that open this page') && q.text_.includes("Your tags already open this page") && q.text_.includes('class="savebar"'), 'customer page editor has tag ticks, a share-link warning and one save bar');
    await cust.post(`/app/pages/${pid}/tags`, { tag: String(tags[1].id) }, `/app/pages/${pid}`);
    ok(db.prepare('SELECT page_id FROM tags WHERE id=?').get(tags[1].id).page_id === pid, 'customer can point tags at a page from the page');
    const other = db.prepare("SELECT id FROM tags WHERE batch='QS1'").get().id;
    const fb2 = new URLSearchParams({ _csrf: await cust.csrf(`/app/pages/${pid}`) }); fb2.append('tag', String(tags[1].id)); fb2.append('tag', String(other));
    await cust.req(`/app/pages/${pid}/tags`, { method: 'POST', body: fb2 });
    ok(db.prepare('SELECT page_id FROM tags WHERE id=?').get(other).page_id !== pid && db.prepare('SELECT page_id FROM tags WHERE id=?').get(tags[1].id).page_id === pid, "customer can't point someone else's tag at their page");
  }

  console.log('Social links');
  {
    const pid = db.prepare("SELECT id, public_id FROM pages WHERE user_id=? AND template='reviews'").get(custId);
    let q = await cust.post(`/app/pages/${pid.id}`, { page_name: 'Reviews', business: 'The Corner Café', google_url: 'https://g.page/r/test/review', 'socials[instagram]': '@corner.cafe', 'socials[whatsapp]': '07700 900123', 'socials[x]': 'javascript:alert(1)' }, `/app/pages/${pid.id}`);
    ok(q.status === 400 && q.text_.includes('a valid link or username'), 'a bad social link is rejected');
    await cust.post(`/app/pages/${pid.id}`, { page_name: 'Reviews', business: 'The Corner Café', google_url: 'https://g.page/r/test/review', 'socials[instagram]': '@corner.cafe', 'socials[whatsapp]': '07700 900123' }, `/app/pages/${pid.id}`);
    const pub = await new Client().req(`/p/${pid.public_id}`);
    ok(pub.text_.includes('aria-label="Instagram"') && pub.text_.includes('aria-label="WhatsApp"') && !pub.text_.includes('aria-label="Facebook"'), 'only the added social logos show on the page');
    const go = await new Client().req(`/go/${pid.public_id}/social-whatsapp`, { redirect: 'manual' });
    ok(go.status === 302 && go.headers.get('location') === 'https://wa.me/447700900123', 'social logo clicks are tracked and go to the right place');
    q = await cust.req(`/app/pages/${pid.id}`);
    ok(q.text_.includes('Social links') && q.text_.includes('2 of 2 showing'), 'editor shows the social links section');
    await cust.post(`/app/pages/${pid.id}`, { page_name: 'Reviews', business: 'The Corner Café', google_url: 'https://g.page/r/test/review', 'socials[instagram]': '@corner.cafe', 'socials[whatsapp]': '07700 900123', socials_present: '1', 'socials_show[instagram]': '1' }, `/app/pages/${pid.id}`);
    let pub2 = await new Client().req(`/p/${pid.public_id}`);
    const sd = JSON.parse(db.prepare('SELECT data FROM pages WHERE id=?').get(pid.id).data);
    ok(pub2.text_.includes('aria-label="Instagram"') && !pub2.text_.includes('aria-label="WhatsApp"') && sd.socials.whatsapp, 'unticking Show hides a social on the page but keeps the link');
    const go2 = await new Client().req(`/go/${pid.public_id}/social-whatsapp`, { redirect: 'manual' });
    ok(go2.status !== 302 || !/wa\.me/.test(go2.headers.get('location') || ''), 'a hidden social link does not redirect');
    q = await cust.req(`/app/pages/${pid.id}`);
    ok(q.text_.includes('1 of 2 showing') && /name="socials_show\[whatsapp\]" value="1" >/.test(q.text_), 'editor shows which socials are switched off');
    q = await cust.post('/app/pages/new', { template: 'links' }, '/app/pages/new');
    const np = db.prepare('SELECT data FROM pages WHERE user_id=? ORDER BY id DESC LIMIT 1').get(custId);
    const nd = JSON.parse(np.data);
    ok(nd.socials && nd.socials.instagram && nd.socials.whatsapp, 'a new page starts with the socials from your other pages');
    q = await cust.post('/app/pages/new', { template: 'direct' }, '/app/pages/new');
    ok(!JSON.parse(db.prepare('SELECT data FROM pages WHERE user_id=? ORDER BY id DESC LIMIT 1').get(custId).data).socials, 'straight-to-a-link pages are left alone');
  }

  console.log('Reset stats');
  {
    const before = db.prepare('SELECT COUNT(*) n FROM taps WHERE user_id=?').get(custId).n + db.prepare('SELECT COUNT(*) n FROM clicks WHERE user_id=?').get(custId).n;
    const tagsBefore = db.prepare('SELECT COUNT(*) n FROM tags WHERE user_id=?').get(custId).n;
    let q = await admin.req(`/admin/customers/${custId}`);
    ok(before > 0 && q.text_.includes('Reset stats to zero'), 'customer page offers a stats reset');
    q = await cust.req(`/admin/customers/${custId}/reset-stats`, { method: 'POST', form: { _csrf: await cust.csrf() } });
    ok(q.status !== 302 || !q.headers.get('location').includes('Stats reset'), 'customers cannot reset stats');
    await admin.post(`/admin/customers/${custId}/reset-stats`, {}, `/admin/customers/${custId}`);
    ok(db.prepare('SELECT COUNT(*) n FROM taps WHERE user_id=?').get(custId).n === 0 && db.prepare('SELECT COUNT(*) n FROM clicks WHERE user_id=?').get(custId).n === 0, 'reset erases that customer\'s taps and clicks');
    ok(db.prepare('SELECT COUNT(*) n FROM tags WHERE user_id=?').get(custId).n === tagsBefore && db.prepare('SELECT COUNT(*) n FROM taps').get().n > 0, 'tags stay, and other customers\' stats are untouched');
    q = await cust.req('/app');
    ok(q.text_.includes('Your tags are live') && !q.text_.includes('Daily activity'), 'with no taps yet the dashboard shows a welcome instead of empty charts');
    const pg = db.prepare("SELECT id FROM pages WHERE user_id=? AND template='reviews'").get(custId).id;
    const mine = db.prepare('SELECT id FROM tags WHERE user_id=? ORDER BY id').all(custId).map(x => x.id);
    const fb = new URLSearchParams({ _csrf: await cust.csrf(`/app/pages/${pg}`), page_name: 'Reviews', business: 'The Corner Café', google_url: 'https://g.page/r/test/review', tags_present: '1' });
    mine.forEach(id => fb.append('tag', String(id)));
    await cust.req(`/app/pages/${pg}`, { method: 'POST', body: fb });
    ok(mine.every(id => db.prepare('SELECT page_id FROM tags WHERE id=?').get(id).page_id === pg), 'one Save on the page also saves which tags open it');
  }

  console.log('Straight to a link');
  {
    const D = require('../src/db');
    await admin.post('/admin/tags/generate', { count: '1', product: 'Sticker', assign_to: String(custId), label: 'Old link tag' }, '/admin/tags/new');
    const ot = db.prepare("SELECT * FROM tags WHERE label='Old link tag'").get();
    db.prepare("UPDATE tags SET mode='url', target_url='https://booking.example.com/table' WHERE id=?").run(ot.id);
    ok(D.convertUrlTags() === 1, 'existing web-address tags are converted once');
    const ot2 = db.prepare('SELECT * FROM tags WHERE id=?').get(ot.id), op = db.prepare('SELECT * FROM pages WHERE id=?').get(ot2.page_id);
    ok(ot2.mode === 'page' && op && JSON.parse(op.data).direct === true && D.convertUrlTags() === 0, 'it now opens a "Straight to a link" page');
    let q = await new Client().req(`/t/${ot.code}`);
    ok(q.status === 302 && q.headers.get('location') === 'https://booking.example.com/table', 'tapping it still goes straight to the same address, and counts');
    q = await cust.req(`/app/pages/${op.id}`);
    ok(q.text_.includes('Straight to a link') && q.text_.includes('Web address the tag opens') && q.text_.includes('booking.example.com'), 'page editor shows a single address field');
    q = await cust.post(`/app/pages/${op.id}`, { page_name: op.name, url: 'javascript:alert(1)' }, `/app/pages/${op.id}`);
    ok(q.status === 400, 'bad address rejected');
    await cust.post(`/app/pages/${op.id}`, { page_name: op.name, url: 'https://booking.example.com/new' }, `/app/pages/${op.id}`);
    q = await new Client().req(`/t/${ot.code}`);
    ok(q.headers.get('location') === 'https://booking.example.com/new', 'changing the address in Pages changes where the tag goes');
    q = await cust.post('/app/pages/new', { template: 'direct', name: 'Menu PDF' }, '/app/pages/new');
    const np = db.prepare("SELECT * FROM pages WHERE name='Menu PDF'").get();
    ok(np && np.template === 'links' && JSON.parse(np.data).direct === true, 'customers can create a "Straight to a link" page');
  }

  console.log('Chart breakdown');
  {
    for (let i = 0; i < 3; i++) await new Client().req(`/t/${tags[0].code}`);
    let q = await admin.req('/admin');
    ok(/data-tip="[^"]*Top customers: [^"]*The Corner Café/.test(q.text_) && q.text_.includes('Phones: iPhone'), 'admin chart bars explain which customers the taps came from');
    q = await cust.req('/app');
    ok(/data-tip="[^"]*Top tags: /.test(q.text_) && !q.text_.includes('Top customers'), "a customer's chart shows their own tags, never other customers");
    const scripts = [...q.text_.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
    let bad = 0; for (const js of scripts) { try { new Function(js); } catch { bad++; } }
    ok(scripts.length && !bad, 'page scripts have no syntax errors');
  }

  console.log('Where people went');
  {
    const S2 = require('../src/stats');
    const rp = db.prepare("SELECT * FROM pages WHERE user_id=? AND template='reviews'").get(custId);
    const d = JSON.parse(rp.data); d.socials = { instagram: 'https://www.instagram.com/corner', tiktok: '' }; db.prepare('UPDATE pages SET data=? WHERE id=?').run(JSON.stringify(d), rp.id);
    db.prepare("UPDATE tags SET mode='page', page_id=? WHERE id=?").run(rp.id, tags[0].id);
    await new Client().req(`/go/${rp.public_id}/social-instagram?t=${tags[0].code}`);
    const g = S2.whereWent({ userId: custId, from: 0, to: Date.now() + 1000 });
    const labels = g.flatMap(x => x.rows.map(r => r.label));
    ok(labels.includes('Google') && labels.includes('Instagram') && !labels.includes('TikTok') && !labels.includes('Facebook'), 'only what the customer actually uses is listed');
    ok(g.find(x => x.group === 'Socials').rows.find(r => r.label === 'Instagram').n >= 1, 'social clicks are counted');
    let q = await cust.req('/app?p=all');
    ok(q.text_.includes('Where people went after tapping') && q.text_.includes('Instagram'), 'dashboard shows where people went');
    q = await cust.req(`/app/tags/${tags[0].id}`);
    ok(q.text_.includes('Where people went from this tag'), 'tag screen shows where people went from that tag');
    q = await admin.req('/admin?p=all');
    ok(q.text_.includes('Where people went after tapping, all customers'), 'admin overview shows it across all customers');
  }

  console.log('Extra button');
  {
    const rp = db.prepare("SELECT * FROM pages WHERE user_id=? AND template='reviews'").get(custId);
    let q = await cust.post(`/app/pages/${rp.id}`, { page_name: rp.name, business: 'The Corner Café', google_url: 'https://g.page/r/test/review', other_label: 'Gift vouchers' }, `/app/pages/${rp.id}`);
    ok(q.status === 400 && q.text_.includes('Add a link for the &quot;Gift vouchers&quot; button'), 'extra button needs a link');
    await cust.post(`/app/pages/${rp.id}`, { page_name: rp.name, business: 'The Corner Café', google_url: 'https://g.page/r/test/review', other_label: 'Gift vouchers', other_url: 'https://shop.example.com/vouchers' }, `/app/pages/${rp.id}`);
    q = await new Client().req(`/p/${rp.public_id}`);
    ok(q.text_.includes('>Gift vouchers</a>') && !q.text_.includes('Review us on Gift'), 'extra button shows exactly the words typed');
    const before = db.prepare("SELECT COUNT(*) n FROM clicks WHERE user_id=? AND target IN ('google','tripadvisor','other')").get(custId).n;
    q = await new Client().req(`/go/${rp.public_id}/extra`);
    ok(q.status === 302 && q.headers.get('location') === 'https://shop.example.com/vouchers', 'extra button goes to its link');
    ok(db.prepare("SELECT COUNT(*) n FROM clicks WHERE user_id=? AND target IN ('google','tripadvisor','other')").get(custId).n === before, "extra button clicks don't count as review clicks");
    const g = require('../src/stats').whereWent({ userId: custId, from: 0, to: Date.now() + 1000 });
    ok((g.find(x => x.group === 'Other') || { rows: [] }).rows.some(r => r.label === 'Gift vouchers' && r.n >= 1), 'extra button shows under Other in where people went');
  }

  {
    let q = await admin.req('/admin/pages');
    ok(q.text_.includes('action="/admin/pages/new"') && q.text_.includes(`<option value="${custId}"`), 'admin Pages screen has Create page with a customer picker');
    q = await admin.req(`/admin/pages/new?customer=${custId}`);
    ok(q.status === 302 && q.headers.get('location') === `/admin/customers/${custId}/pages/new`, 'choosing a customer goes to their new page form');
    q = await admin.req('/admin/pages/new?customer=999999');
    ok(q.status === 302 && q.headers.get('location').startsWith('/admin/pages'), 'unknown customer goes back to Pages');
  }
  {
    console.log('Live preview');
    const pg = db.prepare("SELECT * FROM pages WHERE user_id=? AND template IN ('links','reviews','guide') ORDER BY id LIMIT 1").get(custId);
    ok(!!pg, 'customer has a page to preview');
    let q = await cust.req(`/app/pages/${pg.id}`);
    ok(q.text_.includes(`data-preview="/app/pages/${pg.id}/preview"`) && q.text_.includes('data-live') && q.text_.includes('data-seg="preview"'), 'editor shows a live preview with Edit/Preview switch');
    const before = db.prepare('SELECT data, updated_at FROM pages WHERE id=?').get(pg.id);
    const form = pg.template === 'links' ? { title: 'Preview Only Title', 'links[0][label]': 'Brand new button', 'links[0][url]': 'https://example.com/x' }
      : pg.template === 'reviews' ? { business: 'Preview Only Title', google_url: 'https://g.page/r/x/review' } : { property: 'Preview Only Title' };
    q = await cust.post(`/app/pages/${pg.id}/preview`, form, `/app/pages/${pg.id}`);
    ok(q.status === 200 && q.text_.includes('Preview Only Title'), 'preview renders unsaved changes');
    ok(pg.template !== 'links' || q.text_.includes('Brand new button'), 'preview shows new buttons straight away');
    const after = db.prepare('SELECT data, updated_at FROM pages WHERE id=?').get(pg.id);
    ok(after.data === before.data && after.updated_at === before.updated_at, 'previewing does not save the page');
    q = await cust.req(`/app/pages/${pg.id}/preview`, { method: 'POST', form: { title: 'x' } });
    ok(q.status === 403 || q.status === 400, 'preview needs the form security token');
    q = await admin.post(`/admin/customers/${custId}/pages/${pg.id}/preview`, form, `/admin/customers/${custId}/pages/${pg.id}`);
    ok(q.status === 200 && q.text_.includes('Preview Only Title'), 'admin editor has the live preview too');
    const otherPage = db.prepare('SELECT id FROM pages WHERE user_id<>? LIMIT 1').get(custId);
    if (otherPage) { q = await cust.post(`/app/pages/${otherPage.id}/preview`, form, `/app/pages/${pg.id}`); ok(q.status === 404, "customers can't preview someone else's page"); }    q = await cust.req(`/app/pages/${pg.id}`);
    ok(q.text_.includes('data-logo-box') && q.text_.includes('Logo, theme and colours') && !q.text_.includes('<h2>Your logo</h2>'), 'logo sits inside "Logo, theme and colours"');
    q = await admin.req(`/admin/customers/${custId}/pages/${pg.id}`);
    ok(q.text_.includes('data-logo-box') && !q.text_.includes('<h2>Your logo</h2>'), 'admin editor has the logo with the theme too');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const tok = await cust.csrf(`/app/pages/${pg.id}`);
    const b4 = db.prepare('SELECT data FROM pages WHERE id=?').get(pg.id).data;
    const fd = new FormData(); fd.append('logo', new Blob([png], { type: 'image/png' }), 'logo.png');
    let res = await fetch(base + `/app/pages/${pg.id}/logo?_csrf=${encodeURIComponent(tok)}`, { method: 'POST', headers: { cookie: cust.cookie, accept: 'application/json' }, body: fd });
    let j = await res.json();
    ok(res.status === 200 && j.ok && /^\/u\//.test(j.logo) && db.prepare('SELECT logo FROM pages WHERE id=?').get(pg.id).logo, 'logo uploads straight away and returns its address');
    ok(db.prepare('SELECT data FROM pages WHERE id=?').get(pg.id).data === b4, 'instant logo upload leaves the rest of the page alone');
    const bad = new FormData(); bad.append('logo', new Blob([Buffer.from('nope')], { type: 'image/png' }), 'x.png');
    res = await fetch(base + `/app/pages/${pg.id}/logo?_csrf=${encodeURIComponent(tok)}`, { method: 'POST', headers: { cookie: cust.cookie, accept: 'application/json' }, body: bad });
    j = await res.json();
    ok(res.status === 400 && !j.ok && /PNG/.test(j.error), 'a bad logo file gives a clear message');
    res = await fetch(base + `/app/pages/${pg.id}/logo/remove`, { method: 'POST', headers: { cookie: cust.cookie, accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: tok }) });
    j = await res.json();
    ok(j.ok && !db.prepare('SELECT logo FROM pages WHERE id=?').get(pg.id).logo, 'logo can be removed without leaving the editor');
  }
  console.log('Plans & tag limits');
  {
    const Pl = require('../src/plans'), B = require('../src/routes/billing');
    ok(Pl.planKey({ plan_name: 'Basic – Monthly' }) === 'basic' && Pl.planKey({ plan_name: 'Pro (yearly)' }) === 'pro' && Pl.planKey({ plan_name: 'Pro+ monthly' }) === 'pro_plus' && Pl.planKey({ plan_name: 'Pro Plus yearly' }) === 'pro_plus' && Pl.planKey({ plan_name: 'Enterprise' }) === 'enterprise' && Pl.planKey({ plan_name: 'Monthly' }) === '', 'plans are recognised from Stripe plan names');
    const uid = db.prepare("INSERT INTO users (email, name, business_name, role, password_hash, plan_key, self_activation, subscription_status, created_at) VALUES ('limits@test.co.uk','Lim','Limit Café','customer',?,'pro',1,'active',?)").run(A.hashPassword('limit password 123'), Date.now()).lastInsertRowid;
    const lc = new Client();
    await lc.req('/login', { method: 'POST', form: { email: 'limits@test.co.uk', password: 'limit password 123' } });
    await admin.post('/admin/tags/generate', { count: '5', product: 'Table tag', batch: 'LIMITS' }, '/admin/tags');
    const lt = db.prepare("SELECT * FROM tags WHERE batch='LIMITS' ORDER BY id").all();
    for (const t of lt.slice(0, 3)) await lc.post('/app/claim', { code: t.code, claim: t.claim_code }, '/app/claim');
    ok(db.prepare('SELECT COUNT(*) n FROM tags WHERE user_id=?').get(uid).n === 3, 'customer can activate up to their plan limit');
    let q = await lc.post('/app/claim', { code: lt[3].code, claim: lt[3].claim_code }, '/app/claim');
    ok(/includes%203%20tags/.test(q.headers.get('location')) && !db.prepare('SELECT user_id FROM tags WHERE id=?').get(lt[3].id).user_id, 'activating past the limit is refused with a clear message');
    q = await lc.req('/app/tags');
    ok(q.text_.includes('Add more tags') && !q.text_.includes('href="/app/claim"'), 'My tags offers more tags when full');
    q = await admin.post(`/admin/customers/${uid}/assign`, { tags: lt[3].code }, `/admin/customers/${uid}`);
    ok(/over%20their%20limit%20of%203/.test(q.headers.get('location')) && db.prepare('SELECT user_id FROM tags WHERE id=?').get(lt[3].id).user_id === uid, 'admin can go over the limit but is warned');
    q = await lc.req('/app/billing');
    ok(!q.text_.includes('4 of 3') && /Extra tags<br>.*?<b>1<\/b>/s.test(q.text_), 'customer sees a tag past the plan as an extra tag, not "4 of 3"');
    q = await admin.req('/admin/customers');
    ok(q.text_.includes('4 of 3') && q.text_.includes('>over<'), 'customer list shows tags against the limit');
    q = await admin.post(`/admin/customers/${uid}/plan`, { plan_key: 'pro', tag_limit: '', extra_tags: '2' }, `/admin/customers/${uid}`);
    ok(Pl.info(db.prepare('SELECT * FROM users WHERE id=?').get(uid)).limit === 5, 'admin can add extra tags on top of the plan');
    q = await lc.post('/app/claim', { code: lt[4].code, claim: lt[4].claim_code }, '/app/claim');
    ok(db.prepare('SELECT user_id FROM tags WHERE id=?').get(lt[4].id).user_id === uid, 'extra tags let the customer activate more');
    await admin.post(`/admin/customers/${uid}/plan`, { plan_key: 'enterprise', tag_limit: '', extra_tags: '0' }, `/admin/customers/${uid}`);
    ok(Pl.info(db.prepare('SELECT * FROM users WHERE id=?').get(uid)).limit === null, 'Enterprise has no limit until you set one');
    await admin.post(`/admin/customers/${uid}/plan`, { plan_key: 'enterprise', tag_limit: '40', extra_tags: '0' }, `/admin/customers/${uid}`);
    ok(Pl.info(db.prepare('SELECT * FROM users WHERE id=?').get(uid)).limit === 40, 'Enterprise uses the limit you set');
    q = await lc.req('/app/billing');
    ok(q.text_.includes('Enterprise') && q.text_.includes('Tailored to your business'), 'customer sees their Enterprise plan');
    await admin.post(`/admin/customers/${uid}/plan`, { plan_key: 'basic', tag_limit: '', extra_tags: '0' }, `/admin/customers/${uid}`);
    ok(Pl.info(db.prepare('SELECT * FROM users WHERE id=?').get(uid)).limit === 1, 'Basic includes 1 tag');
    await admin.post(`/admin/customers/${uid}/plan`, { plan_key: 'none', tag_limit: '', extra_tags: '0' }, `/admin/customers/${uid}`);
    ok(Pl.info(db.prepare('SELECT * FROM users WHERE id=?').get(uid)).limit === null, 'a customer can be set to no limit');
    await admin.post(`/admin/customers/${uid}/plan`, { plan_key: '', tag_limit: '', extra_tags: '0' }, `/admin/customers/${uid}`);
    // Stripe: the plan item and extra-tag items are read separately.
    B.applySubscription(db.prepare('SELECT * FROM users WHERE id=?').get(uid), { id: 'sub_lim', status: 'active', items: { data: [
      { id: 'si_x', quantity: 2, price: { id: 'price_xm', recurring: { interval: 'month' } } },
      { id: 'si_p', quantity: 1, price: { id: 'price_m', nickname: 'Pro monthly', recurring: { interval: 'month' } } }] } });
    let lu = db.prepare('SELECT * FROM users WHERE id=?').get(uid);
    ok(lu.plan_name === 'Monthly' && lu.stripe_extra_tags === 2, 'Stripe sync finds the plan and counts bought extra tags');
    db.prepare("UPDATE users SET plan_key='pro', stripe_customer_id='cus_lim' WHERE id=?").run(uid);
    ok(Pl.info(db.prepare('SELECT * FROM users WHERE id=?').get(uid)).limit === 5, 'bought extra tags raise the limit');
    q = await lc.req('/app/billing');
    ok(q.text_.includes('Included tags') && q.text_.includes('Extra tags') && q.text_.includes('5 in use') && q.text_.includes('Your plan') && q.text_.includes('>Pro<') && q.text_.includes('action="/app/billing/extra-tags"'), 'Plan & billing shows the plan type, tags in use and Add more tags');
    // Buying extra tags (Stripe faked).
    const calls = [];
    const fake = {
      subscriptions: {
        retrieve: async () => ({ id: 'sub_lim', items: { data: [{ id: 'si_x', quantity: 2, price: { id: 'price_xm', recurring: { interval: 'month' } } }, { id: 'si_p', quantity: 1, price: { id: 'price_m', recurring: { interval: 'month' } } }] } }),
        update: async (id, args) => { calls.push(args); return { id, status: 'active', items: { data: [{ id: 'si_x', quantity: args.items[0].quantity, price: { id: 'price_xm' } }, { id: 'si_p', quantity: 1, price: { id: 'price_m' } }] } }; },
      },
      prices: { retrieve: async id => ({ id, recurring: { interval: id === 'price_xy' ? 'year' : 'month' } }) },
    };
    B._setStripe(fake);
    q = await lc.post('/app/billing/extra-tags', { qty: '3' }, '/app/billing');
    lu = db.prepare('SELECT * FROM users WHERE id=?').get(uid);
    ok(/Done/.test(decodeURIComponent(q.headers.get('location'))) && calls[0].items[0].id === 'si_x' && calls[0].items[0].quantity === 5 && calls[0].add_invoice_items[0].quantity === 3 && calls[0].proration_behavior === 'always_invoice', 'buying extra tags adds them to the Stripe subscription with the one-off tag charge');
    ok(lu.stripe_extra_tags === 5 && lu.tags_to_post === 3 && Pl.info(lu).limit === 8, 'bought tags raise the limit straight away and are flagged to post');
    q = await lc.post('/app/billing/extra-tags', { qty: '50' }, '/app/billing');
    ok(/between%201%20and%2020/.test(q.headers.get('location')), 'extra tag quantity is checked');
    fake.subscriptions.update = async () => { throw new Error('card_declined'); };
    q = await lc.post('/app/billing/extra-tags', { qty: '1' }, '/app/billing');
    ok(q.headers.get('location').includes('err=') && db.prepare('SELECT tags_to_post FROM users WHERE id=?').get(uid).tags_to_post === 3, 'a declined card adds nothing');
    q = await admin.req(`/admin/customers/${uid}`);
    ok(q.text_.includes('3 extra tags to post out') && q.text_.includes('Plan and tags'), 'admin sees tags waiting to be posted');
    await admin.post(`/admin/customers/${uid}/posted`, {}, `/admin/customers/${uid}`);
    ok(db.prepare('SELECT tags_to_post FROM users WHERE id=?').get(uid).tags_to_post === 0, 'admin can mark extra tags as posted');
    B._setStripe(require('stripe')('sk_test_dummy'));
  }
  {
    // One-off move of existing customers onto Basic, with extra tags for anything beyond 1.
    const mid = db.prepare("INSERT INTO users (email, name, role, created_at) VALUES ('premig@test.co.uk','Pre','customer',?)").run(Date.now()).lastInsertRowid;
    const free3 = db.prepare('SELECT id FROM tags WHERE user_id IS NULL LIMIT 3').all();
    for (const t of free3) db.prepare('UPDATE tags SET user_id=? WHERE id=?').run(mid, t.id);
    const keep = db.prepare("SELECT id, plan_key FROM users WHERE email='limits@test.co.uk'").get();
    db.prepare("DELETE FROM settings WHERE key='plans_migrated'").run();
    require('child_process').execFileSync(process.execPath, ['-e', "require('./src/db')"], { cwd: require('path').join(__dirname, '..'), env: process.env });
    const m = db.prepare('SELECT plan_key, extra_tags FROM users WHERE id=?').get(mid);
    ok(m.plan_key === 'basic' && m.extra_tags === free3.length - 1, 'existing customers move to Basic with extra tags for the rest');
    ok(db.prepare('SELECT plan_key FROM users WHERE id=?').get(keep.id).plan_key === keep.plan_key, 'customers already on a plan are left alone');
    ok(db.prepare("SELECT 1 FROM settings WHERE key='plans_migrated'").get(), 'the move only runs once');
  }
  console.log('Guide order');
  {
    const P = require('../src/pages');
    const { data } = P.parseForm('guide', { property: 'Stay', wifi_name: 'Net', wifi_pos: 'after', sections: [{ title: 'Alpha', body: 'a' }, { title: 'Beta', body: 'b' }] });
    const html = String(P.renderPage({ id: 1, template: 'guide', name: 'Stay', data: JSON.stringify(data) }));
    ok(data.wifi_pos === 'after' && html.indexOf('Wi-Fi') > html.indexOf('Beta'), 'Wi-Fi can go after the sections');
    ok((html.match(/<details class="sec"><summary>/g) || []).length === 2 && html.includes('<summary>Alpha</summary><p>a</p>') && (html.match(/class="card secs"/g) || []).length === 1, 'guide sections are one list; each opens when tapped');
    const top = String(P.renderPage({ id: 1, template: 'guide', name: 'Stay', data: JSON.stringify({ ...data, wifi_pos: '' }) }));
    ok(top.indexOf('Wi-Fi') < top.indexOf('Alpha'), 'Wi-Fi stays near the top by default');
    ok(P.parseForm('guide', { property: 'S', wifi_pos: 'sideways' }).data.wifi_pos === '', 'only known Wi-Fi positions are kept');
    const ed = String(P.editorFields('guide', data));
    ok(ed.includes('data-rep-up') && ed.includes('data-rep-down') && ed.includes('name="wifi_pos"'), 'guide editor has section arrows and the Wi-Fi position choice');
  }
  console.log('Easier setup');
  {
    const pw = A.hashPassword('fresh-password-123');
    const nid = db.prepare("INSERT INTO users (email, name, business_name, password_hash, role, created_at) VALUES ('fresh@new.test','Fresh Person','Fresh Bakes',?,'customer',?)").run(pw, Date.now()).lastInsertRowid;
    const fresh = new Client();
    await fresh.req('/login', { method: 'POST', form: { email: 'fresh@new.test', password: 'fresh-password-123' } });
    let q = await fresh.req('/app');
    ok(q.text_.includes("Let's get you set up") && !q.text_.includes('tags are live') && !q.text_.includes('Choose a plan to activate your tags'), 'new customer sees one setup checklist, not mixed messages');
    ok(q.text_.includes('class="now"') && q.text_.includes('href="/app/billing"'), 'checklist highlights the next step with a button');
    q = await fresh.req('/app/pages/new');
    ok(q.text_.includes('class="ptype"') && q.text_.includes('class="sketch"') && !q.text_.includes('name="name"'), 'page types are picture cards with no name box');
    ok((q.text_.match(/class="ptype"/g) || []).length === 4 && q.text_.includes('value="direct"') && q.text_.includes('Good for gyms'), 'four main page types with clear descriptions, plus a small open-one-address option');
    { const ad = await admin.req('/admin/customers/' + db.prepare("SELECT id FROM users WHERE role='customer' LIMIT 1").get().id + '/pages/new'); ok((ad.text_.match(/class="card check"/g) || []).length === 4 && ad.text_.includes('value="direct"'), 'admin create-a-page shows the same four types plus the small option'); }
    q = await fresh.post('/app/pages/new', { template: 'reviews' }, '/app/pages/new');
    const fp = db.prepare('SELECT * FROM pages WHERE user_id=?').get(nid);
    ok(q.status === 302 && fp && fp.name === 'Fresh Bakes reviews', 'tapping a page type goes straight to the editor with a name filled in');
    await fresh.post('/app/pages/new', { template: 'reviews' }, '/app/pages/new');
    ok(db.prepare("SELECT 1 FROM pages WHERE user_id=? AND name='Fresh Bakes reviews 2'").get(nid), 'a second page of the same type gets its own name');
    q = await fresh.req(`/app/pages/${fp.id}`);
    ok(q.text_.includes('How do I find my Google review link?') && q.text_.includes('class="linkbtn"') && !q.text_.includes('<h2>Delete page</h2>'), 'editor explains the Google link and keeps Delete as a small link');
    q = await fresh.req('/app');
    ok(/class="done"[\s\S]*Make your page/.test(q.text_), 'checklist ticks off steps as they are done');
  }
  console.log('Step-by-step page flow');
  {
    let q = await cust.post('/app/pages/new', { template: 'guide' }, '/app/pages/new');
    const loc = q.headers.get('location'), gid = parseInt(loc.split('/').pop());
    ok(/\?setup=1$/.test(loc), 'a new page opens in the step-by-step flow');
    q = await cust.req(loc);
    ok(q.text_.includes('data-wizard') && (q.text_.match(/class="wz-step"/g) || []).length === 7 && !q.text_.includes('Show me everything') && q.text_.includes('Finish later') && q.text_.includes('data-mode="setup"') && q.text_.includes('data-live'), 'guest guide flow has its steps, a way out, and the live preview');
    ok(q.text_.includes('name="socials_present"') && q.text_.includes('name="wifi_pos"'), 'the flow still includes every field, so nothing is lost on save');
    q = await cust.req(`/app/pages/${gid}`);
    ok(q.text_.includes('data-mode="edit"') && (q.text_.match(/class="wz-step"/g) || []).length === 7 && q.text_.includes('data-title="Tags"') && !q.text_.includes('Finish later') && !q.text_.includes('name="wizard"') && />Save page</.test(q.text_), 'editing a page later uses the same sections, with Save page always there');
    ok(q.text_.includes('name="socials_present"') && q.text_.includes('name="page_name"'), 'editing in sections keeps every field and the page name');
    q = await admin.req(`/admin/customers/${db.prepare('SELECT user_id FROM pages WHERE id=?').get(gid).user_id}/pages/${gid}`);
    ok(q.text_.includes('data-mode="edit"') && (q.text_.match(/class="wz-step"/g) || []).length === 6, 'admin page editor uses the sections too');
    ok((q.text_.match(/data-wz-first/g) || []).length >= 3, 'admin: tags, share link and delete only show on the first section');
    q = await cust.post(`/app/pages/${gid}`, { page_name: 'Guide', property: 'Sea View', sec: '3' }, `/app/pages/${gid}`);
    ok(q.status === 302 && /#s3$/.test(q.headers.get('location')), 'saving while editing returns to the same section');
    q = await cust.post(`/app/pages/${gid}`, { page_name: 'Guide', property: 'Sea View', wizard: '1' }, loc);
    ok(q.status === 302 && decodeURIComponent(q.headers.get('location')).includes('Your page is live'), 'finishing the flow saves the page and says it is live');
    { const lv = await cust.req(q.headers.get('location')); ok(lv.status === 200 && lv.text_.includes('See it on your phone') && lv.text_.includes('<svg'), 'after finishing setup, a QR code lets them open the page on their phone'); }
    { const nl = await cust.req(`/app/pages/${gid}`); ok(!nl.text_.includes('See it on your phone'), 'the QR check only shows straight after setup'); }
    { const before = db.prepare('SELECT data FROM pages WHERE id=?').get(gid).data;
      const rs = await cust.post(`/app/pages/${gid}/restore`, { page_name: 'Guide', property: 'Draft View' }, `/app/pages/${gid}`);
      ok(rs.status === 200 && rs.text_.includes('value="Draft View"') && rs.text_.includes('Your unsaved changes are back') && db.prepare('SELECT data FROM pages WHERE id=?').get(gid).data === before, 'bringing back unsaved changes fills the editor without saving them');
      ok(rs.text_.includes(`data-draft="wt-draft-${gid}-`), 'the editor keeps unsaved changes in the browser'); }
    q = await cust.post('/app/pages/new', { template: 'direct' }, '/app/pages/new');
    ok(!/setup=1/.test(q.headers.get('location')), 'straight-to-a-link pages skip the flow');
    for (const t of ['reviews', 'links', 'card']) { q = await cust.post('/app/pages/new', { template: t }, '/app/pages/new'); q = await cust.req(q.headers.get('location')); ok(q.status === 200 && q.text_.includes('data-wizard') && q.text_.includes('Connect your tag'), `${t} pages get the step-by-step flow`); }
    ok(q.text_.includes('class="wz-bar"') && q.text_.includes('Finish later'), 'the step-by-step flow has a progress bar and a way to finish later');
  }
  console.log('Title and main colour');
  {
    const PGt = require('../src/pages'), lu = { up: '/u', rm: '/r' };
    for (const fn of ['editorSteps', 'editorFields']) {
      const withLogo = String(PGt[fn]('reviews', { business: 'Willow' }, { logo: 'abc.png', logoUrls: lu })), noLogo = String(PGt[fn]('reviews', { business: 'Willow' }, { logoUrls: lu }));
      ok(withLogo.includes('<label for="f-business">Title') && !withLogo.includes('>Business name<'), `${fn}: the basics asks for a Title, not a business name`);
      ok(withLogo.includes('data-acc-pick data-logo="/u/abc.png"') && noLogo.includes('data-acc-pick data-logo=""'), `${fn}: main colour choice is ready to show the logo's two main colours`);
    }
  }
  console.log('Find my review link');
  {
    const gcfg = require('../src/config'), PGf = require('../src/pages');
    const was = gcfg.GOOGLE_PLACES_API_KEY; gcfg.GOOGLE_PLACES_API_KEY = '';
    ok(String(PGf.editorSteps('reviews', {})).includes('data-gfind-web') && (await cust.req('/app/places?q=corner')).status === 404, 'without a Places key, the editor offers to open Google instead of searching');
    gcfg.GOOGLE_PLACES_API_KEY = 'places-key';
    ok(String(PGf.editorSteps('reviews', {})).includes('data-gfind="/app/places"'), 'with a Places key, the editor has a Find my link search');
    const fr = await cust.req('/app/places?q=Corner%20Cafe%20Banbridge'); const fj = JSON.parse(fr.text_);
    ok(fj.ok && fj.places.length === 1 && fj.places[0].reviewUrl === 'https://search.google.com/local/writereview?placeid=ChIJcornercafe1234567', 'searching returns the business with its write-a-review link');
    ok(fj.places[0].id === 'ChIJcornercafe1234567', 'search results carry the place so its review count can be shown');
    const inf = JSON.parse((await cust.req('/app/places/info?id=ChIJcornercafe1234567')).text_);
    ok(inf.ok && inf.name === 'The Corner Café' && typeof inf.count === 'number', 'picking a business shows how many Google reviews it has');
    ok((await cust.req('/app/places/info?id=nonsense')).status === 404, 'a made-up place is refused');
    { const R = require('../src/reviews'), uid = db.prepare("INSERT INTO users (email, name, role, created_at) VALUES ('track@t.test','T','customer',?)").run(Date.now()).lastInsertRowid;
      const link = 'https://search.google.com/local/writereview?placeid=ChIJcornercafe1234567';
      ok(R.trackFromReviewLink(uid, link) && db.prepare("SELECT external_id FROM review_sources WHERE user_id=?").get(uid).external_id === 'place:ChIJcornercafe1234567', 'saving a page with a picked Google link puts its rating on the dashboard');
      ok(!R.trackFromReviewLink(uid, link) && db.prepare("SELECT COUNT(*) n FROM review_sources WHERE user_id=?").get(uid).n === 1, 'it is only added once');
      ok(!R.trackFromReviewLink(uid, 'https://g.page/r/abc/review'), 'other review links are left alone');
      // admin fixes a wrong Google listing for a customer
      db.prepare("UPDATE review_sources SET external_id='place:ChIJwrongplace12345678' WHERE user_id=?").run(uid);
      const pg = db.prepare("INSERT INTO pages (public_id, user_id, template, name, data, created_at, updated_at) VALUES ('admgfix1', ?, 'reviews', 'R', ?, ?, ?)").run(uid, JSON.stringify({ google_url: 'https://g.page/r/wrong/review' }), Date.now(), Date.now()).lastInsertRowid;
      let a = await admin.req(`/admin/customers/${uid}`);
      ok(a.status === 200 && a.text_.includes('Google reviews') && a.text_.includes(`action="/admin/customers/${uid}/google"`) && /data-gfind-connect/.test(a.text_), 'admin customer page has a Google reviews box with a business search');
      a = await admin.post(`/admin/customers/${uid}/google`, { link: 'ChIJcornercafe1234567', replace: '1', pages: '1' }, `/admin/customers/${uid}`);
      const srcs = db.prepare("SELECT external_id FROM review_sources WHERE user_id=?").all(uid).map(x => x.external_id);
      ok(a.status === 302 && srcs.length === 1 && srcs[0] === 'place:ChIJcornercafe1234567', 'admin can replace a wrong Google listing with the right one');
      ok(JSON.parse(db.prepare('SELECT data FROM pages WHERE id=?').get(pg).data).google_url === 'https://search.google.com/local/writereview?placeid=ChIJcornercafe1234567', 'and the review button on their review page points to the right business');
      const sid = db.prepare("SELECT id FROM review_sources WHERE user_id=?").get(uid).id;
      await admin.post(`/admin/customers/${uid}/google/${sid}/delete`, {}, `/admin/customers/${uid}`);
      ok(!db.prepare("SELECT 1 FROM review_sources WHERE user_id=?").get(uid), 'admin can remove a Google listing'); }
    gcfg.GOOGLE_PLACES_API_KEY = was;
  }
  console.log('Save our contact on review pages');
  {
    const PL = require('../src/pages');
    ok(String(PL.editorSteps('reviews', {})).includes('name="save_contact"') && String(PL.editorFields('reviews', {})).includes('name="sc_phone"'), 'review pages offer a Save our contact button under Anything else');
    const base = { business: 'The Hatch', google_url: 'https://g.page/r/x/review' };
    ok(PL.parseForm('reviews', { ...base, save_contact: '1' }).errors.some(e => /Save our contact/.test(e)), 'switching it on asks for a phone number or email');
    const on = PL.parseForm('reviews', { ...base, save_contact: '1', sc_name: 'The Hatch', sc_phone: '028 9000 0000', sc_website: 'hatch.example' });
    ok(!on.errors.length && on.data.save_contact === '1' && on.data.sc_website === 'https://hatch.example/', 'the contact details are saved');
    const uid = db.prepare("INSERT INTO users (email, name, role, created_at, account_status, billing_exempt) VALUES ('sc@t.test','S','customer',?, 'active', 1)").run(Date.now()).lastInsertRowid;
    db.prepare("INSERT INTO pages (public_id, user_id, template, name, data, created_at, updated_at) VALUES ('screv1', ?, 'reviews', 'R', ?, ?, ?)").run(uid, JSON.stringify(on.data), Date.now(), Date.now());
    let g = await visitor.req('/p/screv1');
    ok(g.text_.includes('href="/p/screv1/contact.vcf"') && g.text_.includes('Save our contact'), 'the review page shows the button');
    g = await visitor.req('/p/screv1/contact.vcf');
    ok(g.status === 200 && /ORG:The Hatch/.test(g.text_) && /TEL;TYPE=CELL:028 9000 0000/.test(g.text_) && /N:The Hatch;;;;/.test(g.text_), 'it saves the business as a contact with its phone number');
    db.prepare("UPDATE pages SET data=? WHERE public_id='screv1'").run(JSON.stringify({ ...on.data, save_contact: '' }));
    ok(!(await visitor.req('/p/screv1')).text_.includes('contact.vcf') && (await visitor.req('/p/screv1/contact.vcf')).status === 404, 'switched off, there is no button and no contact file');
  }
  console.log('Forms on pages');
  {
    const PL = require('../src/pages');
    for (const t of ['reviews', 'links', 'guide', 'card']) ok(String(PL.editorSteps(t, {})).includes('name="form_on"') && String(PL.editorFields(t, {})).includes('name="form_q[0][label]"'), `${t} pages can have a form`);
    ok(String(PL.editorFields('reviews', {})).includes('value="Name"'), 'a new form starts with name, email, phone and message questions');
    const base = { business: 'The Hatch', google_url: 'https://g.page/r/x/review', form_present: '1', form_email: '1' };
    ok(PL.parseForm('reviews', { ...base, form_on: '1' }).errors.some(e => /at least one question/.test(e)), 'switching a form on with no questions asks for one');
    ok(PL.parseForm('reviews', { ...base, form_on: '1', form_q: { 0: { label: 'When', type: 'choice', opts: 'Morning' } } }).errors.some(e => /two choices/.test(e)), 'a pick-from-a-list question needs at least two choices');
    const fd = PL.parseForm('reviews', { ...base, form_on: '1', form_label: 'Request a quote', form_thanks: 'Cheers, talk soon', form_q: {
      0: { label: 'Name', type: 'text', req: '1' }, 1: { label: 'Email', type: 'email', req: '1' }, 2: { label: 'Guests', type: 'number' },
      3: { label: 'When', type: 'choice', opts: 'Morning, Afternoon' }, 4: { label: 'Date', type: 'date' }, 5: { label: 'Join our list', type: 'check' }, 6: { label: '', type: 'text' } } });
    ok(!fd.errors.length && fd.data.form.on && fd.data.form.q.length === 6 && fd.data.form.q[3].opts.join('|') === 'Morning|Afternoon', 'the form and its questions are saved, empty ones dropped');
    const uid = db.prepare("SELECT id FROM users WHERE email='sam@cafe.test'").get().id;
    const pid = db.prepare("INSERT INTO pages (public_id, user_id, template, name, data, created_at, updated_at) VALUES ('frm1', ?, 'reviews', 'Quotes page', ?, ?, ?)").run(uid, JSON.stringify(fd.data), Date.now(), Date.now()).lastInsertRowid;
    let g = await visitor.req('/p/frm1');
    ok(g.text_.includes('href="/p/frm1/form"') && g.text_.includes('Request a quote'), 'the page shows the form button');
    g = await visitor.req('/p/frm1/form');
    ok(g.status === 200 && g.text_.includes('name="q0"') && g.text_.includes('type="email"') && g.text_.includes('<option>Afternoon</option>') && g.text_.includes('type="date"'), 'tapping it opens the form with the right kind of boxes');
    g = await visitor.req('/p/frm1/form', { method: 'POST', form: { q0: '', q1: 'not-an-email', q2: 'lots' } });
    ok(g.status === 400 && g.text_.includes('Please fill in') && g.text_.includes('look like an email') && g.text_.includes('needs to be a number') && g.text_.includes('value="lots"'), 'missing or wrong answers are explained and what they typed is kept');
    g = await visitor.req('/p/frm1/form', { method: 'POST', form: { q0: 'Bot', q1: 'b@b.test', website: 'spam.example' } });
    ok(g.status === 200 && !db.prepare('SELECT 1 FROM form_responses WHERE page_id=?').get(pid), 'spam bots are quietly ignored');
    g = await visitor.req('/p/frm1/form', { method: 'POST', form: { q0: 'Jo <b>Bloggs</b>', q1: 'jo@example.test', q2: '4', q3: 'Afternoon', q4: '2026-05-04', q5: 'Yes' } });
    const row = db.prepare('SELECT * FROM form_responses WHERE page_id=?').get(pid);
    ok(g.status === 200 && g.text_.includes('Cheers, talk soon') && row && row.user_id === uid && !row.read_at && JSON.parse(row.answers)[0].a === 'Jo <b>Bloggs</b>', 'a filled-in form is saved for the business and thanks the visitor');
    let a = await cust.req('/app');
    ok(a.text_.includes('href="/app/responses"') && a.text_.includes('1 new form response') && /class="nbadge"[^>]*>1</.test(a.text_), 'the portal shows Responses with a count of new ones');
    a = await cust.req('/app/responses');
    ok(a.text_.includes('Jo &lt;b&gt;Bloggs&lt;/b&gt;') && a.text_.includes('mailto:jo@example.test') && a.text_.includes('04/05/2026') && a.text_.includes('Quotes page'), 'responses show every answer, safely, with tap-to-email');
    a = await cust.req('/app/responses.csv');
    ok(a.status === 200 && /text\/csv/.test(a.headers.get('content-type')) && a.text_.includes('Received,Page,Form,Name,Email,Guests,When,Date,Join our list') && a.text_.includes('jo@example.test'), 'responses download as a spreadsheet');
    await cust.post(`/app/responses/${row.id}/read`, {}, '/app/responses');
    ok(db.prepare('SELECT read_at FROM form_responses WHERE id=?').get(row.id).read_at, 'a response can be marked as read');
        ok((await visitor.req(`/app/responses/${row.id}/delete`, { method: 'POST', form: {} })).status !== 200 && db.prepare('SELECT 1 FROM form_responses WHERE id=?').get(row.id), 'nobody else can delete it');
    await cust.post(`/app/responses/${row.id}/delete`, {}, '/app/responses');
    ok(!db.prepare('SELECT 1 FROM form_responses WHERE id=?').get(row.id), 'the business can delete a response');
    ok(require('../src/forms').csv([{ created_at: 0, page_name: 'P', form_label: 'F', answers: [{ q: 'Name', a: '=HYPERLINK(1)' }] }]).includes("'=HYPERLINK"), 'spreadsheet cells that look like formulas are made plain text');
    db.prepare("UPDATE pages SET data=? WHERE id=?").run(JSON.stringify({ ...fd.data, form: { ...fd.data.form, on: false } }), pid);
    ok(!(await visitor.req('/p/frm1')).text_.includes('/p/frm1/form') && (await visitor.req('/p/frm1/form')).status === 404, 'switched off, there is no button and the form takes no answers');
    db.prepare('DELETE FROM pages WHERE id=?').run(pid);
  }
  console.log('Guest guide languages');
  {
    const gcfg = require('../src/config'), was = gcfg.GOOGLE_PLACES_API_KEY; gcfg.GOOGLE_PLACES_API_KEY = 'places-key';
    const PL = require('../src/pages');
    const uid = db.prepare("INSERT INTO users (email, name, role, created_at, account_status, billing_exempt) VALUES ('guide-lang@t.test','G','customer',?, 'active', 1)").run(Date.now()).lastInsertRowid;
    const data = { property: "The Robin's Nest", welcome: 'Welcome to our cottage', wifi_name: 'RobinWifi', wifi_password: 'secret123', sections: [{ title: 'Parking', body: 'Park on the drive' }] };
    db.prepare("INSERT INTO pages (public_id, user_id, template, name, data, created_at, updated_at) VALUES ('guidelang1', ?, 'guide', 'Guide', ?, ?, ?)").run(uid, JSON.stringify(data), Date.now(), Date.now());
    let g = await visitor.req('/p/guidelang1');
    ok(g.text_.includes('class="lang"') && g.text_.includes('href="?lang=fr"') && g.text_.includes('Français'), 'guest guides have a language button');
    g = await visitor.req('/p/guidelang1?lang=fr');
    ok(g.text_.includes('[fr] Welcome to our cottage') && g.text_.includes('[fr] Park on the drive') && g.text_.includes('<html lang="fr"'), 'picking a language translates the guide');
    ok(g.text_.includes("The Robin&#39;s Nest") && !g.text_.includes('[fr] The Robin') && g.text_.includes('RobinWifi') && g.text_.includes('secret123') && !g.text_.includes('[fr] RobinWifi'), 'the property name and Wi-Fi details stay as written');
    const n = google.translated; await visitor.req('/p/guidelang1?lang=fr');
    ok(google.translated === n, 'translations are kept, so Google is only asked once');
    ok(!(await visitor.req('/p/guidelang1?lang=xx')).text_.includes('[xx]'), 'unknown languages are ignored');
    db.prepare("UPDATE pages SET data=? WHERE public_id='guidelang1'").run(JSON.stringify({ ...data, no_lang: '1' }));
    g = await visitor.req('/p/guidelang1?lang=fr');
    ok(!g.text_.includes('class="lang"') && !g.text_.includes('[fr]'), 'hosts can switch the language button off');
    ok(String(PL.editorSteps('guide', {})).includes('name="lang_btn"') && PL.parseForm('guide', { property: 'X' }).data.no_lang === '1' && PL.parseForm('guide', { property: 'X', lang_btn: '1' }).data.no_lang === '', 'the guide editor has a switch for it');
    gcfg.GOOGLE_PLACES_API_KEY = '';
    db.prepare("UPDATE pages SET data=? WHERE public_id='guidelang1'").run(JSON.stringify(data));
    ok(!(await visitor.req('/p/guidelang1')).text_.includes('class="lang"'), 'without a Google key there is no language button');
    gcfg.GOOGLE_PLACES_API_KEY = was;
  }
  console.log('Business card layouts');
  {
    const PL = require('../src/pages');
    const steps = String(PL.editorSteps('card', {}, { logoUrls: { up: '/u', rm: '/r', photoUp: '/pu', photoRm: '/pr' } }));
    ok(steps.includes('Photo, logo and layout') && steps.includes('data-kind="photo"') && /data-logo-box data-up="\/u"/.test(steps), 'card setup has one step for photo, logo and layout');
    ok(['classic', 'photo', 'compact'].every(k => steps.includes(`name="layout" value="${k}"`)), 'customers can pick from three card layouts');
    ok(PL.parseForm('card', { name: 'A', layout: 'compact' }).data.layout === 'compact' && PL.parseForm('card', { name: 'A', layout: 'nope' }).data.layout === 'classic', 'the layout is saved, and anything unknown falls back to Classic');
    const card = (layout, photo, logo) => PL.renderPage({ template: 'card', public_id: 'x', data: JSON.stringify({ name: 'Jo Bloggs', layout }), photo, logo });
    ok(card('photo', 'p.jpg', 'l.png').includes('bc-cover has-photo') && card('photo', '', 'l.png').includes('bc-cover-logo') && card('photo', '', '').includes('bc-cover-init'), 'Big photo fills the top with the photo, else the logo, else initials');
    ok(card('compact', 'p.jpg', 'l.png').includes('bc-l-compact') && card('compact', '', 'l.png').includes('bc-cmark solo') && card('compact', '', '').includes('>JB<'), 'Side by side copes with photo, logo or neither');
    ok(card('', 'p.jpg', '').includes('bc-band') && card('', 'p.jpg', '').includes('bc-av'), 'existing cards keep the Classic look');
    ok(['classic', 'photo', 'compact'].every(l => !card(l, 'p.jpg', 'l.png').includes('src="/u/l.png"')), 'with a photo and a logo, no small logo is squeezed into the corner');
  }
  console.log('Google reviews in the monthly report');
  {
    const R = require('../src/report');
    const rep = R.build({ business_name: 'X', email: 'x@x.test' }, R.lastMonth(), null, { googleNow: [{ name: 'The Corner Café', rating: 4.7, count: 132 }] });
    ok(rep.html.includes('Your Google reviews') && rep.html.includes('4.7') && rep.html.includes('<b>132</b> reviews') && rep.html.includes('★'), 'the monthly report shows the Google review count with stars');
    ok(/Google reviews.*4\.7 stars, 132 reviews right now/.test(rep.text), 'and the plain-text version has it too');
    const none = R.build({ business_name: 'X', email: 'x@x.test' }, R.lastMonth(), null);
    ok(!none.html.includes('Your Google reviews'), 'no Google box when no listing is connected');
  }
  console.log('Start from your type of business');
  {
    let q = await cust.req('/app/pages/new');
    ok(q.text_.includes('What kind of business are you?') && q.text_.includes('value="gym" data-page="links"'), 'create a page asks what kind of business it is');
    q = await cust.post('/app/pages/new', { template: 'links', business_type: 'gym' }, '/app/pages/new');
    let pg = db.prepare('SELECT * FROM pages WHERE user_id=? ORDER BY id DESC LIMIT 1').get(custId);
    ok(JSON.stringify(JSON.parse(pg.data).links.map(l => l.label)) === JSON.stringify(['Join now', 'Class timetable', 'Book a class']), 'a gym links page starts with sign-up, timetable and booking buttons');
    q = await cust.post('/app/pages/new', { template: 'reviews', business_type: 'barber' }, '/app/pages/new');
    pg = db.prepare('SELECT * FROM pages WHERE user_id=? ORDER BY id DESC LIMIT 1').get(custId);
    ok(/Happy with the result/.test(JSON.parse(pg.data).message), 'a barber review page starts with a fitting message');
    q = await cust.post('/app/pages/new', { template: 'guide', business_type: 'stay' }, '/app/pages/new');
    pg = db.prepare('SELECT * FROM pages WHERE user_id=? ORDER BY id DESC LIMIT 1').get(custId);
    const PGs = require('../src/pages'), gd = JSON.parse(pg.data);
    ok(gd.sections.length === 4 && gd.sections[0].title === 'House rules' && !String(PGs.renderPage({ ...pg, data: JSON.stringify({ ...gd, property: 'Sea View' }) })).includes('House rules'), 'a holiday let guide starts with section titles, hidden from guests until they have text');
    q = await cust.post('/app/pages/new', { template: 'reviews', business_type: 'nonsense' }, '/app/pages/new');
    ok(q.status === 302, 'an unknown business type is ignored');
  }
  console.log('Setup polish');
  {
    const pg = db.prepare("SELECT * FROM pages WHERE user_id=? AND template='reviews' ORDER BY id DESC LIMIT 1").get(custId);
    const tok = await cust.csrf(`/app/pages/${pg.id}`);
    let q = await cust.req(`/app/pages/${pg.id}/colours`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ _csrf: tok, logo_accent: '#1e5a3c', logo_theme: 'bold', logo_light: '' }).toString() });
    const cd = JSON.parse(db.prepare('SELECT data FROM pages WHERE id=?').get(pg.id).data);
    ok(q.status === 200 && JSON.parse(q.text_).ok && cd.accent === '#1E5A3C' && cd.theme === 'bold', 'colours matched to a new logo save straight away');
    q = await cust.req(`/app/pages/${pg.id}/colours`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ _csrf: tok, logo_accent: 'red' }).toString() });
    ok(!JSON.parse(q.text_).ok, 'a colour that is not a hex code is ignored');
    q = await cust.post(`/app/pages/${pg.id}/preview`, { business: 'X', message: '', google_url: '' }, `/app/pages/${pg.id}`);
    ok(/class="b ghost-b"/.test(q.text_) && /add your Google link/.test(q.text_), 'the preview shows the Google button faded until the link is added');
    ok(!/class="b ghost-b"/.test(String(require('../src/pages').renderPage({ ...pg, data: JSON.stringify({ business: 'X' }) }))), 'the real page never shows a button without a link');
  }
  console.log('Sales team');
  {
    const scfg = require('../src/config');
    let off = await admin.req('/admin/sales');
    ok(off.status === 302 && off.headers.get('location') === '/admin', 'sales team is switched off by default and its pages go back to the overview');
    off = await admin.req('/admin');
    ok(!off.text_.includes('href="/admin/sales"'), 'the admin menu hides Sales team while it is off');
    off = await admin.req('/admin/customers/new');
    ok(!off.text_.includes('Referred by') && off.text_.includes('name="referred_by"'), 'the Referred by box is hidden but kept while sales team is off');
    scfg.SALES_TEAM = true;
    let q = await admin.post('/admin/sales', { name: 'Harry Biggerstaff', email: 'harry@sales.test', phone: '07700 900111' }, '/admin/sales');
    const sp = db.prepare("SELECT * FROM salespeople WHERE name='Harry Biggerstaff'").get();
    ok(q.status === 302 && sp && sp.slug === 'harry' && q.headers.get('location').startsWith(`/admin/sales/${sp.id}`), 'admin adds a salesperson and gets a short link code');
    await admin.post('/admin/sales', { name: 'Harry Jones' }, '/admin/sales');
    ok(db.prepare("SELECT slug FROM salespeople WHERE name='Harry Jones'").get().slug === 'harry-jones', 'a second person with the same first name gets their own code');
    q = await admin.req(`/admin/sales/${sp.id}`);
    ok(q.status === 200 && q.text_.includes('<svg') && q.text_.includes('?ref=harry') && q.text_.includes('qr.png'), 'salesperson page shows their QR code, link and download');
    q = await admin.req(`/admin/sales/${sp.id}/qr.png`);
    ok(q.status === 200 && q.headers.get('content-type') === 'image/png', 'QR code downloads as a PNG');
    q = await admin.req(`/admin/sales/${sp.id}/card`);
    ok(q.status === 200 && q.text_.includes('Harry Biggerstaff') && q.text_.includes('<svg'), 'a printable QR card is available');
    const fd = new FormData();
    for (const [k, v] of Object.entries({ full_name: 'Niamh Kelly', email: 'niamh@bakery.test', business_name: 'Kelly Bakes', business_type: 'Bakery', phone: '07700 900222', ref: 'harry' })) fd.append(k, v);
    await fetch(base + '/api/enquiry', { method: 'POST', headers: { origin: 'https://whatstappenin.com' }, body: fd });
    const enq = db.prepare("SELECT * FROM enquiries WHERE email='niamh@bakery.test'").get();
    ok(enq && enq.referred_by === 'harry', 'a sign-up through their QR code is filed under them');
    q = await admin.req(`/admin/sales/${sp.id}`);
    ok(q.text_.includes('Niamh Kelly') && q.text_.includes(`/admin/customers/new?enquiry=${enq.id}`), 'their page lists the sign-up with Add as customer');
    q = await admin.req(`/admin/customers/new?enquiry=${enq.id}`);
    ok(q.text_.includes('<option value="harry" selected>Harry Biggerstaff'), 'adding the customer keeps them credited to the salesperson');
    q = await admin.req('/admin/enquiries');
    ok(q.text_.includes('Referred by Harry Biggerstaff'), 'enquiries show the salesperson by name');
    q = await admin.req('/admin/sales');
    ok(q.text_.includes('Harry Biggerstaff') && q.text_.includes('Your team'), 'sales team list shows each person');
    await admin.post(`/admin/sales/${sp.id}`, { name: 'Harry B', email: '', phone: '' }, `/admin/sales/${sp.id}`);
    const sp2 = db.prepare('SELECT * FROM salespeople WHERE id=?').get(sp.id);
    ok(sp2.name === 'Harry B' && sp2.slug === 'harry' && sp2.active === 0, 'renaming keeps the link code and unticking marks them inactive');
    q = await cust.req('/admin/sales');
    ok(q.status === 302 || q.status === 403 || q.status === 404, "customers can't open the sales team");
    scfg.SALES_TEAM = false;
  }
  console.log('Menu button and mini game');
  {
    const PGm = require('../src/pages');
    ok(!PGm.TEMPLATES.menu, 'the menu is a button on a page, not a page type');
    let q = await cust.post('/app/pages/new', { template: 'reviews', name: 'Cafe table' }, '/app/pages/new');
    const mp = db.prepare('SELECT * FROM pages WHERE user_id=? ORDER BY id DESC LIMIT 1').get(custId);
    q = await cust.req(`/app/pages/${mp.id}`);
    ok(q.status === 200 && q.text_.includes('+ Add dish') && q.text_.includes('+ Add a section') && q.text_.includes('name="game"'), 'editor has the menu builder and the game switch');
    const names = h => new Set([...String(h).matchAll(/name="([^"]+)"/g)].map(m => m[1]));
    for (const t of ['reviews', 'card', 'guide', 'links']) {
      const a = names(PGm.editorSteps(t, {})), b = names(PGm.editorFields(t, {}));
      ok(a.size === b.size && [...a].every(n => b.has(n)) && a.has('game') && (t === 'card' ? !a.has('menu[0][h]') : a.has('menu[0][items][0][name]') && a.has('menu[0][h]')), `${t}: step-by-step and full editor have the same fields, game included (menu on all but business cards)`);
    }
    ok(names(PGm.editorSteps('card', { menu_rows: [{ name: 'Tea' }] })).has('menu[0][h]'), 'a business card that already has a menu still shows it');
    const form = { business: 'Willow Café', google_url: 'https://g.page/r/abc/review', 'socials[instagram]': 'https://instagram.com/willow', menu_note: 'Tell us about any allergies.', game: '1',
      'menu_rows[0][t]': 'h', 'menu_rows[0][h]': 'Drinks', 'menu_rows[1][t]': 'i', 'menu_rows[1][name]': 'Flat white', 'menu_rows[1][price]': '3.2',
      'menu_rows[2][t]': 'h', 'menu_rows[2][h]': 'Mains', 'menu_rows[3][t]': 'i', 'menu_rows[3][name]': 'Soup of the day', 'menu_rows[3][price]': '5.5', 'menu_rows[3][desc]': 'With wheaten bread', 'menu_rows[3][diet]': 'V',
      'menu_rows[4][t]': 'i', 'menu_rows[4][name]': 'Fish of the day', 'menu_rows[4][price]': 'Market price', 'menu_rows[5][t]': 'h', 'menu_rows[5][h]': '' };
    await cust.post(`/app/pages/${mp.id}`, form, `/app/pages/${mp.id}`);
    const md = JSON.parse(db.prepare('SELECT data FROM pages WHERE id=?').get(mp.id).data);
    ok(md.menu_rows.length === 5 && md.menu_rows[0].h === 'Drinks' && md.menu_rows[3].diet === 'V' && md.game === true, 'menu saves headings and dishes in order, dropping blank rows');
    const pub = await new Client().req(`/p/${mp.public_id}`);
    ok(pub.status === 200 && pub.text_.includes('data-open="mn">See our menu') && pub.text_.includes('Review us on Google'), 'page keeps its own buttons and adds See our menu');
    ok(pub.text_.includes('£3.20') && pub.text_.includes('£5.50') && pub.text_.includes('Market price') && pub.text_.includes('With wheaten bread') && pub.text_.includes('Tell us about any allergies.'), 'menu shows dishes, tidy prices and the note');
    ok(/role="tab"[^>]*aria-selected="true" data-tab="0">Drinks/.test(pub.text_) && /data-tab="1">Mains/.test(pub.text_) && /id="mp1" role="tabpanel" aria-labelledby="mt1" hidden/.test(pub.text_), 'each heading is a tab, one section shows at a time');
    ok(pub.text_.includes('data-open="gm"') && pub.text_.includes('Match the pairs'), 'game switched on: page shows the play button');
    ok(pub.text_.includes('data-gm-time') && pub.text_.includes('wt-game-best-ms'), 'the game times how long it takes');
    ok(/Review us on Google<\/a><button type="button" class="b alt" data-open="mn">See our menu/.test(pub.text_) && pub.text_.indexOf('data-open="gm"') < pub.text_.indexOf('class="card follow"'), 'menu and game buttons sit with the review buttons at the top');
    q = await cust.post(`/app/pages/${mp.id}`, { ...form, 'menu_rows[3][name]': '' }, `/app/pages/${mp.id}`);
    ok(JSON.parse(db.prepare('SELECT data FROM pages WHERE id=?').get(mp.id).data).menu_rows.length === 5 && /Every dish on the menu needs a name/.test(decodeURIComponent(q.headers.get('location') || '') + (q.text_ || '')), 'a dish with a price but no name is refused');
    const secForm = { business: 'Willow Café', google_url: 'https://g.page/r/abc/review',
      'menu[0][h]': 'Drinks', 'menu[0][items][0][name]': 'Latte', 'menu[0][items][0][price]': '3.5', 'menu[0][items][1][name]': '', 'menu[0][items][1][price]': '',
      'menu[1][h]': 'Mains', 'menu[1][items][0][name]': 'Ulster fry', 'menu[1][items][0][price]': '9.5', 'menu[1][items][0][desc]': 'The works', 'menu[1][items][0][diet]': '',
      'menu[2][h]': '', 'menu[2][items][0][name]': '' };
    await cust.post(`/app/pages/${mp.id}`, secForm, `/app/pages/${mp.id}`);
    const sd = JSON.parse(db.prepare('SELECT data FROM pages WHERE id=?').get(mp.id).data).menu_rows;
    ok(JSON.stringify(sd.map(r => r.h || r.name)) === JSON.stringify(['Drinks', 'Latte', 'Mains', 'Ulster fry']) && sd[3].desc === 'The works', 'menu sections save with their dishes, skipping empty ones');
    {
      const subForm = { ...secForm, 'menu[0][items][0][sub]': 'Hot drinks', 'menu[0][items][1][name]': 'Latte', 'menu[0][items][1][price]': '3.5',
        'menu[0][items][2][sub]': 'Cold drinks', 'menu[0][items][3][name]': 'Iced tea', 'menu[0][items][3][price]': '3', 'menu[0][items][4][sub]': 'Empty one', 'menu[0][items][5][sub]': '' };
      await cust.post(`/app/pages/${mp.id}`, subForm, `/app/pages/${mp.id}`);
      const sr = JSON.parse(db.prepare('SELECT data FROM pages WHERE id=?').get(mp.id).data).menu_rows;
      ok(JSON.stringify(sr.map(r => r.h || r.s || r.name)) === JSON.stringify(['Drinks', 'Hot drinks', 'Latte', 'Cold drinks', 'Iced tea', 'Empty one', 'Mains', 'Ulster fry']) && sr[1].t === 's', 'sub-headings save inside a section, in order');
      const pub = String(PGm.renderPage({ ...mp, data: JSON.stringify({ ...JSON.parse(db.prepare('SELECT data FROM pages WHERE id=?').get(mp.id).data) }) }));
      ok(pub.includes('<h4 class="mi-sub">Hot drinks</h4>') && pub.includes('<h4 class="mi-sub">Cold drinks</h4>') && !pub.includes('Empty one') && pub.indexOf('Hot drinks') < pub.indexOf('Latte') && pub.indexOf('Latte') < pub.indexOf('Cold drinks'), 'sub-headings show in the menu; one with no dishes after it is left out');
      const ed = String(PGm.editorSteps('reviews', { menu_rows: sr }));
      ok(ed.includes('value="Hot drinks"') && ed.includes('data-mb-addsub') && ed.includes('name="menu[0][items][0][sub]"'), 'the menu editor shows sub-headings and a button to add one');
      await cust.post(`/app/pages/${mp.id}`, secForm, `/app/pages/${mp.id}`);
    }
    q = await cust.req(`/app/pages/${mp.id}`);
    {
      const big = { menu_rows: [{ t: 'h', h: 'Drinks' }, ...Array.from({ length: 12 }, (_, i) => ({ name: 'Drink ' + i, price: '2' })), { t: 'h', h: 'Food' }, { name: 'Toast', price: '3' }] };
      const st = String(PGm.editorSteps('reviews', big));
      ok((st.match(/data-mb-grip/g) || []).length === 16, 'every dish (and the blank dish and sub-heading to copy) has a handle to move it');
      ok(st.includes('data-title="Menu"') && (st.match(/class="mb-sec shut"/g) || []).length === 2 && st.includes('>12 dishes<') && st.includes('>1 dish<') && st.includes('Open all sections'), 'the menu has its own tab, and a long menu opens folded to one line per section with a dish count');
      const small = String(PGm.editorSteps('reviews', { menu_rows: [{ t: 'h', h: 'Drinks' }, { name: 'Tea', price: '2' }] }));
      ok(!small.includes('mb-sec shut') && !/data-title="Anything else\?"[\s\S]*data-mb[\s>]/.test(small), 'a short menu stays open, and the menu is no longer under Anything else?');
    }
    ok((q.text_.match(/class="mb-sec"/g) || []).length === 3 && q.text_.includes('value="Ulster fry"') && q.text_.includes('value="The works"'), 'editor shows a box per section (plus the blank one to copy) with the saved dishes');
    await cust.post(`/app/pages/${mp.id}`, { ...secForm, menu_label: 'Food & drink' }, `/app/pages/${mp.id}`);
    q = await new Client().req(`/p/${mp.public_id}`);
    ok(q.text_.includes('data-open="mn">Food &amp; drink</button>') && !q.text_.includes('See our menu'), 'owner can change the menu button text');
    q = await cust.req(`/app/pages/${mp.id}`);
    ok(q.text_.includes('name="menu_label" value="Food &amp; drink"'), 'editor keeps the custom button text');
    const off = { business: 'Willow Café', google_url: 'https://g.page/r/abc/review' };
    await cust.post(`/app/pages/${mp.id}`, off, `/app/pages/${mp.id}`);
    const pub2 = await new Client().req(`/p/${mp.public_id}`);
    ok(!pub2.text_.includes('data-open=') && !pub2.text_.includes('id="mn"') && !pub2.text_.includes('id="gm"'), 'menu and game removed: nothing extra on the page');
    const one = PGm.renderPage({ ...mp, data: JSON.stringify({ ...off, menu_rows: [{ name: 'Tea', price: '2' }] }) });
    ok(one.includes('See our menu') && !one.includes('role="tab"') && one.includes('£2.00'), 'a menu with no headings shows as one list');
    const pr = PGm.renderPage({ ...mp, data: JSON.stringify({ ...off, menu_rows: [{ name: 'Steak', price: '26' }, { name: 'Colour', price: 'from £55' }, { name: 'Fish', price: '£4 / £6' }] }) });
    ok(pr.includes('£26.00') && pr.includes('from £55.00') && pr.includes('£4 / £6'), 'menu prices always show two decimal places');
    const wf = PGm.renderPage({ ...mp, data: JSON.stringify({ ...off, wifi_name: 'Willow-Guest', wifi_password: 'sour<dough>' }) });
    ok(wf.includes('data-open="wf"') && wf.includes('Wi-Fi password</button>') && wf.includes('id="wf"') && wf.includes('sour&lt;dough&gt;') && !wf.includes('<h2>Wi-Fi</h2>'), 'Wi-Fi is a button that opens the network and password');
    ok(wf.indexOf('data-open="wf"') < wf.indexOf('</div>', wf.indexOf('Review us on Google')), 'Wi-Fi button sits with the main buttons');
    for (const t of ['links', 'guide']) { const h = PGm.renderPage({ ...mp, template: t, data: JSON.stringify({ title: 'C', property: 'B', wifi_password: 'pw123', wifi_pos: t === 'guide' ? 'after' : '' }) }); ok(h.includes('data-open="wf"') && h.includes('pw123') && h.includes('EXTRAS') === false && h.includes("getElementById(id)"), `${t} pages: Wi-Fi button opens`); }
    ok(!PGm.renderPage({ ...mp, data: JSON.stringify(off) }).includes('data-open="wf"'), 'no Wi-Fi, no Wi-Fi button');
    for (const t of ['card', 'guide', 'links']) { const h = PGm.renderPage({ ...mp, template: t, data: JSON.stringify({ name: 'A', property: 'B', title: 'C', game: true, menu_rows: [{ name: 'Tea' }], socials: { instagram: 'https://instagram.com/x' } }) }); ok(h.includes('Bored? Play a quick game') && h.indexOf('data-open="gm"') < h.indexOf('aria-label="Instagram"'), `${t} pages can have the menu and game too, above the socials`); }
    ok(PGm.previewHtml(mp, { ...off, menu_rows: [{ t: 'i', name: 'Flat white' }] }).includes('Flat white'), 'live preview shows the menu');
    ok(PGm.renderPage({ ...mp, data: JSON.stringify({ ...off, menu_rows: [{ name: '<script>alert(1)</script>' }] }) }).includes('&lt;script&gt;alert(1)'), 'menu text is escaped');
  }
  console.log('Delete customer');
  r = await admin.post(`/admin/customers/${custId}/delete`, { confirm: 'sam@cafe.test' }, `/admin/customers/${custId}`);
  ok(!db.prepare('SELECT 1 FROM users WHERE id=?').get(custId) && db.prepare('SELECT user_id FROM tags WHERE id=?').get(tags[0].id).user_id === null, 'deleting a customer removes data and returns tags to stock');

  {
    db.prepare("UPDATE tags SET product='Review stand' WHERE id=?").run(tags[1].id);
    for (const [from, to] of Object.entries(require('../src/tagtypes').RENAMED)) db.prepare('UPDATE tags SET product=? WHERE product=?').run(to, from);
    ok(db.prepare('SELECT product FROM tags WHERE id=?').get(tags[1].id).product === 'Table tag' && !require('../src/tagtypes').TAG_TYPES.some(t => /stand|plaque/i.test(t)), 'stands are gone and old stand tags become table tags');
  }
  console.log(`\nAll ${passed} checks passed.`);
  server.close(); fs.rmSync(dir, { recursive: true, force: true });
})().catch(e => { console.error('\n✗ FAILED:', e.message); process.exit(1); });
