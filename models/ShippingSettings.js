import mongoose from 'mongoose';

// One document only (key: 'main'). Holds the weight ranges the store's checkout
// dropdown shows, and the price for each one. Each range starts where the
// previous one ends, so only the upper limit (maxKg) is stored.
// Prices are in cedis (₵), the same base currency as products.
const tierSchema = new mongoose.Schema({
  maxKg: { type: Number, required: true, min: 0.1 },
  price: { type: Number, required: true, min: 0 },
}, { _id: false });

const shippingSettingsSchema = new mongoose.Schema({
  key: { type: String, default: 'main', unique: true },
  tiers: { type: [tierSchema], default: [] },
  // Orders with a subtotal at or above this ship free. 0 turns free shipping off.
  freeShippingThreshold: { type: Number, default: 200, min: 0 },
}, { timestamps: true });

export default mongoose.model('ShippingSettings', shippingSettingsSchema);