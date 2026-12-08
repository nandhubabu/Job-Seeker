import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, requireAuth, type AuthenticatedRequest } from '../../middleware/auth';
import {
  APPLICATION_STATUSES,
  approveApplicationForSubmission,
  createApplication,
  getApplicationById,
  listApplications,
  prepareApplicationPackage,
  submitApplication,
  updateApplication,
} from '../../services/applicationService';
import { buildApplicationEmailDraft, sendApplicationEmail } from '../../services/emailService';

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : undefined;
    const items = await listApplications(req.userId, statusFilter);
    res.json({ items });
  })
);

const createSchema = z.object({
  job_id: z.string().min(1),
  status: z.enum(APPLICATION_STATUSES).optional(),
  notes: z.string().optional(),
});

router.post(
  '/',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = createSchema.parse(req.body);
    const application = await createApplication(req.userId, body);
    res.status(201).json({ application });
  })
);

router.get(
  '/:id',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const application = await getApplicationById(req.userId, String(req.params.id));
    res.json({ application });
  })
);

const updateSchema = z.object({
  status: z.enum(APPLICATION_STATUSES).optional(),
  resume_version_id: z.string().nullable().optional(),
  cover_letter_doc_id: z.string().nullable().optional(),
  prepared_answers: z
    .array(
      z.object({
        question: z.string(),
        answer: z.string(),
        needsUserConfirmation: z.boolean(),
        confirmationReason: z.string().optional(),
      })
    )
    .optional(),
  assessment_date: z.string().nullable().optional(),
  interview_date: z.string().nullable().optional(),
  follow_up_date: z.string().nullable().optional(),
  response_date: z.string().nullable().optional(),
  employer_response: z.string().optional(),
  final_outcome: z.string().optional(),
  interview_notes: z.string().optional(),
  notes: z.string().optional(),
});

router.put(
  '/:id',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = updateSchema.parse(req.body);
    const application = await updateApplication(req.userId, String(req.params.id), body);
    res.json({ application });
  })
);

const prepareSchema = z.object({
  custom_questions: z.array(z.string()).optional(),
  resume_id: z.string().optional(),
});

router.post(
  '/:id/prepare',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = prepareSchema.parse(req.body ?? {});
    const result = await prepareApplicationPackage(
      req.userId,
      String(req.params.id),
      body.custom_questions,
      body.resume_id
    );
    res.json(result);
  })
);

const approveSchema = z.object({
  confirm_answers_reviewed: z.boolean().default(true),
});

router.post(
  '/:id/approve',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = approveSchema.parse(req.body ?? {});
    const application = await approveApplicationForSubmission(
      req.userId,
      String(req.params.id),
      body.confirm_answers_reviewed
    );
    res.json({ application });
  })
);

const submitSchema = z.object({
  submission_mode: z.enum(['user_confirmed_external', 'authorized_api']).default('user_confirmed_external'),
  user_confirmed: z.boolean(),
  follow_up_days: z.number().int().min(1).max(60).optional(),
  notes: z.string().optional(),
});

router.post(
  '/:id/submit',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = submitSchema.parse(req.body);
    const application = await submitApplication(req.userId, String(req.params.id), body);
    res.json({ application });
  })
);

const emailDraftSchema = z.object({
  attachment_type: z.enum(['uploaded_resume']).optional(),
  resume_id: z.string().optional(),
});

router.post(
  '/:id/email-draft',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = emailDraftSchema.parse(req.body ?? {});
    const draft = await buildApplicationEmailDraft(req.userId, String(req.params.id), {
      attachmentType: body.attachment_type,
      resumeId: body.resume_id,
    });
    res.json({ draft });
  })
);

const sendEmailSchema = z.object({
  to: z.string().email(),
  subject: z.string().min(1).max(300),
  body: z.string().min(10).max(20000),
  attachment_type: z.enum(['uploaded_resume']).optional(),
  resume_id: z.string().optional(),
  user_confirmed: z.boolean(),
  follow_up_days: z.number().int().min(1).max(60).optional(),
});

router.post(
  '/:id/send-email',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = sendEmailSchema.parse(req.body);
    const result = await sendApplicationEmail(req.userId, String(req.params.id), body);
    res.json(result);
  })
);

export default router;
