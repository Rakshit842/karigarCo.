import { Response, Request } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { Order, Payment, OrderStatus, PaymentMethod, PaymentStatus } from '../models';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { AuthRequest } from '../middleware/auth.middleware';
import { config } from '../config';
import { logger } from '../utils/logger';
import { confirmPayment, failPayment } from '../utils/orderFlow';

const gatewayEnabled = () =>
  config.paymentMode === 'RAZORPAY' && !!config.razorpay.keyId && !!config.razorpay.keySecret;

// Lazy Razorpay instantiation (only if credentials available)
const getRazorpay = () => {
  if (!gatewayEnabled()) {
    throw new AppError('Online gateway not enabled; use /api/payments/mock/pay', 400);
  }
  const Razorpay = require('razorpay');
  return new Razorpay({ key_id: config.razorpay.keyId, key_secret: config.razorpay.keySecret });
};

// Public: tells the frontend which payment flow is active
export const getPaymentConfig = asyncHandler(async (_req: AuthRequest, res: Response) => {
  const mode = gatewayEnabled() ? 'RAZORPAY' : 'MOCK';
  res.json({
    success: true,
    data: { mode, testMode: mode !== 'RAZORPAY', ...(mode === 'RAZORPAY' && { razorpayKeyId: config.razorpay.keyId }) },
  });
});

// Owner: payment status of an order
export const getOrderPayment = asyncHandler(async (req: AuthRequest, res: Response) => {
  const order = await Order.findOne({ _id: req.params.orderId, userId: req.user!.id }).select('orderNumber status');
  if (!order) throw new AppError('Order not found', 404);
  const payment = await Payment.findOne({ orderId: order._id });
  res.json({
    success: true,
    data: {
      payment,
      order: { id: order.id, orderNumber: order.orderNumber, status: order.status },
    },
  });
});

/**
 * [TEST PAYMENT] Clearly-labelled mock payment. No card / bank details are accepted or stored -
 * the client only says whether the simulated payment should succeed or fail.
 */
export const mockPay = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { orderId, outcome } = z
    .object({ orderId: z.string(), outcome: z.enum(['success', 'failure']).default('success') })
    .parse(req.body);

  const order = await Order.findOne({ _id: orderId, userId: req.user!.id });
  if (!order) throw new AppError('Order not found', 404);
  if (order.status !== OrderStatus.PENDING) throw new AppError('Order already processed', 400);

  const payment = await Payment.findOne({ orderId: order._id });
  if (!payment) throw new AppError('Payment record not found', 404);
  if (payment.status === PaymentStatus.COMPLETED) throw new AppError('Order already paid', 400);

  if (payment.method === PaymentMethod.RAZORPAY && gatewayEnabled()) {
    throw new AppError('This order uses the online gateway, not the test payment', 400);
  }
  if (payment.method !== PaymentMethod.MOCK) {
    payment.method = PaymentMethod.MOCK;
    await payment.save();
  }

  if (outcome === 'failure') {
    await failPayment(order._id, 'Simulated payment failure');
    return res.status(402).json({
      success: false,
      message: '[TEST PAYMENT] Simulated payment failed. No money was charged; you can retry.',
      data: {
        payment: { status: PaymentStatus.FAILED, method: 'MOCK', testMode: true },
        order: { id: order.id, orderNumber: order.orderNumber, status: order.status },
      },
    });
  }

  const reference = `MOCK-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  await confirmPayment(order._id, { gatewayPaymentId: reference });
  const fresh = await Order.findById(order._id).select('orderNumber status');

  res.json({
    success: true,
    message: '[TEST PAYMENT] Simulated payment successful. No real money was charged.',
    data: {
      payment: { status: PaymentStatus.COMPLETED, method: 'MOCK', testMode: true, reference },
      order: { id: order.id, orderNumber: fresh!.orderNumber, status: fresh!.status },
    },
  });
});

// Razorpay (sandbox/test keys): create gateway order
export const createPaymentOrder = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { orderId } = req.body;
  if (!orderId) throw new AppError('Order ID required', 400);

  const razorpay = getRazorpay();

  const order = await Order.findOne({ _id: orderId, userId: req.user!.id });
  if (!order) throw new AppError('Order not found', 404);
  if (order.status !== OrderStatus.PENDING) throw new AppError('Order already processed', 400);

  const amount = Math.round(order.total * 100); // paise
  const razorpayOrder = await razorpay.orders.create({
    amount,
    currency: 'INR',
    receipt: order.orderNumber,
    notes: { orderId: order.id },
  });

  await Payment.findOneAndUpdate(
    { orderId: order._id },
    { $set: { gatewayOrderId: razorpayOrder.id, method: PaymentMethod.RAZORPAY, amount: order.total } },
    { upsert: true, new: true }
  );

  res.json({
    success: true,
    data: { razorpayOrderId: razorpayOrder.id, amount, currency: 'INR', keyId: config.razorpay.keyId },
  });
});

// Razorpay: verify signature after checkout, then confirm the order
export const verifyPayment = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;
  let { orderId } = req.body;

  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    throw new AppError('Payment verification data missing', 400);
  }
  if (!gatewayEnabled()) throw new AppError('Online gateway not enabled; use /api/payments/mock/pay', 400);

  const payment = await Payment.findOne(
    orderId ? { orderId, gatewayOrderId: razorpayOrderId } : { gatewayOrderId: razorpayOrderId }
  );
  if (!payment) throw new AppError('Payment not found', 404);
  orderId = String(payment.orderId);

  const order = await Order.findOne({ _id: orderId, userId: req.user!.id }).select('_id');
  if (!order) throw new AppError('Order not found', 404);

  const expectedSignature = crypto
    .createHmac('sha256', config.razorpay.keySecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');

  if (expectedSignature !== razorpaySignature) {
    await failPayment(orderId, 'Signature mismatch');
    throw new AppError('Payment verification failed', 400);
  }

  await confirmPayment(orderId, { gatewayPaymentId: razorpayPaymentId, gatewaySignature: razorpaySignature });
  res.json({ success: true, message: 'Payment verified successfully' });
});

// Razorpay Webhook (raw body)
export const handleWebhook = async (req: Request, res: Response) => {
  try {
    const signature = req.headers['x-razorpay-signature'] as string;
    if (!signature || !config.razorpay.webhookSecret) {
      return res.status(400).json({ success: false });
    }

    const body = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    const expectedSig = crypto.createHmac('sha256', config.razorpay.webhookSecret).update(body).digest('hex');

    if (expectedSig !== signature) {
      return res.status(400).json({ success: false, message: 'Invalid signature' });
    }

    const event = JSON.parse(body);
    logger.info(`[Webhook] Razorpay event: ${event.event}`);

    if (event.event === 'payment.captured') {
      const paymentId = event.payload.payment.entity.id;
      const orderId = event.payload.payment.entity.notes?.orderId;
      if (orderId) await confirmPayment(orderId, { gatewayPaymentId: paymentId });
    }

    res.json({ success: true });
  } catch (error) {
    logger.error('[Webhook] Error:', error);
    res.status(500).json({ success: false });
  }
};
