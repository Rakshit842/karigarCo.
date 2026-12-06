import { Router } from 'express';
import {
  getAdminDashboard, listSellers, updateSellerStatus,
  listAllProducts, updateProductApproval, toggleFeaturedProduct,
  getAdminProduct, adminCreateProduct, adminUpdateProduct, adminDeleteProduct,
  adminUpdateStock, adminAddProductImage, adminDeleteProductImage,
  adminListCategories, adminToggleCategory,
  listAllOrders, getAdminOrder, updateOrderStatus, getSalesReport,
  getCommissionSettings, updateCommissionRate,
  listCustomers, toggleUserStatus,
  getHomepageBanners, upsertBanner, deleteBanner, getAuditLogs,
} from '../controllers/admin.controller';
import { authenticate, authorize } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate, authorize('ADMIN'));

router.get('/dashboard', getAdminDashboard);
router.get('/reports/sales', getSalesReport);

// Sellers
router.get('/sellers', listSellers);
router.patch('/sellers/:id/status', updateSellerStatus);

// Products (admin can add / edit / delete / manage stock + images)
router.get('/products', listAllProducts);
router.post('/products', adminCreateProduct);
router.get('/products/:id', getAdminProduct);
router.patch('/products/:id', adminUpdateProduct);
router.delete('/products/:id', adminDeleteProduct);
router.patch('/products/:id/approval', updateProductApproval);
router.patch('/products/:id/featured', toggleFeaturedProduct);
router.patch('/products/:id/stock', adminUpdateStock);
router.post('/products/:id/images', adminAddProductImage);
router.delete('/products/:id/images/:imageId', adminDeleteProductImage);

// Categories (full list incl. inactive; create/update/delete live at /api/categories)
router.get('/categories', adminListCategories);
router.patch('/categories/:id/toggle', adminToggleCategory);

// Orders
router.get('/orders', listAllOrders);
router.get('/orders/:id', getAdminOrder);
router.patch('/orders/:id/status', updateOrderStatus);

// Commission
router.get('/commissions', getCommissionSettings);
router.patch('/commissions', updateCommissionRate);

// Customers
router.get('/customers', listCustomers);
router.patch('/customers/:id/toggle-status', toggleUserStatus);

// Content
router.get('/banners', getHomepageBanners);
router.post('/banners', upsertBanner);
router.delete('/banners/:id', deleteBanner);

// Audit logs
router.get('/audit-logs', getAuditLogs);

export default router;
