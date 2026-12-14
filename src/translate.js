// Guest guides in other languages. The finished page is translated by Google Cloud Translation,
// and each translated sentence is kept, so a guide is only sent to Google once per language
// (and again only for the parts that change).
const crypto = require('crypto');
const { db } = require('./db');
const cfg = require('./config');

// Shown in their own language, so guests recognise theirs.
const LANGS = { en: 'English', fr: 'Français', es: 'Español', de: 'Deutsch', it: 'Italiano', pt: 'Português', nl: 'Nederlands', pl: 'Polski', ga: 'Gaeilge', zh: '中文', ja: '日本語', ar: 'العربية' };
const key = () => cfg.GOOGLE_TRANSLATE_API_KEY || cfg.GOOGLE_PLACES_API_KEY;
const available = () => !!key();
const pick = q => (LANGS[q] && q !== 'en' ? q : '');

const decode = s => s.replace(/&(amp|lt|gt|quot|#39|#(\d+));/g, (m, n, c) => c ? String.fromCharCode(+c) : { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[n]);
const encode = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const id = (lang, t) => crypto.createHash('sha1').update(lang + '\n' + t).digest('hex');

async function google(texts, lang) {
  const out = [];
  for (let i = 0; i < texts.length; i += 100) {
    const res = await fetch('https://translation.googleapis.com/language/translate/v2', { method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': key() },
      body: JSON.stringify({ q: texts.slice(i, i + 100), source: 'en', target: lang, format: 'text' }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.data) throw new Error((j.error && j.error.message) || `Google returned ${res.status}`);
    out.push(...j.data.translations.map(t => t.translatedText));
  }
  return out;
}

// Translate the visible text of a rendered page. `keep` lists text to leave alone (names, Wi-Fi details).
// If Google can't be reached, the page is returned as it was.
async function translatePage(pageHtml, lang, keep = []) {
  lang = pick(lang);
  if (!lang || !available()) return pageHtml;
  const skip = new Set([...keep.filter(Boolean).map(String), ...Object.values(LANGS)]);
  const parts = pageHtml.split(/(<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>)/i);
  const want = new Set();
  const each = fn => parts.map((p, i) => i % 2 ? p : p.replace(/>([^<]*[A-Za-z][^<]*)</g, (m, raw) => {
    const t = decode(raw).trim();
    return t && !skip.has(t) && t.length <= 2000 ? fn(raw, t) : m;
  }));
  each((raw, t) => { want.add(t); return raw; });
  const texts = [...want].slice(0, 400);
  if (texts.reduce((a, t) => a + t.length, 0) > 30000) return pageHtml;
  const got = new Map();
  const missing = [];
  for (const t of texts) { const r = db.prepare('SELECT text FROM translations WHERE key=?').get(id(lang, t)); if (r) got.set(t, r.text); else missing.push(t); }
  if (missing.length) {
    try {
      const tr = await google(missing, lang);
      const ins = db.prepare('INSERT OR REPLACE INTO translations (key, text, ts) VALUES (?,?,?)');
      missing.forEach((t, i) => { if (tr[i]) { got.set(t, tr[i]); ins.run(id(lang, t), tr[i], Date.now()); } });
    } catch (e) { if (!got.size) return pageHtml; }
  }
  const done = each((raw, t) => got.has(t) ? '>' + raw.replace(raw.trim(), encode(decode(got.get(t)))) + '<' : '>' + raw + '<').join('');
  return done.replace('<html lang="en-GB"', `<html lang="${lang}"`).replace('<html lang="en-GB">', `<html lang="${lang}">`);
}

module.exports = { LANGS, available, pick, translatePage };
