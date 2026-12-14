const path = require('path');

const env = process.env;
const bool = (v, d) => (v == null || v === '' ? d : /^(1|true|yes)$/i.test(v));

const BASE_URL = (env.BASE_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, '');

module.exports = {
  PORT: Number(env.PORT || 3000),
  BASE_URL,
  // Domain written onto NFC tags. Can be the same as BASE_URL, or a short domain pointed at the same app.
  TAP_BASE_URL: (env.TAP_BASE_URL || BASE_URL).replace(/\/$/, ''),
  DATA_DIR: path.resolve(env.DATA_DIR || path.join(__dirname, '..', 'data')),
  SECURE_COOKIES: BASE_URL.startsWith('https://'),
  ALLOW_SIGNUP: bool(env.ALLOW_SIGNUP, true),
  GRACE_DAYS: Number(env.GRACE_DAYS || 7),
  // Sales team (salespeople with their own QR codes). Switched off for now: set SALES_TEAM=1 to bring it back.
  SALES_TEAM: bool(env.SALES_TEAM, false),

  STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY || '',
  STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET || '',
  // "Monthly:price_123,Yearly:price_456"
  STRIPE_PRICES: (env.STRIPE_PRICES || '')
    .split(',').map(s => s.trim()).filter(Boolean)
    .map(s => { const i = s.lastIndexOf(':'); return { name: s.slice(0, i).trim(), id: s.slice(i + 1).trim() }; })
    .filter(p => p.name && p.id),

  // Extra tags bought on top of a plan: recurring prices (one per billing interval, e.g. monthly and yearly)
  // "price_extra_monthly,price_extra_yearly", plus an optional one-off price for each physical tag.
  STRIPE_EXTRA_TAG_PRICES: (env.STRIPE_EXTRA_TAG_PRICES || '').split(',').map(s => s.trim()).filter(Boolean),
  STRIPE_TAG_SETUP_PRICE: (env.STRIPE_TAG_SETUP_PRICE || '').trim(),

  SMTP_URL: env.SMTP_URL || '',
  MAIL_FROM: env.MAIL_FROM || '',

  // Google Business Profile connection (automatic review counts)
  GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID || '',
  GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET || '',
  // Tripadvisor Content API key: live rating + review count (shown, never stored)
  TRIPADVISOR_API_KEY: env.TRIPADVISOR_API_KEY || '',
  GOOGLE_PLACES_API_KEY: env.GOOGLE_PLACES_API_KEY || '',
  GOOGLE_TRANSLATE_API_KEY: env.GOOGLE_TRANSLATE_API_KEY || '', // falls back to the Places key
  // Long random secret used to encrypt stored Google tokens. Never change it once set.
  APP_SECRET: env.APP_SECRET || '',

  ENQUIRY_TO: env.ENQUIRY_TO || env.SUPPORT_EMAIL || 'info@whatstappenin.com',
  SITE_ORIGINS: (env.SITE_ORIGINS || 'https://whatstappenin.com,https://www.whatstappenin.com').split(',').map(s => s.trim()).filter(Boolean),
  SUPPORT_EMAIL: env.SUPPORT_EMAIL || 'info@whatstappenin.com',
  // Your marketing website. Defaults to BASE_URL without "app." (https://app.example.com -> https://example.com).
  HOMEPAGE_URL: (env.HOMEPAGE_URL || (/^https?:\/\/app\./.test(BASE_URL) ? BASE_URL.replace('://app.', '://') : '')).replace(/\/$/, ''),
  BRAND: "What's Tappenin'?",
  // Signature at the bottom of customer emails (monthly report). Matches the team email signature.
  SIGNATURE_NAME: env.SIGNATURE_NAME ?? 'Paul Ferris',
  SIGNATURE_ROLE: env.SIGNATURE_ROLE ?? 'Founder',
  SIGNATURE_PHONE: env.SIGNATURE_PHONE || '',
  SIGNATURE_EMAIL: env.SIGNATURE_EMAIL || env.SUPPORT_EMAIL || 'info@whatstappenin.com',
  SIGNATURE_INSTAGRAM: env.SIGNATURE_INSTAGRAM ?? 'whats.tappenin',
};
