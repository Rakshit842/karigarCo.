/**
 * Seed demo data (handbook: "seed/demo data" + "demo credentials for each role").
 *   npm run db:seed          -> idempotent: creates anything missing
 *   npm run db:reset         -> drops all KarigarCo collections first, then seeds
 */
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../config/database';
import {
  User, SellerProfile, Category, Product, Address, Order, Payment, Commission, Coupon, HomepageBanner, Review,
  UserRole, SellerStatus, ProductStatus, OrderStatus, PaymentStatus, PaymentMethod,
} from '../models';
import { generateOrderNumber } from '../utils/helpers';
import data from './data.json';

const DEMO = {
  admin: { email: 'admin@karigarco.in', password: 'Admin@123456' },
  seller1: { email: 'meera.pottery@karigarco.in', password: 'Seller@123456' },
  seller2: { email: 'raju.woodcraft@karigarco.in', password: 'Seller@123456' },
  customer: { email: 'priya@example.com', password: 'Customer@123' },
};

async function upsertUser(email: string, password: string, firstName: string, lastName: string, role: UserRole) {
  let user = await User.findOne({ email });
  if (!user) {
    user = await User.create({
      email, passwordHash: await bcrypt.hash(password, 12), firstName, lastName, role,
      isEmailVerified: true, isActive: true,
    });
  }
  return user;
}

