import { model, Document } from 'mongoose';
import { makeSchema, makeSubSchema, ref } from './schema';
import { SellerStatus, values } from './enums';

export interface ISellerProfile extends Document {
  userId: any;
  shopName: string;
  slug: string;
  description?: string;
  artisanStory?: string;
  craftSpecialization?: string;
  logoUrl?: string;
  coverImageUrl?: string;
  phone?: string;
  businessAddress?: string;
  city?: string;
  state?: string;
  pinCode?: string;
  status: SellerStatus;
  isVerified: boolean;
  commissionRate: number;
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankIFSC?: string;
  upiId?: string;
  socialLinks?: Record<string, string>;
  rejectionReason?: string;
  approvedAt?: Date;
  verificationDocs: Array<{ docType: string; docUrl: string; uploadedAt: Date }>;
  user?: any;
  createdAt: Date;
}

const verificationDocSchema = makeSubSchema({
  docType: { type: String, required: true },
  docUrl: { type: String, required: true },
  uploadedAt: { type: Date, default: Date.now },
});

const sellerProfileSchema = makeSchema({
  userId: ref('User', { required: true, unique: true }),
  shopName: { type: String, required: true, unique: true, trim: true },
  slug: { type: String, required: true, unique: true },
  description: String,
  artisanStory: String,
  craftSpecialization: String,
  logoUrl: String,
  coverImageUrl: String,
  phone: String,
  businessAddress: String,
  city: String,
  state: String,
  pinCode: String,
  status: { type: String, enum: values(SellerStatus), default: SellerStatus.PENDING, index: true },
  isVerified: { type: Boolean, default: false },
  commissionRate: { type: Number, default: 10, min: 0, max: 100 },
  bankAccountName: String,
  bankAccountNumber: String,
  bankIFSC: String,
  upiId: String,
  socialLinks: { type: Object },
  rejectionReason: String,
  approvedAt: Date,
  verificationDocs: [verificationDocSchema],
});

sellerProfileSchema.virtual('user', {
  ref: 'User', localField: 'userId', foreignField: '_id', justOne: true,
});

export const SellerProfile = model<ISellerProfile>('SellerProfile', sellerProfileSchema);
