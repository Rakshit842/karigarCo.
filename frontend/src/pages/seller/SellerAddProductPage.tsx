import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import api from '../../services/api';
import { productService } from '../../services/product.service';
import toast from 'react-hot-toast';
import { ArrowLeft, ImagePlus, X } from 'lucide-react';

const MAX_PRODUCT_IMAGES = 8;
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

const schema = z.object({
  name: z.string().min(3),
  description: z.string().min(20),
  shortDescription: z.string().max(300).optional(),
  categoryId: z.string().min(1, 'Select a category'),
  price: z.number({ coerce: true }).positive(),
  comparePrice: z.number({ coerce: true }).positive().optional(),
  materials: z.string().optional(),
  dimensions: z.string().optional(),
  craftOrigin: z.string().optional(),
  stock: z.number({ coerce: true }).int().min(0).optional(),
  isMadeToOrder: z.boolean().optional(),
  processingDays: z.number({ coerce: true }).int().optional(),
});

export default function SellerAddProductPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [images, setImages] = useState<File[]>([]);
  const imagePreviews = useMemo(() => images.map((image) => URL.createObjectURL(image)), [images]);

  useEffect(() => () => imagePreviews.forEach((url) => URL.revokeObjectURL(url)), [imagePreviews]);

  const { data: categoriesData } = useQuery({
    queryKey: ['categories'],
    queryFn: () => api.get('/categories').then((r) => r.data.data.categories),
  });

  const { register, handleSubmit, formState: { errors } } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
  });

  const createMutation = useMutation({
    mutationFn: async (data: z.infer<typeof schema>) => {
      const uploadedImages: Awaited<ReturnType<typeof productService.uploadImage>>[] = [];

      try {
        const uploadResults = await Promise.allSettled(images.map((image) => productService.uploadImage(image)));
        for (const result of uploadResults) {
          if (result.status === 'fulfilled') uploadedImages.push(result.value);
        }

        const failedUpload = uploadResults.find((result) => result.status === 'rejected');
        if (failedUpload?.status === 'rejected') throw failedUpload.reason;

        return await productService.create({
          ...data,
          images: uploadedImages.map((image, index) => ({
            ...image,
            altText: `${data.name} - image ${index + 1}`,
          })),
        });
      } catch (error) {
        const cleanupResults = await Promise.allSettled(
          uploadedImages.map((image) => productService.deleteUploadedImage(image.publicId))
        );
        if (cleanupResults.some((result) => result.status === 'rejected')) {
          toast.error('Some uploaded photos could not be removed. Please contact support if this persists.');
        }
        throw error;
      }
    },
    onSuccess: (product) => {
      queryClient.invalidateQueries({ queryKey: ['seller-products'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      toast.success('Product submitted with photos for approval.');
      navigate('/seller/products');
    },
    onError: (error: unknown) => {
      const message = axios.isAxiosError(error)
        ? error.response?.data?.message || 'Could not create product'
        : error instanceof Error ? error.message : 'Could not create product';
      toast.error(message);
    },
  });

  const handleImageSelection = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = '';
    const validImages = selected.filter(
      (image) => image.type.startsWith('image/') && image.size <= MAX_IMAGE_SIZE_BYTES
    );

    if (validImages.length !== selected.length) {
      toast.error('Choose image files no larger than 5 MB each.');
    }

    const remainingSlots = MAX_PRODUCT_IMAGES - images.length;
    if (validImages.length > remainingSlots) {
      toast.error(`You can add up to ${MAX_PRODUCT_IMAGES} product photos.`);
    }
    if (remainingSlots > 0) {
      setImages((current) => [...current, ...validImages.slice(0, remainingSlots)]);
    }
  };

  const handleSubmitProduct = (data: z.infer<typeof schema>) => {
    if (!images.length) {
      toast.error('Add at least one product photo.');
      return;
    }
    createMutation.mutate(data);
  };

  return (
    <div className="max-w-2xl">
      <div className="flex items-center gap-3 mb-6">
        <button onClick={() => navigate(-1)} className="text-earth-500 hover:text-forest-600">
          <ArrowLeft size={20} />
        </button>
        <h1 className="font-serif text-2xl font-bold text-earth-700">Add New Product</h1>
      </div>

      <form onSubmit={handleSubmit(handleSubmitProduct)} className="card p-6 space-y-5">
        <div>
          <label className="block text-sm font-medium text-earth-700 mb-1.5">Product Name *</label>
          <input {...register('name')} className="input-field" placeholder="e.g. Blue Pottery Vase" />
          {errors.name && <p className="text-xs text-red-500 mt-1">{errors.name.message as string}</p>}
        </div>

        <div>
          <label className="block text-sm font-medium text-earth-700 mb-1.5">Category *</label>
          <select {...register('categoryId')} className="input-field">
            <option value="">Select category</option>
            {categoriesData?.map((c: any) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          {errors.categoryId && <p className="text-xs text-red-500 mt-1">{errors.categoryId.message as string}</p>}
        </div>

        <div>
          <label className="block text-sm font-medium text-earth-700 mb-1.5">Product Photos *</label>
          <p className="text-xs text-earth-500 mb-3">Add up to {MAX_PRODUCT_IMAGES} photos. The first photo will be the main image shown in the shop. Maximum 5 MB per photo.</p>
          <label className="flex items-center justify-center gap-2 min-h-24 border-2 border-dashed border-earth-200 rounded-lg text-sm text-earth-600 hover:border-forest-400 hover:text-forest-600 cursor-pointer transition-colors">
            <ImagePlus size={20} />
            <span>Choose product photos</span>
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={handleImageSelection}
              className="sr-only"
            />
          </label>
          {images.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
              {imagePreviews.map((preview, index) => (
                <div key={`${images[index].name}-${index}`} className="relative aspect-square rounded-lg overflow-hidden bg-cream-100">
                  <img src={preview} alt={`Product photo ${index + 1}`} className="w-full h-full object-cover" />
                  {index === 0 && (
                    <span className="absolute bottom-2 left-2 bg-white/90 rounded px-2 py-1 text-[11px] text-earth-700">
                      Main photo
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setImages((current) => current.filter((_, imageIndex) => imageIndex !== index))}
                    aria-label={`Remove photo ${index + 1}`}
                    className="absolute top-2 right-2 w-7 h-7 rounded-full bg-white/90 text-earth-700 flex items-center justify-center hover:bg-white"
                  >
                    <X size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-earth-700 mb-1.5">Price (₹) *</label>
            <input {...register('price')} type="number" step="0.01" className="input-field" placeholder="1500" />
            {errors.price && <p className="text-xs text-red-500 mt-1">{errors.price.message as string}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-earth-700 mb-1.5">Compare Price (₹)</label>
            <input {...register('comparePrice')} type="number" step="0.01" className="input-field" placeholder="2000" />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-earth-700 mb-1.5">Short Description</label>
          <input {...register('shortDescription')} className="input-field" placeholder="One-line summary (max 300 chars)" />
        </div>

        <div>
          <label className="block text-sm font-medium text-earth-700 mb-1.5">Full Description *</label>
          <textarea {...register('description')} rows={5} className="input-field resize-none" placeholder="Describe your product — materials, technique, story, usage..." />
          {errors.description && <p className="text-xs text-red-500 mt-1">{errors.description.message as string}</p>}
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-earth-700 mb-1.5">Materials</label>
            <input {...register('materials')} className="input-field" placeholder="e.g. Shisham wood, beeswax" />
          </div>
          <div>
            <label className="block text-sm font-medium text-earth-700 mb-1.5">Dimensions</label>
            <input {...register('dimensions')} className="input-field" placeholder="e.g. 25cm H × 15cm W" />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-earth-700 mb-1.5">Craft Origin</label>
            <input {...register('craftOrigin')} className="input-field" placeholder="e.g. Jaipur, Rajasthan" />
          </div>
          <div>
            <label className="block text-sm font-medium text-earth-700 mb-1.5">Initial Stock</label>
            <input {...register('stock')} type="number" className="input-field" placeholder="10" />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input {...register('isMadeToOrder')} type="checkbox" id="mto" className="rounded" />
          <label htmlFor="mto" className="text-sm text-earth-700">This is a made-to-order product</label>
        </div>

        <p className="text-xs text-earth-500 bg-cream-100 p-3 rounded-lg">
          Your product and photos will be reviewed by the KarigarCo. team before appearing in the shop.
        </p>

        <div className="flex gap-3">
          <button type="submit" disabled={createMutation.isPending} className="btn-primary flex-1">
            {createMutation.isPending ? 'Uploading and submitting...' : 'Submit for Approval'}
          </button>
          <button type="button" onClick={() => navigate('/seller/products')} className="btn-secondary px-6">Cancel</button>
        </div>
      </form>
    </div>
  );
}
