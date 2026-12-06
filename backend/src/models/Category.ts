import { model, Document } from 'mongoose';
import { makeSchema, ref } from './schema';

export interface ICategory extends Document {
  name: string; slug: string; description?: string; imageUrl?: string;
  parentId?: any; sortOrder: number; isActive: boolean;
}

const categorySchema = makeSchema({
  name: { type: String, required: true, unique: true, trim: true },
  slug: { type: String, required: true, unique: true },
  description: String,
  imageUrl: String,
  parentId: ref('Category', { default: null, index: true }),
  sortOrder: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
});

categorySchema.virtual('children', {
  ref: 'Category', localField: '_id', foreignField: 'parentId',
});

export const Category = model<ICategory>('Category', categorySchema);
