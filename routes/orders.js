import express from 'express';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import ShippingSettings from '../models/ShippingSettings.js';
import { defaultSettings } from './shipping.js';
import { findCountry, zonePrice } from '../lib/countries.js';
import { getSizes } from '../lib/sizes.js';
import { requireAdmin } from '../middleware/adminAuth.js';
import { requireOwnUid } from '../middleware/verifyFirebaseToken.js';
import { reserveStock, giveBackStock, reserveFromItems } from '../utils/stockLimits.js';
import { notifyStore, notifyCustomer, notifyQuote } from '../utils/orderEmail.js';

const router = express.Router();

// Short, human-friendly order number customers can copy into a WhatsApp/IG message.
// Not cryptographically unique, but collision odds are negligible for this volume,
// and the schema's unique index will reject a true collision on save.
function generateOrderNumber() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I to avoid copy-paste confusion
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return `VW-${code}`;
}

// Shipping comes from the admin's Shipping tab (ShippingSettings). The server
// works the price out itself, so the browser can never set its own shipping fee.
const DEFAULT_ITEM_WEIGHT_KG = 0.3;

// Re-derives subtotal/shipping/total (and each item's price) from the real
// Product records rather than trusting whatever the browser sent. Without
// this, editing the request body in dev tools before checkout would let
// someone pay a fraction of the real cart value — the Paystack verify step
// only checks the paid amount against this order's stored total, so if the
// total itself were forged, a forged payment would "match" it perfectly.
async function priceOrderItems(rawItems, chosenMaxKg, country, channel) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new Error('Your cart is empty.');
  }

  const productIds = rawItems.map(i => i.productId).filter(Boolean);
  const products = await Product.find({ _id: { $in: productIds } });
  const productMap = new Map(products.map(p => [String(p._id), p]));

  let subtotal = 0;
  let totalWeightKg = 0;

  const items = rawItems.map(raw => {
    const product = productMap.get(String(raw.productId));
    if (!product) throw new Error(`One of the items in your cart is no longer available.`);

    const quantity = Math.max(1, Math.floor(Number(raw.quantity) || 0));
    if (!quantity) throw new Error(`Invalid quantity for "${product.name}".`);

    const price = product.price; // authoritative — never trust the client's price
    const weight = Number(product.weight) > 0 ? Number(product.weight) : DEFAULT_ITEM_WEIGHT_KG;

    const sizes = getSizes(product);
    if (sizes.length && !sizes.includes(raw.size)) {
      throw new Error(`Please remove "${product.name}" from your cart and add it again with an available size.`);
    }

    subtotal += price * quantity;
    totalWeightKg += weight * quantity;

    return {
      productId: String(product._id),
      name: product.name,
      image: product.image,
      price,
      size: sizes.length ? raw.size : '',
      color: raw.color || '',
      quantity,
    };
  });

  // Sold-out products can't be ordered. Units are only taken off the shelf later,
  // when the order is confirmed (see PUT /api/orders/:id and payments.js).
  const perProduct = new Map();
  for (const it of items) perProduct.set(it.productId, (perProduct.get(it.productId) || 0) + it.quantity);
  for (const [id, qty] of perProduct) {
    const p = productMap.get(id);
    const stock = p.stockQty ?? 1; // blank "Units available" means 1
    if (p.inStock === false || stock <= 0) throw new Error(`"${p.name}" is sold out.`);
    const max = Math.min(stock, p.maxPerOrder ?? stock);
    if (qty > max) throw new Error(`You can only order ${max} of "${p.name}".`);
  }

  // Shipping: the cart's weight picks a weight range; the shopper may pick a
  // bigger range at checkout, but never a smaller one than their cart needs.
  const stored = await ShippingSettings.findOne({ key: 'main' }).lean();
  const config = stored?.tiers?.length ? stored : defaultSettings();
  const tiers = [...config.tiers].sort((a, b) => a.maxKg - b.maxKg);
  const autoTier = tiers.find(t => t.maxKg >= totalWeightKg) || tiers[tiers.length - 1];
  const picked = tiers.find(t => t.maxKg === Number(chosenMaxKg));
  const tier = picked && picked.maxKg >= autoTier.maxKg ? picked : autoTier;

  // The delivery country decides which price applies. Free shipping is for Ghana only.
  const threshold = Number(config.freeShippingThreshold) || 0;
  const fee = country.zone === 'gh' && threshold > 0 && subtotal >= threshold
    ? 0
    : zonePrice(tier, country.zone);
  // No price for this country: it can't be paid online, but the customer can still get an
  // Order ID, and the store adds the shipping price before confirming it.
  const shippingPending = fee === null || !Number.isFinite(fee);
  if (shippingPending && !['whatsapp', 'instagram'].includes(channel)) {
    throw new Error(`Online payment isn't available for ${country.name} yet. Please get an Order ID instead and we'll contact you.`);
  }
  const shipping = shippingPending ? 0 : Math.round(fee * 100) / 100;

  return { items, subtotal, shipping, total: subtotal + shipping, shippingPending };
}

