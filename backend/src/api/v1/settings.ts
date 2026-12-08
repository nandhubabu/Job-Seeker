import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, requireAuth, type AuthenticatedRequest } from '../../middleware/auth';
import {
  getSmtpSettingsMasked,
  saveSmtpSettings,
  testSmtpConnection,
} from '../../services/emailService';

const router = Router();
router.use(requireAuth);

router.get(
  '/smtp',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const smtp = await getSmtpSettingsMasked(req.userId);
    res.json({ smtp });
  })
);

const smtpSchema = z.object({
  smtp_host: z.string().min(1).max(200),
  smtp_port: z.coerce.number().int().min(1).max(65535),
  smtp_secure: z.boolean(),
  smtp_user: z.string().email(),
  smtp_pass: z.string().optional(),
  from_name: z.string().max(160).optional(),
  from_email: z.string().email().optional(),
});

router.put(
  '/smtp',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = smtpSchema.parse(req.body);
    const smtp = await saveSmtpSettings(req.userId, body);
    res.json({ smtp });
  })
);

router.post(
  '/smtp/test',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const result = await testSmtpConnection(req.userId);
    res.json(result);
  })
);

export default router;
