// Shared enum-like constants (replace the Prisma enums). Used by schemas and controllers.

export const UserRole = { CUSTOMER: 'CUSTOMER', SELLER: 'SELLER', ADMIN: 'ADMIN' } as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const SellerStatus = {
  PENDING: 'PENDING', APPROVED: 'APPROVED', REJECTED: 'REJECTED', SUSPENDED: 'SUSPENDED',
} as const;
export type SellerStatus = (typeof SellerStatus)[keyof typeof SellerStatus];

export const ProductStatus = {
  DRAFT: 'DRAFT', PENDING_APPROVAL: 'PENDING_APPROVAL', PUBLISHED: 'PUBLISHED',
  REJECTED: 'REJECTED', ARCHIVED: 'ARCHIVED', OUT_OF_STOCK: 'OUT_OF_STOCK',
} as const;
export type ProductStatus = (typeof ProductStatus)[keyof typeof ProductStatus];

// Handbook mapping: Placed = PENDING, Confirmed, Shipped, Delivered, Cancelled
// (PROCESSING / RETURN_* / REFUNDED are extra states used by the marketplace flow).
export const OrderStatus = {
  PENDING: 'PENDING', CONFIRMED: 'CONFIRMED', PROCESSING: 'PROCESSING', SHIPPED: 'SHIPPED',
  DELIVERED: 'DELIVERED', CANCELLED: 'CANCELLED', RETURN_REQUESTED: 'RETURN_REQUESTED',
  RETURNED: 'RETURNED', REFUNDED: 'REFUNDED',
} as const;
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

export const PaymentStatus = {
  PENDING: 'PENDING', COMPLETED: 'COMPLETED', FAILED: 'FAILED', REFUNDED: 'REFUNDED',
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

// MOCK = clearly-labelled test payment (no card data is ever collected)
export const PaymentMethod = { RAZORPAY: 'RAZORPAY', COD: 'COD', MOCK: 'MOCK' } as const;
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

export const SettlementStatus = {
  PENDING: 'PENDING', PROCESSING: 'PROCESSING', COMPLETED: 'COMPLETED', FAILED: 'FAILED',
} as const;
export type SettlementStatus = (typeof SettlementStatus)[keyof typeof SettlementStatus];

export const TicketStatus = {
  OPEN: 'OPEN', IN_PROGRESS: 'IN_PROGRESS', RESOLVED: 'RESOLVED', CLOSED: 'CLOSED',
} as const;
export type TicketStatus = (typeof TicketStatus)[keyof typeof TicketStatus];

export const TicketPriority = { LOW: 'LOW', MEDIUM: 'MEDIUM', HIGH: 'HIGH', URGENT: 'URGENT' } as const;
export type TicketPriority = (typeof TicketPriority)[keyof typeof TicketPriority];

export const values = <T extends Record<string, string>>(o: T): string[] => Object.values(o);
