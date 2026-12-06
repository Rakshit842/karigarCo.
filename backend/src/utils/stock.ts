import { Product } from '../models';

/**
 * Stock helpers. Inventory is embedded in the Product document, and these updates are
 * compare-and-set on that single document - atomic WITHOUT multi-document transactions
 * (so they also work on a standalone local mongod, not only on a replica set).
 *
 *   available = inventory.quantity - inventory.reservedQuantity
 *   order placed   -> reserveStock   (reserved += qty)
 *   payment OK     -> commitStock    (quantity -= qty, reserved -= qty)
 *   cancel / fail  -> releaseStock   (reserved -= qty)
 */
export const availableStock = (p: { inventory?: { quantity?: number; reservedQuantity?: number } }) =>
  (p.inventory?.quantity || 0) - (p.inventory?.reservedQuantity || 0);

/** Atomically reserve `qty` units. Returns false when there is not enough stock. */
export async function reserveStock(productId: any, qty: number): Promise<boolean> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const p = await Product.findById(productId).select('inventory').lean();
    if (!p) return false;
    const quantity = p.inventory?.quantity || 0;
    const reserved = p.inventory?.reservedQuantity || 0;
    if (quantity - reserved < qty) return false;

    const res = await Product.updateOne(
      { _id: productId, 'inventory.quantity': quantity, 'inventory.reservedQuantity': reserved },
      { $inc: { 'inventory.reservedQuantity': qty } }
    );
    if (res.modifiedCount === 1) return true; // won the race; otherwise someone else changed stock - retry
  }
  return false;
}

export async function releaseStock(productId: any, qty: number): Promise<void> {
  await Product.updateOne(
    { _id: productId, 'inventory.reservedQuantity': { $gte: qty } },
    { $inc: { 'inventory.reservedQuantity': -qty } }
  );
}

/** Payment confirmed: turn a reservation into a real stock reduction. */
export async function commitStock(productId: any, qty: number): Promise<void> {
  await Product.updateOne(
    { _id: productId, 'inventory.quantity': { $gte: qty }, 'inventory.reservedQuantity': { $gte: qty } },
    { $inc: { 'inventory.quantity': -qty, 'inventory.reservedQuantity': -qty } }
  );
}

/** Put units back on the shelf (cancelled/refunded order whose stock was already committed). */
export async function restockStock(productId: any, qty: number): Promise<void> {
  await Product.updateOne({ _id: productId }, { $inc: { 'inventory.quantity': qty } });
}
