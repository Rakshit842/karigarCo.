import { Order, Payment, Commission, Coupon, OrderStatus, PaymentStatus, PaymentMethod, IOrder } from '../models';
import { commitStock, releaseStock, restockStock } from './stock';
import { notify } from './audit';
import { AppError } from './AppError';

/**
 * Single source of truth for the order lifecycle. Customer, seller, admin and payment
 * controllers all call these so stock / payment / commission can never drift apart.
 *
 *   PENDING (placed) ──pay──▶ CONFIRMED ──▶ PROCESSING ──▶ SHIPPED ──▶ DELIVERED
 *        └───────────────cancel (PENDING/CONFIRMED)──────────▶ CANCELLED
 *
 * Stock: reserved when the order is placed; committed (quantity reduced) when payment succeeds
 * (COD commits immediately); released / restocked on cancellation.
 */

/** Statuses from which an order can still be cancelled. */
export const CANCELLABLE: OrderStatus[] = [OrderStatus.PENDING, OrderStatus.CONFIRMED];

/**
 * Mark an order's payment as completed and confirm the order. Idempotent: calling it twice
 * (e.g. client verify + gateway webhook) only commits stock once. Returns true if it did the work.
 */
export async function confirmPayment(orderId: any, gatewayFields: Record<string, unknown> = {}): Promise<boolean> {
  // Atomic status flip - only one caller can win this
  const flipped = await Payment.findOneAndUpdate(
    { orderId, status: { $ne: PaymentStatus.COMPLETED } },
    { $set: { status: PaymentStatus.COMPLETED, failureReason: null, ...gatewayFields } },
    { new: true }
  );
  if (!flipped) return false;

  const order = await Order.findById(orderId);
  if (!order) throw new AppError('Order not found', 404);

  if (order.status === OrderStatus.CANCELLED) {
    // Paid after cancelling: nothing to ship, mark the money as refunded.
    await Payment.updateOne({ orderId }, { status: PaymentStatus.REFUNDED, refundedAt: new Date(), refundAmount: order.total });
    return true;
  }

  if (order.status === OrderStatus.PENDING) order.status = OrderStatus.CONFIRMED;
  await order.save();

  // COD stock was already committed when the order was placed
  if (flipped.method !== PaymentMethod.COD) {
    for (const item of order.items) {
      if (item.status !== OrderStatus.CANCELLED) await commitStock(item.productId, item.quantity);
    }
  }

  await notify(order.userId, 'Order confirmed', `Your order #${order.orderNumber} is confirmed.`, 'ORDER', `/orders/${order.id}`);
  return true;
}

/** Payment attempt failed: keep the order PENDING so the customer can retry. */
export async function failPayment(orderId: any, reason: string) {
  await Payment.updateOne({ orderId, status: { $ne: PaymentStatus.COMPLETED } }, { status: PaymentStatus.FAILED, failureReason: reason });
}

/**
 * Cancel an order (caller has already checked ownership / permission / CANCELLABLE status).
 * Restores stock, voids seller commissions, refunds a completed payment and frees the coupon use.
 */
export async function cancelOrderFlow(order: IOrder, reason = 'Cancelled'): Promise<void> {
  if (order.status === OrderStatus.CANCELLED) throw new AppError('Order already cancelled', 400);

  const payment = await Payment.findOne({ orderId: order._id });
  const stockCommitted = payment?.status === PaymentStatus.COMPLETED || payment?.method === PaymentMethod.COD;

  for (const item of order.items) {
    if (item.status === OrderStatus.CANCELLED) continue;
    if (stockCommitted) await restockStock(item.productId, item.quantity);
    else await releaseStock(item.productId, item.quantity);
    item.status = OrderStatus.CANCELLED;
    item.cancelledAt = new Date();
  }
  order.status = OrderStatus.CANCELLED;
  await order.save();

  await Commission.deleteMany({ orderId: order._id });
  if (order.couponCode) await Coupon.updateOne({ code: order.couponCode, usageCount: { $gt: 0 } }, { $inc: { usageCount: -1 } });

  if (payment) {
    if (payment.status === PaymentStatus.COMPLETED) {
      payment.status = PaymentStatus.REFUNDED; // simulated refund (test payments only)
      payment.refundAmount = order.total;
      payment.refundedAt = new Date();
      payment.refundId = `REF-${Date.now()}`;
    } else if (payment.status !== PaymentStatus.REFUNDED) {
      payment.status = PaymentStatus.FAILED;
      payment.failureReason = reason;
    }
    await payment.save();
  }

  await notify(order.userId, 'Order cancelled', `Your order #${order.orderNumber} was cancelled.`, 'ORDER', `/orders/${order.id}`);
}

/**
 * Re-derive the order-level status from its items after a seller/admin updates an item.
 * All active items delivered -> DELIVERED; all shipped (or delivered) -> SHIPPED; any in progress -> PROCESSING.
 * COD orders are marked paid on delivery.
 */
export async function syncOrderStatus(order: IOrder): Promise<void> {
  const active = order.items.filter((i) => i.status !== OrderStatus.CANCELLED);
  let next: OrderStatus = order.status;

  if (active.length === 0) next = OrderStatus.CANCELLED;
  else if (active.every((i) => i.status === OrderStatus.DELIVERED)) next = OrderStatus.DELIVERED;
  else if (active.every((i) => i.status === OrderStatus.SHIPPED || i.status === OrderStatus.DELIVERED)) next = OrderStatus.SHIPPED;
  else if (
    order.status === OrderStatus.CONFIRMED &&
    active.some((i) => [OrderStatus.PROCESSING, OrderStatus.SHIPPED, OrderStatus.DELIVERED].includes(i.status as any))
  ) next = OrderStatus.PROCESSING;

  if (next === order.status) return;
  order.status = next;
  await order.save();

  if (next === OrderStatus.DELIVERED) {
    await Payment.updateOne(
      { orderId: order._id, method: PaymentMethod.COD, status: PaymentStatus.PENDING },
      { status: PaymentStatus.COMPLETED }
    );
  }
  if (next === OrderStatus.SHIPPED || next === OrderStatus.DELIVERED) {
    await notify(order.userId, `Order ${next.toLowerCase()}`, `Your order #${order.orderNumber} is ${next.toLowerCase()}.`, 'ORDER', `/orders/${order.id}`);
  }
}
