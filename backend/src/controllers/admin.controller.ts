import { Response } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import {
  User, SellerProfile, Product, Category, Order, Payment, Commission, Cart, Wishlist, Review,
  HomepageBanner, AuditLog,
  SellerStatus, ProductStatus, OrderStatus, PaymentStatus, PaymentMethod, round2,
} from '../models';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { AuthRequest } from '../middleware/auth.middleware';
import { getPaginationParams, paginationMeta } from '../utils/helpers';
import { sendEmail, emailTemplates } from '../utils/email';
import { audit, notify } from '../utils/audit';
import { productJSON, escapeRegex } from '../utils/serializers';
import { cancelOrderFlow, syncOrderStatus } from '../utils/orderFlow';
import { config } from '../config';
import { createProductSchema, updateProductSchema, buildUniqueSlug } from './product.controller';

// ───────────────────────── Dashboard ─────────────────────────
export const getAdminDashboard = asyncHandler(async (_req: AuthRequest, res: Response) => {
  const [
    totalCustomers, totalSellers, pendingSellerApplications, totalProducts,
    pendingProductApprovals, totalOrders, payments, commissions,
  ] = await Promise.all([
    User.countDocuments({ role: 'CUSTOMER' }),
    User.countDocuments({ role: 'SELLER' }),
    SellerProfile.countDocuments({ status: SellerStatus.PENDING }),
    Product.countDocuments({ status: { $ne: ProductStatus.ARCHIVED } }),
    Product.countDocuments({ status: ProductStatus.PENDING_APPROVAL }),
    Order.countDocuments(),
    Payment.find({ status: PaymentStatus.COMPLETED }).select('amount').lean(),
    Commission.find().select('commissionAmount').lean(),
  ]);

  res.json({
    success: true,
    data: {
      totalCustomers,
      totalSellers,
      pendingSellerApplications,
      totalProducts,
      pendingProductApprovals,
      totalOrders,
      gmv: round2((payments as any[]).reduce((s, p) => s + Number(p.amount || 0), 0)),
      platformRevenue: round2((commissions as any[]).reduce((s, c) => s + Number(c.commissionAmount || 0), 0)),
    },
  });
});

// ───────────────────────── Sellers ─────────────────────────
export const listSellers = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { page, limit, skip } = getPaginationParams(req.query);
  const status = req.query.status as string | undefined;
  const search = req.query.search as string | undefined;

  const where: Record<string, any> = {};
  if (status) where.status = status;
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    const userIds = await User.find({ email: rx }).distinct('_id');
    where.$or = [{ shopName: rx }, { userId: { $in: userIds } }];
  }

  const [sellers, total] = await Promise.all([
    SellerProfile.find(where)
      .populate('user', 'email firstName lastName createdAt')
      .sort({ createdAt: -1 }).skip(skip).limit(limit),
    SellerProfile.countDocuments(where),
  ]);

  const counts = await Product.aggregate([
    { $match: { sellerId: { $in: sellers.map((s) => s._id) } } },
    { $group: { _id: '$sellerId', n: { $sum: 1 } } },
  ]);
  const countMap = new Map(counts.map((c) => [String(c._id), c.n]));

  res.json({
    success: true,
    data: {
      sellers: sellers.map((s) => ({ ...s.toJSON(), _count: { products: countMap.get(String(s._id)) || 0 } })),
      meta: paginationMeta(total, page, limit),
    },
  });
});

export const updateSellerStatus = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const { status, rejectionReason } = z.object({
    status: z.enum(['APPROVED', 'REJECTED', 'SUSPENDED']),
    rejectionReason: z.string().optional(),
  }).parse(req.body);

  const seller = await SellerProfile.findById(id).populate('user', 'email');
  if (!seller) throw new AppError('Seller not found', 404);

  seller.status = status;
  if (status === 'APPROVED') seller.approvedAt = new Date();
  if (status === 'REJECTED') seller.rejectionReason = rejectionReason;
  await seller.save();

  if (status === 'APPROVED') {
    await User.updateOne({ _id: seller.userId }, { role: 'SELLER' });
    if (seller.user?.email) {
      await sendEmail({
        to: seller.user.email,
        subject: 'Your KarigarCo. seller application has been approved!',
        html: emailTemplates.sellerApproved(seller.shopName),
      });
    }
    await notify(seller.userId, 'Seller application approved', `${seller.shopName} is now live on KarigarCo.`, 'SELLER', '/seller/dashboard');
  }

  await audit(req.user!.id, `SELLER_${status}`, 'SellerProfile', id, { rejectionReason });
  res.json({ success: true, message: `Seller ${status.toLowerCase()}` });
});

