// Usage: node scripts/create-admin.js you@example.com "Your Name"
// Prompts for nothing: prints a one-time link to set the password.
const { db, audit } = require('../src/db');
const A = require('../src/auth');
const cfg = require('../src/config');
const [email, name = 'Admin'] = process.argv.slice(2);
if (!A.validEmail(email || '')) { console.error('Usage: node scripts/create-admin.js you@example.com "Your Name"'); process.exit(1); }
let u = db.prepare('SELECT * FROM users WHERE email=?').get(email.toLowerCase());
if (u) db.prepare("UPDATE users SET role='admin', account_status='active' WHERE id=?").run(u.id);
else u = { id: db.prepare("INSERT INTO users (email, name, role, created_at) VALUES (?,?, 'admin', ?)").run(email.toLowerCase(), name, Date.now()).lastInsertRowid };
audit(null, 'admin_created', 'user', u.id, email);
const t = A.createToken(u.id, u.password_hash ? 'reset' : 'invite', 24);
console.log(`\nAdmin ready: ${email}\nSet your password (valid 24 hours):\n${cfg.BASE_URL}/${u.password_hash ? 'reset' : 'invite'}/${t}\n`);
