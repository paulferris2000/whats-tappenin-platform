// Nightly backup: a safe copy of the database plus the uploads folder, packed into one
// .tar.gz. The last few are kept on the server and each new one is emailed off-site.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const Database = require('better-sqlite3');
const cfg = require('./config');
const { db, audit } = require('./db');
const S = require('./settings');
const mail = require('./mail');

const DIR = path.join(cfg.DATA_DIR, 'backups');
const KEEP = 7;
const EMAIL_LIMIT = 20 * 1024 * 1024; // most mail servers refuse attachments over ~25 MB
const TZ = 'Europe/London';
const RUN_AFTER_HOUR = 3; // UK time
const NAME_RE = /^tappenin-backup-\d{4}-\d{2}-\d{2}(-\d+)?\.tar\.gz$/;

const ukDay = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: TZ }); // 2026-12-10
const ukHour = (d = new Date()) => Number(d.toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false })) % 24;

// Minimal tar (ustar) writer: enough for flat files with short names.
function tarHeader(name, size, mtime) {
  const h = Buffer.alloc(512);
  h.write(name, 0, 100, 'utf8');
  h.write('0000644\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
  h.write(size.toString(8).padStart(11, '0') + '\0', 124);
  h.write(Math.floor(mtime / 1000).toString(8).padStart(11, '0') + '\0', 136);
  h.write('        ', 148); h.write('0', 156); h.write('ustar\0', 257); h.write('00', 263);
  let sum = 0; for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  return h;
}
function tar(files) {
  const parts = [];
  for (const f of files) {
    parts.push(tarHeader(f.name, f.data.length, f.mtime || Date.now()), f.data);
    const pad = (512 - (f.data.length % 512)) % 512;
    if (pad) parts.push(Buffer.alloc(pad));
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}

// Builds the archive and returns { name, file, size }.
async function create() {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = path.join(DIR, `.snapshot-${process.pid}-${Date.now()}.db`);
  try {
    await db.backup(tmp); // consistent copy while the site keeps running
    const copy = new Database(tmp);
    // Leave out live logins and one-time links: someone holding the backup shouldn't be able to use them.
    copy.exec('DELETE FROM sessions; DELETE FROM tokens; DELETE FROM oauth_states;');
    copy.pragma('journal_mode = DELETE');
    copy.exec('VACUUM');
    copy.close();
    const files = [{ name: 'tappenin.db', data: fs.readFileSync(tmp) }];
    const up = path.join(cfg.DATA_DIR, 'uploads');
    if (fs.existsSync(up)) {
      for (const n of fs.readdirSync(up).sort()) {
        const p = path.join(up, n), st = fs.statSync(p);
        if (st.isFile() && n.length < 90) files.push({ name: `uploads/${n}`, data: fs.readFileSync(p), mtime: st.mtimeMs });
      }
    }
    files.push({ name: 'RESTORE.txt', data: Buffer.from(
      `What's Tappenin'? backup made ${new Date().toISOString()}\n\n` +
      `To restore: stop the app, put tappenin.db and the uploads folder into DATA_DIR\n` +
      `(replacing what is there, and deleting any tappenin.db-wal / tappenin.db-shm), then start it again.\n` +
      `Everyone will need to log in again. See "Backups" in the README.\n`) });
    const gz = zlib.gzipSync(tar(files), { level: 9 });
    let name = `tappenin-backup-${ukDay()}.tar.gz`;
    for (let i = 2; fs.existsSync(path.join(DIR, name)); i++) name = `tappenin-backup-${ukDay()}-${i}.tar.gz`;
    const file = path.join(DIR, name);
    fs.writeFileSync(file, gz);
    prune();
    return { name, file, size: gz.length, files: files.length - 1 };
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

function list() {
  if (!fs.existsSync(DIR)) return [];
  return fs.readdirSync(DIR).filter(n => NAME_RE.test(n))
    .map(n => { const st = fs.statSync(path.join(DIR, n)); return { name: n, size: st.size, at: st.mtimeMs }; })
    .sort((a, b) => b.at - a.at);
}
function prune() { for (const b of list().slice(KEEP)) fs.rmSync(path.join(DIR, b.name), { force: true }); }
const fileFor = name => (NAME_RE.test(name) && fs.existsSync(path.join(DIR, name))) ? path.join(DIR, name) : null;
const mb = n => `${(n / 1048576).toFixed(n < 1048576 ? 2 : 1)} MB`;

// Makes a backup and emails it. Returns a short message for the admin screen.
async function run(actorId = null) {
  let b;
  try { b = await create(); }
  catch (e) {
    console.error('Backup failed:', e);
    S.set('backup_last_result', `Failed: ${e.message}`); S.set('backup_last_ok', '0'); S.set('backup_last_at', String(Date.now()));
    audit(actorId, 'backup_failed', 'backup', null, e.message);
    return { ok: false, msg: `Backup failed: ${e.message}` };
  }
  let emailed = false, note;
  if (!mail.enabled()) note = 'Saved on the server only: email is not set up.';
  else if (b.size > EMAIL_LIMIT) note = `Saved on the server only: ${mb(b.size)} is too big to email. Download it from Settings.`;
  else {
    emailed = await mail.send(cfg.BACKUP_EMAIL, `Backup ${b.name.replace(/^tappenin-backup-|\.tar\.gz$/g, '')}: What's Tappenin'?`,
      `Tonight's backup of the What's Tappenin'? platform is attached (${mb(b.size)}: the database and ${b.files - 1} uploaded image${b.files === 2 ? '' : 's'}).\n\n` +
      `Keep these emails. If the server is ever lost, this file brings everything back.\n` +
      `It contains customer details, so don't forward it.\n`,
      { attachments: [{ filename: b.name, path: b.file, contentType: 'application/gzip' }] });
    note = emailed ? `Emailed to ${cfg.BACKUP_EMAIL}.` : 'Saved on the server, but the email failed. Check the email settings.';
  }
  const ok = emailed;
  S.set('backup_last_at', String(Date.now()));
  S.set('backup_last_ok', ok ? '1' : '0');
  S.set('backup_last_result', `${b.name} (${mb(b.size)}). ${note}`);
  audit(actorId, 'backup_made', 'backup', null, `${b.name} ${b.size} bytes, emailed=${emailed ? 1 : 0}`);
  return { ok, msg: `Backup made: ${b.name} (${mb(b.size)}). ${note}` };
}

let running = false;
async function runIfDue(now = new Date()) {
  if (running || ukHour(now) < RUN_AFTER_HOUR || S.get('backup_last_day') === ukDay(now)) return false;
  running = true;
  try { S.set('backup_last_day', ukDay(now)); await run(); return true; }
  finally { running = false; }
}
function startScheduler() {
  setTimeout(() => runIfDue().catch(e => console.error('backup', e)), 90e3);
  setInterval(() => runIfDue().catch(e => console.error('backup', e)), 30 * 60e3).unref();
}

module.exports = { create, run, runIfDue, list, fileFor, startScheduler, mb, tar, ukDay };
