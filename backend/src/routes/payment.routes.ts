import { Router } from 'express';
import {
  createPaymentOrder, verifyPayment, handleWebhook, mockPay, getPaymentConfig, getOrderPayment,
} from '../controllers/payment.controller';
import { authenticate } from '../middleware/auth.middleware';

const router = Router();

// Webhook must be before authenticate (uses raw body)
router.post('/webhook', handleWebhook);

// Public: which payment flow is active (MOCK test mode or RAZORPAY)
router.get('/config', getPaymentConfig);

// [TEST PAYMENT] simulated payment - never accepts card data
router.post('/mock/pay', authenticate, mockPay);
router.get('/order/:orderId', authenticate, getOrderPayment);

// Razorpay sandbox / live gateway
router.post('/create-order', authenticate, createPaymentOrder);
router.post('/verify', authenticate, verifyPayment);

export default router;
