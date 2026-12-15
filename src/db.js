const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { DATA_DIR } = require('./config');

fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });
const db = new Database(path.join(DATA_DIR, 'tappenin.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT,
  name TEXT NOT NULL DEFAULT '',
  business_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active','frozen','cancelled')),
  status_reason TEXT NOT NULL DEFAULT '',
  billing_exempt INTEGER NOT NULL DEFAULT 0,
  stripe_customer_id TEXT UNIQUE,
  stripe_subscription_id TEXT,
  subscription_status TEXT NOT NULL DEFAULT '',
  current_period_end INTEGER,
  plan_name TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tokens (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('invite','reset')),
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE TABLE IF NOT EXISTS pages (
  id INTEGER PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template TEXT NOT NULL CHECK (template IN ('card','links','reviews','guide')),
  name TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  logo TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  claim_code TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  label TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'url' CHECK (mode IN ('url','page')),
  target_url TEXT NOT NULL DEFAULT '',
  page_id INTEGER REFERENCES pages(id) ON DELETE SET NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  product TEXT NOT NULL DEFAULT '',
  batch TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  assigned_at INTEGER
);
CREATE INDEX IF NOT EXISTS tags_user ON tags(user_id);
CREATE INDEX IF NOT EXISTS tags_batch ON tags(batch);
CREATE TABLE IF NOT EXISTS taps (
  id INTEGER PRIMARY KEY,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  ts INTEGER NOT NULL,
  device TEXT NOT NULL DEFAULT 'other'
);
CREATE INDEX IF NOT EXISTS taps_user_ts ON taps(user_id, ts);
CREATE INDEX IF NOT EXISTS taps_tag_ts ON taps(tag_id, ts);
CREATE INDEX IF NOT EXISTS taps_ts ON taps(ts);
CREATE TABLE IF NOT EXISTS clicks (
  id INTEGER PRIMARY KEY,
  page_id INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  tag_id INTEGER REFERENCES tags(id) ON DELETE SET NULL,
  target TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS clicks_user_ts ON clicks(user_id, ts);
CREATE TABLE IF NOT EXISTS review_sources (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('google','tripadvisor')),
  external_id TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  last_checked_at INTEGER
);
CREATE TABLE IF NOT EXISTS review_snapshots (
  id INTEGER PRIMARY KEY,
  source_id INTEGER NOT NULL REFERENCES review_sources(id) ON DELETE CASCADE,
  ts INTEGER NOT NULL,
  rating REAL,
  count INTEGER NOT NULL,
  manual INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS snaps_src_ts ON review_snapshots(source_id, ts);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY,
  actor_id INTEGER,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT '',
  target_id INTEGER,
  detail TEXT NOT NULL DEFAULT '',
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_ts ON audit(ts);
CREATE TABLE IF NOT EXISTS google_accounts (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  refresh_token TEXT NOT NULL,
  connected_at INTEGER NOT NULL,
  last_synced_at INTEGER,
  last_error TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS oauth_states (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS stripe_events (id TEXT PRIMARY KEY, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS translations (key TEXT PRIMARY KEY, text TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS enquiries (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'register',
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  business_name TEXT NOT NULL DEFAULT '',
  business_type TEXT NOT NULL DEFAULT '',
  products TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  marketing_consent INTEGER NOT NULL DEFAULT 0,
  consent_wording TEXT NOT NULL DEFAULT '',
  emailed INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'new',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS enquiries_ts ON enquiries(created_at);
CREATE TABLE IF NOT EXISTS form_responses (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  page_id INTEGER REFERENCES pages(id) ON DELETE SET NULL,
  tag_id INTEGER REFERENCES tags(id) ON DELETE SET NULL,
  page_name TEXT NOT NULL DEFAULT '',
  form_label TEXT NOT NULL DEFAULT '',
  answers TEXT NOT NULL DEFAULT '[]',
  emailed INTEGER NOT NULL DEFAULT 0,
  read_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS form_responses_user ON form_responses(user_id, created_at);
CREATE TABLE IF NOT EXISTS salespeople (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
`);

// Lightweight migrations for columns added after launch.
for (const [t, c, def] of [['pages', 'photo', 'TEXT'], ['users', 'plan_key', "TEXT NOT NULL DEFAULT ''"], ['users', 'plan_qty', 'INTEGER NOT NULL DEFAULT 1'], ['users', 'tag_limit', 'INTEGER'], ['users', 'extra_tags', 'INTEGER NOT NULL DEFAULT 0'], ['users', 'stripe_extra_tags', 'INTEGER NOT NULL DEFAULT 0'], ['users', 'tags_to_post', 'INTEGER NOT NULL DEFAULT 0'], ['tags', 'last_seen_at', 'INTEGER'], ['tags', 'last_seen_device', "TEXT NOT NULL DEFAULT ''"], ['users', 'monthly_report', 'INTEGER NOT NULL DEFAULT 1'], ['users', 'self_activation', 'INTEGER'], ['users', 'last_report_month', "TEXT NOT NULL DEFAULT ''"], ['users', 'referred_by', "TEXT NOT NULL DEFAULT ''"], ['enquiries', 'phone', "TEXT NOT NULL DEFAULT ''"], ['enquiries', 'referred_by', "TEXT NOT NULL DEFAULT ''"]]) {
  if (!db.prepare(`PRAGMA table_info(${t})`).all().some(x => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`);
}

// One-off, when tag limits first go live: everyone who's already a customer goes on Basic (1 tag),
// and any tags they already have beyond that are counted as extra tags, so nothing they use is lost.
if (!db.prepare("SELECT 1 FROM settings WHERE key='plans_migrated'").get()) {
  db.transaction(() => {
    const rows = db.prepare(`SELECT u.id, (SELECT COUNT(*) FROM tags t WHERE t.user_id=u.id) n FROM users u WHERE u.role='customer' AND u.plan_key=''`).all();
    const up = db.prepare("UPDATE users SET plan_key='basic', extra_tags=MAX(extra_tags, ?) WHERE id=?");
    for (const r of rows) up.run(Math.max(0, r.n - 1), r.id);
    db.prepare("INSERT INTO settings (key, value) VALUES ('plans_migrated', ?)").run(String(rows.length));
    if (rows.length) db.prepare('INSERT INTO audit (actor_id, action, target_type, target_id, detail, ts) VALUES (NULL,?,?,NULL,?,?)')
      .run('plans_migrated', 'users', `${rows.length} customer(s) put on Basic, extra tags = tags beyond 1`, Date.now());
  })();
}

function audit(actorId, action, targetType = '', targetId = null, detail = '') {
  db.prepare('INSERT INTO audit (actor_id, action, target_type, target_id, detail, ts) VALUES (?,?,?,?,?,?)')
    .run(actorId ?? null, action, targetType, targetId, String(detail).slice(0, 1000), Date.now());
}

// Pages decide what a tag opens: owned tags that pointed straight at a web address
// get a "Straight to a link" page with the same address (once; they become page tags).
function convertUrlTags() {
  const crypto = require('crypto');
  const rows = db.prepare("SELECT * FROM tags WHERE user_id IS NOT NULL AND mode='url' AND target_url<>''").all();
  if (rows.length) db.transaction(() => {
    for (const t of rows) {
      const pid = db.prepare('INSERT INTO pages (public_id, user_id, template, name, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
        .run(crypto.randomBytes(5).toString('hex'), t.user_id, 'links', `${t.label || t.code} link`.slice(0, 80), JSON.stringify({ direct: true, links: [{ label: 'Open', url: t.target_url }] }), Date.now(), Date.now()).lastInsertRowid;
      db.prepare("UPDATE tags SET mode='page', page_id=?, target_url='' WHERE id=?").run(pid, t.id);
    }
  })();
  return rows.length;
}
convertUrlTags();

// Tag types we no longer sell are renamed to their nearest current type.
for (const [from, to] of Object.entries(require('./tagtypes').RENAMED)) db.prepare('UPDATE tags SET product=? WHERE product=?').run(to, from);

module.exports = { db, audit, convertUrlTags };
