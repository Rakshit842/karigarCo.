import { Response } from 'express';
import { z } from 'zod';
import { Category, Product, ProductStatus } from '../models';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { AuthRequest } from '../middleware/auth.middleware';
import { slugify } from '../utils/helpers';

const categorySchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().optional(),
  imageUrl: z.string().url().optional(),
  parentId: z.string().optional(),
  sortOrder: z.number().int().optional(),
});

export const listCategories = asyncHandler(async (_req: AuthRequest, res: Response) => {
  const [parents, children, counts] = await Promise.all([
    Category.find({ isActive: true, parentId: null }).sort({ sortOrder: 1 }),
    Category.find({ isActive: true, parentId: { $ne: null } }).sort({ sortOrder: 1 }),
    // published product count per category (single query)
    Product.aggregate([
      { $match: { status: ProductStatus.PUBLISHED } },
      { $group: { _id: '$categoryId', count: { $sum: 1 } } },
    ]),
  ]);

  const countById = new Map<string, number>(counts.map((c: any) => [String(c._id), c.count]));

  const categories = parents.map((parent) => {
    const kids = children.filter((c) => String(c.parentId) === String(parent._id));
    // a parent counts its own products plus those of its sub-categories
    const total = [parent, ...kids].reduce((sum, c) => sum + (countById.get(String(c._id)) || 0), 0);
    const json: any = parent.toJSON();
    json.children = kids.map((k) => k.toJSON());
    json._count = { products: total };
    return json;
  });

  res.json({ success: true, data: { categories } });
});

export const getCategory = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { slug } = req.params;
  const category = await Category.findOne({ slug }).populate({
    path: 'children',
    match: { isActive: true },
  });
  if (!category) throw new AppError('Category not found', 404);
  res.json({ success: true, data: { category } });
});

export const createCategory = asyncHandler(async (req: AuthRequest, res: Response) => {
  const data = categorySchema.parse(req.body);
  const slug = slugify(data.name);

  const conflict = await Category.findOne({ $or: [{ slug }, { name: data.name }] }).select('_id');
  if (conflict) throw new AppError('Category already exists', 409);

  if (data.parentId) {
    const parent = await Category.findById(data.parentId).select('_id');
    if (!parent) throw new AppError('Parent category not found', 404);
  }

  const category = await Category.create({ ...data, slug });
  res.status(201).json({ success: true, data: { category } });
});

export const updateCategory = asyncHandler(async (req: AuthRequest, res: Response) => {
  const data = categorySchema.partial().parse(req.body);

  const category = await Category.findById(req.params.id);
  if (!category) throw new AppError('Category not found', 404);

  if (data.name && data.name !== category.name) {
    const slug = slugify(data.name);
    const conflict = await Category.findOne({
      _id: { $ne: category._id },
      $or: [{ slug }, { name: data.name }],
    }).select('_id');
    if (conflict) throw new AppError('Category already exists', 409);
    category.slug = slug;
  }

  category.set(data);
  await category.save();
  res.json({ success: true, data: { category } });
});

export const deleteCategory = asyncHandler(async (req: AuthRequest, res: Response) => {
  const category = await Category.findByIdAndUpdate(req.params.id, { isActive: false });
  if (!category) throw new AppError('Category not found', 404);
  res.json({ success: true, message: 'Category deactivated' });
});
