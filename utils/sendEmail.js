import nodemailer from 'nodemailer';

// All emails (orders and appointment requests) go through here.
// Render's free plan blocks normal (SMTP) email, so the server hands the message over HTTPS to a
// small Google Apps Script in the store's own Google account, which sends it from that Gmail.
//   EMAIL_SCRIPT_URL     the script's web app URL (ends in /exec)
//   EMAIL_SCRIPT_SECRET  the same password that is written inside the script
// Without `to`, the email goes to the store (the script's SEND_TO). With `to`, to that customer. Without EMAIL_SCRIPT_URL, Gmail SMTP is used
// (works on your computer or a paid server), to COMPANY_EMAIL or GMAIL_USER.
export async function sendStoreEmail({ to, subject, text, html, replyTo }) {
  const { EMAIL_SCRIPT_URL, EMAIL_SCRIPT_SECRET, GMAIL_USER, GMAIL_APP_PASSWORD, COMPANY_EMAIL } = process.env;

  if (EMAIL_SCRIPT_URL) {
    const res = await fetch(EMAIL_SCRIPT_URL.trim(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secret: EMAIL_SCRIPT_SECRET, to, subject, text, html, replyTo }),
      signal: AbortSignal.timeout(20000),
    });
    const body = await res.text();
    let reply;
    try { reply = JSON.parse(body); } catch {
      // Google answered with a web page instead of the script's reply: show what the page says.
      const page = body.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
      throw new Error(`Email script did not answer (status ${res.status}). Google's page says: "${page}"`);
    }
    if (!reply.ok) throw new Error(`Email script: ${reply.error || res.status}`);
    // An old copy of the script ignores `to` and sends to the store instead
    if (to && reply.to !== to) throw new Error('Email script is out of date: paste in the new google-email-script.gs and deploy a New version.');
    return;
  }

  if (!GMAIL_USER || !GMAIL_APP_PASSWORD) throw new Error('No email set up (EMAIL_SCRIPT_URL).');
  const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD }, connectionTimeout: 15000 });
  await transporter.sendMail({ from: `"Vibewear" <${GMAIL_USER}>`, to: to || COMPANY_EMAIL || GMAIL_USER, replyTo, subject, text, html });
}
