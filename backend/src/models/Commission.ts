import { model, Document, Schema } from 'mongoose';
import { makeSchema, ref } from './schema';

export interface ICommission extends Document {
  orderId: any; orderItemId: any; sellerId: any; orderNumber: string; productName: string; quantity: number;
  grossAmount: number; commissionRate: number; commissionAmount: number; netAmount: number; createdAt: Date;
}

const commissionSchema = makeSchema(
  {
    orderId: ref('Order', { required: true, index: true }),
    orderItemId: { type: Schema.Types.ObjectId, required: true, unique: true }, // _id of the embedded order item
    sellerId: ref('SellerProfile', { required: true, index: true }),
    // light snapshot so earnings pages need no joins
    orderNumber: String,
    productName: String,
    quantity: Number,
    grossAmount: { type: Number, required: true },
    commissionRate: { type: Number, required: true },
    commissionAmount: { type: Number, required: true },
    netAmount: { type: Number, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const Commission = model<ICommission>('Commission', commissionSchema);
