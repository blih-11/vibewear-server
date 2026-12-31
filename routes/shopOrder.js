import express from 'express';
import crypto from 'crypto';
import ShopSettings from '../models/ShopSettings.js';

const router = express.Router();

// 'main' is the All Products page; the rest are home page sections.
const SECTIONS = ['new-arrivals', 'top-products', 'curated-for-you'];
const AREAS = ['main', ...SECTIONS];

const pick = (s) => ({ seed: s?.seed || null, shuffledAt: s?.shuffledAt || null });

// Everything in one answer: the All Products order at the top, sections underneath.
async function current() {
  const saved = await ShopSettings.find({ key: { $in: AREAS } });
  const of = (key) => pick(saved.find(s => s.key === key));
  return { success: true, ...of('main'), sections: Object.fromEntries(SECTIONS.map(k => [k, of(k)])) };
}

const save = (area, seed, shuffledAt) =>
  ShopSettings.findOneAndUpdate({ key: area }, { seed, shuffledAt }, { upsert: true, new: true });

// GET: the current order (the store reads this)
router.get('/', async (req, res) => {
  try {
    res.json(await current());
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST { area }: shuffle again. DELETE { area }: back to the normal order. (Admin only, see index.js)
const change = (makeSeed) => async (req, res) => {
  try {
    const area = req.body?.area || 'main';
    if (!AREAS.includes(area)) return res.status(400).json({ success: false, message: 'Unknown section' });
    const seed = makeSeed();
    await save(area, seed, seed ? new Date() : null);
    res.json(await current());
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
router.post('/', change(() => crypto.randomBytes(8).toString('hex')));
router.delete('/', change(() => null));

export default router;
