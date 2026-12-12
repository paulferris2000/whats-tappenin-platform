const express = require('express');
const path = require('path');
const cfg = require('./config');
require('./db');
const A = require('./auth');
const billing = require('./routes/billing');
const reviews = require('./reviews');

// Send errors from async route handlers to the error page instead of crashing the server.
const Layer = require('express/lib/router/layer');
const origHandle = Layer.prototype.handle_request;
Layer.prototype.handle_request = function (req, res, next) {
  if (this.handle.length > 3) return origHandle.call(this, req, res, next);
  try { const r = this.handle(req, res, next); if (r && typeof r.catch === 'function') r.catch(next); } catch (e) { next(e); }
};
process.on('unhandledRejection', e => console.error('Unhandled rejection:', e));

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Security headers
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; font-src 'self'; form-action 'self' https://checkout.stripe.com https://billing.stripe.com https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'",
  });
  if (cfg.SECURE_COOKIES) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});

app.get('/healthz', (req, res) => res.json({ ok: true }));

// Stripe needs the raw body to verify signatures, so this comes before the body parsers.
app.post('/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }), billing.webhook);

// Website enquiry forms (cross-origin, no session): before the CSRF check.
app.use('/api/enquiry', require('./routes/enquiry'));
const booking = require('./routes/booking');
app.use('/api/booking', booking.api);
app.use('/book', express.urlencoded({ extended: false, limit: '2kb' }), booking.web);

app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: '7d' }));
app.use(express.urlencoded({ extended: true, limit: '200kb', parameterLimit: 500 }));
app.use(A.loadSession);
app.use(A.csrf);

app.use(require('./routes/public'));
app.use(require('./routes/auth'));
app.use(billing.router);
app.use('/app', require('./routes/app').router);
app.use('/admin', require('./routes/admin'));

app.get('/', (req, res) => res.redirect(req.user ? (req.user.role === 'admin' ? '/admin' : '/app') : '/login'));
app.use((req, res) => res.status(404).send('Not found'));
app.use((err, req, res, next) => { console.error(err); res.status(500).send('Something went wrong. Please try again.'); });

if (require.main === module) {
  app.listen(cfg.PORT, () => console.log(`What's Tappenin'? platform running on ${cfg.BASE_URL}`));
  reviews.startScheduler();
  require('./report').startScheduler();
}
module.exports = app;
