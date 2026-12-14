// Automatic Google review counts via the business owner's own Google Business Profile (OAuth).
// Tripadvisor counts are entered manually: its API terms don't allow storing review counts.
const crypto = require('crypto');
const { db, audit } = require('./db');
const cfg = require('./config');

const SCOPE = 'https://www.googleapis.com/auth/business.manage';
const REDIRECT = () => `${cfg.BASE_URL}/app/google/callback`;
const available = () => !!(cfg.GOOGLE_CLIENT_ID && cfg.GOOGLE_CLIENT_SECRET && cfg.APP_SECRET);

// ---------- refresh tokens are encrypted at rest (AES-256-GCM) ----------
const key = () => crypto.createHash('sha256').update('wt-google:' + cfg.APP_SECRET).digest();
function encrypt(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
}
function decrypt(s) {
  const [iv, tag, enc] = s.split('.').map(x => Buffer.from(x, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv); d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}

// ---------- OAuth ----------
function startAuth(userId) {
  const state = crypto.randomBytes(24).toString('base64url');
  db.prepare('DELETE FROM oauth_states WHERE expires_at<?').run(Date.now());
  db.prepare('INSERT INTO oauth_states (id, user_id, expires_at) VALUES (?,?,?)')
    .run(crypto.createHash('sha256').update(state).digest('hex'), userId, Date.now() + 10 * 60e3);
  const q = new URLSearchParams({ client_id: cfg.GOOGLE_CLIENT_ID, redirect_uri: REDIRECT(), response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}
function checkState(state, userId) {
  if (typeof state !== 'string' || !state) return false;
  const id = crypto.createHash('sha256').update(state).digest('hex');
  const row = db.prepare('SELECT * FROM oauth_states WHERE id=? AND expires_at>?').get(id, Date.now());
  db.prepare('DELETE FROM oauth_states WHERE id=?').run(id);
  return !!row && row.user_id === userId;
}

async function tokenRequest(params) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cfg.GOOGLE_CLIENT_ID, client_secret: cfg.GOOGLE_CLIENT_SECRET, ...params }),
    signal: AbortSignal.timeout(15000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(j.error_description || j.error || `Google returned ${res.status}`); e.code = j.error; throw e; }
  return j;
}

async function finishAuth(userId, code) {
  const t = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: REDIRECT() });
  if (!t.refresh_token) throw new Error('Google did not grant offline access. Please try connecting again.');
  db.prepare(`INSERT INTO google_accounts (user_id, refresh_token, connected_at, last_error) VALUES (?,?,?, '')
    ON CONFLICT(user_id) DO UPDATE SET refresh_token=excluded.refresh_token, connected_at=excluded.connected_at, last_error=''`)
    .run(userId, encrypt(t.refresh_token), Date.now());
  audit(userId, 'google_connected', 'user', userId);
  return t.access_token;
}

const connection = userId => db.prepare('SELECT * FROM google_accounts WHERE user_id=?').get(userId);

async function accessToken(userId) {
  const g = connection(userId);
  if (!g) throw new Error('Google is not connected.');
  try {
    return (await tokenRequest({ refresh_token: decrypt(g.refresh_token), grant_type: 'refresh_token' })).access_token;
  } catch (e) {
    const msg = e.code === 'invalid_grant' ? 'Google connection expired or was removed. Please reconnect Google.' : e.message;
    db.prepare('UPDATE google_accounts SET last_error=? WHERE user_id=?').run(msg.slice(0, 300), userId);
    throw new Error(msg);
  }
}

async function gget(url, token) {
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j.error && j.error.message) || `Google returned ${res.status}`);
  return j;
}

