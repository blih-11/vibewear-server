import './env.js'; // MUST stay the very first import — see env.js for why
import express from 'express';
import cors from 'cors';
import compression from 'compression';
import mongoose from 'mongoose';
import path from 'path';
import { fileURLToPath } from 'url';

import adminAuthRoutes from './routes/auth.js';
import productRoutes   from './routes/products.js';
import analyticsRoutes from './routes/analytics.js';
import cartRoutes      from './routes/cart.js';
import orderRoutes     from './routes/orders.js';
import instagramRoutes from './routes/instagram.js';
import categoryRoutes, { seedDefaultCategories } from './routes/categories.js';
import appointmentRoutes from './routes/appointments.js';
import paymentRoutes from './routes/payments.js';
import fitRoutes from './routes/fits.js';
import shippingRoutes from './routes/shipping.js';
import lookRoutes from './routes/looks.js';
import shopOrderRoutes from './routes/shopOrder.js';
import { requireAdmin } from './middleware/adminAuth.js';
import Activity from './models/Activity.js';
import { startUnpaidOrderChecks } from './utils/unpaidOrders.js';

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 4000;

// ── CORS ──────────────────────────────────────────────────────────────────────
const allowedOrigins = [
  /^http:\/\/localhost(:\d+)?$/,
  'https://vibewearr.netlify.app',
  'https://vibewears.netlify.app',
  'https://vibetestserver.netlify.app',
  'https://vibewear-admin.onrender.com',
  'http://vibewear.online',
  'https://vibewear.online',
  'http://www.vibewear.online',
  'https://www.vibewear.online',
  process.env.FRONTEND_URL,
].filter(Boolean);
app.use(cors({ origin: allowedOrigins }));
app.use(compression()); // gzip JSON — product lists shrink ~5-10x

// ── Middleware ────────────────────────────────────────────────────────────────
// rawBody is kept so Paystack's webhook signature can be checked
app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));
app.use(express.urlencoded({ extended: true }));
app.use('/images', express.static(path.join(__dirname, '../public/images')));

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/admin', adminAuthRoutes);

app.use('/api/products', (req, res, next) => {
  if (req.method === 'GET') return next();
  requireAdmin(req, res, next);
}, productRoutes);

app.use('/api/categories', (req, res, next) => {
  if (req.method === 'GET') return next();
  requireAdmin(req, res, next);
}, categoryRoutes);

// Curated "Fits" (bundles of existing products) — public read, admin-only writes
app.use('/api/fits', (req, res, next) => {
  if (req.method === 'GET') return next();
  requireAdmin(req, res, next);
}, fitRoutes);

// "Shop the Look" (a photo + the products in it) — public read, admin-only writes
app.use('/api/looks', (req, res, next) => {
  if (req.method === 'GET') return next();
  requireAdmin(req, res, next);
}, lookRoutes);

// Shipping prices by weight range — public read (checkout), admin-only writes
app.use('/api/shipping', (req, res, next) => {
  if (req.method === 'GET') return next();
  requireAdmin(req, res, next);
}, shippingRoutes);

// Crawlers, automated browsers and monitors are not visitors. ((?<!cu) keeps Cubot phones.)
const BOT_AGENT = /(?<!cu)bot|crawl|spider|slurp|headless|lighthouse|pagespeed|facebookexternalhit|uptime|monitor|curl|wget|python|axios|node-fetch|go-http/i;

// Order of the "All products" page — public read, admin-only reshuffle
app.use('/api/shop-order', (req, res, next) => {
  if (req.method === 'GET') return next();
  requireAdmin(req, res, next);
}, shopOrderRoutes);

// PUBLIC — store calls this for every visitor (no auth needed)
app.post('/api/analytics/track', async (req, res) => {
  try {
    const { uid, email, name } = req.body;
    if (!uid) return res.status(400).json({ success: false, message: 'uid required' });
    const userAgent = (req.get('user-agent') || '').slice(0, 300);
    if (!userAgent || BOT_AGENT.test(userAgent)) return res.json({ success: true, counted: false });
    const today = new Date().toISOString().slice(0, 10);
    await Activity.findOneAndUpdate(
      { uid, date: today },
      { uid, email: email || '', name: name || (uid.startsWith('guest_') ? 'Guest' : ''), date: today, userAgent },
      { upsert: true, new: true }
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PROTECTED — admin dashboard only
app.use('/api/analytics', requireAdmin, analyticsRoutes);

app.use('/api/cart',   cartRoutes);
app.use('/api/orders', orderRoutes);

// PUBLIC — "Book An Appointment" form on the homepage
app.use('/api/appointments', appointmentRoutes);

// PUBLIC — Paystack payment verification, called right after checkout
app.use('/api/payments', paymentRoutes);

app.use('/api/instagram', (req, res, next) => {
  if (req.method === 'GET') return next();
  requireAdmin(req, res, next);
}, instagramRoutes);

app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date() }));

// ── 404 for unmatched API routes — JSON instead of Express's default HTML page ──
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});

// ── Global error handler — must be registered last, with all 4 params.
// Anything that throws before a route's own try/catch runs (most notably
// Multer/Cloudinary upload errors — bad file type, oversized file, missing/
// invalid Cloudinary credentials) otherwise escapes as Express's default HTML
// error page, which is exactly what breaks the frontend's res.json() parse
// with "Unexpected token '<'". This guarantees every response is JSON. ──
app.use((err, req, res, next) => {
  console.error('❌ Unhandled error:', err);
  if (err.name === 'MulterError') {
    return res.status(400).json({ success: false, message: `Upload error: ${err.message}` });
  }
  res.status(err.status || 500).json({ success: false, message: err.message || 'Internal server error' });
});

// ── MongoDB ───────────────────────────────────────────────────────────────────
mongoose.connect(process.env.MONGO_URI)
  .then(async () => {
    console.log('✅ MongoDB connected');
    await seedDefaultCategories().catch(err => console.error('⚠️ Category seed failed:', err.message));
    startUnpaidOrderChecks();
    app.listen(PORT, () => console.log(`🚀 Server running on http://localhost:${PORT}`));
  })
  .catch(err => {
    console.error('❌ MongoDB connection failed:', err.message);
    process.exit(1);
  });