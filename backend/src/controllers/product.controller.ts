import { Response } from 'express';
import { z } from 'zod';
import { Product, Category, SellerProfile, Review, ProductStatus, SellerStatus } from '../models';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { AuthRequest } from '../middleware/auth.middleware';
import { slugify, getPaginationParams, paginationMeta } from '../utils/helpers';
import { productJSON, escapeRegex } from '../utils/serializers';

const variantSchema = z.object({
  name: z.string().min(1).max(40),
  options: z.array(z.string().min(1).max(40)).min(1).max(30),
});

export const createProductSchema = z.object({
  name: z.string().min(3).max(200),
  description: z.string().min(20),
  shortDescription: z.string().max(300).optional(),
  categoryId: z.string(),
  price: z.number().positive(),
  comparePrice: z.number().positive().optional(),
  sku: z.string().optional(),
  materials: z.string().optional(),
  dimensions: z.string().optional(),
  weight: z.number().optional(),
  craftOrigin: z.string().optional(),
  tags: z.array(z.string()).optional(),
  variants: z.array(variantSchema).optional(),
  isMadeToOrder: z.boolean().optional(),
  processingDays: z.number().int().optional(),
  stock: z.number().int().min(0).optional(),
});

export const updateProductSchema = createProductSchema.partial();

/** Slug from the product name; appends a timestamp if another product already uses it. */
export const buildUniqueSlug = async (name: string, excludeId?: string): Promise<string> => {
  let slug = slugify(name) || `product-${Date.now()}`;
  const filter: Record<string, unknown> = { slug };
  if (excludeId) filter._id = { $ne: excludeId };
  if (await Product.exists(filter)) slug = `${slug}-${Date.now()}`;
  return slug;
};

const assertCategory = async (categoryId: string) => {
  const ok = await Category.exists({ _id: categoryId });
  if (!ok) throw new AppError('Category not found', 400);
};

// Public: list published products
export const listProducts = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { page, limit, skip } = getPaginationParams(req.query);
  const { search, categoryId, categorySlug, minPrice, maxPrice, sellerId, sort, featured, inStock } = req.query;

  const where: Record<string, any> = { status: ProductStatus.PUBLISHED };
  if (search) {
    const rx = new RegExp(escapeRegex(String(search)), 'i');
    where.$or = [{ name: rx }, { description: rx }, { tags: rx }];
  }

  if (categoryId || categorySlug) {
    let cat: any = null;
    if (categoryId) cat = await Category.findById(String(categoryId)).select('_id');
    else cat = await Category.findOne({ slug: String(categorySlug) }).select('_id');
    if (!cat) {
      return res.json({ success: true, data: { products: [], meta: paginationMeta(0, page, limit) } });
    }
    const children = await Category.find({ parentId: cat._id }).select('_id');
    where.categoryId = { $in: [cat._id, ...children.map((c) => c._id)] };
  }
  if (sellerId) where.sellerId = String(sellerId);
  if (featured === 'true') where.isFeatured = true;
  if (inStock === 'true') where['inventory.quantity'] = { $gt: 0 };
  if (minPrice || maxPrice) {
    where.price = {
      ...(minPrice && { $gte: parseFloat(String(minPrice)) }),
      ...(maxPrice && { $lte: parseFloat(String(maxPrice)) }),
    };
  }

  let sortBy: Record<string, 1 | -1> = { createdAt: -1 };
  if (sort === 'price_asc') sortBy = { price: 1 };
  else if (sort === 'price_desc') sortBy = { price: -1 };

  const [products, total] = await Promise.all([
    Product.find(where)
      .populate('seller', 'shopName slug isVerified')
      .populate('category', 'name slug')
      .populate('reviews', 'rating')
      .sort(sortBy)
      .skip(skip)
      .limit(limit),
    Product.countDocuments(where),
  ]);

  res.json({
    success: true,
    data: {
      products: products.map((p) => productJSON(p, { primaryOnly: true, withRating: true })),
      meta: paginationMeta(total, page, limit),
    },
  });
});

