import Order from '../models/Order.js';
import { confirmPaidOrder } from './confirmOrder.js';
import { notifyUnpaid } from './orderEmail.js';

// Every few minutes, looks at card / Mobile Money orders still unpaid after 15 minutes:
//   - Paystack says paid     -> confirm it (catches anything the store and webhook missed)
//   - Paystack says not paid -> email the store, once
// On Render's free plan this only runs while the server is awake.
const WAIT_MINUTES = 15;
const MAX_AGE_HOURS = 24;

export async function checkUnpaidOrders() {
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) return;

  const orders = await Order.find({
    status: 'pending',
    channel: { $in: ['card', 'mobile_money'] },
    unpaidAlertAt: null,
    createdAt: {
      $lte: new Date(Date.now() - WAIT_MINUTES * 60_000),
      $gte: new Date(Date.now() - MAX_AGE_HOURS * 3600_000),
    },
  }).limit(20);

  for (const order of orders) {
    try {
      const res = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(order.orderNumber)}`, {
        headers: { Authorization: `Bearer ${secretKey}` },
        signal: AbortSignal.timeout(20000),
      });
      const body = await res.json();
      const tx = body.data;
      // Bad key, Paystack down, etc: we don't know, so try again next time.
      const neverStarted = /reference not found/i.test(body.message || '');
      if (!body.status && !neverStarted) throw new Error(body.message || `Paystack replied ${res.status}`);

      const paid = body.status && tx.status === 'success';
      if (paid && tx.currency === 'GHS' && tx.amount === Math.round(order.total * 100)) {
        await confirmPaidOrder(order._id, { reference: order.orderNumber, transactionId: String(tx.id) });
        continue;
      }
      const reason = paid
        ? `Paystack shows a payment of ${tx.currency} ${(tx.amount / 100).toFixed(2)}, which does not match the order. Check it.`
        : `Payment not completed (Paystack: ${body.status ? tx.status : 'never started'}).`;
      await notifyUnpaid(order, reason);
    } catch (err) {
      console.error(`❌ Could not check unpaid order ${order.orderNumber}: ${err.message}`);
    }
  }
}

export function startUnpaidOrderChecks() {
  const run = () => checkUnpaidOrders().catch(err => console.error('❌ Unpaid order check failed:', err.message));
  setTimeout(run, 30_000);
  setInterval(run, 5 * 60_000);
}
