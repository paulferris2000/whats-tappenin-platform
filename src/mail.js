const cfg = require('./config');
let transport = null;
if (cfg.SMTP_URL) transport = require('nodemailer').createTransport(cfg.SMTP_URL, { connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000 });

const enabled = () => !!(transport && cfg.MAIL_FROM);

// Returns true if sent. When email isn't configured the caller shows the link to an admin instead.
async function send(to, subject, text, extra = {}) {
  if (!enabled()) return false;
  try { await transport.sendMail({ from: cfg.MAIL_FROM, to, subject, text, ...extra }); return true; }
  catch (e) { console.error('Email failed:', e.message); return false; }
}

module.exports = { send, enabled };
