# KarigarCo. by Viraasat

> **"Crafted by hands. Rooted in heritage."**

Capstone project: **E-Commerce Platform** (Project 3 of the Full-Stack Web Development handbook) — a marketplace where customers discover handmade products from Indian artisans, manage a cart, check out, pay with a clearly-labelled test payment and track orders, while admins (and optional sellers) manage the store.

| Layer | Technology |
|---|---|
| Frontend | React 18 + Vite + TypeScript, Tailwind CSS, React Router, React Query, Zustand, react-hook-form + zod |
| Backend | Node.js + Express + TypeScript (REST API), zod validation, centralized error handling |
| Database | **MongoDB with Mongoose** (works with local MongoDB or MongoDB Atlas) |
| Auth | JWT access token (Bearer header or httpOnly cookie), **bcrypt** password hashing, role-based access control |
| Payments | **Mock payment (default, clearly labelled TEST MODE)**, Cash on delivery, optional Razorpay sandbox |
| Tools | Git/GitHub, Postman or the built-in Swagger UI (`/api-docs`), VS Code |

---

## 1. Roles & features (handbook Project 3 checklist)

Roles: **Customer**, **Admin**, and optional **Seller** (artisan shops, approved by the admin).

| Handbook module | Where it lives |
|---|---|
| Authentication & profiles — register / login / logout, saved addresses, role-protected admin area | `/api/auth/*`, `/api/users/*`, role middleware in `backend/src/middleware/auth.middleware.ts` |
| Product catalogue — listing, categories, search, filters, sorting, images, stock status | `GET /api/products` (`search`, `categoryId`/`categorySlug`, `minPrice`, `maxPrice`, `sort`, `featured`, `page`, `limit`) |
| Product details — gallery, description, price, **variants (size/colour)**, stock, reviews | `GET /api/products/:slug` |
| Cart & wishlist — add/update/remove, quantity, subtotal, wishlist, **cart persisted per user** | `/api/cart/*`, `/api/wishlist/*` |
| Checkout & address — select/add address, order summary, shipping, coupon, **stock validated before order** | `POST /api/orders` |
| Payment simulation — **labelled mock payment** (never collects card data) | `POST /api/payments/mock/pay` |
| Order management — create, history, detail, status tracking (Placed → Confirmed → Shipped → Delivered / Cancelled) | `/api/orders/*`, `/api/admin/orders/*` |
| Admin inventory & reports — add/edit/delete products, categories, stock, orders, **sales dashboard** | `/api/admin/*` (incl. `GET /api/admin/reports/sales`) |

**Order status mapping:** Placed = `PENDING`, Confirmed = `CONFIRMED`, Shipped = `SHIPPED`, Delivered = `DELIVERED`, Cancelled = `CANCELLED` (the marketplace also uses `PROCESSING`).

### End-to-end workflow

```
Admin adds categories & products ─▶ customer registers / logs in ─▶ searches & opens a product
   ─▶ picks variant, adds to cart / wishlist ─▶ selects address ─▶ checks out
   ─▶ completes the (test) payment ─▶ order is CONFIRMED and stock is reduced
   ─▶ admin / seller moves it PROCESSING ─▶ SHIPPED ─▶ DELIVERED ─▶ customer tracks it and reviews the product
```

Stock rules: stock is **reserved** when an order is placed, **committed** when payment succeeds (COD commits immediately) and **released / restocked** when the order is cancelled or payment fails. The logic lives in `backend/src/utils/stock.ts` and `orderFlow.ts`.

---

## 2. Getting started

### Prerequisites
- Node.js 18+ and npm
- MongoDB: a local server (`mongodb://127.0.0.1:27017`) **or** a free MongoDB Atlas cluster

### Backend

```bash
cd backend
npm install
cp .env.example .env        # then edit .env (see variable names below)
npm run db:seed             # demo data + demo accounts (npm run db:reset wipes and re-seeds)
npm run dev                 # API on http://localhost:5000  (Swagger: /api-docs)
```

### Frontend

```bash
cd frontend
npm install
cp .env.example .env        # set VITE_API_URL if the API is not on http://localhost:5000/api
npm run dev                 # http://localhost:5173
```

### Verify everything works (optional)

With the API running on a seeded database:

```bash
cd backend
API=http://localhost:5000 node scripts/e2e.mjs
```

The script exercises ~90 checks: auth, role access, catalogue, cart, checkout, mock payment, stock, admin and seller flows, validation and ownership rules.

---

## 3. Environment variables

Never commit `.env` (it is git-ignored). Names only — see `backend/.env.example`:

