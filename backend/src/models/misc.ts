import { model, Document } from 'mongoose';
import { makeSchema, makeSubSchema, ref } from './schema';
import { SettlementStatus, TicketStatus, TicketPriority, values } from './enums';

// ── Seller settlement (payout) ─────────────────────────────
export interface ISellerSettlement extends Document {
  sellerId: any; amount: number; status: SettlementStatus; periodStart: Date; periodEnd: Date; notes?: string; processedAt?: Date;
}
export const SellerSettlement = model<ISellerSettlement>('SellerSettlement', makeSchema({
  sellerId: ref('SellerProfile', { required: true, index: true }),
  amount: { type: Number, required: true },
  status: { type: String, enum: values(SettlementStatus), default: SettlementStatus.PENDING, index: true },
  periodStart: { type: Date, required: true },
  periodEnd: { type: Date, required: true },
  notes: String,
  processedAt: Date,
}));

// ── Review (one review per user per product) ───────────────
export interface IReview extends Document {
  productId: any; userId: any; rating: number; title?: string; body?: string; isVerified: boolean; user?: any;
}
const reviewSchema = makeSchema({
  productId: ref('Product', { required: true, index: true }),
  userId: ref('User', { required: true, index: true }),
  rating: { type: Number, required: true, min: 1, max: 5 },
  title: { type: String, maxlength: 100 },
  body: { type: String, maxlength: 2000 },
  isVerified: { type: Boolean, default: false },
});
reviewSchema.index({ productId: 1, userId: 1 }, { unique: true });
reviewSchema.virtual('user', { ref: 'User', localField: 'userId', foreignField: '_id', justOne: true });
export const Review = model<IReview>('Review', reviewSchema);

// ── Coupon ─────────────────────────────────────────────────
export interface ICoupon extends Document {
  code: string; description?: string; discountType: 'PERCENTAGE' | 'FIXED'; discountValue: number;
  minOrderAmount?: number; maxDiscount?: number; usageLimit?: number; usageCount: number; isActive: boolean; expiresAt?: Date;
}
export const Coupon = model<ICoupon>('Coupon', makeSchema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true },
  description: String,
  discountType: { type: String, enum: ['PERCENTAGE', 'FIXED'], required: true },
  discountValue: { type: Number, required: true, min: 0 },
  minOrderAmount: Number,
  maxDiscount: Number,
  usageLimit: Number,
  usageCount: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
  expiresAt: Date,
}));

// ── Notification ───────────────────────────────────────────
export interface INotification extends Document {
  userId: any; title: string; message: string; type: string; isRead: boolean; link?: string; createdAt: Date;
}
export const Notification = model<INotification>('Notification', makeSchema(
  {
    userId: ref('User', { required: true, index: true }),
    title: { type: String, required: true },
    message: { type: String, required: true },
    type: { type: String, required: true },
    isRead: { type: Boolean, default: false, index: true },
    link: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
));

// ── Support ticket (messages embedded) ─────────────────────
export interface ISupportTicket extends Document {
  userId: any; sellerId?: any; subject: string; status: TicketStatus; priority: TicketPriority;
  messages: Array<{ _id: any; senderId: any; message: string; createdAt: Date }>; updatedAt: Date;
}
const supportMessageSchema = makeSubSchema(
  { senderId: ref('User', { required: true }), message: { type: String, required: true } },
  { timestamps: { createdAt: true, updatedAt: false } }
);
export const SupportTicket = model<ISupportTicket>('SupportTicket', makeSchema({
  userId: ref('User', { required: true, index: true }),
  sellerId: ref('SellerProfile'),
  subject: { type: String, required: true },
  status: { type: String, enum: values(TicketStatus), default: TicketStatus.OPEN, index: true },
  priority: { type: String, enum: values(TicketPriority), default: TicketPriority.MEDIUM },
  messages: { type: [supportMessageSchema], default: [] },
}));

// ── Newsletter ─────────────────────────────────────────────
export interface INewsletterSubscriber extends Document { email: string; isActive: boolean }
export const NewsletterSubscriber = model<INewsletterSubscriber>('NewsletterSubscriber', makeSchema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: { createdAt: 'subscribedAt', updatedAt: false } }
));

// ── Homepage banner ────────────────────────────────────────
export interface IHomepageBanner extends Document {
  title: string; subtitle?: string; imageUrl: string; ctaText?: string; ctaUrl?: string; sortOrder: number; isActive: boolean;
}
export const HomepageBanner = model<IHomepageBanner>('HomepageBanner', makeSchema({
  title: { type: String, required: true },
  subtitle: String,
  imageUrl: { type: String, required: true },
  ctaText: String,
  ctaUrl: String,
  sortOrder: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
}));

// ── Audit log (who did what, when) ─────────────────────────
export interface IAuditLog extends Document {
  userId: any; action: string; entity: string; entityId?: string; metadata?: any; ipAddress?: string; userAgent?: string; createdAt: Date; user?: any;
}
const auditLogSchema = makeSchema(
  {
    userId: ref('User', { required: true, index: true }),
    action: { type: String, required: true },
    entity: { type: String, required: true, index: true },
    entityId: String,
    metadata: { type: Object },
    ipAddress: String,
    userAgent: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.virtual('user', { ref: 'User', localField: 'userId', foreignField: '_id', justOne: true });
export const AuditLog = model<IAuditLog>('AuditLog', auditLogSchema);
