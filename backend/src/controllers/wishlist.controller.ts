import { Response } from 'express';
import { Wishlist, Product } from '../models';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { AuthRequest } from '../middleware/auth.middleware';
import { productJSON } from '../utils/serializers';

export const getWishlist = asyncHandler(async (req: AuthRequest, res: Response) => {
  const wishlist = await Wishlist.findOne({ userId: req.user!.id }).populate({
    path: 'items.product',
    populate: [{ path: 'seller', select: 'shopName slug' }],
  });

  const items = [...(wishlist?.items || [])]
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
    .map((item: any) => {
      const json = item.toJSON();
      if (json.product) {
        const p = productJSON(item.product, { primaryOnly: true });
        p.inventory = { quantity: p.inventory?.quantity ?? 0 };
        json.product = p;
      }
      return json;
    });

  res.json({ success: true, data: { items } });
});

export const addToWishlist = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { productId } = req.body;
  if (!productId) throw new AppError('Product ID required', 400);

  const product = await Product.findById(productId).select('_id');
  if (!product) throw new AppError('Product not found', 404);

  const userId = req.user!.id;

  // Already saved? (idempotent)
  const exists = await Wishlist.exists({ userId, 'items.productId': product._id });
  if (exists) {
    return res.json({ success: true, message: 'Already in wishlist' });
  }

  // Upsert the wishlist and push the item in one atomic step (guard against a concurrent duplicate)
  const wishlist = await Wishlist.findOneAndUpdate(
    { userId, 'items.productId': { $ne: product._id } },
    { $push: { items: { productId: product._id } } },
    { new: true }
  ) || (await Wishlist.findOneAndUpdate(
    { userId },
    { $setOnInsert: { userId } },
    { new: true, upsert: true }
  ).then(async (w) => {
    if (w && !w.items.some((i) => String(i.productId) === String(product._id))) {
      w.items.push({ productId: product._id } as any);
      await w.save();
    }
    return w;
  }));

  const item = wishlist?.items.find((i) => String(i.productId) === String(product._id));
  res.status(201).json({ success: true, data: { item } });
});

export const removeFromWishlist = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { productId } = req.params;
  const wishlist = await Wishlist.findOne({ userId: req.user!.id }).select('_id');
  if (!wishlist) throw new AppError('Wishlist not found', 404);

  await Wishlist.updateOne({ _id: wishlist._id }, { $pull: { items: { productId } } });

  res.json({ success: true, message: 'Removed from wishlist' });
});
