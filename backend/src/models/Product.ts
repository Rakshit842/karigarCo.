import { model, Document } from 'mongoose';
import { makeSchema, makeSubSchema, ref } from './schema';
import { ProductStatus, values } from './enums';

export interface IProductImage {
  _id: any; id?: string; url: string; publicId?: string; altText?: string; sortOrder: number; isPrimary: boolean;
}
export interface IProduct extends Document {
  sellerId: any; categoryId: any; name: string; slug: string; description: string;
  shortDescription?: string; price: number; comparePrice?: number; sku?: string;
  status: ProductStatus; isFeatured: boolean; isMadeToOrder: boolean; processingDays?: number;
  materials?: string; dimensions?: string; weight?: number; craftOrigin?: string; tags: string[];
  variants: Array<{ name: string; options: string[] }>;
  rejectionReason?: string; approvedAt?: Date;
  images: IProductImage[];
  inventory: { quantity: number; reservedQuantity: number; lowStockAlert: number };
  createdAt: Date; updatedAt: Date;
  seller?: any; category?: any; reviews?: any[];
}

const imageSchema = makeSubSchema({
  url: { type: String, required: true },
  publicId: String,
  altText: String,
  sortOrder: { type: Number, default: 0 },
  isPrimary: { type: Boolean, default: false },
});

// Stock lives inside the product document so "check stock + reserve it" is a single atomic update.
const inventorySchema = makeSubSchema(
  {
    quantity: { type: Number, default: 0, min: 0 },
    reservedQuantity: { type: Number, default: 0, min: 0 },
    lowStockAlert: { type: Number, default: 5, min: 0 },
  },
  { _id: false }
);

// Option groups such as { name: 'Size', options: ['S','M','L'] } or { name: 'Colour', options: [...] }
const variantSchema = makeSubSchema(
  { name: { type: String, required: true, trim: true }, options: { type: [String], default: [] } },
  { _id: false }
);

const productSchema = makeSchema({
  sellerId: ref('SellerProfile', { required: true, index: true }),
  categoryId: ref('Category', { required: true, index: true }),
  name: { type: String, required: true, trim: true, maxlength: 200 },
  slug: { type: String, required: true, unique: true },
  description: { type: String, required: true },
  shortDescription: String,
  price: { type: Number, required: true, min: 0 },
  comparePrice: { type: Number, min: 0 },
  sku: { type: String, unique: true, sparse: true },
  status: { type: String, enum: values(ProductStatus), default: ProductStatus.DRAFT, index: true },
  isFeatured: { type: Boolean, default: false, index: true },
  isMadeToOrder: { type: Boolean, default: false },
  processingDays: Number,
  materials: String,
  dimensions: String,
  weight: Number,
  craftOrigin: String,
  tags: { type: [String], default: [] },
  variants: { type: [variantSchema], default: [] },
  rejectionReason: String,
  approvedAt: Date,
  images: { type: [imageSchema], default: [] },
  inventory: { type: inventorySchema, default: () => ({ quantity: 0, reservedQuantity: 0, lowStockAlert: 5 }) },
});

productSchema.index({ name: 1 });
productSchema.index({ price: 1 });
productSchema.index({ createdAt: -1 });

productSchema.virtual('seller', { ref: 'SellerProfile', localField: 'sellerId', foreignField: '_id', justOne: true });
productSchema.virtual('category', { ref: 'Category', localField: 'categoryId', foreignField: '_id', justOne: true });
productSchema.virtual('reviews', { ref: 'Review', localField: '_id', foreignField: 'productId' });

export const Product = model<IProduct>('Product', productSchema);