// ───────────────────────── Products ─────────────────────────
export const listAllProducts = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { page, limit, skip } = getPaginationParams(req.query);
  const { status, search, categoryId } = req.query as Record<string, string | undefined>;

  const where: Record<string, any> = {};
  if (status) where.status = status;
  if (categoryId) where.categoryId = categoryId;
  if (search) where.name = new RegExp(escapeRegex(search), 'i');

  const [products, total] = await Promise.all([
    Product.find(where)
      .populate('seller', 'shopName slug')
      .populate('category', 'name')
      .sort({ createdAt: -1 }).skip(skip).limit(limit),
    Product.countDocuments(where),
  ]);

  res.json({
    success: true,
    data: { products: products.map((p) => productJSON(p, { primaryOnly: true })), meta: paginationMeta(total, page, limit) },
  });
});

export const updateProductApproval = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const { status, rejectionReason } = z.object({
    status: z.enum(['PUBLISHED', 'REJECTED']),
    rejectionReason: z.string().optional(),
  }).parse(req.body);

  const product = await Product.findById(id);
  if (!product) throw new AppError('Product not found', 404);

  product.status = status;
  if (status === 'PUBLISHED') product.approvedAt = new Date();
  if (status === 'REJECTED') product.rejectionReason = rejectionReason;
  await product.save();

  await audit(req.user!.id, `PRODUCT_${status}`, 'Product', id);
  res.json({ success: true, message: `Product ${status.toLowerCase()}` });
});

export const toggleFeaturedProduct = asyncHandler(async (req: AuthRequest, res: Response) => {
  const product = await Product.findById(req.params.id);
  if (!product) throw new AppError('Product not found', 404);
  product.isFeatured = !product.isFeatured;
  await product.save();
  res.json({ success: true, data: { product: productJSON(product) } });
});

/** Admin-created products belong to the admin's own "KarigarCo. Official" store. */
async function ensurePlatformSeller(adminId: string) {
  const existing = await SellerProfile.findOne({ userId: adminId });
  if (existing) return existing;
  return SellerProfile.create({
    userId: adminId,
    shopName: 'KarigarCo. Official',
    slug: 'karigarco-official',
    description: 'Curated handicrafts selected by the KarigarCo. team.',
    craftSpecialization: 'Curated handicrafts',
    status: SellerStatus.APPROVED,
    isVerified: true,
    commissionRate: 0,
    approvedAt: new Date(),
  });
}

const adminCreateExtras = z.object({
  sellerId: z.string().optional(),
  isFeatured: z.boolean().optional(),
});
const adminUpdateExtras = z.object({
  isFeatured: z.boolean().optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED', 'OUT_OF_STOCK']).optional(),
});

export const getAdminProduct = asyncHandler(async (req: AuthRequest, res: Response) => {
  const product = await Product.findById(req.params.id)
    .populate('seller', 'shopName slug')
    .populate('category', 'name slug');
  if (!product) throw new AppError('Product not found', 404);
  res.json({ success: true, data: { product: productJSON(product) } });
});

export const adminCreateProduct = asyncHandler(async (req: AuthRequest, res: Response) => {
  const parsed: any = createProductSchema.and(adminCreateExtras).parse(req.body);
  const { stock, sellerId: bodySellerId, ...fields } = parsed;

  if (!(await Category.exists({ _id: fields.categoryId }))) throw new AppError('Category not found', 404);

  let sellerId: Types.ObjectId;
  if (bodySellerId) {
    const seller = await SellerProfile.findById(bodySellerId);
    if (!seller || seller.status !== SellerStatus.APPROVED) throw new AppError('Seller not found or not approved', 400);
    sellerId = seller._id as Types.ObjectId;
  } else {
    sellerId = (await ensurePlatformSeller(req.user!.id))._id as Types.ObjectId;
  }

  const product = await Product.create({
    ...fields,
    slug: await buildUniqueSlug(fields.name),
    sellerId,
    status: ProductStatus.PUBLISHED,
    approvedAt: new Date(),
    inventory: { quantity: stock || 0, reservedQuantity: 0, lowStockAlert: 5 },
  });

  await audit(req.user!.id, 'PRODUCT_CREATED', 'Product', product.id, { name: product.name });
  res.status(201).json({ success: true, data: { product: productJSON(product) } });
});

