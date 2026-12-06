import { model, Document } from 'mongoose';
import { makeSchema, ref } from './schema';
import { PaymentMethod, PaymentStatus, values } from './enums';

export interface IPayment extends Document {
  orderId: any; amount: number; currency: string; method: PaymentMethod; status: PaymentStatus;
  gatewayOrderId?: string; gatewayPaymentId?: string; gatewaySignature?: string; failureReason?: string;
  refundId?: string; refundAmount?: number; refundedAt?: Date;
}

// NOTE: no card / bank details are ever stored - only gateway reference ids and status.
const paymentSchema = makeSchema({
  orderId: ref('Order', { required: true, unique: true }),
  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'INR' },
  method: { type: String, enum: values(PaymentMethod), default: PaymentMethod.MOCK },
  status: { type: String, enum: values(PaymentStatus), default: PaymentStatus.PENDING, index: true },
  gatewayOrderId: { type: String, index: true },
  gatewayPaymentId: String,
  gatewaySignature: String,
  failureReason: String,
  refundId: String,
  refundAmount: Number,
  refundedAt: Date,
});

export const Payment = model<IPayment>('Payment', paymentSchema);
