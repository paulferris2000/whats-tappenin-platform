// Fills a database with SAMPLE data so you can explore the dashboards locally.
// Usage: DATA_DIR=./demo-data node scripts/seed-demo.js   (never run against your live database)
const { db } = require('../src/db');
const A = require('../src/auth');
if (db.prepare('SELECT COUNT(*) n FROM users').get().n) { console.error('Database is not empty. Use a fresh DATA_DIR for demo data.'); process.exit(1); }

const now = Date.now(), DAY = 864e5;
const pw = A.hashPassword('demo-password-123');
const add = (email, name, biz, extra = {}) => db.prepare(`INSERT INTO users (email, password_hash, name, business_name, role, billing_exempt, subscription_status, plan_name, current_period_end, account_status, created_at)
  VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(email, pw, name, biz, extra.role || 'customer', extra.exempt ? 1 : 0, extra.sub || '', extra.plan || '', extra.end || null, extra.status || 'active', now - (extra.age || 60) * DAY).lastInsertRowid;

add('admin@demo.test', 'Demo Admin', '', { role: 'admin' });
const cafe = add('cafe@demo.test', 'Sam Kelly', 'The Corner Café (sample)', { sub: 'active', plan: 'Monthly', end: now + 20 * DAY });
const bnb = add('host@demo.test', 'Aoife Byrne', 'Harbour View Stay (sample)', { sub: 'active', plan: 'Yearly', end: now + 200 * DAY });
const late = add('late@demo.test', 'Chris Doyle', 'Doyle Plumbing (sample)', { sub: 'past_due', plan: 'Monthly', end: now - 3 * DAY });
add('new@demo.test', 'Jo Reid', 'Reid Florists (sample)', { age: 2 });
add('frozen@demo.test', 'Pat Moore', 'Moore Retail (sample)', { sub: 'unpaid', plan: 'Monthly', end: now - 40 * DAY });

const page = (u, template, name, data) => db.prepare('INSERT INTO pages (public_id, user_id, template, name, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
  .run(A.randomCode(10).toLowerCase(), u, template, name, JSON.stringify(data), now, now).lastInsertRowid;
const rp = page(cafe, 'reviews', 'Reviews', { business: 'The Corner Café', message: "Thanks for visiting! We'd love to hear what you thought.", google_url: 'https://www.google.com/', tripadvisor_url: 'https://www.tripadvisor.co.uk/', accent: '#F7F472' });
const gp = page(bnb, 'guide', 'Guest guide', { property: 'Harbour View Stay', welcome: 'Welcome! Make yourself at home.', wifi_name: 'HarbourView', wifi_password: 'sample-pass', checkin: 'From 3pm', checkout: 'By 11am', sections: [{ title: 'Bins', body: 'Black bin goes out on Tuesday.' }], accent: '#2E5E8C' });

let n = 0;
const tag = (u, label, mode, pageId, url) => {
  const k = A.randomCode(8);
  return db.prepare('INSERT INTO tags (code, claim_code, user_id, label, mode, page_id, target_url, product, batch, created_at, assigned_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(A.randomCode(7), `${k.slice(0, 4)}-${k.slice(4)}`, u, label, mode, pageId, url || '', mode === 'page' ? 'Review stand' : 'Sticker', 'DEMO', now - 60 * DAY, u ? now - 55 * DAY : null).lastInsertRowid;
};
const cafeTags = ['Table 1', 'Table 2', 'Table 3', 'Counter'].map(l => tag(cafe, l, 'page', rp));
const bnbTag = tag(bnb, 'Welcome plaque', 'page', gp);
const lateTag = tag(late, 'Van sticker', 'url', null, 'https://www.example.com/');
for (let i = 0; i < 6; i++) tag(null, '', 'url', null);

const ins = db.prepare('INSERT INTO taps (tag_id, user_id, ts, device) VALUES (?,?,?,?)');
const clk = db.prepare('INSERT INTO clicks (page_id, user_id, tag_id, target, ts) VALUES (?,?,?,?,?)');
db.transaction(() => {
  for (let d = 59; d >= 0; d--) {
    const growth = 1 + (59 - d) / 45, weekend = [0, 6].includes(new Date(now - d * DAY).getDay()) ? 1.6 : 1;
    cafeTags.forEach((t, i) => {
      const taps = Math.round((2 + Math.random() * 4) * growth * weekend * (i === 3 ? 1.5 : 1));
      for (let k = 0; k < taps; k++) {
        const ts = now - d * DAY - Math.random() * DAY;
        ins.run(t, cafe, ts, Math.random() < 0.55 ? 'ios' : Math.random() < 0.9 ? 'android' : 'other');
        if (Math.random() < 0.42) clk.run(rp, cafe, t, Math.random() < 0.68 ? 'google' : 'tripadvisor', ts + 30e3);
      }
    });
    for (let k = 0; k < Math.round(Math.random() * 3); k++) ins.run(bnbTag, bnb, now - d * DAY - Math.random() * DAY, 'ios');
    if (Math.random() < 0.3) ins.run(lateTag, late, now - d * DAY, 'android');
  }
})();

const src = (u, platform, label, start, perWeek, rating) => {
  const id = db.prepare('INSERT INTO review_sources (user_id, platform, external_id, label) VALUES (?,?,?,?)').run(u, platform, '', label).lastInsertRowid;
  for (let w = 12; w >= 0; w--) db.prepare('INSERT INTO review_snapshots (source_id, ts, rating, count, manual) VALUES (?,?,?,?,1)')
    .run(id, now - w * 7 * DAY, rating, Math.round(start + (12 - w) * perWeek * (1 + (12 - w) / 20)));
};
src(cafe, 'google', '', 212, 4, 4.6);
db.prepare("INSERT INTO review_sources (user_id, platform, external_id, label) VALUES (?, 'tripadvisor', '1234567', '')").run(cafe);
console.log('Sample data added. Sign in as admin@demo.test or cafe@demo.test with password: demo-password-123');
