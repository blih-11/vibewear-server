// Shared look for the store's emails. Email apps only understand tables and inline styles.
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const FONT = "font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;";

export const button = (href, label, solid = true) =>
  `<a href="${esc(href)}" style="display:inline-block;margin:0 8px 8px 0;padding:12px 22px;border:1px solid #111111;border-radius:999px;${FONT}font-size:13px;font-weight:700;text-decoration:none;background:${solid ? '#111111' : '#ffffff'};color:${solid ? '#ffffff' : '#111111'};">${esc(label)}</a>`;

export const sectionTitle = (text) =>
  `<p style="margin:0 0 10px;${FONT}font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#888888;">${esc(text)}</p>`;

export function layout({ preview, heading, subheading, body }) {
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f2f2f0;">
<div style="display:none;max-height:0;overflow:hidden;">${esc(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f2f0;">
<tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;">
    <tr><td align="center" style="background:#111111;padding:22px;${FONT}font-size:20px;font-weight:800;letter-spacing:6px;color:#ffffff;">VIBE WEAR</td></tr>
    <tr><td style="padding:28px 24px 8px;">
      <h1 style="margin:0 0 6px;${FONT}font-size:22px;line-height:1.3;color:#111111;">${esc(heading)}</h1>
      <p style="margin:0;${FONT}font-size:14px;color:#666666;">${esc(subheading)}</p>
    </td></tr>
    <tr><td style="padding:16px 24px 28px;${FONT}font-size:14px;line-height:1.6;color:#111111;">${body}</td></tr>
  </table>
  <p style="margin:16px 0 0;${FONT}font-size:11px;color:#999999;">Vibe Wear And Trading</p>
</td></tr>
</table>
</body></html>`;
}
