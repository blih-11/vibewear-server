import express from 'express';
import crypto from 'crypto';
import Order from '../models/Order.js';
import { confirmPaidOrder } from '../utils/confirmOrder.js';

const router = express.Router();

// Why a Paystack transaction can't pay for this order, or null if it can.
function problemWith(order, tx) {
  if (tx.status !== 'success') return `Payment was not successful (status: ${tx.status}).`;
  if (order.shippingPending) return 'This order has no shipping price yet.';
  if (tx.currency !== 'GHS') return 'Unexpected payment currency.';
  const expected = Math.round(order.total * 100); // GHS → pesewas
  if (tx.amount !== expected) return `Payment amount does not match the order total (paid ${tx.amount}, expected ${expected} pesewas).`;
  return null;
}

// Every refusal is written to the server logs, so a failed payment can be traced.
// The store re-checks often, so the same line is only written once.
const logged = new Set();
function refuse(res, status, message, ref) {
  const line = `${ref}|${message}`;
  if (!logged.has(line)) {
    if (logged.size > 500) logged.clear();
    logged.add(line);
    console.warn(`⚠️ Payment not confirmed [${ref || 'no reference'}]: ${message}`);
  }
  return res.status(status).json({ success: false, message });
}

// ── POST /api/payments/verify — public, called by the store after Paystack's popup.
// Never trusts the browser: asks Paystack with the secret key. Safe to call repeatedly.
router.post('/verify', async (req, res) => {
  const { reference, orderId } = req.body;
  try {
    if (!reference || !orderId) return refuse(res, 400, 'Missing reference or orderId.', reference);

    const order = await Order.findById(orderId);
    if (!order) return refuse(res, 404, 'Order not found.', reference);

    // The store opens Paystack with ref = orderNumber, so a payment only counts for its own order.
    if (reference !== order.orderNumber) return refuse(res, 400, 'Payment reference does not match this order.', reference);

    if (order.status === 'completed') return res.json({ success: true, order });

    const secretKey = process.env.PAYSTACK_SECRET_KEY;
    if (!secretKey) return refuse(res, 500, 'PAYSTACK_SECRET_KEY is not set on the server.', reference);

    const psRes = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secretKey}` },
      signal: AbortSignal.timeout(20000),
    });
    const psData = await psRes.json();
    if (!psRes.ok || !psData.status) return refuse(res, 400, psData.message || 'Could not verify payment with Paystack.', reference);

    const problem = problemWith(order, psData.data);
    if (problem) return refuse(res, 400, problem, reference);

    const confirmed = await confirmPaidOrder(order._id, { reference, transactionId: String(psData.data.id) });
    if (confirmed?.status !== 'completed') return refuse(res, 409, 'This order was cancelled. Please contact us.', reference);
    res.json({ success: true, order: confirmed });
  } catch (err) {
    console.error(`❌ Payment verification failed [${reference}]:`, err);
    res.status(500).json({ success: false, message: 'Something went wrong verifying your payment.' });
  }
});

// Proves a webhook really came from Paystack (needs the raw body, saved in index.js).
function fromPaystack(req) {
  const raw = req.rawBody;
  if (!raw) return false;
  const matches = (expected, got) => {
    const a = Buffer.from(expected), b = Buffer.from(String(got || ''));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const hmac = (key, ...parts) => parts.reduce((h, p) => h.update(p), crypto.createHmac('sha512', key)).digest('hex');

  // Current header: "t=<time>,v1=<key id>:<signature>", signed with the webhook signing secret.
  const signingSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
  const header = req.get('paystack-signature');
  if (header && signingSecret) {
    const parts = header.split(',').map(p => p.trim().split('='));
    const time = parts.find(([k]) => k === 't')?.[1];
    if (time && Math.abs(Date.now() / 1000 - Number(time)) <= 300) {
      const expected = hmac(signingSecret, `${time}.`, raw);
      if (parts.some(([k, v]) => k === 'v1' && matches(expected, v?.split(':').pop()))) return true;
    }
  }
  // Older header, signed with the secret key.
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  return !!secretKey && matches(hmac(secretKey, raw), req.get('x-paystack-signature'));
}

// ── POST /api/payments/webhook — Paystack calls this itself, so an order is confirmed
// even if the customer's phone drops or the page is closed. Set this URL in the Paystack dashboard.
router.post('/webhook', async (req, res) => {
  if (!fromPaystack(req)) {
    console.warn('⚠️ Webhook refused: bad signature.');
    return res.sendStatus(401);
  }
  const { event, data } = req.body || {};
  if (event !== 'charge.success') return res.sendStatus(200);
  try {
    const order = await Order.findOne({ orderNumber: data.reference });
    const problem = order ? problemWith(order, data) : 'No order with this reference.';
    if (problem) console.warn(`⚠️ Webhook payment not confirmed [${data.reference}]: ${problem}`);
    else if (order.status === 'cancelled') console.warn(`⚠️ Payment received for CANCELLED order ${order.orderNumber}. Refund or reopen it.`);
    else await confirmPaidOrder(order._id, { reference: data.reference, transactionId: String(data.id) });
    res.sendStatus(200);
  } catch (err) {
    console.error(`❌ Webhook failed [${data?.reference}]:`, err);
    res.sendStatus(500); // Paystack will send it again
  }
});

export default router;