// All Business Profile locations the owner manages: [{ name: 'accounts/1/locations/2', title, address }]
async function listLocations(userId) {
  const token = await accessToken(userId);
  const out = [];
  let pageToken = '';
  const accounts = [];
  do {
    const j = await gget(`https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20${pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''}`, token);
    accounts.push(...(j.accounts || [])); pageToken = j.nextPageToken || '';
  } while (pageToken && accounts.length < 100);
  for (const a of accounts) {
    let pt = '';
    do {
      const j = await gget(`https://mybusinessbusinessinformation.googleapis.com/v1/${a.name}/locations?readMask=name,title,storefrontAddress&pageSize=100${pt ? '&pageToken=' + encodeURIComponent(pt) : ''}`, token);
      for (const l of j.locations || []) {
        const addr = l.storefrontAddress ? [...(l.storefrontAddress.addressLines || []), l.storefrontAddress.locality, l.storefrontAddress.postalCode].filter(Boolean).join(', ') : '';
        out.push({ name: `${a.name}/${l.name}`, title: l.title || 'Untitled location', address: addr });
      }
      pt = j.nextPageToken || '';
    } while (pt && out.length < 500);
  }
  return out;
}

// Fetch the current review count for one tracked location and store a snapshot.
async function refresh(src) {
  if (src.platform !== 'google' || !/^accounts\/[^/]+\/locations\/[^/]+$/.test(src.external_id)) return false;
  try {
    const token = await accessToken(src.user_id);
    const j = await gget(`https://mybusiness.googleapis.com/v4/${src.external_id}/reviews?pageSize=1`, token);
    db.prepare('INSERT INTO review_snapshots (source_id, ts, rating, count) VALUES (?,?,?,?)')
      .run(src.id, Date.now(), j.averageRating ?? null, Number(j.totalReviewCount || 0));
    db.prepare("UPDATE review_sources SET last_error='', last_checked_at=? WHERE id=?").run(Date.now(), src.id);
    db.prepare("UPDATE google_accounts SET last_error='', last_synced_at=? WHERE user_id=?").run(Date.now(), src.user_id);
    return true;
  } catch (e) {
    db.prepare('UPDATE review_sources SET last_error=?, last_checked_at=? WHERE id=?').run(String(e.message).slice(0, 300), Date.now(), src.id);
    return false;
  }
}

async function disconnect(userId) {
  const g = connection(userId);
  if (!g) return;
  try { await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: decrypt(g.refresh_token) }), signal: AbortSignal.timeout(10000) }); }
  catch (e) { /* token may already be invalid; we still forget it */ }
  db.prepare('DELETE FROM google_accounts WHERE user_id=?').run(userId);
  // Keep the history, but stop automatic updates for these listings.
  db.prepare("UPDATE review_sources SET external_id='', last_error='' WHERE user_id=? AND platform='google' AND external_id LIKE 'accounts/%'").run(userId);
  audit(userId, 'google_disconnected', 'user', userId);
}

// Once a day per connected listing, checked hourly.
async function refreshDue() {
  const due = db.prepare(`SELECT s.* FROM review_sources s JOIN google_accounts g ON g.user_id=s.user_id
    WHERE s.platform='google' AND s.external_id LIKE 'accounts/%' AND (s.last_checked_at IS NULL OR s.last_checked_at<?)`).all(Date.now() - 23 * 36e5);
  for (const s of due) { await refresh(s); await new Promise(r => setTimeout(r, 300)); }
}
function startScheduler() {
  if (!available()) return;
  setTimeout(() => refreshDue().catch(() => {}), 15000);
  setInterval(() => refreshDue().catch(() => {}), 36e5).unref();
}

