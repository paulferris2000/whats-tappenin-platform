// Email signature for customer emails, matching the team's What's Tappenin'? signature:
// wordmark, yellow divider, name, role, contact details. Table layout + inline styles for email apps.
const cfg = require('./config');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Gmail's phone app inverts colours in dark mode but leaves background images alone, so the
// logo tile (white behind the black wordmark) and the yellow divider are painted as flat gradients.
const solid = c => `background-color:${c};background-image:linear-gradient(${c},${c})`;
const site = () => cfg.HOMEPAGE_URL || 'https://whatstappenin.com';
const host = () => site().replace(/^https?:\/\//, '');

function html() {
  const row = t => `<tr><td style="padding:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:#55554C;">${t}</td></tr>`;
  const a = (href, t) => `<a href="${esc(href)}" style="color:#141414;text-decoration:none;">${esc(t)}</a>`;
  const ig = cfg.SIGNATURE_INSTAGRAM;
  const links = [a(site(), host()), ig ? a(`https://instagram.com/${ig}`, '@' + ig) : null].filter(Boolean).join(' &nbsp;·&nbsp; ');
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr>
<td style="padding:8px 10px;${solid('#ffffff')};border-radius:10px;vertical-align:middle;"><a href="${esc(site())}"><img src="${esc(cfg.BASE_URL)}/static/wordmark.png" width="110" alt="What’s Tappenin’?" style="display:block;width:110px;height:auto;border:0;"></a></td>
<td width="14" style="width:14px;font-size:0;line-height:0;">&nbsp;</td>
<td width="3" style="width:3px;${solid('#F7F472')};font-size:0;line-height:0;">&nbsp;</td>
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
