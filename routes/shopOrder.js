import express from 'express';
import crypto from 'crypto';
import ShopSettings from '../models/ShopSettings.js';

const router = express.Router();

const send = (res, s) => res.json({ success: true, seed: s?.seed || null, shuffledAt: s?.shuffledAt || null });

// GET: the current order (the store reads this)
router.get('/', async (req, res) => {
  try {
    send(res, await ShopSettings.findOne({ key: 'main' }));
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST: shuffle again (admin only, see index.js)
router.post('/', async (req, res) => {
  try {
    send(res, await ShopSettings.findOneAndUpdate(
      { key: 'main' },
      { seed: crypto.randomBytes(8).toString('hex'), shuffledAt: new Date() },
      { upsert: true, new: true },
    ));
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
