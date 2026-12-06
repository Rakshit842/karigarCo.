import { Response } from 'express';
import { z } from 'zod';
import { Review, Product, Order, OrderStatus } from '../models';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { AuthRequest } from '../middleware/auth.middleware';

const reviewSchema = z.object({
  productId: z.string(),
  rating: z.number().int().min(1).max(5),
  title: z.string().max(100).optional(),
  body: z.string().max(2000).optional(),
});

export const createReview = asyncHandler(async (req: AuthRequest, res: Response) => {
  const data = reviewSchema.parse(req.body);
  const userId = req.user!.id;

  const product = await Product.findById(data.productId).select('_id');
  if (!product) throw new AppError('Product not found', 404);

  // "Verified purchase" = this user has a delivered order containing the product
  const candidateOrders = await Order.find({ userId, 'items.productId': product._id }).select('items');
  const purchased = candidateOrders.some((o) =>
    o.items.some((i) => String(i.productId) === String(product._id) && i.status === OrderStatus.DELIVERED)
  );

  // One review per (product, user): create it or update the existing one
  const review = await Review.findOneAndUpdate(
    { productId: product._id, userId },
    {
      $set: { rating: data.rating, title: data.title, body: data.body },
      $setOnInsert: { productId: product._id, userId, isVerified: !!purchased },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
  );

  res.status(201).json({ success: true, data: { review } });
});

export const getProductReviews = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { productId } = req.params;
  const reviews = await Review.find({ productId })
    .sort({ createdAt: -1 })
    .populate({ path: 'user', select: 'firstName lastName avatarUrl' });

  const ratings = reviews.map((r) => r.rating);
  const avgRating = ratings.length
    ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1)
    : null;

  res.json({ success: true, data: { reviews, avgRating, reviewCount: reviews.length } });
});

export const deleteReview = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const review = await Review.findOne({ _id: id, userId: req.user!.id });
  if (!review) throw new AppError('Review not found', 404);
  await review.deleteOne();
  res.json({ success: true, message: 'Review deleted' });
});
