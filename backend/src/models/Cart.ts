import { model, Document } from 'mongoose';
import { makeSchema, makeSubSchema, ref } from './schema';

export interface ICartItem {
  _id: any; id?: string; productId: any; quantity: number; selectedVariants?: Record<string, string>; product?: any;
}
export interface ICart extends Document { userId: any; items: ICartItem[] }

const cartItemSchema = makeSubSchema(
  {
    productId: ref('Product', { required: true }),
    quantity: { type: Number, required: true, min: 1, max: 20, default: 1 },
    selectedVariants: { type: Object, default: undefined },
  },
  { timestamps: true }
);
cartItemSchema.virtual('product', { ref: 'Product', localField: 'productId', foreignField: '_id', justOne: true });

// One cart per user, persisted server-side (cart survives logout / device change)
const cartSchema = makeSchema({
  userId: ref('User', { required: true, unique: true }),
  items: { type: [cartItemSchema], default: [] },
});

export const Cart = model<ICart>('Cart', cartSchema);
