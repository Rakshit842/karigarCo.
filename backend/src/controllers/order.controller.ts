import { Response } from 'express';
import { z } from 'zod';
import {
  Address, Cart, Commission, Coupon, Order, Payment, User,
  OrderStatus, PaymentMethod, PaymentStatus, ProductStatus, round2, values,
} from '../models';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { AuthRequest } from '../middleware/auth.middleware';
import { generateOrderNumber } from '../utils/helpers';
import { sendEmail, emailTemplates } from '../utils/email';
import { config } from '../config';
import { logger } from '../utils/logger';
import { reserveStock, releaseStock, commitStock, availableStock } from '../utils/stock';
import { cancelOrderFlow, CANCELLABLE } from '../utils/orderFlow';
import { shippingService } from '../utils/shipping';
import { productJSON } from '../utils/serializers';
import { notify } from '../utils/audit';

const createOrderSchema = z.object({
  addressId: z.string(),
  couponCode: z.string().trim().optional(),
  notes: z.string().max(500).optional(),
  paymentMethod: z.enum(values(PaymentMethod) as [string, ...string[]]).optional(),
});

/** Convert populated order -> JSON, with each item's product reduced to name/slug + primary image. */
const orderJSON = (order: any) => {
  const o = order.toJSON();
  o.items = (o.items || []).map((i: any) => ({
    ...i,
    product: i.product ? productJSON(i.product, { primaryOnly: true }) : i.product,
  }));
  return o;
};

const orderPopulate = [
  { path: 'items.product', select: 'name slug images' },
  { path: 'items.seller', select: 'shopName slug' },
  { path: 'payment' },
];