// ---------- Tripadvisor: live numbers only ----------
// Tripadvisor's Content API terms allow caching only the location ID, so ratings and counts are
// fetched when a dashboard is viewed and never written to the database.
const taAvailable = () => !!cfg.TRIPADVISOR_API_KEY;
function parseTripadvisorId(input) {
  const s = String(input || '').trim();
  const m = /-d(\d{3,12})(?:-|\.|$)/.exec(s) || /^(\d{3,12})$/.exec(s);
  return m ? m[1] : '';
}
async function tripadvisorLive(locationId) {
  const url = `https://api.content.tripadvisor.com/api/v1/location/${encodeURIComponent(locationId)}/details?language=en&key=${encodeURIComponent(cfg.TRIPADVISOR_API_KEY)}`;
  const res = await fetch(url, { headers: { accept: 'application/json', referer: cfg.BASE_URL }, signal: AbortSignal.timeout(6000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw new Error((j.error && j.error.message) || `Tripadvisor returned ${res.status}`);
  return { rating: j.rating ? Number(j.rating) : null, count: Number(j.num_reviews || 0), url: /^https:\/\//.test(j.web_url || '') ? j.web_url : '', name: j.name || '' };
}
// ---------- Google by link (Places API) ----------
// A customer can paste a Google Maps / review link instead of signing in. Google's terms let us keep
// only the place ID, so the rating and count are fetched live (memoised in memory for a few minutes).
// external_id is 'place:<id>', or 'pending:<link>' while no Places key is configured.
const placesAvailable = () => !!cfg.GOOGLE_PLACES_API_KEY;
const GOOGLE_HOST = /^(?:[\w-]+\.)*(?:google\.[a-z.]{2,6}|goo\.gl|g\.page|g\.co)$/i;
const PLACE_ID = /^(?:ChIJ|GhIJ|EhIJ|Ei)[\w-]{10,250}$/;
function placeIdFrom(u) {
  for (const k of ['placeid', 'place_id', 'query_place_id']) { const v = u.searchParams.get(k); if (v && PLACE_ID.test(v)) return v; }
  const m = /place_id:([\w-]{10,250})/.exec(decodeURIComponent(u.href)); return m && PLACE_ID.test(m[1]) ? m[1] : '';
}
// Follow short links (maps.app.goo.gl, g.page …) but only ever to Google hosts.
async function expandGoogleLink(input) {
  let u; try { u = new URL(String(input).trim()); } catch { return null; }
  for (let hop = 0; hop < 6; hop++) {
    if (u.protocol !== 'https:' || !GOOGLE_HOST.test(u.hostname)) return null;
    if (placeIdFrom(u) || /\/maps\/place\//.test(u.pathname) || (/\/search$/.test(u.pathname) && u.searchParams.get('q'))) return u;
    const res = await fetch(u.href, { redirect: 'manual', signal: AbortSignal.timeout(6000), headers: { 'user-agent': 'Mozilla/5.0' } }).catch(() => null);
    const loc = res && res.status >= 300 && res.status < 400 && res.headers.get('location');
    if (!loc) return u;
    u = new URL(loc, u);
  }
  return u;
}
async function placesSearch(text, bias) {
  const body = { textQuery: text, maxResultCount: 1 };
  if (bias) body.locationBias = { circle: { center: bias, radius: 2000 } };
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': cfg.GOOGLE_PLACES_API_KEY, 'X-Goog-FieldMask': 'places.id' }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j.error && j.error.message) || `Google returned ${res.status}`);
  return (j.places && j.places[0] && j.places[0].id) || '';
}
// "Find my review link": up to 5 matching businesses, each with its write-a-review link.
async function findPlaces(text) {
  const q = String(text || '').trim().slice(0, 120);
  if (q.length < 3) return [];
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': cfg.GOOGLE_PLACES_API_KEY, 'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress' },
    body: JSON.stringify({ textQuery: q, maxResultCount: 5, regionCode: 'GB' }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j.error && j.error.message) || `Google returned ${res.status}`);
  return (j.places || []).filter(p => PLACE_ID.test(p.id || '')).map(p => ({ id: p.id, name: (p.displayName && p.displayName.text) || '', address: p.formattedAddress || '',
    reviewUrl: `https://search.google.com/local/writereview?placeid=${encodeURIComponent(p.id)}` }));
}
// Turn a pasted link (or a plain "Business name, Town") into a Google place ID.
async function resolveGooglePlace(input) {
  const s = String(input || '').trim().slice(0, 2000);
  if (PLACE_ID.test(s)) return s;
  if (/^https?:\/\//i.test(s)) {
    const u = await expandGoogleLink(s);
    if (!u) return '';
    const direct = placeIdFrom(u); if (direct) return direct;
    const pm = /\/maps\/place\/([^/]+)/.exec(u.pathname);
    const at = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(u.pathname);
    const text = pm ? decodeURIComponent(pm[1].replace(/\+/g, ' ')) : u.searchParams.get('q');
    return text ? placesSearch(text, at ? { latitude: Number(at[1]), longitude: Number(at[2]) } : null) : '';
  }
  return s.length >= 3 ? placesSearch(s) : '';
}
const placeCache = new Map();
async function googlePlaceLive(placeId) {
  const hit = placeCache.get(placeId); if (hit && hit.exp > Date.now()) return hit.v;
  const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, { signal: AbortSignal.timeout(6000),
    headers: { 'X-Goog-Api-Key': cfg.GOOGLE_PLACES_API_KEY, 'X-Goog-FieldMask': 'displayName,formattedAddress,rating,userRatingCount,googleMapsUri' } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j.error && j.error.message) || `Google returned ${res.status}`);
  const v = { rating: j.rating ? Number(j.rating) : null, count: Number(j.userRatingCount || 0), name: (j.displayName && j.displayName.text) || '', address: j.formattedAddress || '',
    url: /^https:\/\//.test(j.googleMapsUri || '') ? j.googleMapsUri : '', reviewUrl: `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}` };
  placeCache.set(placeId, { v, exp: Date.now() + 5 * 60e3 });
  if (placeCache.size > 2000) placeCache.delete(placeCache.keys().next().value);
  return v;
}
const isGoogleLink = s => s.platform === 'google' && /^(place|pending):/.test(s.external_id || '');

// Adds .live / .liveError to Tripadvisor and Google-by-link sources (in parallel, short timeout).
async function withLive(sources) {
  await Promise.all(sources.map(async s => {
    if (isGoogleLink(s)) {
      if (!placesAvailable()) { s.liveError = 'off'; return; }
      try {
        if (s.external_id.startsWith('pending:')) {   // saved before the key existed: resolve it now
          const id = await resolveGooglePlace(s.external_id.slice(8));
          if (!id) { s.liveError = "We couldn't find that business on Google. Remove it and paste the link again."; return; }
          db.prepare('UPDATE review_sources SET external_id=? WHERE id=?').run('place:' + id, s.id); s.external_id = 'place:' + id;
        }
        s.live = await googlePlaceLive(s.external_id.slice(6));
      } catch (e) { s.liveError = e.message; }
      return;
    }
    if (s.platform !== 'tripadvisor' || !s.external_id) return;
    if (!taAvailable()) { s.liveError = 'off'; return; }
    try { s.live = await tripadvisorLive(s.external_id); } catch (e) { s.liveError = e.message; }
  }));
  return sources;
}

// Live review numbers need a Google Places or Tripadvisor key. Until one is set, the Reviews
// section is hidden from customers (nav, dashboard, guides) so nothing looks broken.
// A Google review link picked in the page editor (…writereview?placeid=X) also puts that listing's live rating
// and review count on the dashboard. Only when they have no Google listing yet: more can be added in Reviews.
function trackFromReviewLink(userId, link) {
  if (!placesAvailable() || !link) return false;
  let id = ''; try { id = new URL(link).searchParams.get('placeid') || ''; } catch { return false; }
  if (!PLACE_ID.test(id)) return false;
  if (db.prepare("SELECT 1 FROM review_sources WHERE user_id=? AND platform='google'").get(userId)) return false;
  if (db.prepare('SELECT COUNT(*) n FROM review_sources WHERE user_id=?').get(userId).n >= 50) return false;
  db.prepare("INSERT INTO review_sources (user_id, platform, external_id, label) VALUES (?, 'google', ?, '')").run(userId, 'place:' + id);
  audit(userId, 'google_link_connected', 'user', userId, 'place:' + id);
  return true;
}
const isPlaceId = s => PLACE_ID.test(String(s || ''));
const reviewsOn = () => placesAvailable() || taAvailable();
module.exports = { trackFromReviewLink, isPlaceId, reviewsOn, placesAvailable, findPlaces, resolveGooglePlace, googlePlaceLive, isGoogleLink, GOOGLE_HOST, taAvailable, parseTripadvisorId, withLive, available, startAuth, checkState, finishAuth, connection, listLocations, refresh, refreshDue, disconnect, startScheduler };