export const adminUpdateProduct = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const product = await Product.findById(id);
  if (!product) throw new AppError('Product not found', 404);

  const parsed: any = updateProductSchema.and(adminUpdateExtras).parse(req.body);
  const { stock, ...fields } = parsed;

  if (fields.categoryId && !(await Category.exists({ _id: fields.categoryId }))) {
    throw new AppError('Category not found', 404);
  }
  if (fields.name && fields.name !== product.name) fields.slug = await buildUniqueSlug(fields.name, id);

  product.set(fields);
  if (stock !== undefined) product.set('inventory.quantity', stock);
  if (fields.status === ProductStatus.PUBLISHED && !product.approvedAt) product.approvedAt = new Date();
  await product.save();

  await audit(req.user!.id, 'PRODUCT_UPDATED', 'Product', id, { fields: Object.keys(req.body || {}) });
  res.json({ success: true, data: { product: productJSON(product) } });
});

export const adminDeleteProduct = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const product = await Product.findById(id);
  if (!product) throw new AppError('Product not found', 404);

  if (req.query.hard === 'true') {
    if (await Order.exists({ 'items.productId': product._id })) {
      throw new AppError('Product has existing orders and cannot be deleted; archive it instead', 409);
    }
    await Promise.all([
      Product.deleteOne({ _id: id }),
      Cart.updateMany({}, { $pull: { items: { productId: product._id } } }),
      Wishlist.updateMany({}, { $pull: { items: { productId: product._id } } }),
      Review.deleteMany({ productId: product._id }),
    ]);
    await audit(req.user!.id, 'PRODUCT_DELETED', 'Product', id, { name: product.name });
    return res.json({ success: true, message: 'Product deleted' });
  }

  product.status = ProductStatus.ARCHIVED;
  await product.save();
  await audit(req.user!.id, 'PRODUCT_ARCHIVED', 'Product', id, { name: product.name });
  res.json({ success: true, message: 'Product archived' });
});

export const adminUpdateStock = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { quantity } = z.object({ quantity: z.number().int().min(0) }).parse(req.body);
  const product = await Product.findByIdAndUpdate(
    req.params.id, { $set: { 'inventory.quantity': quantity } }, { new: true }
  );
  if (!product) throw new AppError('Product not found', 404);
  await audit(req.user!.id, 'STOCK_UPDATED', 'Product', req.params.id, { quantity });
  res.json({ success: true, data: { inventory: product.inventory } });
});

export const adminAddProductImage = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { url, publicId, altText, isPrimary } = z.object({
    url: z.string().url(),
    publicId: z.string().optional(),
    altText: z.string().optional(),
    isPrimary: z.boolean().optional(),
  }).parse(req.body);

  const product = await Product.findById(req.params.id);
  if (!product) throw new AppError('Product not found', 404);

  const makePrimary = isPrimary || product.images.length === 0;
  if (makePrimary) product.images.forEach((i) => { i.isPrimary = false; });
  product.images.push({ url, publicId, altText, isPrimary: !!makePrimary, sortOrder: product.images.length } as any);
  await product.save();

  const image = product.images[product.images.length - 1];
  await audit(req.user!.id, 'PRODUCT_IMAGE_ADDED', 'Product', req.params.id);
  res.status(201).json({ success: true, data: { image: (image as any).toJSON() } });
});

export const adminDeleteProductImage = asyncHandler(async (req: AuthRequest, res: Response) => {
  const product = await Product.findById(req.params.id);
  if (!product) throw new AppError('Product not found', 404);

  const image: any = (product.images as any).id(req.params.imageId);
  if (!image) throw new AppError('Image not found', 404);

  const wasPrimary = image.isPrimary;
  image.deleteOne();
  if (wasPrimary && product.images.length) product.images[0].isPrimary = true;
  await product.save();

  await audit(req.user!.id, 'PRODUCT_IMAGE_DELETED', 'Product', req.params.id);
  res.json({ success: true, message: 'Image deleted' });
});

