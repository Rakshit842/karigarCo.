import { model, Document } from 'mongoose';
import { makeSchema, ref } from './schema';

export interface IAddress extends Document {
  userId: any; fullName: string; phone: string; line1: string; line2?: string; city: string;
  state: string; pinCode: string; country: string; isDefault: boolean;
}

export const addressFields = {
  fullName: { type: String, required: true, trim: true },
  phone: { type: String, required: true },
  line1: { type: String, required: true, trim: true },
  line2: String,
  city: { type: String, required: true, trim: true },
  state: { type: String, required: true, trim: true },
  pinCode: { type: String, required: true, match: /^\d{6}$/ },
  country: { type: String, default: 'India' },
};

const addressSchema = makeSchema({
  userId: ref('User', { required: true, index: true }),
  ...addressFields,
  isDefault: { type: Boolean, default: false },
});

export const Address = model<IAddress>('Address', addressSchema);
