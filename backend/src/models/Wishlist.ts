import { model, Document } from 'mongoose';
import { makeSchema, makeSubSchema, ref } from './schema';

export interface IWishlist extends Document {
  userId: any; items: Array<{ _id: any; productId: any; createdAt: Date; product?: any }>;
}

const wishlistItemSchema = makeSubSchema(
  { productId: ref('Product', { required: true }) },
  { timestamps: { createdAt: true, updatedAt: false } }
);
wishlistItemSchema.virtual('product', { ref: 'Product', localField: 'productId', foreignField: '_id', justOne: true });

const wishlistSchema = makeSchema({
  userId: ref('User', { required: true, unique: true }),
  items: { type: [wishlistItemSchema], default: [] },
});

export const Wishlist = model<IWishlist>('Wishlist', wishlistSchema);
