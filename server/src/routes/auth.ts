import { Router } from 'express';
import { register, login, me, updateProfile, forgotPassword, resetPassword } from '../controllers/authController';
import { exportMyData, deleteMyAccount } from '../controllers/accountController';
import { requireAuth } from '../middleware/auth';
import { authRateLimiter } from '../middleware/rateLimiter';

const router = Router();

// Login routes
// Web addresses for sign up, login, profile, data download, account delete and password reset.
router.post('/register', authRateLimiter, register);
router.post('/login', authRateLimiter, login);
router.get('/me', requireAuth, me);
router.patch('/profile', requireAuth, updateProfile);
router.get('/me/export', requireAuth, exportMyData);
router.delete('/me', requireAuth, authRateLimiter, deleteMyAccount);
router.post('/forgot-password', authRateLimiter, forgotPassword);
router.post('/reset-password', authRateLimiter, resetPassword);

export default router;