| Variable | Purpose | Required |
|---|---|---|
| `PORT`, `NODE_ENV` | server port / mode | yes |
| `MONGODB_URI` | MongoDB connection string (local or Atlas `mongodb+srv://…`) | **yes** |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | access-token signing secret and lifetime | **yes** |
| `FRONTEND_URL` | CORS origin and links in emails | yes |
| `PAYMENT_MODE` | `MOCK` (default, test payment) or `RAZORPAY` | no |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | only when `PAYMENT_MODE=RAZORPAY` (sandbox keys) | no |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | product/profile image uploads | no |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | order / verification emails (failures never block a request) | no |
| `DEFAULT_COMMISSION_RATE` | marketplace commission % for sellers | no |
| `AUTH_RATE_LIMIT_MAX` | login/register attempts per 15 min per IP (default 10) | no |

Frontend: `VITE_API_URL`.

---

## 4. Demo credentials (created by `npm run db:seed`)

| Role | Email | Password |
|---|---|---|
| Admin | `admin@karigarco.in` | `Admin@123456` |
| Customer | `priya@example.com` | `Customer@123` |
| Seller | `meera.pottery@karigarco.in` | `Seller@123456` |
| Seller | `raju.woodcraft@karigarco.in` | `Seller@123456` |

Coupon: `WELCOME10` (10 % off, min ₹500, max ₹300). The seed also creates 7 categories, 6 products (some with size/colour variants), an address, two orders and a review so every dashboard has data.

---

## 5. Database design (MongoDB / Mongoose)

Models live in `backend/src/models/`. Related data that is always read together is **embedded**; everything else uses **references** (`ObjectId`).

| Collection | Key fields | Relationships |
|---|---|---|
| `users` | email (unique), passwordHash (bcrypt, never returned), role, firstName, lastName, phone, isActive | 1 ↔ 0..1 `sellerprofiles`; 1 ↔ many addresses / orders |
| `sellerprofiles` | userId, shopName, slug, status, commissionRate, `verificationDocs[]` (embedded) | ref `users` |
| `categories` | name, slug (unique), parentId, sortOrder, isActive | self-reference (sub-categories) |
| `products` | name, slug, price, status, tags, **`variants[]`** (embedded), **`images[]`** (embedded), **`inventory`** {quantity, reservedQuantity, lowStockAlert} (embedded) | refs `categories`, `sellerprofiles` |
| `carts` | userId (unique), **`items[]`** {productId, quantity, selectedVariants} (embedded) | ref `users`, `products` |
| `wishlists` | userId (unique), `items[]` {productId} | ref `users`, `products` |
| `addresses` | userId, fullName, phone, line1, city, state, pinCode | ref `users` |
| `orders` | orderNumber, userId, status, subtotal, shippingCharge, discount, total, **`address`** (snapshot), **`items[]`** (snapshot: name, price, qty, status, tracking) | ref `users`, `products`, `sellerprofiles` |
| `payments` | orderId (unique), amount, method (`MOCK`/`COD`/`RAZORPAY`), status, gateway reference ids — **no card data** | ref `orders` |
| `commissions` | orderId, orderItemId, sellerId, gross / commission / net amounts | ref `orders`, `sellerprofiles` |
| `reviews` | productId, userId, rating 1-5, isVerified — unique per (product, user) | ref `products`, `users` |
| `coupons`, `notifications`, `supporttickets`, `newslettersubscribers`, `homepagebanners`, `sellersettlements` | supporting data | |
| `auditlogs` | userId, action, entity, entityId, metadata, createdAt | ref `users` |

Why embed? An order keeps a **snapshot** of the address and items (past orders never change when a product is edited), and a product keeps its stock inside the same document so "check stock + reserve it" is one atomic update — no multi-document transactions are needed (so it works on a plain local MongoDB).

---

## 6. API reference

Base URL: `http://localhost:5000`. All responses are JSON: `{ "success": true, "data": … }` or `{ "success": false, "message": "…", "errors": […] }`.
Status codes: `200/201` ok · `400` validation · `401` not logged in · `402` test payment failed · `403` wrong role · `404` not found · `409` duplicate · `429` rate limited · `500` server error.
Interactive docs: **`/api-docs`** (Swagger UI). Access column: *Public*, *Logged in* (any account), or the role(s) required — enforced in the backend, not only by hiding buttons in the UI.


#### Authentication

| Method | Endpoint | Access |
|---|---|---|
| POST | `/api/auth/register` | Public |
| POST | `/api/auth/login` | Public |
| POST | `/api/auth/logout` | Public |
| GET | `/api/auth/verify-email` | Public |
| POST | `/api/auth/forgot-password` | Public |
| POST | `/api/auth/reset-password` | Public |
| GET | `/api/auth/me` | Logged in |