// ───────────────────────── Categories (incl. inactive) ─────────────────────────
export const adminListCategories = asyncHandler(async (_req: AuthRequest, res: Response) => {
  const [categories, counts] = await Promise.all([
    Category.find().sort({ sortOrder: 1, name: 1 }),
    Product.aggregate([
      { $match: { status: { $ne: ProductStatus.ARCHIVED } } },
      { $group: { _id: '$categoryId', n: { $sum: 1 } } },
    ]),
  ]);
  const countMap = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({
    success: true,
    data: { categories: categories.map((c) => ({ ...c.toJSON(), _count: { products: countMap.get(String(c._id)) || 0 } })) },
  });
});

export const adminToggleCategory = asyncHandler(async (req: AuthRequest, res: Response) => {
  const category = await Category.findById(req.params.id);
  if (!category) throw new AppError('Category not found', 404);
  category.isActive = !category.isActive;
  await category.save();
  await audit(req.user!.id, category.isActive ? 'CATEGORY_ACTIVATED' : 'CATEGORY_DEACTIVATED', 'Category', req.params.id);
  res.json({ success: true, data: { category } });
});

// ───────────────────────── Orders ─────────────────────────
export const listAllOrders = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { page, limit, skip } = getPaginationParams(req.query);
  const status = req.query.status as string | undefined;
  const search = req.query.search as string | undefined;

  const where: Record<string, any> = {};
  if (status) where.status = status;
  if (search) where.orderNumber = new RegExp(escapeRegex(search), 'i');

  const [orders, total] = await Promise.all([
    Order.find(where)
      .populate('user', 'email firstName lastName')
      .populate('payment', 'status method')
      .populate('items.seller', 'shopName')
      .sort({ createdAt: -1 }).skip(skip).limit(limit),
    Order.countDocuments(where),
  ]);

  res.json({ success: true, data: { orders, meta: paginationMeta(total, page, limit) } });
});

export const getAdminOrder = asyncHandler(async (req: AuthRequest, res: Response) => {
  const order = await Order.findById(req.params.id)
    .populate('user', 'email firstName lastName phone')
    .populate('payment')
    .populate('items.product', 'name slug images')
    .populate('items.seller', 'shopName slug');
  if (!order) throw new AppError('Order not found', 404);
  res.json({ success: true, data: { order } });
});

const ORDER_TRANSITIONS: Record<string, string[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'SHIPPED', 'CANCELLED'],
  PROCESSING: ['SHIPPED'],
  SHIPPED: ['DELIVERED'],
};
const ITEM_RANK: Record<string, number> = { PENDING: 0, CONFIRMED: 0, PROCESSING: 1, SHIPPED: 2, DELIVERED: 3 };

export const updateOrderStatus = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { status, trackingNumber, trackingUrl } = z.object({
    status: z.enum(['CONFIRMED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED']),
    trackingNumber: z.string().max(100).optional(),
    trackingUrl: z.string().url().optional(),
  }).parse(req.body);

  const order = await Order.findById(req.params.id);
  if (!order) throw new AppError('Order not found', 404);

  if (!ORDER_TRANSITIONS[order.status]?.includes(status)) {
    throw new AppError(`Cannot transition from ${order.status} to ${status}`, 400);
  }

  if (status === 'CANCELLED') {
    await cancelOrderFlow(order, 'Cancelled by admin');
  } else if (status === 'CONFIRMED') {
    const payment = await Payment.findOne({ orderId: order._id });
    if (!payment || (payment.method !== PaymentMethod.COD && payment.status !== PaymentStatus.COMPLETED)) {
      throw new AppError('Payment not completed', 400);
    }
    order.status = OrderStatus.CONFIRMED;
    await order.save();
    await notify(order.userId, 'Order confirmed', `Your order #${order.orderNumber} is confirmed.`, 'ORDER', `/orders/${order.id}`);
  } else {
    // PROCESSING / SHIPPED / DELIVERED: move every active item forward, then derive the order status
    for (const item of order.items) {
      if (item.status === OrderStatus.CANCELLED) continue;
      if ((ITEM_RANK[item.status] ?? 0) >= ITEM_RANK[status]) continue;
      item.status = status as any;
      if (status === 'SHIPPED') {
        item.shippedAt = new Date();
        if (trackingNumber) item.trackingNumber = trackingNumber;
        if (trackingUrl) item.trackingUrl = trackingUrl;
      }
      if (status === 'DELIVERED') {
        item.deliveredAt = new Date();
        if (!item.shippedAt) item.shippedAt = item.deliveredAt;
      }
    }
    await order.save();
    await syncOrderStatus(order); // also marks COD payments as paid on delivery + notifies shipped/delivered
    if (status === 'PROCESSING') {
      await notify(order.userId, 'Order processing', `Your order #${order.orderNumber} is being prepared.`, 'ORDER', `/orders/${order.id}`);
    }
  }

  await audit(req.user!.id, `ORDER_${status}`, 'Order', order.id, { orderNumber: order.orderNumber });
  res.json({ success: true, data: { order } });
});

