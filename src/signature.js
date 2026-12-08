// Email signature for customer emails (pictures, not colours, for the logo and divider so dark mode can't change them), matching the team's What's Tappenin'? signature:
// wordmark, yellow divider, name, role, contact details. Table layout + inline styles for email apps.
const cfg = require('./config');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const site = () => cfg.HOMEPAGE_URL || 'https://whatstappenin.com';
const host = () => site().replace(/^https?:\/\//, '');

function html() {
  const row = t => `<tr><td style="padding:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:#55554C;">${t}</td></tr>`;
  const a = (href, t) => `<a href="${esc(href)}" style="color:#141414;text-decoration:none;">${esc(t)}</a>`;
  const ig = cfg.SIGNATURE_INSTAGRAM;
  const links = [a(site(), host()), ig ? a(`https://instagram.com/${ig}`, '@' + ig) : null].filter(Boolean).join(' &nbsp;·&nbsp; ');
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr>
<td style="vertical-align:middle;"><a href="${esc(site())}"><img src="${esc(cfg.BASE_URL)}/static/email-sig-logo.png" width="130" height="64" alt="What’s Tappenin’?" style="display:block;width:130px;height:64px;border:0;border-radius:10px;"></a></td>
<td width="14" style="width:14px;font-size:0;line-height:0;">&nbsp;</td>
<td width="3" style="width:3px;font-size:0;line-height:0;vertical-align:middle;"><img src="${esc(cfg.BASE_URL)}/static/email-px-yellow.png" width="3" height="80" alt="" style="display:block;width:3px;height:80px;border:0;"></td>
<td style="padding:0 0 0 16px;vertical-align:middle;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
<tr><td style="padding:0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:20px;font-weight:bold;color:#141414;">${esc(cfg.SIGNATURE_NAME)}</td></tr>
${cfg.SIGNATURE_ROLE ? row(esc(cfg.SIGNATURE_ROLE) + ', What’s Tappenin’?') : ''}
${cfg.SIGNATURE_PHONE ? row(a('tel:' + cfg.SIGNATURE_PHONE.replace(/\s/g, ''), cfg.SIGNATURE_PHONE)) : ''}
${cfg.SIGNATURE_EMAIL ? row(a('mailto:' + cfg.SIGNATURE_EMAIL, cfg.SIGNATURE_EMAIL)) : ''}
${row(links)}
</table></td></tr></table>`;
}

function text() {
  return [cfg.SIGNATURE_NAME, cfg.SIGNATURE_ROLE ? `${cfg.SIGNATURE_ROLE}, What's Tappenin'?` : "What's Tappenin'?",
    cfg.SIGNATURE_PHONE, cfg.SIGNATURE_EMAIL, host(), cfg.SIGNATURE_INSTAGRAM ? 'instagram.com/' + cfg.SIGNATURE_INSTAGRAM : ''].filter(Boolean).join('\n');
}

module.exports = { html, text };
