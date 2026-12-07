import { Router, type Request } from 'express';
import { z } from 'zod';
import { asyncHandler, requireAuth, type AuthenticatedRequest } from '../../middleware/auth';
import {
  deleteUserAccount,
  exportAllUserData,
  getUserById,
  loginUser,
  registerUser,
} from '../../services/authService';

const router = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  fullName: z.string().min(1).max(160),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post(
  '/register',
  asyncHandler<Request>(async (req, res) => {
    const body = registerSchema.parse(req.body);
    const result = await registerUser(body);
    res.status(201).json(result);
  })
);

router.post(
  '/login',
  asyncHandler<Request>(async (req, res) => {
    const body = loginSchema.parse(req.body);
    const result = await loginUser(body);
    res.json(result);
  })
);

router.get(
  '/me',
  requireAuth,
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const user = await getUserById(req.userId);
    res.json({ user });
  })
);

router.get(
  '/export-data',
  requireAuth,
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const data = await exportAllUserData(req.userId);
    res.json(data);
  })
);

router.delete(
  '/account',
  requireAuth,
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    await deleteUserAccount(req.userId);
    res.json({ deleted: true });
  })
);

export default router;