async function main() {
  await connectDB();
  if (process.argv.includes('--reset')) {
    console.log('🧹 Dropping existing data...');
    await mongoose.connection.dropDatabase();
    await mongoose.connection.syncIndexes();
  }
  console.log('🌱 Seeding KarigarCo. database (MongoDB)...');

  // ── Categories ─────────────────────────────────────────────
  const cats: Record<string, any> = {};
  for (const c of data.categories) {
    cats[c.slug] = (await Category.findOne({ slug: c.slug })) || (await Category.create(c));
  }
  console.log(`✅ ${data.categories.length} categories`);

  // ── Users ──────────────────────────────────────────────────
  const admin = await upsertUser(DEMO.admin.email, DEMO.admin.password, 'Admin', 'KarigarCo.', UserRole.ADMIN);
  const s1User = await upsertUser(DEMO.seller1.email, DEMO.seller1.password, 'Meera', 'Sharma', UserRole.SELLER);
  const s2User = await upsertUser(DEMO.seller2.email, DEMO.seller2.password, 'Raju', 'Verma', UserRole.SELLER);
  const customer = await upsertUser(DEMO.customer.email, DEMO.customer.password, 'Priya', 'Nair', UserRole.CUSTOMER);

  const sellerDocs: any[] = [];
  for (const [i, u] of [s1User, s2User].entries()) {
    const sd = data.sellers[i] as any;
    sellerDocs.push(
      (await SellerProfile.findOne({ userId: u._id })) ||
        (await SellerProfile.create({ ...sd, userId: u._id, status: SellerStatus.APPROVED, approvedAt: new Date() }))
    );
  }
  console.log('✅ Admin, 2 sellers, 1 customer');

  // ── Products (embedded images + inventory) ─────────────────
  const variantDemo: Record<string, Array<{ name: string; options: string[] }>> = {
    'ceramic-chai-cup-set': [{ name: 'Colour', options: ['Earthy Brown', 'Ocean Blue', 'Sage Green'] }],
    'hand-carved-wooden-fruit-bowl': [{ name: 'Size', options: ['Medium', 'Large'] }],
    'blue-pottery-vase-jaipur': [{ name: 'Colour', options: ['Cobalt Blue', 'Turquoise'] }],
  };
  const products: Record<string, any> = {};
  for (const [key, seller, qty, low] of [
    ['seller1', sellerDocs[0], 15, 3],
    ['seller2', sellerDocs[1], 10, 2],
  ] as const) {
    for (const p of (data.products as any)[key]) {
      const { imageUrl, categorySlug, ...fields } = p;
      let doc = await Product.findOne({ slug: fields.slug });
      if (!doc) {
        doc = await Product.create({
          ...fields,
          categoryId: cats[categorySlug]._id,
          sellerId: seller._id,
          status: ProductStatus.PUBLISHED,
          approvedAt: new Date(),
          isFeatured: true,
          variants: variantDemo[fields.slug] || [],
          images: [{ url: imageUrl, isPrimary: true, sortOrder: 0, altText: fields.name }],
          inventory: { quantity: qty, reservedQuantity: 0, lowStockAlert: low },
        });
      }
      products[fields.slug] = doc;
    }
  }
  console.log(`✅ ${Object.keys(products).length} products`);

  // ── Coupon + banner ────────────────────────────────────────
  await Coupon.updateOne(
    { code: 'WELCOME10' },
    { $setOnInsert: { code: 'WELCOME10', description: '10% off on your first order', discountType: 'PERCENTAGE', discountValue: 10, minOrderAmount: 500, maxDiscount: 300, isActive: true } },
    { upsert: true }
  );
  if (!(await HomepageBanner.exists({ title: 'Tradition, Crafted for Today.' }))) {
    await HomepageBanner.create({
      title: 'Tradition, Crafted for Today.',
      subtitle: "Discover India's finest handmade products from artisans who have perfected their craft over generations.",
      imageUrl: 'https://images.unsplash.com/photo-1558618666-fcd25c85cd64?w=1920',
      ctaText: 'Explore Collection', ctaUrl: '/shop', sortOrder: 1, isActive: true,
    });
  }
  console.log('✅ Coupon WELCOME10 + banner');

  // ── Demo address + two demo orders (so every dashboard has data) ──
  let address = await Address.findOne({ userId: customer._id });
  if (!address) {
    address = await Address.create({
      userId: customer._id, fullName: 'Priya Nair', phone: '9876501234', line1: '14, MG Road, Indiranagar',
      city: 'Bengaluru', state: 'Karnataka', pinCode: '560038', isDefault: true,
    });
  }

  if (!(await Order.exists({ userId: customer._id }))) {
    const mk = async (slug: string, qty: number, status: OrderStatus, payStatus: PaymentStatus, method: PaymentMethod) => {
      const p = products[slug];
      const seller = sellerDocs.find((s) => String(s._id) === String(p.sellerId));
      const unit = p.price, total = unit * qty;
      const ship = total >= 999 ? 0 : 99;
      const itemId = new mongoose.Types.ObjectId();
      const order = await Order.create({
        orderNumber: generateOrderNumber(), userId: customer._id, addressId: address!._id,
        address: {
          fullName: address!.fullName, phone: address!.phone, line1: address!.line1, line2: address!.line2,
          city: address!.city, state: address!.state, pinCode: address!.pinCode, country: address!.country,
        },
        status, subtotal: total, shippingCharge: ship, discount: 0, total: total + ship,
        items: [{
          _id: itemId, productId: p._id, sellerId: seller._id, productName: p.name,
          productImageUrl: p.images[0]?.url, quantity: qty, unitPrice: unit, totalPrice: total, status,
          ...(status === OrderStatus.DELIVERED ? { shippedAt: new Date(), deliveredAt: new Date() } : {}),
        }],
      });
      await Payment.create({
        orderId: order._id, amount: order.total, method, status: payStatus,
        gatewayPaymentId: payStatus === PaymentStatus.COMPLETED ? 'MOCK-SEED' : undefined,
      });
      const rate = seller.commissionRate ?? 10;
      await Commission.create({
        orderId: order._id, orderItemId: itemId, sellerId: seller._id, orderNumber: order.orderNumber,
        productName: p.name, quantity: qty, grossAmount: total, commissionRate: rate,
        commissionAmount: +(total * rate / 100).toFixed(2), netAmount: +(total - total * rate / 100).toFixed(2),
      });
      await Product.updateOne({ _id: p._id }, { $inc: { 'inventory.quantity': -qty } }); // paid -> stock committed
      return order;
    };
    await mk('blue-pottery-vase-jaipur', 1, OrderStatus.DELIVERED, PaymentStatus.COMPLETED, PaymentMethod.MOCK);
    await mk('bastar-tribal-owl-sculpture', 1, OrderStatus.CONFIRMED, PaymentStatus.COMPLETED, PaymentMethod.MOCK);
    await Review.updateOne(
      { productId: products['blue-pottery-vase-jaipur']._id, userId: customer._id },
      { $setOnInsert: { rating: 5, title: 'Beautiful craftsmanship', body: 'Arrived well packed — the hand-painted detail is lovely.', isVerified: true } },
      { upsert: true }
    );
    console.log('✅ Demo address, 2 orders (1 delivered, 1 confirmed), 1 review');
  }

  void admin;
  console.log('\n🎉 Seeding complete!\n─────────────────────────────────────────');
  console.log(`📧 Admin:    ${DEMO.admin.email}  /  ${DEMO.admin.password}`);
  console.log(`📧 Seller 1: ${DEMO.seller1.email}  /  ${DEMO.seller1.password}`);
  console.log(`📧 Seller 2: ${DEMO.seller2.email}  /  ${DEMO.seller2.password}`);
  console.log(`📧 Customer: ${DEMO.customer.email}  /  ${DEMO.customer.password}`);
  console.log('🏷️  Coupon:   WELCOME10 (10% off, min ₹500, max ₹300)\n─────────────────────────────────────────');
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => disconnectDB());