// ───────────────────────── Sales report ─────────────────────────
export const getSalesReport = asyncHandler(async (req: AuthRequest, res: Response) => {
  const days = Math.min(365, Math.max(1, parseInt(String(req.query.days || '30'), 10) || 30));
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const inWindow = { createdAt: { $gte: since } };
  const notCancelled = { ...inWindow, status: { $ne: OrderStatus.CANCELLED } };

  const [statusRows, paid, windowOrders, soldOrders, products] = await Promise.all([
    Order.aggregate([{ $match: inWindow }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Payment.find({ status: PaymentStatus.COMPLETED, createdAt: { $gte: since } }).select('amount').lean(),
    Order.find(inWindow).select('createdAt total status').lean(), // bucketed per day in JS (portable)
    Order.find(notCancelled).select('items').lean(), // product totals computed in JS (portable)
    Product.find({ status: ProductStatus.PUBLISHED }).select('name inventory').lean(),
  ]);

  const byStatus = statusRows.map((r) => ({ status: r._id, count: r.count })).sort((a, b) => b.count - a.count);
  const totalOrders = byStatus.reduce((s, r) => s + r.count, 0);
  const cancelledOrders = byStatus.find((r) => r.status === OrderStatus.CANCELLED)?.count || 0;
  const paidOrders = (paid as any[]).length;
  const grossSales = round2((paid as any[]).reduce((s, p) => s + Number(p.amount || 0), 0));

  const sold = new Map<string, { _id: any; quantity: number; revenue: number }>();
  for (const o of soldOrders as any[]) {
    for (const it of o.items || []) {
      if (it.status === OrderStatus.CANCELLED) continue;
      const row = sold.get(String(it.productId)) || { _id: it.productId, quantity: 0, revenue: 0 };
      row.quantity += it.quantity;
      row.revenue = round2(row.revenue + Number(it.totalPrice || 0));
      sold.set(String(it.productId), row);
    }
  }
  const top = [...sold.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10);

  const dayMap = new Map<string, { date: string; orders: number; sales: number }>();
  for (const o of windowOrders as any[]) {
    const date = new Date(o.createdAt).toISOString().slice(0, 10);
    const d = dayMap.get(date) || { date, orders: 0, sales: 0 };
    d.orders += 1;
    if (o.status !== OrderStatus.CANCELLED) d.sales = round2(d.sales + o.total);
    dayMap.set(date, d);
  }

  const lowStock = (products as any[])
    .filter((p) => (p.inventory?.quantity ?? 0) <= (p.inventory?.lowStockAlert ?? 5))
    .map((p) => ({ productId: String(p._id), name: p.name, quantity: p.inventory?.quantity ?? 0 }))
    .sort((a, b) => a.quantity - b.quantity)
    .slice(0, 20);

  const topNamesDocs = await Product.find({ _id: { $in: top.map((t: any) => t._id) } }).select('name').lean();
  const topNames = new Map(topNamesDocs.map((p: any) => [String(p._id), p.name as string]));

  res.json({
    success: true,
    data: {
      days,
      summary: {
        totalOrders,
        paidOrders,
        grossSales,
        avgOrderValue: paidOrders ? round2(grossSales / paidOrders) : 0,
        cancelledOrders,
      },
      byStatus,
      daily: [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
      topProducts: top.map((t) => ({ productId: String(t._id), name: topNames.get(String(t._id)) || 'Unknown product', quantity: t.quantity, revenue: round2(t.revenue) })),
      lowStock,
    },
  });
});

// ───────────────────────── Commission settings ─────────────────────────
export const getCommissionSettings = asyncHandler(async (_req: AuthRequest, res: Response) => {
  const sellers = await SellerProfile.find({ status: SellerStatus.APPROVED }).select('shopName commissionRate');
  res.json({ success: true, data: { defaultRate: config.defaultCommissionRate, sellers } });
});

export const updateCommissionRate = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { sellerId, commissionRate } = z.object({
    sellerId: z.string(),
    commissionRate: z.number().min(0).max(100),
  }).parse(req.body);

  const seller = await SellerProfile.findByIdAndUpdate(sellerId, { commissionRate }, { new: true });
  if (!seller) throw new AppError('Seller not found', 404);

  await audit(req.user!.id, 'UPDATE_COMMISSION_RATE', 'SellerProfile', sellerId, { commissionRate });
  res.json({ success: true, message: 'Commission rate updated' });
});

// ───────────────────────── Customers ─────────────────────────
export const listCustomers = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { page, limit, skip } = getPaginationParams(req.query);
  const where = { role: { $in: ['CUSTOMER', 'SELLER'] } };

  const [users, total] = await Promise.all([
    User.find(where)
      .select('email firstName lastName role isActive isEmailVerified createdAt')
      .sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments(where),
  ]);

  const counts = await Order.aggregate([
    { $match: { userId: { $in: users.map((u) => u._id) } } },
    { $group: { _id: '$userId', n: { $sum: 1 } } },
  ]);
  const countMap = new Map(counts.map((c) => [String(c._id), c.n]));

  res.json({
    success: true,
    data: {
      users: users.map((u) => ({ ...u.toJSON(), _count: { orders: countMap.get(String(u._id)) || 0 } })),
      meta: paginationMeta(total, page, limit),
    },
  });
});

