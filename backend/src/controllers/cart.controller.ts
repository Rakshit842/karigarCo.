import { Response } from 'express';
import { z } from 'zod';
import { Cart, Product, ProductStatus } from '../models';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { AuthRequest } from '../middleware/auth.middleware';
import { availableStock } from '../utils/stock';
import { productJSON } from '../utils/serializers';

const variantsSchema = z.record(z.string()).optional();

const addItemSchema = z.object({
  productId: z.string(),
  quantity: z.number().int().min(1).max(20),
  selectedVariants: variantsSchema,
});

const sameVariants = (a?: Record<string, string> | null, b?: Record<string, string> | null) => {
  const norm = (v?: Record<string, string> | null) =>
    JSON.stringify(Object.entries(v || {}).sort(([x], [y]) => x.localeCompare(y)));
  return norm(a) === norm(b);
};

/** If the product defines variant groups, the customer must pick a valid option for each one. */
const validateVariants = (
  product: { variants?: Array<{ name: string; options: string[] }> },
  selected?: Record<string, string>
) => {
  const groups = product.variants || [];
  if (!groups.length) return;
  const picked = selected || {};
  for (const g of groups) {
    if (!picked[g.name]) throw new AppError(`Please select ${g.name}`, 400);
    if (!g.options.includes(picked[g.name])) throw new AppError(`Invalid ${g.name} option`, 400);
  }
  for (const k of Object.keys(picked)) {
    if (!groups.some((g) => g.name === k)) throw new AppError(`Unknown option "${k}"`, 400);
  }
};

const itemProductPopulate = {
  path: 'items.product',
  select: '-reviews',
  populate: [{ path: 'seller', select: 'shopName slug' }],
};

export const getCart = asyncHandler(async (req: AuthRequest, res: Response) => {
  const cart = await Cart.findOne({ userId: req.user!.id }).populate(itemProductPopulate);
  if (!cart) return res.json({ success: true, data: { items: [], total: 0 } });

  const items = cart.items
    .filter((i: any) => i.product && i.product.status === ProductStatus.PUBLISHED)
    .map((i: any) => {
      const json = i.toJSON();
      json.product = {
        ...productJSON(i.product, { primaryOnly: true }),
        inventory: { quantity: i.product.inventory?.quantity ?? 0 },
      };
      return json;
    });

  const total = items.reduce((sum: number, i: any) => sum + Number(i.product.price) * i.quantity, 0);
  res.json({ success: true, data: { cartId: cart.id, items, total } });
});

export const addToCart = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { productId, quantity, selectedVariants } = addItemSchema.parse(req.body);

  const product = await Product.findById(productId);
  if (!product || product.status !== ProductStatus.PUBLISHED) {
    throw new AppError('Product not available', 400);
  }
  validateVariants(product, selectedVariants);

  const stock = availableStock(product);
  if (stock < quantity) throw new AppError('Insufficient stock', 400);

  const variants = product.variants?.length ? selectedVariants : undefined;
  const cart = (await Cart.findOne({ userId: req.user!.id })) || new Cart({ userId: req.user!.id, items: [] });

  const existing = cart.items.find(
    (i) => String(i.productId) === productId && sameVariants(i.selectedVariants, variants)
  );

  if (existing) {
    const newQty = existing.quantity + quantity;
    if (newQty > stock) throw new AppError('Insufficient stock', 400);
    if (newQty > 20) throw new AppError('Maximum 20 units per item', 400);
    existing.quantity = newQty;
    await cart.save();
    return res.json({ success: true, data: { item: existing } });
  }

  cart.items.push({ productId, quantity, selectedVariants: variants } as any);
  await cart.save();
  res.status(201).json({ success: true, data: { item: cart.items[cart.items.length - 1] } });
});

export const updateCartItem = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { quantity } = z.object({ quantity: z.number().int().min(1).max(20) }).parse(req.body);

  const cart = await Cart.findOne({ userId: req.user!.id });
  if (!cart) throw new AppError('Cart not found', 404);

  const item = cart.items.find((i) => String(i._id) === req.params.id);
  if (!item) throw new AppError('Cart item not found', 404);

  const product = await Product.findById(item.productId).select('inventory status');
  if (!product || product.status !== ProductStatus.PUBLISHED) throw new AppError('Product not available', 400);
  if (quantity > availableStock(product)) throw new AppError('Insufficient stock', 400);

  item.quantity = quantity;
  await cart.save();
  res.json({ success: true, data: { item } });
});

export const removeCartItem = asyncHandler(async (req: AuthRequest, res: Response) => {
  const cart = await Cart.findOne({ userId: req.user!.id });
  if (!cart) throw new AppError('Cart not found', 404);

  const before = cart.items.length;
  cart.items = cart.items.filter((i) => String(i._id) !== req.params.id) as any;
  if (cart.items.length === before) throw new AppError('Cart item not found', 404);

  await cart.save();
  res.json({ success: true, message: 'Item removed' });
});

export const clearCart = asyncHandler(async (req: AuthRequest, res: Response) => {
  await Cart.updateOne({ userId: req.user!.id }, { $set: { items: [] } });
  res.json({ success: true, message: 'Cart cleared' });
});
