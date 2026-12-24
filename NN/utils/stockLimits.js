import Product from '../models/Product.js';

// Limited-quantity helpers (Admin > Products: "Units available" / "Max per order").
//   reserve  = [[productId, quantity], ...]   (one entry per product, quantities already added up)
// A product with no "units available" number (stockQty null) counts as 1 unit.

// Take units off the shelf for an order. Each product is updated in ONE atomic step
// ("only if at least this many are left"), so two shoppers can never both get the last one.
// If any product fails, everything already taken is put back and an error is thrown.
export async function reserveStock(reserve) {
  const taken = [];
  try {
    for (const [id, qty] of reserve) {
      // Blank means 1: write it down first so the count below has something to take from.
      await Product.updateOne({ _id: id, stockQty: null }, { $set: { stockQty: 1 } });
      const p = await Product.findOneAndUpdate(
        { _id: id, stockQty: { $gte: qty } },
        { $inc: { stockQty: -qty } },
        { new: true }
      );
      if (!p) {
        if (!(await Product.exists({ _id: id }))) continue; // product was deleted: nothing to take
        throw new Error('not enough units left of an item in this order.');
      }
      taken.push([id, qty]);
      if (p.stockQty === 0) await Product.updateOne({ _id: id, stockQty: 0 }, { $set: { inStock: false } });
    }
  } catch (err) {
    await giveBackStock(taken);
    throw err;
  }
}

// Put units back (a confirmed order was cancelled or moved back to pending).
export async function giveBackStock(reserve) {
  for (const [id, qty] of reserve) {
    await Product.updateOne({ _id: id, stockQty: { $ne: null } }, { $inc: { stockQty: qty }, $set: { inStock: true } });
  }
}

// [[productId, quantity]] from an order's items, adding up lines of the same product.
export function reserveFromItems(items) {
  const sums = new Map();
  for (const it of items || []) sums.set(String(it.productId), (sums.get(String(it.productId)) || 0) + (Number(it.quantity) || 0));
  return [...sums];
}
