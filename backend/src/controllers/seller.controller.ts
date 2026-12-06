import { Response } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import {
  Product, SellerProfile, Order, Commission, SellerSettlement, User,
  ProductStatus, SellerStatus, OrderStatus, SettlementStatus, round2,
} from '../models';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { AuthRequest } from '../middleware/auth.middleware';
import { slugify, getPaginationParams, paginationMeta } from '../utils/helpers';
import { productJSON } from '../utils/serializers';
import { syncOrderStatus } from '../utils/orderFlow';

const applySellerSchema = z.object({
  shopName: z.string().min(3).max(100),
  description: z.string().min(20).max(2000),
  artisanStory: z.string().optional(),
  craftSpecialization: z.string().min(3),
  phone: z.string().min(10),
  businessAddress: z.string().min(10),
  city: z.string().min(2),
  state: z.string().min(2),
  pinCode: z.string().regex(/^\d{6}$/),
});

const updateProfileSchema = z.object({
  shopName: z.string().min(3).max(100).optional(),
  description: z.string().optional(),
  artisanStory: z.string().optional(),
  craftSpecialization: z.string().optional(),
  logoUrl: z.string().url().optional(),
  coverImageUrl: z.string().url().optional(),
  phone: z.string().optional(),
  businessAddress: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  pinCode: z.string().optional(),
  socialLinks: z.record(z.string()).optional(),
  bankAccountName: z.string().optional(),
  bankAccountNumber: z.string().optional(),
  bankIFSC: z.string().optional(),
  upiId: z.string().optional(),
});

const requireSellerId = (req: AuthRequest): string => {
  const sellerId = req.user!.sellerId;
  if (!sellerId) throw new AppError('Seller profile not found', 404);
  return sellerId;
};

// Order items are embedded in orders: load the seller's orders (indexed on items.sellerId) and
// flatten to one row per item. Plain find() + JS keeps this identical on every MongoDB deployment.
const loadSellerItemRows = async (sellerId: string, status?: string): Promise<any[]> => {
  const orders = await Order.find({ 'items.sellerId': new Types.ObjectId(sellerId) })
    .sort({ createdAt: -1 })
    .lean();
  const rows: any[] = [];
  for (const o of orders as any[]) {
    for (const it of o.items || []) {
      if (String(it.sellerId) !== sellerId) continue;
      if (status && it.status !== status) continue;
      rows.push({ ...o, items: it });
    }
  }
  return rows;
};

const countSellerItems = async (sellerId: string, status?: string): Promise<number> =>
  (await loadSellerItemRows(sellerId, status)).length;

/** Shape one flattened aggregation row like the old Prisma `orderItem` (+ order summary). */
const shapeItem = (row: any, users?: Map<string, any>, products?: Map<string, any>) => {
  const it = row.items;
  const out: any = {
    id: String(it._id),
    orderId: String(row._id),
    productId: String(it.productId),
    sellerId: String(it.sellerId),
    productName: it.productName,
    productImageUrl: it.productImageUrl ?? null,
    quantity: it.quantity,
    unitPrice: it.unitPrice,
    totalPrice: it.totalPrice,
    status: it.status,
    trackingNumber: it.trackingNumber,
    trackingUrl: it.trackingUrl,
    shippedAt: it.shippedAt,
    deliveredAt: it.deliveredAt,
    createdAt: it.createdAt || row.createdAt,
    order: { orderNumber: row.orderNumber, createdAt: row.createdAt },
  };
  if (users) {
    const u = users.get(String(row.userId));
    out.order.address = row.address;
    out.order.user = u ? { email: u.email, firstName: u.firstName, lastName: u.lastName } : null;
  }
  if (products) {
    const p = products.get(String(it.productId));
    out.product = p ? { name: p.name, slug: p.slug } : null;
  }
  return out;
};

// Public: Get seller by slug
export const getSellerBySlug = asyncHandler(async (req: AuthRequest, res: Response) => {
  const seller = await SellerProfile.findOne({ slug: req.params.slug }).populate('user', 'createdAt');
  if (!seller || seller.status !== SellerStatus.APPROVED) {
    throw new AppError('Seller not found', 404);
  }

  const products = await Product.find({ sellerId: seller._id, status: ProductStatus.PUBLISHED })
    .populate('reviews', 'rating')
    .sort({ createdAt: -1 });

  const productsWithRating = products.map((p) => {
    const json = productJSON(p, { primaryOnly: true });
    const ratings: number[] = (json.reviews || []).map((r: any) => r.rating);
    delete json.reviews;
    json.inventory = { quantity: p.inventory?.quantity || 0 };
    json.avgRating = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null;
    json.reviewCount = ratings.length;
    return json;
  });

  const json: any = seller.toJSON();
  // never expose payout details on a public page
  for (const k of ['bankAccountName', 'bankAccountNumber', 'bankIFSC', 'upiId', 'verificationDocs', 'rejectionReason']) delete json[k];

  res.json({ success: true, data: { seller: { ...json, products: productsWithRating } } });
});