#### Customer account (profile, addresses, orders, notifications)

| Method | Endpoint | Access |
|---|---|---|
| GET | `/api/users/profile` | Logged in |
| PATCH | `/api/users/profile` | Logged in |
| POST | `/api/users/change-password` | Logged in |
| GET | `/api/users/addresses` | Logged in |
| POST | `/api/users/addresses` | Logged in |
| PATCH | `/api/users/addresses/:id` | Logged in |
| DELETE | `/api/users/addresses/:id` | Logged in |
| GET | `/api/users/orders` | Logged in |
| GET | `/api/users/orders/:id` | Logged in |
| GET | `/api/users/wishlist` | Logged in |
| GET | `/api/users/notifications` | Logged in |
| PATCH | `/api/users/notifications/:id/read` | Logged in |

#### Products (catalogue)

| Method | Endpoint | Access |
|---|---|---|
| GET | `/api/products` | Public |
| GET | `/api/products/:slug` | Public |
| POST | `/api/products` | SELLER |
| PATCH | `/api/products/:id` | SELLER |
| DELETE | `/api/products/:id` | SELLER |
| POST | `/api/products/:productId/images` | SELLER |
| DELETE | `/api/products/images/:imageId` | SELLER |

#### Categories

| Method | Endpoint | Access |
|---|---|---|
| GET | `/api/categories` | Public |
| GET | `/api/categories/:slug` | Public |
| POST | `/api/categories` | ADMIN |
| PATCH | `/api/categories/:id` | ADMIN |
| DELETE | `/api/categories/:id` | ADMIN |

#### Cart

| Method | Endpoint | Access |
|---|---|---|
| GET | `/api/cart` | Logged in |
| POST | `/api/cart/items` | Logged in |
| PATCH | `/api/cart/items/:id` | Logged in |
| DELETE | `/api/cart/items/:id` | Logged in |
| DELETE | `/api/cart` | Logged in |

#### Wishlist

| Method | Endpoint | Access |
|---|---|---|
| GET | `/api/wishlist` | Logged in |
| POST | `/api/wishlist` | Logged in |
| DELETE | `/api/wishlist/:productId` | Logged in |

#### Orders

| Method | Endpoint | Access |
|---|---|---|
| POST | `/api/orders` | Logged in |
| GET | `/api/orders` | Logged in |
| GET | `/api/orders/:id` | Logged in |
| POST | `/api/orders/:id/cancel` | Logged in |

#### Payments (test payment / Razorpay sandbox)

| Method | Endpoint | Access |
|---|---|---|
| POST | `/api/payments/webhook` | Public |
| GET | `/api/payments/config` | Public |
| POST | `/api/payments/mock/pay` | Logged in |
| GET | `/api/payments/order/:orderId` | Logged in |
| POST | `/api/payments/create-order` | Logged in |
| POST | `/api/payments/verify` | Logged in |

#### Reviews

| Method | Endpoint | Access |
|---|---|---|
| GET | `/api/reviews/product/:productId` | Public |
| POST | `/api/reviews` | Logged in |
| DELETE | `/api/reviews/:id` | Logged in |

#### Seller (optional role)

| Method | Endpoint | Access |
|---|---|---|
| GET | `/api/sellers/profile/:slug` | Public |
| POST | `/api/sellers/apply` | Logged in |
| GET | `/api/sellers/dashboard` | SELLER |
| GET | `/api/sellers/me` | SELLER |
| PATCH | `/api/sellers/profile` | SELLER |
| GET | `/api/sellers/products` | SELLER |
| GET | `/api/sellers/orders` | SELLER |
| PATCH | `/api/sellers/orders/items/:id/status` | SELLER |
| GET | `/api/sellers/earnings` | SELLER |
| GET | `/api/sellers/inventory` | SELLER |
| POST | `/api/sellers/inventory/update` | SELLER |

#### Admin

