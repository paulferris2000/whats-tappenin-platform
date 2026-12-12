// Book a 20-minute call: free slots, booking, cancelling and the calendar invites.
// Times are worked out in UK time (Europe/London), so they stay right across the clock changes.
const crypto = require('crypto');
const { db } = require('./db');
const cfg = require('./config');
const S = require('./settings');
const mail = require('./mail');

const TZ = 'Europe/London', SLOT = 20 * 60e3, DAYS_AHEAD = 14, MIN_NOTICE = 3 * 3600e3;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const partsFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' });
// UK wall-clock parts of a moment in time.
function local(ts) {
  const p = Object.fromEntries(partsFmt.formatToParts(ts).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second, wd: DAY_NAMES.indexOf(p.weekday) };
}
const offset = ts => { const l = local(ts); return Date.UTC(l.y, l.m - 1, l.d, l.h, l.mi, l.s) - Math.floor(ts / 1000) * 1000; };
// The moment a UK wall-clock time happens.
function at(y, m, d, h, mi) { const g = Date.UTC(y, m - 1, d, h, mi); let ts = g - offset(g); ts = g - offset(ts); return ts; }
const ymd = l => `${l.y}-${String(l.m).padStart(2, '0')}-${String(l.d).padStart(2, '0')}`;
const hm = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m && +m[1] < 24 && +m[2] < 60 ? [+m[1], +m[2]] : null; };

function hours() {
  const days = (S.get('booking_days') || '1,2,3,4,5').split(',').map(Number).filter(n => n >= 0 && n <= 6);
  return { on: S.get('booking_on') !== '0', days, from: S.get('booking_from') || '10:00', to: S.get('booking_to') || '17:00' };
}

// Free slots over the next two weeks, grouped by day.
function slots(now = Date.now()) {
  const h = hours(); if (!h.on) return [];
  const from = hm(h.from), to = hm(h.to); if (!from || !to) return [];
  const taken = new Set(db.prepare("SELECT starts_at FROM bookings WHERE status='booked' AND starts_at>=?").all(now).map(r => r.starts_at));
  const blocks = db.prepare('SELECT starts_at, ends_at FROM booking_blocks WHERE ends_at>?').all(now);
  const out = [], t0 = local(now);
  for (let i = 0; i < DAYS_AHEAD; i++) {
    const noon = at(t0.y, t0.m, t0.d, 12, 0) + i * 864e5, l = local(noon);
    if (!h.days.includes(l.wd)) continue;
    const start = at(l.y, l.m, l.d, from[0], from[1]), end = at(l.y, l.m, l.d, to[0], to[1]), times = [];
    for (let ts = start; ts + SLOT <= end; ts += SLOT) {
      if (ts < now + MIN_NOTICE || taken.has(ts) || blocks.some(b => ts < b.ends_at && ts + SLOT > b.starts_at)) continue;
      times.push(ts);
    }
    if (times.length) out.push({ date: ymd(l), label: whenDay(noon), slots: times.map(ts => ({ ts, time: whenTime(ts) })) });
  }
  return out;
}
const isFree = (ts, now = Date.now()) => slots(now).some(d => d.slots.some(s => s.ts === ts));

const whenDay = ts => new Date(ts).toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
const whenTime = ts => new Date(ts).toLocaleTimeString('en-GB', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }).replace(' ', '').toLowerCase();
const when = ts => `${whenDay(ts)} at ${whenTime(ts)}`;

