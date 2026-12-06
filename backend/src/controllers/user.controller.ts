import { Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User, Address, Order, Wishlist, Notification } from '../models';
import { productJSON } from '../utils/serializers';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { AuthRequest } from '../middleware/auth.middleware';

const updateProfileSchema = z.object({
  firstName: z.string().min(2).max(50).optional(),
  lastName: z.string().min(2).max(50).optional(),
  phone: z.string().optional(),
  avatarUrl: z.string().url().optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/),
});

const addressSchema = z.object({
  fullName: z.string().min(2),
  phone: z.string().min(10),
  line1: z.string().min(5),
  line2: z.string().optional(),
  city: z.string().min(2),
  state: z.string().min(2),
  pinCode: z.string().regex(/^\d{6}$/),
  isDefault: z.boolean().optional(),
});

const PROFILE_FIELDS = 'email firstName lastName phone avatarUrl role isEmailVerified createdAt';

export const getProfile = asyncHandler(async (req: AuthRequest, res: Response) => {
  const user = await User.findById(req.user!.id).select(PROFILE_FIELDS);
  if (!user) throw new AppError('User not found', 404);
  res.json({ success: true, data: { user } });
});

export const updateProfile = asyncHandler(async (req: AuthRequest, res: Response) => {
  const data = updateProfileSchema.parse(req.body);
  const found = await User.findById(req.user!.id);
  if (!found) throw new AppError('User not found', 404);
  found.set(data);
  await found.save(); // runs schema validators
  const user = await User.findById(req.user!.id).select('email firstName lastName phone avatarUrl role');
  res.json({ success: true, data: { user } });
});

export const changePassword = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
  const user = await User.findById(req.user!.id).select('+passwordHash');
  if (!user) throw new AppError('User not found', 404);

  const isValid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isValid) throw new AppError('Current password is incorrect', 400);

  user.passwordHash = await bcrypt.hash(newPassword, 12);
  await user.save();

  res.json({ success: true, message: 'Password changed successfully' });
});

export const getAddresses = asyncHandler(async (req: AuthRequest, res: Response) => {
  const addresses = await Address.find({ userId: req.user!.id }).sort({ isDefault: -1, createdAt: -1 });
  res.json({ success: true, data: { addresses } });
});

export const addAddress = asyncHandler(async (req: AuthRequest, res: Response) => {
  const data = addressSchema.parse(req.body);
  const userId = req.user!.id;

  // First address becomes the default automatically
  const hasAny = await Address.exists({ userId });
  const isDefault = data.isDefault || !hasAny;

  if (isDefault) {
    await Address.updateMany({ userId }, { isDefault: false });
  }

  const address = await Address.create({ ...data, isDefault, userId });
  res.status(201).json({ success: true, data: { address } });
});

export const updateAddress = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const data = addressSchema.parse(req.body);

  const existing = await Address.findOne({ _id: id, userId: req.user!.id });
  if (!existing) throw new AppError('Address not found', 404);

  if (data.isDefault) {
    await Address.updateMany({ userId: req.user!.id, _id: { $ne: id } }, { isDefault: false });
  }

  existing.set(data);
  await existing.save();
  res.json({ success: true, data: { address: existing } });
});

export const deleteAddress = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const existing = await Address.findOne({ _id: id, userId: req.user!.id });
  if (!existing) throw new AppError('Address not found', 404);

  await existing.deleteOne();
  res.json({ success: true, message: 'Address deleted' });
});

export const getOrders = asyncHandler(async (req: AuthRequest, res: Response) => {
  const orders = await Order.find({ userId: req.user!.id })
    .sort({ createdAt: -1 })
    .populate({ path: 'items.product', select: 'name slug' })
    .populate({ path: 'items.seller', select: 'shopName' })
    .populate({ path: 'payment', select: 'status method' });
  res.json({ success: true, data: { orders } });
});

export const getOrderDetail = asyncHandler(async (req: AuthRequest, res: Response) => {
  const order = await Order.findOne({ _id: req.params.id, userId: req.user!.id })
    .populate({ path: 'items.product' })
    .populate({ path: 'items.seller', select: 'shopName slug' })
    .populate('payment');
  if (!order) throw new AppError('Order not found', 404);

  // Primary image only on each item's product (same as before)
  const json: any = order.toJSON();
  json.items = (json.items || []).map((item: any) => ({
    ...item,
    product: item.product ? productJSON(item.product, { primaryOnly: true }) : item.product,
  }));
  res.json({ success: true, data: { order: json } });
});

export const getWishlist = asyncHandler(async (req: AuthRequest, res: Response) => {
  const wishlist = await Wishlist.findOne({ userId: req.user!.id }).populate({
    path: 'items.product',
    populate: [
      { path: 'seller', select: 'shopName slug' },
    ],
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

export const getNotifications = asyncHandler(async (req: AuthRequest, res: Response) => {
  const notifications = await Notification.find({ userId: req.user!.id }).sort({ createdAt: -1 }).limit(50);
  res.json({ success: true, data: { notifications } });
});

export const markNotificationRead = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  await Notification.updateOne({ _id: id, userId: req.user!.id }, { isRead: true });
  res.json({ success: true, message: 'Notification marked as read' });
});
