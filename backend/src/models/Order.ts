import { model, Document } from 'mongoose';
import { makeSchema, makeSubSchema, ref } from './schema';
import { OrderStatus, values } from './enums';

export interface IOrderItem {
  _id: any; id?: string; productId: any; sellerId: any; productName: string; productImageUrl?: string | null;
  quantity: number; unitPrice: number; totalPrice: number; selectedVariants?: Record<string, string>;
  status: OrderStatus; trackingNumber?: string; trackingUrl?: string;
  shippedAt?: Date; deliveredAt?: Date; cancelledAt?: Date; createdAt: Date;
  product?: any; seller?: any;
}
export interface IOrder extends Document {
  orderNumber: string; userId: any; addressId?: any;
  address: { fullName: string; phone: string; line1: string; line2?: string; city: string; state: string; pinCode: string; country: string };
  status: OrderStatus; subtotal: number; shippingCharge: number; discount: number; total: number;
  couponCode?: string | null; notes?: string; items: IOrderItem[];
  createdAt: Date; updatedAt: Date; payment?: any; user?: any;
}

// Items are snapshots (name/price at purchase time) embedded in the order.
const orderItemSchema = makeSubSchema(
  {
    productId: ref('Product', { required: true }),
    sellerId: ref('SellerProfile', { required: true, index: true }),
    productName: { type: String, required: true },
    productImageUrl: String,
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    totalPrice: { type: Number, required: true, min: 0 },
    selectedVariants: { type: Object, default: undefined },
    status: { type: String, enum: values(OrderStatus), default: OrderStatus.PENDING },
    trackingNumber: String,
    trackingUrl: String,
    shippedAt: Date,
    deliveredAt: Date,
    cancelledAt: Date,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
orderItemSchema.virtual('product', { ref: 'Product', localField: 'productId', foreignField: '_id', justOne: true });
orderItemSchema.virtual('seller', { ref: 'SellerProfile', localField: 'sellerId', foreignField: '_id', justOne: true });

// Delivery address snapshot: editing/deleting a saved address never changes past orders.
const addressSnapshotSchema = makeSubSchema(
  {
    fullName: String, phone: String, line1: String, line2: String,
    city: String, state: String, pinCode: String, country: { type: String, default: 'India' },
  },
  { _id: false }
);

const orderSchema = makeSchema({
  orderNumber: { type: String, required: true, unique: true },
  userId: ref('User', { required: true, index: true }),
  addressId: ref('Address'),
  address: { type: addressSnapshotSchema, required: true },
  status: { type: String, enum: values(OrderStatus), default: OrderStatus.PENDING, index: true },
  subtotal: { type: Number, required: true, min: 0 },
  shippingCharge: { type: Number, default: 0, min: 0 },
  discount: { type: Number, default: 0, min: 0 },
  total: { type: Number, required: true, min: 0 },
  couponCode: { type: String, default: null },
  notes: String,
  items: { type: [orderItemSchema], default: [] },
});
orderSchema.index({ createdAt: -1 });
orderSchema.index({ 'items.sellerId': 1, createdAt: -1 });

orderSchema.virtual('payment', { ref: 'Payment', localField: '_id', foreignField: 'orderId', justOne: true });
orderSchema.virtual('user', { ref: 'User', localField: 'userId', foreignField: '_id', justOne: true });

export const Order = model<IOrder>('Order', orderSchema);