// ── POST /api/orders — create a new order (public) ─────────────────────────────
router.post('/', async (req, res) => {
  try {
    // The server matches the country itself and saves its own spelling of it, so the
    // price charged always belongs to the country written on the order.
    const sent = req.body.customer || {};
    const country = findCountry(req.body.countryCode || sent.country || 'GH')
      || { name: String(sent.country).slice(0, 60), zone: 'world' };
    const { items, subtotal, shipping, total, shippingPending } =
      await priceOrderItems(req.body.items, req.body.shippingMaxKg, country, req.body.channel);

    // Only these fields are accepted from the browser. Never spread req.body here:
    // that would let a shopper set status, txRef or transactionId themselves.
    const { uid, email, channel } = req.body;
    const customer = { ...sent, country: country.name };

    let orderNumber = generateOrderNumber();
    let order;
    // retry a couple times on the rare chance of a collision
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        order = await new Order({
          uid, email, channel, customer,
          items, subtotal, shipping, total, shippingPending, // server-computed (all in GHS)
          orderNumber,
          status: 'pending', // only payment verification or an admin can change this
        }).save();
        break;
      } catch (err) {
        if (err.code === 11000 && attempt < 2) { orderNumber = generateOrderNumber(); continue; }
        throw err;
      }
    }
    if (order.shippingPending) notifyQuote(order); // the store has to contact this customer
    res.status(201).json({ success: true, order });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// ── GET /api/orders/lookup/:orderNumber — admin looks up one order ─────────────
// Registered before the /:uid route below so it isn't swallowed by it.
router.get('/lookup/:orderNumber', requireAdmin, async (req, res) => {
  try {
    const order = await Order.findOne({ orderNumber: req.params.orderNumber.trim().toUpperCase() });
    if (!order) return res.status(404).json({ success: false, message: 'No order found with that ID' });
    res.json({ success: true, order });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── GET /api/orders/recent — admin list of recent orders ───────────────────────
router.get('/recent', requireAdmin, async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);
    const orders = await Order.find().sort({ createdAt: -1 }).limit(limit);
    res.json({ success: true, orders });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── PUT /api/orders/:id — admin updates order status (confirm/cancel/reopen) ───
router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const { status, shipping } = req.body;

    // Admin entering the shipping price for an order that was waiting for one.
    if (shipping !== undefined) {
      const fee = shipping === '' || shipping === null ? NaN : Number(shipping);
      if (!Number.isFinite(fee) || fee < 0) return res.status(400).json({ success: false, message: 'Enter the shipping price (0 or more).' });
      const order = await Order.findById(req.params.id);
      if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
      if (order.status === 'completed') return res.status(409).json({ success: false, message: 'This order is already confirmed.' });
      order.shipping = Math.round(fee * 100) / 100;
      order.total = Math.round((order.subtotal + order.shipping) * 100) / 100;
      order.shippingPending = false;
      await order.save();
      return res.json({ success: true, order });
    }

    if (!['pending', 'completed', 'cancelled'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status' });
    }
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    if (status === 'completed' && order.shippingPending) {
      return res.status(409).json({ success: false, message: 'Enter the shipping price before confirming this order.' });
    }

    // Limited quantity: units come off the shelf only when the order is CONFIRMED (completed).
    // Moving a confirmed order back to pending or cancelled puts them back.
    if (status === 'completed' && !order.stockHeld) {
      try { await reserveStock(reserveFromItems(order.items)); }
      catch (e) { return res.status(409).json({ success: false, message: 'Cannot confirm: ' + e.message }); }
      order.stockHeld = true;
    } else if (status !== 'completed' && order.stockHeld) {
      await giveBackStock(reserveFromItems(order.items));
      order.stockHeld = false;
    }
    const newlyConfirmed = status === 'completed' && order.status !== 'completed';
    order.status = status;
    await order.save();
    if (newlyConfirmed) { // email the store and the customer (each sent once per order)
      notifyStore(order);
      notifyCustomer(order);
    }
    res.json({ success: true, order });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// ── GET /api/orders/:uid — get all orders for a user ───────────────────────────
// Requires a valid Firebase ID token that actually belongs to :uid — otherwise
// anyone who knew (or guessed) a customer's uid could pull their full order
// history, including name/phone/address.
router.get('/:uid', requireOwnUid, async (req, res) => {
  try {
    const orders = await Order.find({ uid: req.params.uid }).sort({ createdAt: -1 });
    res.json({ success: true, orders });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;