| Method | Endpoint | Access |
|---|---|---|
| GET | `/api/admin/dashboard` | ADMIN |
| GET | `/api/admin/reports/sales` | ADMIN |
| GET | `/api/admin/sellers` | ADMIN |
| PATCH | `/api/admin/sellers/:id/status` | ADMIN |
| GET | `/api/admin/products` | ADMIN |
| POST | `/api/admin/products` | ADMIN |
| GET | `/api/admin/products/:id` | ADMIN |
| PATCH | `/api/admin/products/:id` | ADMIN |
| DELETE | `/api/admin/products/:id` | ADMIN |
| PATCH | `/api/admin/products/:id/approval` | ADMIN |
| PATCH | `/api/admin/products/:id/featured` | ADMIN |
| PATCH | `/api/admin/products/:id/stock` | ADMIN |
| POST | `/api/admin/products/:id/images` | ADMIN |
| DELETE | `/api/admin/products/:id/images/:imageId` | ADMIN |
| GET | `/api/admin/categories` | ADMIN |
| PATCH | `/api/admin/categories/:id/toggle` | ADMIN |
| GET | `/api/admin/orders` | ADMIN |
| GET | `/api/admin/orders/:id` | ADMIN |
| PATCH | `/api/admin/orders/:id/status` | ADMIN |
| GET | `/api/admin/commissions` | ADMIN |
| PATCH | `/api/admin/commissions` | ADMIN |
| GET | `/api/admin/customers` | ADMIN |
| PATCH | `/api/admin/customers/:id/toggle-status` | ADMIN |
| GET | `/api/admin/banners` | ADMIN |
| POST | `/api/admin/banners` | ADMIN |
| DELETE | `/api/admin/banners/:id` | ADMIN |
| GET | `/api/admin/audit-logs` | ADMIN |

#### Uploads

| Method | Endpoint | Access |
|---|---|---|
| POST | `/api/upload/image` | Logged in |
| DELETE | `/api/upload/image` | Logged in |

#### Support tickets

| Method | Endpoint | Access |
|---|---|---|
| POST | `/api/support/tickets` | Logged in |
| GET | `/api/support/tickets` | Logged in |
| GET | `/api/support/tickets/:id` | Logged in |
| POST | `/api/support/tickets/:id/messages` | Logged in |

#### Newsletter

| Method | Endpoint | Access |
|---|---|---|
| POST | `/api/newsletter/subscribe` | Public |
| POST | `/api/newsletter/unsubscribe` | Public |

<!-- 98 endpoints -->


### Three key routes to explain in the viva

1. **`POST /api/orders`** (`controllers/order.controller.ts`) — validates the address and cart, atomically reserves stock per item (rolls everything back if any item is short), applies the coupon, snapshots address + items into the order, creates the payment record and clears the cart.
2. **`POST /api/payments/mock/pay`** (`controllers/payment.controller.ts`) — verifies the order belongs to the caller, then `confirmPayment()` (idempotent) marks the payment completed, confirms the order and converts the stock reservation into a real stock reduction.
3. **`PATCH /api/admin/orders/:id/status`** (`controllers/admin.controller.ts`) — admin-only; enforces the allowed status transitions, updates items/tracking, cancels with stock restore, notifies the customer and writes an audit log.

---

## 7. Project structure

```
karigarco/
├── backend/
│   ├── src/
│   │   ├── config/        # env config, MongoDB connection, Cloudinary
│   │   ├── models/        # Mongoose schemas (users, products, orders, …)
│   │   ├── controllers/   # business logic per resource
│   │   ├── routes/        # Express routers (+ role guards)
│   │   ├── middleware/    # auth/roles, error handler, rate limiter
│   │   ├── utils/         # stock + order lifecycle, audit/notify, email, helpers
│   │   └── seed/          # seed.ts + data.json (demo data)
│   └── scripts/e2e.mjs    # end-to-end API check
├── frontend/              # React app (pages, components, services, context)
└── README.md
```

---

## 8. Security notes

- Passwords are hashed with bcrypt (cost 12); `passwordHash` and tokens are `select:false` and stripped from every JSON response.
- JWT is verified on every request and the user is re-loaded, so deactivated accounts and role changes apply immediately.
- Role checks (`authorize('ADMIN')`, …) and ownership checks (orders, addresses, cart, reviews) run on the server.
- Input validated with zod (and Mongoose schemas); search input is regex-escaped; helmet, CORS allow-list, request-size limit and rate limiting on login/register.
- Secrets only via environment variables. **Do not commit `.env`.** No card or bank details are ever stored — the payment record keeps only status and gateway references.

---

## 9. Deployment

- **Database:** MongoDB Atlas (free tier) → copy the connection string into `MONGODB_URI`, add your host's IP to the Atlas network access list.
- **Backend:** Render / Railway — build `npm install && npm run build`, start `npm start`, set the environment variables above, then run `npm run db:seed` once (locally against the Atlas URI, or via the host's shell).
- **Frontend:** Vercel / Netlify — build `npm run build`, output `dist`, set `VITE_API_URL` to the deployed API URL. Add the frontend URL to `FRONTEND_URL` on the backend.

### Credits
Fonts: Google Fonts (DM Sans, Playfair Display). Photos: Unsplash (free licence). Libraries: see `package.json` files.
