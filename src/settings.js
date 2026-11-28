// Small key/value settings the admin can change from the portal.
const { db } = require('./db');
const DEFAULTS = { self_activation: '0' };
const get = k => { const r = db.prepare('SELECT value FROM settings WHERE key=?').get(k); return r ? r.value : (DEFAULTS[k] ?? ''); };
const set = (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));
const selfActivation = () => get('self_activation') === '1';
// Per customer: null follows the default above, 1 allows, 0 blocks.
const canActivate = u => (u && u.self_activation != null) ? u.self_activation === 1 : selfActivation();
module.exports = { get, set, selfActivation, canActivate };
