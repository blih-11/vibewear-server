import mongoose from 'mongoose';

const orderItemSchema = new mongoose.Schema({
  productId: String,
  name:      String,
  image:     String,
  price:     Number,
  size:      String,
  color:     String,
  quantity:  Number,
}, { _id: false });

const orderSchema = new mongoose.Schema({
  orderNumber:   { type: String, required: true, unique: true, index: true },
  channel:       { type: String, enum: ['whatsapp', 'instagram', 'card', 'mobile_money'], default: 'whatsapp' },
  uid:           { type: String, required: true, index: true },
  email:         { type: String },
  items:         { type: [orderItemSchema], default: [] },
  subtotal:      { type: Number, required: true },
  shipping:      { type: Number, default: 0 },
  shippingPending: { type: Boolean, default: false }, // no set price for this country: the store quotes it
  total:         { type: Number, required: true }, // GHS — the store's only currency
  customer: {
    firstName:   String,
    lastName:    String,
    phone:       String,
    address:     String,
    address2:    String,
    city:        String,
    stateRegion: String,
    postalCode:  String,
    country:     String,
    notes:       String,
  },
  txRef:         { type: String },
  transactionId: { type: String },
  status:        { type: String, enum: ['pending', 'completed', 'cancelled'], default: 'pending' },
  stockHeld:     { type: Boolean, default: false }, // limited-quantity units were taken off the shelf when this order was confirmed
  notifiedAt:    { type: Date, default: null }, // when the store was emailed about this order
  customerNotifiedAt: { type: Date, default: null }, // when the customer got their thank-you email
  unpaidAlertAt: { type: Date, default: null }, // when the store was told this order was not paid
}, { timestamps: true });

export default mongoose.model('Order', orderSchema);