import mongoose from 'mongoose';

// A "Look" is one photo in the home page's "Shop the Look" section, plus the
// products worn in it. Like Fits, it stores only references to real Products,
// so price, sizes and stock are always read live. It has no name: the photo is
// the label.
const lookSchema = new mongoose.Schema({
  image:  { type: String, required: true },
  items:  {
    type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true }],
    validate: { validator: v => v.length >= 1, message: 'A look needs at least 1 product.' },
  },
  active: { type: Boolean, default: true }, // hide a look without deleting it
}, { timestamps: true });

export default mongoose.model('Look', lookSchema);