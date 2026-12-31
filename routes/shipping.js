import express from 'express';
import ShippingSettings from '../models/ShippingSettings.js';

const router = express.Router();

export const ZONES = ['westafrica', 'africa', 'europe', 'northamerica', 'world'];

// Used until the admin saves their own prices: ₵5 per kg, same as the old flat rate.
export function defaultSettings() {
  const maxes = [
    2,
    ...Array.from({ length: 16 }, (_, i) => 2.5 + i * 0.5), // 2.5 … 10
    ...Array.from({ length: 10 }, (_, i) => 11 + i),        // 11 … 20
  ];
  return {
    tiers: maxes.map(maxKg => ({ maxKg, price: maxKg * 5 })),
    freeShippingThreshold: 200,
  };
}

// Returns { error } or { tiers, freeShippingThreshold } cleaned and sorted.
export function validateSettings(body = {}) {
  const { tiers, freeShippingThreshold } = body;
  if (!Array.isArray(tiers) || tiers.length === 0) return { error: 'Add at least one weight range.' };
  if (tiers.length > 60) return { error: 'Too many weight ranges (max 60).' };

  const cleaned = [];
  for (const t of tiers) {
    const maxKg = Number(t?.maxKg);
    const price = Number(t?.price);
    if (!Number.isFinite(maxKg) || maxKg <= 0) return { error: 'Every range needs a weight above 0.' };
    if (!Number.isFinite(price) || price < 0)  return { error: 'Every range needs a price of 0 or more.' };
    const row = { maxKg: Math.round(maxKg * 100) / 100, price: Math.round(price * 100) / 100 };
    if (t.zones !== undefined) {
      row.zones = {};
      for (const z of ZONES) {
        const raw = t.zones?.[z];
        if (raw === '' || raw === null || raw === undefined) { row.zones[z] = null; continue; }
        const value = Number(raw);
        if (!Number.isFinite(value) || value < 0) return { error: 'Prices outside Ghana must be 0 or more, or blank.' };
        row.zones[z] = Math.round(value * 100) / 100;
      }
    }
    cleaned.push(row);
  }
  cleaned.sort((a, b) => a.maxKg - b.maxKg);
  for (let i = 1; i < cleaned.length; i++) {
    if (cleaned[i].maxKg === cleaned[i - 1].maxKg) return { error: `Two ranges end at ${cleaned[i].maxKg}kg. Each weight must be different.` };
  }

  const free = freeShippingThreshold === '' || freeShippingThreshold == null ? 0 : Number(freeShippingThreshold);
  if (!Number.isFinite(free) || free < 0) return { error: 'Free shipping amount must be 0 or more.' };

  return { tiers: cleaned, freeShippingThreshold: free };
}

// ── GET settings (public — checkout reads this) ──────────────────────────────
router.get('/', async (req, res) => {
  try {
    const doc = await ShippingSettings.findOne({ key: 'main' }).lean();
    if (!doc || !doc.tiers?.length) {
      return res.json({ success: true, isDefault: true, ...defaultSettings() });
    }
    res.json({ success: true, isDefault: false, tiers: doc.tiers, freeShippingThreshold: doc.freeShippingThreshold });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── PUT settings (admin only — protected in index.js) ───────────────────────
router.put('/', async (req, res) => {
  try {
    const result = validateSettings(req.body);
    if (result.error) return res.status(400).json({ success: false, message: result.error });

    // An admin page from before zones existed doesn't send them: don't wipe the saved ones.
    const current = await ShippingSettings.findOne({ key: 'main' }).lean();
    for (const row of result.tiers) {
      if (!row.zones) row.zones = current?.tiers?.find(t => t.maxKg === row.maxKg)?.zones;
    }

    const doc = await ShippingSettings.findOneAndUpdate(
      { key: 'main' },
      { key: 'main', tiers: result.tiers, freeShippingThreshold: result.freeShippingThreshold },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    res.json({ success: true, isDefault: false, tiers: doc.tiers, freeShippingThreshold: doc.freeShippingThreshold });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;