import express from 'express';
import { sendStoreEmail } from '../utils/sendEmail.js';
import { layout, button, sectionTitle, esc } from '../utils/emailLayout.js';

const router = express.Router();

// ── POST /api/appointments — public, called from the "Book An Appointment" form ──
router.post('/', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim().slice(0, 100);
    const email = String(req.body.email || '').trim().slice(0, 200);
    const message = String(req.body.message || '').trim().slice(0, 3000);

    if (!name || !email || !message) {
      return res.status(400).json({ success: false, message: 'Name, email, and message are all required.' });
    }
    if (!/^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/.test(email)) {
      return res.status(400).json({ success: false, message: 'Enter a valid email address.' });
    }

    await sendStoreEmail({
      replyTo: email, // pressing Reply in Gmail answers the customer
      html: layout({
        preview: message.slice(0, 90),
        heading: 'New appointment request',
        subheading: 'Sent from the "Book An Appointment" form',
        body: `<p style="margin:0 0 18px;"><strong>${esc(name)}</strong><br>${esc(email)}</p>
          <div style="background:#f7f7f5;border-radius:10px;padding:16px;margin-bottom:20px;">${sectionTitle('Message')}<div style="white-space:pre-wrap;">${esc(message)}</div></div>
          ${button(`mailto:${email}`, 'Reply to customer')}`,
      }),
      subject: `New Appointment Request - ${name.replace(/\s+/g, ' ')}`,
      text: `New in-person appointment request from the Vibewear homepage.\n\nName: ${name}\nEmail: ${email}\n\nMessage:\n${message}`,
    });

    res.json({ success: true });
  } catch (err) {
    console.error('❌ Appointment email failed:', err.message);
    res.status(500).json({ success: false, message: 'Could not send your request right now. Please try again shortly.' });
  }
});

export default router;
