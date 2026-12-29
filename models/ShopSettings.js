import mongoose from 'mongoose';

// One document only (key: 'main'). The seed decides the order of the store's "All products"
// page; the admin's Shuffle button picks a new one.
const shopSettingsSchema = new mongoose.Schema({
  key:        { type: String, default: 'main', unique: true },
  seed:       { type: String, default: null },
  shuffledAt: { type: Date, default: null },
});

export default mongoose.model('ShopSettings', shopSettingsSchema);
