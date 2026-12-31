import Order from '../models/Order.js';
import { reserveStock, reserveFromItems } from './stockLimits.js';
import { notifyStore, notifyCustomer } from './orderEmail.js';

// Marks a PAID order as confirmed. Used by both the store's check and Paystack's webhook,
// which can arrive at the same moment, so only one of them can win the first step.
// The order is saved BEFORE stock is touched: a failure can no longer leave
// a product sold out while its order still says pending.
export async function confirmPaidOrder(orderId, { reference, transactionId }) {
  const order = await Order.findOneAndUpdate(
    { _id: orderId, status: 'pending' },
    { $set: { status: 'completed', txRef: reference, transactionId } },
    { new: true }
  );
  if (!order) return Order.findById(orderId); // already handled (or cancelled)

  let shortage;
  if (!order.stockHeld) {
    try {
      await reserveStock(reserveFromItems(order.items));
      order.stockHeld = true;
      await Order.updateOne({ _id: order._id }, { $set: { stockHeld: true } });
    } catch (e) {
      shortage = e.message;
      console.warn(`⚠️ Order ${order.orderNumber} paid but stock not updated: ${e.message}`);
    }
  }
  console.log(`✅ Order ${order.orderNumber} confirmed`);
  notifyStore(order, { shortage }); // not awaited: the customer shouldn't wait for email
  notifyCustomer(order);
  return order;
}