export const createOrder = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { addressId, couponCode, notes, paymentMethod } = createOrderSchema.parse(req.body);
  const userId = req.user!.id;

  const defaultMethod = config.paymentMode === 'RAZORPAY' ? PaymentMethod.RAZORPAY : PaymentMethod.MOCK;
  const method = (paymentMethod as PaymentMethod) || defaultMethod;
  if (method === PaymentMethod.RAZORPAY && config.paymentMode !== 'RAZORPAY') {
    throw new AppError('Online gateway not enabled; use MOCK or COD payment', 400);
  }

  const address = await Address.findOne({ _id: addressId, userId });
  if (!address) throw new AppError('Address not found', 404);

  const cart = await Cart.findOne({ userId }).populate({
    path: 'items.product',
    populate: { path: 'seller', select: 'commissionRate' },
  });
  if (!cart || cart.items.length === 0) throw new AppError('Cart is empty', 400);

  // Validate every line before touching stock
  for (const item of cart.items as any[]) {
    const p = item.product;
    if (!p || p.status !== ProductStatus.PUBLISHED) {
      throw new AppError(`Product "${p?.name || 'item'}" is not available`, 400);
    }
    if (availableStock(p) < item.quantity) throw new AppError(`Insufficient stock for "${p.name}"`, 400);
  }

  const subtotal = round2(cart.items.reduce((s: number, i: any) => s + i.product.price * i.quantity, 0));
  const shippingCharge = shippingService.calculateShipping(subtotal);

  // Coupon validation
  let discount = 0;
  let coupon: any = null;
  if (couponCode) {
    coupon = await Coupon.findOne({ code: couponCode.toUpperCase() });
    if (!coupon || !coupon.isActive) throw new AppError('Invalid coupon', 400);
    if (coupon.expiresAt && coupon.expiresAt < new Date()) throw new AppError('Coupon expired', 400);
    if (coupon.usageLimit && coupon.usageCount >= coupon.usageLimit) throw new AppError('Coupon usage limit reached', 400);
    if (coupon.minOrderAmount && subtotal < coupon.minOrderAmount) {
      throw new AppError(`Minimum order amount for this coupon is ₹${coupon.minOrderAmount}`, 400);
    }
    if (coupon.discountType === 'PERCENTAGE') {
      discount = (subtotal * coupon.discountValue) / 100;
      if (coupon.maxDiscount) discount = Math.min(discount, coupon.maxDiscount);
    } else {
      discount = coupon.discountValue;
    }
    discount = round2(Math.min(discount, subtotal));
  }
  const total = round2(Math.max(0, subtotal + shippingCharge - discount));

  // Reserve stock line by line; undo everything if any line fails
  const reserved: Array<{ productId: any; qty: number }> = [];
  let couponClaimed = false;
  const rollback = async () => {
    for (const r of reserved) await releaseStock(r.productId, r.qty).catch(() => undefined);
    if (couponClaimed) await Coupon.updateOne({ code: coupon.code }, { $inc: { usageCount: -1 } }).catch(() => undefined);
  };

  try {
    for (const item of cart.items as any[]) {
      const ok = await reserveStock(item.product._id, item.quantity);
      if (!ok) throw new AppError(`Insufficient stock for "${item.product.name}"`, 400);
      reserved.push({ productId: item.product._id, qty: item.quantity });
    }

    if (coupon) {
      const claimed = await Coupon.findOneAndUpdate(
        coupon.usageLimit
          ? { code: coupon.code, isActive: true, usageCount: { $lt: coupon.usageLimit } }
          : { code: coupon.code, isActive: true },
        { $inc: { usageCount: 1 } }
      );
      if (!claimed) throw new AppError('Coupon usage limit reached', 400);
      couponClaimed = true;
    }

    const orderNumber = generateOrderNumber();
    const order = await Order.create({
      orderNumber,
      userId,
      addressId: address._id,
      address: {
        fullName: address.fullName, phone: address.phone, line1: address.line1, line2: address.line2,
        city: address.city, state: address.state, pinCode: address.pinCode, country: address.country,
      },
      status: method === PaymentMethod.COD ? OrderStatus.CONFIRMED : OrderStatus.PENDING,
      subtotal,
      shippingCharge,
      discount,
      total,
      couponCode: coupon ? coupon.code : null,
      notes,
      items: (cart.items as any[]).map((i) => ({
        productId: i.product._id,
        sellerId: i.product.sellerId,
        productName: i.product.name,
        productImageUrl: (i.product.images.find((im: any) => im.isPrimary) || i.product.images[0])?.url || null,
        quantity: i.quantity,
        unitPrice: i.product.price,
        totalPrice: round2(i.product.price * i.quantity),
        selectedVariants: i.selectedVariants,
      })),
    });

    await Payment.create({ orderId: order._id, amount: total, method, status: PaymentStatus.PENDING });

    await Commission.insertMany(
      order.items.map((it, idx) => {
        const seller = (cart.items as any[])[idx].product.seller;
        const rate = seller?.commissionRate ?? config.defaultCommissionRate;
        const commissionAmount = round2((it.totalPrice * rate) / 100);
        return {
          orderId: order._id,
          orderItemId: it._id,
          sellerId: it.sellerId,
          orderNumber,
          productName: it.productName,
          quantity: it.quantity,
          grossAmount: it.totalPrice,
          commissionRate: rate,
          commissionAmount,
          netAmount: round2(it.totalPrice - commissionAmount),
        };
      })
    );

    // COD: no online payment step, so stock is committed right away (cash collected on delivery)
    if (method === PaymentMethod.COD) {
      for (const it of order.items) await commitStock(it.productId, it.quantity);
    }

    cart.items = [] as any;
    await cart.save();

    const user = await User.findById(userId);
    if (user) {
      try {
        await sendEmail({
          to: user.email,
          subject: `Order Placed — #${orderNumber}`,
          html: emailTemplates.orderConfirmation(user.firstName, orderNumber, total),
        });
      } catch (e) {
        logger.warn(`Order email failed: ${(e as Error).message}`);
      }
    }
    await notify(userId, 'Order placed', `Your order #${orderNumber} has been placed.`, 'ORDER', `/orders/${order.id}`);

    const populated = await Order.findById(order._id).populate(orderPopulate);
    res.status(201).json({ success: true, data: { order: orderJSON(populated) } });
  } catch (err) {
    await rollback();
    throw err;
  }
});

export const getOrders = asyncHandler(async (req: AuthRequest, res: Response) => {
  const orders = await Order.find({ userId: req.user!.id })
    .populate([
      { path: 'items.seller', select: 'shopName' },
      { path: 'payment', select: 'status method' },
    ])
    .sort({ createdAt: -1 });
  res.json({ success: true, data: { orders } });
});

export const getOrderDetail = asyncHandler(async (req: AuthRequest, res: Response) => {
  const order = await Order.findOne({ _id: req.params.id, userId: req.user!.id }).populate(orderPopulate);
  if (!order) throw new AppError('Order not found', 404);
  res.json({ success: true, data: { order: orderJSON(order) } });
});

export const cancelOrder = asyncHandler(async (req: AuthRequest, res: Response) => {
  const order = await Order.findOne({ _id: req.params.id, userId: req.user!.id });
  if (!order) throw new AppError('Order not found', 404);

  const shippedAlready = order.items.some((i) =>
    [OrderStatus.SHIPPED, OrderStatus.DELIVERED].includes(i.status as any)
  );
  if (!CANCELLABLE.includes(order.status) || shippedAlready) {
    throw new AppError('Order cannot be cancelled at this stage', 400);
  }

  await cancelOrderFlow(order, 'Cancelled by customer');
  res.json({ success: true, message: 'Order cancelled' });
});
