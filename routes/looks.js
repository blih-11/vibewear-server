import express from 'express';
import multer from 'multer';
import cloudinary from 'cloudinary';
import { CloudinaryStorage } from 'multer-storage-cloudinary';
import Look from '../models/Look.js';

const router = express.Router();

cloudinary.v2.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const storage = new CloudinaryStorage({
  cloudinary: cloudinary.v2,
  params: {
    folder:          'vibewear/looks',
    allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
    transformation:  [{ width: 1400, crop: 'limit', quality: 'auto' }],
  },
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only image files allowed'));
  },
});

function parseItems(raw) {
  try {
    const arr = JSON.parse(raw || '[]');
    return Array.isArray(arr) ? [...new Set(arr.map(String))] : [];
  } catch {
    return [];
  }
}

// ── GET looks — products populated with live data (price, sizes, stock). The store
// only sees active looks; the admin passes ?all=true to see hidden ones too. ────
router.get('/', async (req, res) => {
  try {
    const filter = req.query.all === 'true' ? {} : { active: true };
    const looks = await Look.find(filter).sort({ _id: -1 }).populate('items');
    // A product may have been deleted after it was added — drop dangling refs
    const cleaned = looks.map(l => {
      const obj = l.toObject();
      obj.items = (obj.items || []).filter(Boolean);
      return obj;
    });
    res.json({ success: true, looks: cleaned });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── POST create look ─────────────────────────────────────────────────────────
router.post('/', upload.single('image'), async (req, res) => {
  try {
    const items = parseItems(req.body.items);
    if (items.length < 1) return res.status(400).json({ success: false, message: 'Pick at least 1 product for this look.' });
    const image = req.file?.path || req.body.image || '';
    if (!image) return res.status(400).json({ success: false, message: 'A look photo is required.' });

    const look = await Look.create({ image, items, active: req.body.active !== 'false' });
    res.status(201).json({ success: true, look });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// ── PUT update look ──────────────────────────────────────────────────────────
router.put('/:id', upload.single('image'), async (req, res) => {
  try {
    const updates = {};
    if (req.body.active !== undefined) updates.active = req.body.active !== 'false';
    if (req.body.items !== undefined) {
      const items = parseItems(req.body.items);
      if (items.length < 1) return res.status(400).json({ success: false, message: 'Pick at least 1 product for this look.' });
      updates.items = items;
    }
    if (req.file?.path) updates.image = req.file.path;

    const look = await Look.findByIdAndUpdate(req.params.id, updates, { new: true, runValidators: true });
    if (!look) return res.status(404).json({ success: false, message: 'Look not found' });
    res.json({ success: true, look });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// ── DELETE look ──────────────────────────────────────────────────────────────
router.delete('/:id', async (req, res) => {
  try {
    const look = await Look.findByIdAndDelete(req.params.id);
    if (!look) return res.status(404).json({ success: false, message: 'Look not found' });
    res.json({ success: true, message: 'Look deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;