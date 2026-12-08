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
import { getEmailAuthDeliveryStatus, hasSystemSmtpConfig } from '../../services/emailService';
import {
  changeUserPassword,
  requestPasswordReset,
  resetPasswordWithCode,
  verifyPasswordResetCode,
} from '../../services/passwordResetService';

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

const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

const verifyResetCodeSchema = z.object({
  email: z.string().email(),
  code: z.string().trim().regex(/^\d{6}$/, 'Verification code must be a 6-digit number.'),
});

const resetPasswordSchema = z.object({
  email: z.string().email(),
  code: z.string().trim().regex(/^\d{6}$/, 'Verification code must be a 6-digit number.'),
  newPassword: z.string().min(8).max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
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

router.post(
  '/forgot-password',
  asyncHandler<Request>(async (req, res) => {
    const body = forgotPasswordSchema.parse(req.body);
    const result = await requestPasswordReset({
      email: body.email,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });
    res.json(result);
  })
);

router.post(
  '/verify-reset-code',
  asyncHandler<Request>(async (req, res) => {
    const body = verifyResetCodeSchema.parse(req.body);
    const result = await verifyPasswordResetCode(body);
    res.json(result);
  })
);

router.post(
  '/reset-password',
  asyncHandler<Request>(async (req, res) => {
    const body = resetPasswordSchema.parse(req.body);
    const result = await resetPasswordWithCode({
      email: body.email,
      code: body.code,
      newPassword: body.newPassword,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });
    res.json(result);
  })
);

router.post(
  '/change-password',
  requireAuth,
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = changePasswordSchema.parse(req.body);
    const result = await changeUserPassword({
      userId: req.userId,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });
    res.json(result);
  })
);

router.get(
  '/recovery-status',
  asyncHandler<Request>(async (_req, res) => {
    const universalEmailReady = await hasSystemSmtpConfig();
    res.json({ universalEmailReady });
  })
);

router.get(
  '/email-auth-status',
  requireAuth,
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const status = await getEmailAuthDeliveryStatus(req.userId);
    res.json(status);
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
