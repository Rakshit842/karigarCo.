// End-to-end API check for the capstone demo checkpoints.
// Usage: API=http://localhost:5000 node scripts/e2e.mjs   (needs a seeded database: npm run db:seed)
const API = (process.env.API || 'http://localhost:5000') + '/api';
let pass = 0, fail = 0;
const failures = [];

const ok = (cond, name, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; failures.push(name); console.log(`  ✗ ${name} ${extra}`); }
};

async function call(method, path, { token, body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = {};
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, ...json };
}
const login = async (email, password) => (await call('POST', '/auth/login', { body: { email, password } })).data?.token;
const section = (t) => console.log(`\n${t}`);

(async () => {
  section('1. Authentication & validation');
  const email = `test${Date.now()}@example.com`;
  let r = await call('POST', '/auth/register', { body: { firstName: 'Test', lastName: 'User', email, password: 'Passw0rdX' } });
  ok(r.status === 201, 'register new customer', JSON.stringify(r));
  ok(!JSON.stringify(r).includes('passwordHash'), 'register response never leaks passwordHash');
  r = await call('POST', '/auth/register', { body: { firstName: 'Test', lastName: 'User', email: email.toUpperCase(), password: 'Passw0rdX' } });
  ok(r.status === 409, 'duplicate email rejected (409, case-insensitive)', r.status);
  r = await call('POST', '/auth/register', { body: { firstName: 'T', lastName: 'U', email: 'bad', password: 'weak' } });
  ok(r.status === 400 && r.errors?.length > 0, 'invalid input -> 400 with field errors');
  r = await call('POST', '/auth/login', { body: { email, password: 'wrong' } });
  ok(r.status === 401, 'wrong password -> 401');
  const token = await login(email, 'Passw0rdX');
  ok(!!token, 'login returns JWT');
  r = await call('GET', '/auth/me', { token });
  ok(r.status === 200 && r.data.user.email === email && !JSON.stringify(r).includes('passwordHash'), 'GET /auth/me');
  r = await call('GET', '/auth/me');
  ok(r.status === 401, 'protected route without token -> 401');
  r = await call('GET', '/auth/me', { token: 'garbage' });
  ok(r.status === 401, 'invalid token -> 401');

  section('2. Role-based authorization (enforced server-side)');
  r = await call('GET', '/admin/dashboard', { token });
  ok(r.status === 403, 'customer cannot open admin dashboard (403)');
  r = await call('POST', '/admin/products', { token, body: {} });
  ok(r.status === 403, 'customer cannot create admin product (403)');
  r = await call('GET', '/sellers/dashboard', { token });
  ok(r.status === 403, 'customer cannot open seller dashboard (403)');
  const adminTok = await login('admin@karigarco.in', 'Admin@123456');
  const sellerTok = await login('meera.pottery@karigarco.in', 'Seller@123456');
  ok(!!adminTok && !!sellerTok, 'admin + seller demo accounts can log in');
  r = await call('GET', '/admin/dashboard', { token: adminTok });
  ok(r.status === 200 && r.data.totalOrders >= 2 && r.data.gmv > 0 && r.data.platformRevenue > 0, 'admin dashboard (orders, GMV, platform revenue)', JSON.stringify(r).slice(0, 200));

  section('3. Catalogue: list, search, filter, sort, detail');
  r = await call('GET', '/products');
  ok(r.status === 200 && r.data.products.length >= 6, 'product list (6 seeded)');
  ok(r.data.products[0].images?.length === 1 && r.data.products[0].seller?.shopName, 'list items carry primary image + seller');
  ok(r.data.meta?.total >= 6 && r.data.meta.page === 1, 'pagination meta');
  r = await call('GET', '/products?search=terracotta');
  ok(r.data.products.length === 1, 'search "terracotta" -> 1 result');
  r = await call('GET', '/products?search=%5B');
  ok(r.status === 200, 'regex-special search input is safe');
  r = await call('GET', '/products?categorySlug=wooden-crafts');
  ok(r.data.products.length >= 1 && r.data.products.every((p) => p.category?.slug === 'wooden-crafts'), 'filter by category slug');
  r = await call('GET', '/products?minPrice=2000&maxPrice=3000&sort=price_asc');
  const prices = r.data.products.map((p) => Number(p.price));
  ok(prices.length >= 1 && prices.every((p) => p >= 2000 && p <= 3000) && prices.join() === [...prices].sort((a, b) => a - b).join(), 'price range + sort asc', prices.join());
  r = await call('GET', '/products/ceramic-chai-cup-set');
  ok(r.status === 200 && r.data.product.inventory?.quantity === 15 && r.data.product.variants?.[0]?.name === 'Colour', 'product detail with stock + variants');
  ok(Array.isArray(r.data.related), 'related products');
  const chai = r.data.product;
  r = await call('GET', '/products/does-not-exist');
  ok(r.status === 404, 'unknown product -> 404');
  r = await call('GET', '/categories');
  ok(r.status === 200 && r.data.categories.length === 7 && r.data.categories[0]._count?.products >= 0, 'categories with counts');

  section('4. Cart & wishlist (persisted per user)');
  r = await call('POST', '/cart/items', { token, body: { productId: chai.id, quantity: 2, selectedVariants: { Colour: 'Pink' } } });
  ok(r.status === 400, 'invalid variant option rejected');
  r = await call('POST', '/cart/items', { token, body: { productId: chai.id, quantity: 2, selectedVariants: { Colour: 'Ocean Blue' } } });
  ok(r.status === 201 || r.status === 200, 'add to cart with variant', JSON.stringify(r));
  r = await call('POST', '/cart/items', { token, body: { productId: chai.id, quantity: 99 } });
  ok(r.status === 400, 'quantity > 20 rejected (validation)');
  r = await call('POST', '/cart/items', { token, body: { productId: chai.id, quantity: 1, selectedVariants: { Colour: 'Ocean Blue' } } });
  r = await call('GET', '/cart', { token });
  ok(r.data.items.length === 1 && r.data.items[0].quantity === 3 && r.data.total === 7200, 'same product+variant merges (qty 3, total 7200)', JSON.stringify(r.data).slice(0, 200));
  ok(r.data.items[0].product?.name && r.data.items[0].product.images?.length === 1, 'cart item has populated product');
  const itemId = r.data.items[0].id;
  r = await call('PATCH', `/cart/items/${itemId}`, { token, body: { quantity: 2 } });
  ok(r.status === 200, 'update cart quantity');
  r = await call('POST', '/wishlist', { token, body: { productId: chai.id } });
  ok(r.status === 201, 'add to wishlist');
  r = await call('POST', '/wishlist', { token, body: { productId: chai.id } });
  ok(r.status === 200 && /already/i.test(r.message || ''), 'wishlist is idempotent');
  r = await call('GET', '/wishlist', { token });
  ok(r.data.items.length === 1 && r.data.items[0].product?.name, 'wishlist lists product');
  r = await call('DELETE', `/wishlist/${chai.id}`, { token });
  ok(r.status === 200, 'remove from wishlist');
  r = await call('GET', '/products/abc123');
  ok([400, 404].includes(r.status), 'malformed id handled', r.status);

  section('5. Address, checkout, mock payment, stock');
  r = await call('POST', '/users/addresses', { token, body: { fullName: 'Test User', phone: '9876543210', line1: '221B Baker Street', city: 'Pune', state: 'Maharashtra', pinCode: '411001' } });
  ok(r.status === 201 && r.data.address.isDefault === true, 'add address (first becomes default)');
  const addr = r.data.address;
  r = await call('POST', '/users/addresses', { token, body: { fullName: 'T', phone: '1', line1: 'x', city: 'P', state: 'M', pinCode: '12' } });
  ok(r.status === 400, 'address validation');
  r = await call('POST', '/orders', { token, body: { addressId: '64b7f0c2a1b2c3d4e5f60718' } });
  ok(r.status === 404, 'order with unknown address -> 404');
  r = await call('POST', '/orders', { token, body: { addressId: addr.id, couponCode: 'NOPE' } });
  ok(r.status === 400, 'invalid coupon rejected');
  r = await call('POST', '/orders', { token, body: { addressId: addr.id, couponCode: 'welcome10', notes: 'Gift wrap please' } });
  ok(r.status === 201, 'place order (coupon, case-insensitive)', JSON.stringify(r).slice(0, 300));
  const order = r.data.order;
  ok(order.status === 'PENDING' && order.subtotal === 4800 && order.discount === 300 && order.shippingCharge === 0 && order.total === 4500, 'totals: 4800 - 300 coupon cap = 4500', JSON.stringify({ s: order.subtotal, d: order.discount, t: order.total }));
  ok(order.address?.city === 'Pune' && order.items[0].productName === 'Ceramic Chai Cup Set — 6 Cups', 'order stores address + item snapshot');
  r = await call('GET', '/products/ceramic-chai-cup-set');
  ok(r.data.product.inventory.quantity === 15 && r.data.product.inventory.reservedQuantity === 2, 'stock reserved (15 on hand, 2 reserved)', JSON.stringify(r.data.product.inventory));
  r = await call('GET', '/cart', { token });
  ok((r.data.items || []).length === 0, 'cart cleared after order');
  r = await call('POST', '/payments/mock/pay', { token, body: { orderId: order.id, outcome: 'failure' } });
  ok(r.status === 402, 'mock payment failure -> 402', r.status);
  r = await call('GET', `/orders/${order.id}`, { token });
  ok(r.data.order.status === 'PENDING' && r.data.order.payment?.status === 'FAILED', 'failed payment keeps order PENDING, payment FAILED');
  r = await call('POST', '/payments/mock/pay', { token, body: { orderId: order.id, outcome: 'success' } });
  ok(r.status === 200 && /TEST PAYMENT/i.test(r.message || '') && r.data.payment?.testMode === true, 'mock payment success (labelled TEST PAYMENT)', JSON.stringify(r).slice(0, 250));
  r = await call('POST', '/payments/mock/pay', { token, body: { orderId: order.id, outcome: 'success' } });
  ok(r.status >= 400, 'paying twice is rejected');
  r = await call('GET', '/products/ceramic-chai-cup-set');
  ok(r.data.product.inventory.quantity === 13 && r.data.product.inventory.reservedQuantity === 0, 'stock committed (13 on hand, 0 reserved)', JSON.stringify(r.data.product.inventory));
  r = await call('GET', `/orders/${order.id}`, { token });
  ok(r.data.order.status === 'CONFIRMED' && r.data.order.payment.status === 'COMPLETED', 'order CONFIRMED, payment COMPLETED');
  ok(!JSON.stringify(r.data.order.payment).match(/card|cvv|number/i), 'no card data stored on payment');
  r = await call('GET', '/orders', { token });
  ok(r.data.orders.length === 1, 'order history');

  section('6. Ownership: another customer cannot see my data');
  const other = `other${Date.now()}@example.com`;
  await call('POST', '/auth/register', { body: { firstName: 'Other', lastName: 'Person', email: other, password: 'Passw0rdX' } });
  const otherTok = await login(other, 'Passw0rdX');
  r = await call('GET', `/orders/${order.id}`, { token: otherTok });
  ok(r.status === 404, "other user cannot read my order (404)");
  r = await call('POST', `/orders/${order.id}/cancel`, { token: otherTok });
  ok(r.status === 404, "other user cannot cancel my order");
  r = await call('POST', '/payments/mock/pay', { token: otherTok, body: { orderId: order.id } });
  ok(r.status >= 400, "other user cannot pay my order");

  section('7. Admin: order management, products, categories, reports');
  r = await call('PATCH', `/admin/orders/${order.id}/status`, { token: adminTok, body: { status: 'DELIVERED' } });
  ok(r.status === 400, 'illegal transition CONFIRMED -> DELIVERED rejected');
  r = await call('PATCH', `/admin/orders/${order.id}/status`, { token: adminTok, body: { status: 'SHIPPED', trackingNumber: 'TRK123' } });
  ok(r.status === 200, 'admin ships order', JSON.stringify(r).slice(0, 200));
  r = await call('GET', `/admin/orders/${order.id}`, { token: adminTok });
  ok(r.data.order?.status === 'SHIPPED' && r.data.order.items[0].trackingNumber === 'TRK123', 'admin order detail shows tracking');
  r = await call('POST', `/orders/${order.id}/cancel`, { token });
  ok(r.status === 400, 'customer cannot cancel a shipped order');
  r = await call('PATCH', `/admin/orders/${order.id}/status`, { token: adminTok, body: { status: 'DELIVERED' } });
  ok(r.status === 200, 'admin marks delivered');
  r = await call('GET', '/users/notifications', { token });
  ok(r.data.notifications.length >= 1, 'customer received notifications');

  r = await call('POST', '/admin/products', { token: adminTok, body: { name: 'Admin Test Lamp', description: 'A beautiful handcrafted brass lamp created by our team', categoryId: chai.categoryId, price: 999, stock: 7, variants: [{ name: 'Finish', options: ['Brass', 'Copper'] }] } });
  ok(r.status === 201 && r.data.product.status === 'PUBLISHED', 'admin creates (auto-published) product', JSON.stringify(r).slice(0, 250));
  const newP = r.data.product;
  r = await call('PATCH', `/admin/products/${newP.id}`, { token: adminTok, body: { price: 1099, stock: 12 } });
  ok(r.status === 200, 'admin edits product');
  r = await call('GET', `/products/${newP.slug}`);
  ok(Number(r.data.product.price) === 1099 && r.data.product.inventory.quantity === 12, 'edit persisted and public');
  r = await call('POST', `/admin/products/${newP.id}/images`, { token: adminTok, body: { url: 'https://example.com/a.jpg' } });
  ok(r.status === 201, 'admin adds image');
  r = await call('DELETE', `/admin/products/${newP.id}`, { token: adminTok });
  ok(r.status === 200, 'admin deletes (archives) product');
  r = await call('GET', `/products/${newP.slug}`);
  ok(r.status === 404, 'archived product hidden from storefront');
  r = await call('GET', '/admin/categories', { token: adminTok });
  ok(r.status === 200 && r.data.categories.length >= 7, 'admin category list');
  r = await call('POST', '/categories', { token: adminTok, body: { name: 'Test Category ' + Date.now() } });
  ok(r.status === 201, 'admin creates category');
  r = await call('POST', '/categories', { token, body: { name: 'Nope' } });
  ok(r.status === 403, 'customer cannot create category');
  r = await call('GET', '/admin/reports/sales?days=30', { token: adminTok });
  ok(r.status === 200 && r.data.summary?.totalOrders >= 3 && r.data.summary.grossSales > 0 && r.data.topProducts[0]?.revenue > 0 && r.data.daily[0]?.sales > 0, 'sales report (non-zero sales, top products, daily)', JSON.stringify(r).slice(0, 300));
  r = await call('GET', '/admin/customers', { token: adminTok });
  ok(r.status === 200 && r.data.users.length >= 3, 'admin customer list');
  r = await call('GET', '/admin/audit-logs', { token: adminTok });
  ok(r.status === 200 && r.data.logs.length >= 1, 'audit logs recorded');

  section('8. Cancel + restock, seller fulfilment');
  await call('POST', '/cart/items', { token, body: { productId: chai.id, quantity: 1, selectedVariants: { Colour: 'Sage Green' } } });
  r = await call('POST', '/orders', { token, body: { addressId: addr.id, paymentMethod: 'COD' } });
  ok(r.status === 201 && r.data.order.status === 'CONFIRMED', 'COD order is confirmed immediately', JSON.stringify(r).slice(0, 200));
  const cod = r.data.order;
  r = await call('GET', '/products/ceramic-chai-cup-set');
  ok(r.data.product.inventory.quantity === 12, 'COD commits stock immediately (13 -> 12)', JSON.stringify(r.data.product.inventory));
  r = await call('POST', `/orders/${cod.id}/cancel`, { token });
  ok(r.status === 200, 'customer cancels COD order');
  r = await call('GET', '/products/ceramic-chai-cup-set');
  ok(r.data.product.inventory.quantity === 13, 'cancel restocks (12 -> 13)', JSON.stringify(r.data.product.inventory));

  // fresh paid order so the seller has a PENDING item to fulfil
  await call('POST', '/cart/items', { token, body: { productId: chai.id, quantity: 1, selectedVariants: { Colour: 'Earthy Brown' } } });
  r = await call('POST', '/orders', { token, body: { addressId: addr.id } });
  const fresh = r.data.order;
  r = await call('POST', '/payments/mock/pay', { token, body: { orderId: fresh.id, outcome: 'success' } });
  ok(r.status === 200, 'second paid order for seller flow');
  r = await call('GET', '/sellers/orders', { token: sellerTok });
  ok(r.status === 200 && r.data.orders.length >= 2 && r.data.orders[0].order?.orderNumber, 'seller sees own order items', JSON.stringify(r).slice(0, 200));
  const conf = r.data.orders.find((o) => o.status === 'PENDING' && o.productName.includes('Chai')) || r.data.orders.find((o) => o.status === 'PENDING');
  if (conf) {
    r = await call('PATCH', `/sellers/orders/items/${conf.id}/status`, { token: sellerTok, body: { status: 'SHIPPED' } });
    ok(r.status === 400, 'seller cannot skip PENDING -> SHIPPED');
    r = await call('PATCH', `/sellers/orders/items/${conf.id}/status`, { token: sellerTok, body: { status: 'PROCESSING' } });
    ok(r.status === 200, 'seller sets PROCESSING', JSON.stringify(r).slice(0, 200));
  } else ok(false, 'found a pending seller item');
  const s2 = await login('raju.woodcraft@karigarco.in', 'Seller@123456');
  r = await call('GET', '/sellers/orders', { token: s2 });
  ok(r.data.orders.every((o) => !o.productName.includes('Chai')), "seller 2 does not see seller 1's items");
  r = await call('GET', '/sellers/dashboard', { token: sellerTok });
  ok(r.status === 200 && r.data.totalProducts === 3, 'seller dashboard', JSON.stringify(r).slice(0, 200));
  r = await call('GET', '/sellers/earnings', { token: sellerTok });
  ok(r.status === 200 && r.data.summary.totalGross > 0 && r.data.commissions[0]?.orderItem?.order?.orderNumber, 'seller earnings w/ commissions');
  r = await call('GET', '/sellers/inventory', { token: sellerTok });
  ok(r.status === 200 && r.data.inventory.length === 3, 'seller inventory');

  section('9. Reviews, profile, password, logout');
  r = await call('POST', '/reviews', { token, body: { productId: chai.id, rating: 5, title: 'Lovely', body: 'Great cups' } });
  ok(r.status === 201 && r.data.review.isVerified === true, 'verified-purchase review');
  r = await call('POST', '/reviews', { token, body: { productId: chai.id, rating: 4 } });
  r = await call('GET', `/reviews/product/${chai.id}`);
  ok(r.data.reviewCount === 1 && r.data.reviews[0].rating === 4 && r.data.reviews[0].user?.firstName, 'one review per user (upsert), with author');
  r = await call('PATCH', '/users/profile', { token, body: { firstName: 'Renamed' } });
  ok(r.status === 200 && r.data.user.firstName === 'Renamed', 'update profile');
  r = await call('POST', '/users/change-password', { token, body: { currentPassword: 'bad', newPassword: 'NewPassw0rd1' } });
  ok(r.status === 400, 'wrong current password rejected');
  r = await call('POST', '/users/change-password', { token, body: { currentPassword: 'Passw0rdX', newPassword: 'NewPassw0rd1' } });
  ok(r.status === 200 && !!(await login(email, 'NewPassw0rd1')) && !(await login(email, 'Passw0rdX')), 'password changed (old no longer works)');
  r = await call('POST', '/auth/forgot-password', { body: { email: 'nobody@example.com' } });
  ok(r.status === 200, 'forgot-password does not reveal unknown emails');
  r = await call('POST', '/auth/logout', { token });
  ok(r.status === 200, 'logout');
  r = await call('GET', '/nope');
  ok(r.status === 404, 'unknown route -> 404 JSON');

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) { console.log('Failures:\n - ' + failures.join('\n - ')); process.exit(1); }
})().catch((e) => { console.error('Test crashed:', e); process.exit(2); });