// Apply to become a seller
export const applySeller = asyncHandler(async (req: AuthRequest, res: Response) => {
  if (req.user!.role !== 'CUSTOMER' && req.user!.role !== 'SELLER') {
    throw new AppError('Invalid account type', 400);
  }

  const existing = await SellerProfile.exists({ userId: req.user!.id });
  if (existing) throw new AppError('You already have a seller profile', 409);

  const data = applySellerSchema.parse(req.body);
  const slug = slugify(data.shopName);

  const slugConflict = await SellerProfile.exists({ $or: [{ slug }, { shopName: data.shopName }] });
  if (slugConflict) throw new AppError('Shop name is already taken', 409);

  const seller = await SellerProfile.create({ ...data, slug, userId: req.user!.id });

  res.status(201).json({
    success: true,
    message: 'Seller application submitted. We will review it shortly.',
    data: { seller },
  });
});

// Get own seller dashboard overview
export const getSellerDashboard = asyncHandler(async (req: AuthRequest, res: Response) => {
  const sellerId = requireSellerId(req);

  const seller = await SellerProfile.findById(sellerId);
  if (!seller || seller.status !== SellerStatus.APPROVED) {
    throw new AppError('Seller account not approved', 403);
  }

  const [totalProducts, pendingOrders, completedOrders, lowStockProducts, commissions, recentRows] =
    await Promise.all([
      Product.countDocuments({ sellerId }),
      countSellerItems(sellerId, OrderStatus.PENDING),
      countSellerItems(sellerId, OrderStatus.DELIVERED),
      Product.countDocuments({ sellerId, 'inventory.quantity': { $lte: 5, $gt: 0 } }),
      Commission.find({ sellerId }).select('grossAmount commissionAmount netAmount').lean(),
      loadSellerItemRows(sellerId).then((r) => r.slice(0, 10)),
    ]);

  const sum = (k: 'grossAmount' | 'commissionAmount' | 'netAmount') =>
    round2(commissions.reduce((s, c: any) => s + Number(c[k]), 0));

  res.json({
    success: true,
    data: {
      totalProducts,
      pendingOrders,
      completedOrders,
      lowStockProducts,
      earnings: { totalGross: sum('grossAmount'), totalCommission: sum('commissionAmount'), totalNet: sum('netAmount') },
      recentOrders: recentRows.map((r) => shapeItem(r)),
    },
  });
});

// Get seller's own products
export const getSellerProducts = asyncHandler(async (req: AuthRequest, res: Response) => {
  const sellerId = requireSellerId(req);
  const { page, limit, skip } = getPaginationParams(req.query);
  const status = req.query.status as string | undefined;

  const where: Record<string, unknown> = { sellerId, ...(status && { status }) };
  const [products, total] = await Promise.all([
    Product.find(where).populate('category', 'name').sort({ createdAt: -1 }).skip(skip).limit(limit),
    Product.countDocuments(where),
  ]);

  res.json({
    success: true,
    data: { products: products.map((p) => productJSON(p, { primaryOnly: true })), meta: paginationMeta(total, page, limit) },
  });
});

// Get seller's orders (one row per order item belonging to this seller)
export const getSellerOrders = asyncHandler(async (req: AuthRequest, res: Response) => {
  const sellerId = requireSellerId(req);
  const { page, limit, skip } = getPaginationParams(req.query);
  const status = req.query.status as string | undefined;

  const allRows = await loadSellerItemRows(sellerId, status);
  const total = allRows.length;
  const rows = allRows.slice(skip, skip + limit);

  const [users, products] = await Promise.all([
    User.find({ _id: { $in: rows.map((r) => r.userId) } }).select('email firstName lastName').lean(),
    Product.find({ _id: { $in: rows.map((r) => r.items.productId) } }).select('name slug').lean(),
  ]);
  const userMap = new Map(users.map((u: any) => [String(u._id), u]));
  const productMap = new Map(products.map((p: any) => [String(p._id), p]));

  res.json({
    success: true,
    data: { orders: rows.map((r) => shapeItem(r, userMap, productMap)), meta: paginationMeta(total, page, limit) },
  });
});

// Update seller order item (process / ship / deliver)
export const updateOrderItemStatus = asyncHandler(async (req: AuthRequest, res: Response) => {
  const sellerId = requireSellerId(req);
  const { id } = req.params;
  const { status, trackingNumber, trackingUrl } = z.object({
    status: z.enum(['PROCESSING', 'SHIPPED', 'DELIVERED']),
    trackingNumber: z.string().max(100).optional(),
    trackingUrl: z.string().url().optional(),
  }).parse(req.body);

  const order = await Order.findOne({ 'items._id': id, 'items.sellerId': sellerId });
  const item = order?.items.find((i) => String(i._id) === id && String(i.sellerId) === sellerId);
  if (!order || !item) throw new AppError('Order item not found', 404);

  if (![OrderStatus.CONFIRMED, OrderStatus.PROCESSING, OrderStatus.SHIPPED].includes(order.status as any)) {
    throw new AppError('Order is not ready for fulfilment', 400);
  }

  const allowedTransitions: Record<string, string[]> = {
    PENDING: ['PROCESSING'],
    PROCESSING: ['SHIPPED'],
    SHIPPED: ['DELIVERED'],
  };
  if (!allowedTransitions[item.status]?.includes(status)) {
    throw new AppError(`Cannot transition from ${item.status} to ${status}`, 400);
  }

  item.status = status as any;
  if (status === 'SHIPPED') {
    item.shippedAt = new Date();
    if (trackingNumber) item.trackingNumber = trackingNumber;
    if (trackingUrl) item.trackingUrl = trackingUrl;
  }
  if (status === 'DELIVERED') item.deliveredAt = new Date();
  await order.save();
  await syncOrderStatus(order);

  res.json({ success: true, data: { orderItem: (item as any).toJSON() } });
});

