import { model, Types, Document } from 'mongoose';
import { makeSchema } from './schema';
import { UserRole, values } from './enums';

export interface IUser extends Document {
  email: string;
  passwordHash: string;
  role: UserRole;
  firstName: string;
  lastName: string;
  phone?: string;
  avatarUrl?: string;
  isEmailVerified: boolean;
  emailVerifyToken?: string | null;
  passwordResetToken?: string | null;
  passwordResetExpiry?: Date | null;
  isActive: boolean;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
  sellerProfile?: any;
}

const userSchema = makeSchema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: values(UserRole), default: UserRole.CUSTOMER, index: true },
  firstName: { type: String, required: true, trim: true, maxlength: 50 },
  lastName: { type: String, required: true, trim: true, maxlength: 50 },
  phone: String,
  avatarUrl: String,
  isEmailVerified: { type: Boolean, default: false },
  emailVerifyToken: { type: String, select: false },
  passwordResetToken: { type: String, select: false },
  passwordResetExpiry: { type: Date, select: false },
  isActive: { type: Boolean, default: true },
  lastLoginAt: Date,
});

// A user has at most one seller profile (virtual populate keeps the old `user.sellerProfile` shape)
userSchema.virtual('sellerProfile', {
  ref: 'SellerProfile', localField: '_id', foreignField: 'userId', justOne: true,
});

export const User = model<IUser>('User', userSchema);
export type UserId = Types.ObjectId;