// Public: get single product
export const getProduct = asyncHandler(async (req: AuthRequest, res: Response) => {
  const product = await Product.findOne({ slug: req.params.slug })
    .populate('seller', 'shopName slug description artisanStory craftSpecialization isVerified city state logoUrl')
    .populate('category');

  if (!product || product.status !== ProductStatus.PUBLISHED) {
    throw new AppError('Product not found', 404);
  }

  const allReviews = await Review.find({ productId: product._id })
    .populate('user', 'firstName lastName avatarUrl')
    .sort({ createdAt: -1 });

  const json = productJSON(product, { withRating: false });
  json.reviews = allReviews.slice(0, 20).map((r) => r.toJSON());
  const n = allReviews.length;
  json.avgRating = n ? (allReviews.reduce((a, r) => a + r.rating, 0) / n).toFixed(1) : null;
  json.reviewCount = n;

  const relatedDocs = await Product.find({
    categoryId: product.categoryId,
    status: ProductStatus.PUBLISHED,
    _id: { $ne: product._id },
  })
    .populate('seller', 'shopName slug')
    .limit(6);

  res.json({
    success: true,
    data: { product: json, related: relatedDocs.map((p) => productJSON(p, { primaryOnly: true })) },
  });
});

// Seller: create product
export const createProduct = asyncHandler(async (req: AuthRequest, res: Response) => {
  const sellerId = req.user!.sellerId;
  if (!sellerId) throw new AppError('Seller profile not found', 404);

  const seller = await SellerProfile.findById(sellerId);
  if (!seller || seller.status !== SellerStatus.APPROVED) {
    throw new AppError('Seller account not approved', 403);
  }

  const { stock, ...data } = createProductSchema.parse(req.body);
  await assertCategory(data.categoryId);
  const slug = await buildUniqueSlug(data.name);

  const product = await Product.create({
    ...data,
    slug,
    sellerId,
    status: ProductStatus.PENDING_APPROVAL,
    inventory: { quantity: stock || 0, reservedQuantity: 0, lowStockAlert: 5 },
  });

  res.status(201).json({ success: true, data: { product } });
});

// Seller: update product (goes back to review)
export const updateProduct = asyncHandler(async (req: AuthRequest, res: Response) => {
  const sellerId = req.user!.sellerId;
  if (!sellerId) throw new AppError('Seller profile not found', 404);

  const product = await Product.findOne({ _id: req.params.id, sellerId });
  if (!product) throw new AppError('Product not found', 404);

  const { stock, ...data } = updateProductSchema.parse(req.body);
  if (data.categoryId) await assertCategory(data.categoryId);

  const update: Record<string, any> = { ...data, status: ProductStatus.PENDING_APPROVAL };
  if (data.name) update.slug = await buildUniqueSlug(data.name, String(product._id));
  if (stock !== undefined) update['inventory.quantity'] = stock;

  const updated = await Product.findByIdAndUpdate(product._id, { $set: update }, { new: true, runValidators: true });
  res.json({ success: true, data: { product: updated } });
});

// Seller: delete product (archive - keeps order history intact)
export const deleteProduct = asyncHandler(async (req: AuthRequest, res: Response) => {
  const sellerId = req.user!.sellerId;
  if (!sellerId) throw new AppError('Seller profile not found', 404);

  const product = await Product.findOne({ _id: req.params.id, sellerId });
  if (!product) throw new AppError('Product not found', 404);

  product.status = ProductStatus.ARCHIVED;
  await product.save();
  res.json({ success: true, message: 'Product archived' });
});

// Seller: add product image (first image becomes primary)
export const addProductImage = asyncHandler(async (req: AuthRequest, res: Response) => {
  const sellerId = req.user!.sellerId;
  if (!sellerId) throw new AppError('Seller profile not found', 404);

  const product = await Product.findOne({ _id: req.params.productId, sellerId });
  if (!product) throw new AppError('Product not found', 404);

  const { url, publicId, altText, isPrimary } = z
    .object({
      url: z.string().url(),
      publicId: z.string().optional(),
      altText: z.string().optional(),
      isPrimary: z.boolean().optional(),
    })
    .parse(req.body);

  const makePrimary = !!isPrimary || product.images.length === 0;
  if (makePrimary) product.images.forEach((i) => { i.isPrimary = false; });

  product.images.push({ url, publicId, altText, isPrimary: makePrimary, sortOrder: product.images.length } as any);
  await product.save();

  const image = product.images[product.images.length - 1];
  res.status(201).json({ success: true, data: { image } });
});

// Seller: delete product image
export const deleteProductImage = asyncHandler(async (req: AuthRequest, res: Response) => {
  const sellerId = req.user!.sellerId;
  if (!sellerId) throw new AppError('Seller profile not found', 404);

  const product = await Product.findOne({ 'images._id': req.params.imageId, sellerId });
  if (!product) throw new AppError('Image not found', 404);

  const removed = product.images.find((i) => String(i._id) === req.params.imageId);
  product.images = product.images.filter((i) => String(i._id) !== req.params.imageId) as any;
  if (removed?.isPrimary && product.images.length) product.images[0].isPrimary = true;
  await product.save();

  res.json({ success: true, message: 'Image deleted' });
});