// Get seller earnings
export const getSellerEarnings = asyncHandler(async (req: AuthRequest, res: Response) => {
  const sellerId = requireSellerId(req);

  const [commissionDocs, settlements] = await Promise.all([
    Commission.find({ sellerId }).sort({ createdAt: -1 }),
    SellerSettlement.find({ sellerId }).sort({ createdAt: -1 }),
  ]);

  // Rebuild the old `orderItem: { productName, quantity, createdAt, order: { orderNumber } }` shape
  const commissions = commissionDocs.map((c) => {
    const j: any = c.toJSON();
    j.orderItem = {
      productName: c.productName,
      quantity: c.quantity,
      createdAt: c.createdAt,
      order: { orderNumber: c.orderNumber },
    };
    return j;
  });

  const totalGross = round2(commissionDocs.reduce((s, c) => s + Number(c.grossAmount), 0));
  const totalCommission = round2(commissionDocs.reduce((s, c) => s + Number(c.commissionAmount), 0));
  const totalNet = round2(commissionDocs.reduce((s, c) => s + Number(c.netAmount), 0));
  const completedSettlements = round2(
    settlements.filter((s) => s.status === SettlementStatus.COMPLETED).reduce((sum, s) => sum + Number(s.amount), 0)
  );
  const pendingSettlements = round2(totalNet - completedSettlements);

  res.json({
    success: true,
    data: {
      summary: { totalGross, totalCommission, totalNet, completedSettlements, pendingSettlements },
      commissions,
      settlements,
    },
  });
});

// Update seller store profile
export const updateSellerProfile = asyncHandler(async (req: AuthRequest, res: Response) => {
  const sellerId = requireSellerId(req);
  const data: Record<string, unknown> = updateProfileSchema.parse(req.body);

  if (data.shopName) {
    const slug = slugify(String(data.shopName));
    const conflict = await SellerProfile.exists({
      _id: { $ne: sellerId },
      $or: [{ slug }, { shopName: data.shopName }],
    });
    if (conflict) throw new AppError('Shop name already taken', 409);
    data.slug = slug;
  }

  const seller = await SellerProfile.findByIdAndUpdate(sellerId, { $set: data }, { new: true, runValidators: true });
  if (!seller) throw new AppError('Seller profile not found', 404);
  res.json({ success: true, data: { seller } });
});

// Get inventory overview (stock is embedded in each product)
export const getInventory = asyncHandler(async (req: AuthRequest, res: Response) => {
  const sellerId = requireSellerId(req);

  const products = await Product.find({ sellerId }).select('name slug status inventory updatedAt');
  const inventory = products
    .map((p) => ({
      id: String(p._id),
      productId: String(p._id),
      quantity: p.inventory?.quantity || 0,
      reservedQuantity: p.inventory?.reservedQuantity || 0,
      lowStockAlert: p.inventory?.lowStockAlert ?? 5,
      updatedAt: p.updatedAt,
      product: { id: String(p._id), name: p.name, slug: p.slug, status: p.status },
    }))
    .sort((a, b) => a.quantity - b.quantity);

  res.json({ success: true, data: { inventory } });
});

// Update stock
export const updateStock = asyncHandler(async (req: AuthRequest, res: Response) => {
  const sellerId = requireSellerId(req);

  const { productId, quantity } = z.object({
    productId: z.string(),
    quantity: z.number().int().min(0),
  }).parse(req.body);

  const product = await Product.findOneAndUpdate(
    { _id: productId, sellerId },
    { $set: { 'inventory.quantity': quantity } },
    { new: true }
  );
  if (!product) throw new AppError('Product not found', 404);

  res.json({
    success: true,
    data: {
      inventory: {
        id: String(product._id),
        productId: String(product._id),
        quantity: product.inventory.quantity,
        reservedQuantity: product.inventory.reservedQuantity,
        lowStockAlert: product.inventory.lowStockAlert,
      },
    },
  });
});

// Get seller profile (own)
export const getSellerProfile = asyncHandler(async (req: AuthRequest, res: Response) => {
  const sellerId = requireSellerId(req);
  const seller = await SellerProfile.findById(sellerId).populate('user', 'email firstName lastName');
  res.json({ success: true, data: { seller } });
});
