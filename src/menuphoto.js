// "Fill from a photo of your menu": the owner uploads photos (or a PDF) of their menu, Claude reads it
// and sends back sections and dishes, and the editor fills the menu builder for the owner to check and save.
// Nothing is saved here: the result only goes back to the browser.
const multer = require('multer');
const cfg = require('./config');
const { clip } = require('./auth');
const { audit } = require('./db');

const MODEL = 'claude-opus-5-5';
const MAX_FILES = 4;
const IMAGE_MAX = 5 * 1024 * 1024; // the API's limit for one image
const PDF_MAX = 10 * 1024 * 1024;
const PER_HOUR = 10;

const enabled = () => !!cfg.ANTHROPIC_API_KEY;

let client = null;
function getClient() {
  if (!client) { const Anthropic = require('@anthropic-ai/sdk'); client = new (Anthropic.default || Anthropic)({ apiKey: cfg.ANTHROPIC_API_KEY, timeout: 120000, maxRetries: 1 }); }
  return client;
}

function fileType(buf) {
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  if (buf.length > 4 && buf.slice(0, 4).toString() === '%PDF') return 'application/pdf';
  return null;
}

const str = { type: 'string' };
const SCHEMA = {
  type: 'object',
  properties: {
    is_menu: { type: 'boolean' },
    sections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          h: str,
          items: { type: 'array', items: { type: 'object', properties: { name: str, price: str, desc: str, diet: str }, required: ['name', 'price', 'desc', 'diet'], additionalProperties: false } },
        },
        required: ['h', 'items'],
        additionalProperties: false,
      },
    },
  },
  required: ['is_menu', 'sections'],
  additionalProperties: false,
};

const PROMPT = `These are photos of a menu from a café, restaurant, bar or similar business in the UK or Ireland. Copy the menu out exactly as it is printed, so the owner can put it on their website.

- Keep the menu's own sections and their order (for example Breakfast, Mains, Drinks). If the menu has no headings, use one section with an empty heading.
- One item per dish or drink, in the order printed.
- name: the dish or drink name as printed. Fix obvious capital-letter shouting (e.g. "FULL IRISH" -> "Full Irish"), but do not change the words.
- price: just the number, e.g. "5.50" (no £ sign). If there are several prices (sizes), write them as printed, e.g. "Reg 3.20 / Lg 3.80". If there is no price, leave it empty.
- desc: the description printed with the dish, if any, word for word. Leave it empty if there is none.
- diet: dietary or allergen marks printed next to the dish, as short codes separated by commas, e.g. "V, GF". Leave it empty if there are none.
- Do not make up dishes, prices, descriptions or dietary marks that are not printed. If a word cannot be read, give your best reading.
- If there are several photos, they are pages of the same menu: carry on from one to the next and do not repeat items that appear twice.
- Leave out things that are not menu items: opening hours, addresses, phone numbers, allergy notices and so on.
- Set is_menu to false, with no sections, if the pictures are not a menu at all.`;

// Turn whatever came back into the builder's shape, with the same limits as saving a menu.
function tidy(out) {
  const secs = [];
  let rows = 0;
  for (const s of (out && Array.isArray(out.sections) ? out.sections : []).slice(0, 30)) {
    const items = [];
    for (const r of Array.isArray(s && s.items) ? s.items : []) {
      if (rows >= 140) break;
      const it = { name: clip(r && r.name, 80), price: clip(r && r.price, 20), desc: clip(r && r.desc, 300), diet: clip(r && r.diet, 40) };
      if (!it.name) continue;
      items.push(it); rows++;
    }
    if (items.length) secs.push({ h: clip(s && s.h, 40), items });
  }
  return secs;
}

async function readMenu(files) {
  const content = files.map(f => f.type === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.buffer.toString('base64') } }
    : { type: 'image', source: { type: 'base64', media_type: f.type, data: f.buffer.toString('base64') } });
  content.push({ type: 'text', text: PROMPT });
  const msg = await getClient().beta.messages.stream({
    model: MODEL,
    max_tokens: 32000,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    // If the model declines, the API retries on a fallback model inside the same call.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    messages: [{ role: 'user', content }],
  }).finalMessage();
  if (msg.stop_reason === 'refusal') return { ok: false, error: "Sorry, we couldn't read that menu. Try another photo, or type it in." };
  if (msg.stop_reason === 'max_tokens') return { ok: false, error: 'That menu is too long to read in one go. Try one page at a time.' };
  const text = (msg.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  let out;
  try { out = JSON.parse(text); } catch { return { ok: false, error: "Sorry, we couldn't read that menu. Try another photo, or type it in." }; }
  const sections = tidy(out);
  if (out.is_menu === false || !sections.length) return { ok: false, error: "We couldn't find a menu in that picture. Try a clearer photo, taken straight on in good light." };
  return { ok: true, sections };
}

// Simple per-person limit so one account can't run up a big bill.
const uses = new Map();
function allowed(userId) {
  const now = Date.now(), list = (uses.get(userId) || []).filter(t => now - t < 3600e3);
  if (list.length >= PER_HOUR) { uses.set(userId, list); return false; }
  list.push(now); uses.set(userId, list); return true;
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: PDF_MAX, files: MAX_FILES } });
function handler(req, res) {
  const fail = (msg, status = 400) => res.status(status).json({ ok: false, error: msg });
  if (!enabled()) return fail('Reading menus from photos is not switched on yet.', 503);
  upload.array('menu', MAX_FILES)(req, res, async err => {
    if (err) return fail(err.code === 'LIMIT_FILE_SIZE' ? 'One of those files is too big. Photos can be up to 5 MB and PDFs up to 10 MB.' : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? `Please choose up to ${MAX_FILES} photos at a time.` : 'Upload failed. Try again.');
    const files = (req.files || []).map(f => ({ buffer: f.buffer, type: fileType(f.buffer) }));
    if (!files.length) return fail('Choose a photo of your menu first.');
    if (files.some(f => !f.type)) return fail('Please use photos (JPG, PNG or WebP) or a PDF of your menu.');
    if (files.some(f => f.type !== 'application/pdf' && f.buffer.length > IMAGE_MAX)) return fail('One of those photos is over 5 MB. Try a smaller one.');
    if (!allowed(req.user.id)) return fail("You've read a lot of menus in the last hour. Please try again a bit later.", 429);
    try {
      const out = await module.exports._read(files);
      if (out.ok) audit(req.user.id, 'menu_photo_read', 'user', req.user.id, `${out.sections.length} sections`);
      res.status(out.ok ? 200 : 422).json(out);
    } catch (e) {
      console.error('menu photo:', e && e.message);
      fail('Sorry, something went wrong reading your menu. Please try again in a minute.', 502);
    }
  });
}

module.exports = { enabled, handler, tidy, fileType, MAX_FILES, _read: readMenu, _setClient: c => { client = c; }, _reset: () => uses.clear() };
