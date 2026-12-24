import mongoose from 'mongoose';

const productSchema = new mongoose.Schema({
  name:          { type: String, required: true, trim: true },
  category:      { type: [String], required: true },
  price:         { type: Number, required: true },
  originalPrice: { type: Number, default: null },
  weight:        { type: Number, default: 0.3 }, // kg per unit — used to calculate weight-based shipping at checkout
  image:         { type: String, required: true },
  images:        { type: [String], default: [] },
  isNew:         { type: Boolean, default: false },
  isSale:        { type: Boolean, default: false },
  inStock:       { type: Boolean, default: true },
  // Limited quantity (Admin > Products).
  stockQty:       { type: Number, default: null, min: 0 }, // units left. null = not tracked (unlimited)
  maxPerOrder:    { type: Number, default: null, min: 1 }, // most a shopper can buy per order. null = no cap
  limitedEdition: { type: Boolean, default: false },       // shows a "Limited" badge
  rating:        { type: Number, default: 5 },
  reviews:       { type: Number, default: 0 },
  sizes:         { type: [String], default: [] },
  colors:        { type: [String], default: [] },
  description:   { type: String, default: '' },
  tags:          { type: [String], default: [] },
  // Side-on photo for the home-page rack (Admin > Studio). Optional.
  sideImage:     { type: String, default: '' },
  // "Build Your Fit" curation (Admin > Studio).
  //   enabled: null = automatic (the studio matches the product by its name/tags), true = force it in, false = keep it out.
  //   template: which 3D garment shape to dress it on (tee, pants, hoodie...). null = detect automatically.
  studio: {
    enabled:  { type: Boolean, default: null },
    template: { type: String, default: null, trim: true },
  },
}, { timestamps: true });

export default mongoose.model('Product', productSchema);