export const toggleUserStatus = asyncHandler(async (req: AuthRequest, res: Response) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new AppError('User not found', 404);
  if (user.role === 'ADMIN') throw new AppError('Cannot deactivate admin', 403);

  const wasActive = user.isActive;
  user.isActive = !wasActive;
  await user.save();

  await audit(req.user!.id, wasActive ? 'USER_DEACTIVATED' : 'USER_REACTIVATED', 'User', req.params.id);
  res.json({ success: true, message: `User ${wasActive ? 'deactivated' : 'reactivated'}` });
});

// ───────────────────────── Homepage content ─────────────────────────
const bannerSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(1),
  subtitle: z.string().optional(),
  imageUrl: z.string().url(),
  ctaText: z.string().optional(),
  ctaUrl: z.string().optional(),
  sortOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
});

export const getHomepageBanners = asyncHandler(async (_req: AuthRequest, res: Response) => {
  const banners = await HomepageBanner.find({ isActive: true }).sort({ sortOrder: 1 });
  res.json({ success: true, data: { banners } });
});

export const upsertBanner = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { id, ...data } = bannerSchema.parse(req.body);
  const banner = id
    ? await HomepageBanner.findByIdAndUpdate(id, { $set: data }, { new: true, runValidators: true })
    : await HomepageBanner.create(data);
  if (!banner) throw new AppError('Banner not found', 404);
  await audit(req.user!.id, id ? 'BANNER_UPDATED' : 'BANNER_CREATED', 'HomepageBanner', banner.id);
  res.json({ success: true, data: { banner } });
});

export const deleteBanner = asyncHandler(async (req: AuthRequest, res: Response) => {
  const banner = await HomepageBanner.findByIdAndDelete(req.params.id);
  if (!banner) throw new AppError('Banner not found', 404);
  await audit(req.user!.id, 'BANNER_DELETED', 'HomepageBanner', req.params.id);
  res.json({ success: true, message: 'Banner deleted' });
});

// ───────────────────────── Audit logs ─────────────────────────
export const getAuditLogs = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { page, limit, skip } = getPaginationParams(req.query);
  const [logs, total] = await Promise.all([
    AuditLog.find().populate('user', 'email').sort({ createdAt: -1 }).skip(skip).limit(limit),
    AuditLog.countDocuments(),
  ]);
  res.json({ success: true, data: { logs, meta: paginationMeta(total, page, limit) } });
});