// Calendar invite (iCalendar). A cancel uses the same id so calendars remove the event.
function ics(b, method = 'REQUEST') {
  const z = ts => new Date(ts).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const t = s => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const desc = [`Call with ${b.name}${b.business_name ? ' (' + b.business_name + ')' : ''}`, `Phone: ${b.phone}`, `Email: ${b.email}`, b.message ? `Notes: ${b.message}` : ''].filter(Boolean).join('\n');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', "PRODID:-//What's Tappenin'//Call booking//EN", `METHOD:${method}`, 'BEGIN:VEVENT',
    `UID:booking-${b.id}-${b.token.slice(0, 8)}@whatstappenin.com`, `DTSTAMP:${z(Date.now())}`, `DTSTART:${z(b.starts_at)}`, `DTEND:${z(b.starts_at + SLOT)}`,
    `SEQUENCE:${method === 'CANCEL' ? 1 : 0}`, `STATUS:${method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`,
    `SUMMARY:${t(`What's Tappenin' call: ${b.name}${b.business_name ? ' – ' + b.business_name : ''}`)}`, `DESCRIPTION:${t(desc)}`,
    `ORGANIZER;CN=What's Tappenin':mailto:${cfg.ENQUIRY_TO}`, `ATTENDEE;CN=${t(b.name)};RSVP=FALSE:mailto:${b.email}`,
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
const cancelUrl = b => `${cfg.BASE_URL}/book/cancel/${b.token}`;

async function notify(b, kind, by = 'them') {
  const invite = m => ({ icalEvent: { method: m, filename: 'call.ics', content: ics(b, m.toUpperCase()) } });
  if (kind === 'booked') {
    await mail.send(cfg.ENQUIRY_TO, `Call booked: ${b.name}${b.business_name ? ' – ' + b.business_name : ''}, ${when(b.starts_at)}`, [
      `${b.name} booked a 20-minute call from the website.`, '', `When: ${when(b.starts_at)} (UK time)`, `Phone: ${b.phone}`, `Email: ${b.email}`,
      b.business_name ? `Business: ${b.business_name}` : null, '', b.message ? `Notes:\n${b.message}` : '(no notes)', '',
      `All calls: ${cfg.BASE_URL}/admin/bookings`].filter(x => x !== null).join('\n'), { replyTo: b.email, ...invite('request') });
    await mail.send(b.email, `Your call with What's Tappenin', ${when(b.starts_at)}`, [
      `Hi ${b.name.split(' ')[0]},`, '', `Thanks for booking a call. We'll ring you on ${b.phone} on ${when(b.starts_at)} (UK time). It takes about 20 minutes.`, '',
      `Can't make it? Cancel here and book another time: ${cancelUrl(b)}`, '', `Or just reply to this email.`, '', `What's Tappenin'`].join('\n'), { replyTo: cfg.ENQUIRY_TO, ...invite('request') });
  } else {
    await mail.send(cfg.ENQUIRY_TO, `Call cancelled: ${b.name}, ${when(b.starts_at)}`, `${by === 'us' ? 'You cancelled' : `${b.name} cancelled`} the call on ${when(b.starts_at)}.\n\nPhone: ${b.phone}\nEmail: ${b.email}`, invite('cancel'));
    await mail.send(b.email, `Call cancelled: ${when(b.starts_at)}`, [`Hi ${b.name.split(' ')[0]},`, '',
      by === 'us' ? `Sorry, we've had to cancel our call on ${when(b.starts_at)}. Reply to this email or book another time at https://whatstappenin.com/#book` : `Your call on ${when(b.starts_at)} is cancelled. You can book another time at https://whatstappenin.com/#book`,
      '', `What's Tappenin'`].join('\n'), { replyTo: cfg.ENQUIRY_TO, ...invite('cancel') });
  }
}

// Returns { ok, booking } or { ok:false, error }.
function book(d, now = Date.now()) {
  if (!isFree(d.starts_at, now)) return { ok: false, error: 'taken' };
  const dup = db.prepare("SELECT starts_at FROM bookings WHERE status='booked' AND email=? AND starts_at>?").get(d.email, now);
  if (dup) return { ok: false, error: 'already', when: when(dup.starts_at) };
  const token = crypto.randomBytes(18).toString('base64url');
  try {
    const id = db.prepare(`INSERT INTO bookings (starts_at,name,email,phone,business_name,message,token,created_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run(d.starts_at, d.name, d.email, d.phone, d.business_name, d.message, token, now).lastInsertRowid;
    return { ok: true, booking: db.prepare('SELECT * FROM bookings WHERE id=?').get(id) };
  } catch (e) { if (/UNIQUE/.test(e.message)) return { ok: false, error: 'taken' }; throw e; }
}
function cancel(b) { db.prepare("UPDATE bookings SET status='cancelled' WHERE id=?").run(b.id); return { ...b, status: 'cancelled' }; }

module.exports = { TZ, SLOT, DAY_NAMES, local, at, hm, ymd, hours, slots, isFree, book, cancel, notify, ics, when, whenDay, whenTime, cancelUrl };
