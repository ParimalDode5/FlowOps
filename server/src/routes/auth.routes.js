import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  getCsrfToken,
  register,
  login,
  logout,
  me,
  updateProfile
} from '../controllers/auth.controller.js';
import { authenticateUserOnly } from '../middleware/authenticate.js';
import validate from '../middleware/validate.js';
import { registerSchema, loginSchema, updateProfileSchema } from '../validators/auth.validator.js';
import env from '../config/environment.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isTest ? 500 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication attempts. Please try again later.',
    errors: []
  }
});

router.get('/csrf', getCsrfToken);
router.post('/register', authLimiter, validate(registerSchema), register);
router.post('/login', authLimiter, validate(loginSchema), login);
router.post('/logout', logout);
router.get('/me', authenticateUserOnly, me);
router.patch('/me', authenticateUserOnly, validate(updateProfileSchema), updateProfile);

export default router;
