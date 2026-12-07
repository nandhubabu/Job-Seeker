import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, requireAuth, type AuthenticatedRequest } from '../../middleware/auth';
import {
  createTargetRole,
  deleteTargetRole,
  getCandidatePreferences,
  getCandidateProfile,
  listTargetRoles,
  updateCandidatePreferences,
  updateCandidateProfile,
} from '../../services/candidateService';

const router = Router();
router.use(requireAuth);

router.get(
  '/profile',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const profile = await getCandidateProfile(req.userId);
    res.json({ profile });
  })
);

const updateProfileSchema = z.object({
  full_name: z.string().max(255).optional(),
  email: z.string().max(255).optional(),
  phone: z.string().max(64).optional(),
  location: z.string().max(255).optional(),
  headline: z.string().max(255).optional(),
  summary: z.string().max(5000).optional(),
  portfolio_url: z.string().max(500).optional(),
  github_url: z.string().max(500).optional(),
  linkedin_url: z.string().max(500).optional(),
  total_experience_years: z.number().min(0).max(60).optional(),
  education: z.array(z.record(z.unknown())).optional(),
  experience: z.array(z.record(z.unknown())).optional(),
  certifications: z.array(z.string()).optional(),
  publications: z.array(z.string()).optional(),
  achievements: z.array(z.string()).optional(),
  is_verified: z.boolean().optional(),
  skills: z
    .array(
      z.object({
        name: z.string().min(1),
        category: z.string().optional(),
        proficiency: z.string().optional(),
        years_used: z.number().nullable().optional(),
        evidence_text: z.string().optional(),
      })
    )
    .optional(),
  projects: z
    .array(
      z.object({
        name: z.string().min(1),
        description: z.string().optional(),
        technologies: z.array(z.string()).optional(),
        responsibilities: z.array(z.string()).optional(),
        outcomes: z.array(z.string()).optional(),
        evidence_text: z.string().optional(),
        project_url: z.string().optional(),
      })
    )
    .optional(),
});

router.put(
  '/profile',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = updateProfileSchema.parse(req.body);
    const profile = await updateCandidateProfile(req.userId, body);
    res.json({ profile });
  })
);

router.get(
  '/preferences',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const preferences = await getCandidatePreferences(req.userId);
    res.json({ preferences });
  })
);

const updatePrefsSchema = z.object({
  preferred_titles: z.array(z.string()).optional(),
  target_industries: z.array(z.string()).optional(),
  technical_domains: z.array(z.string()).optional(),
  preferred_companies: z.array(z.string()).optional(),
  preferred_locations: z.array(z.string()).optional(),
  work_modes: z.array(z.string()).optional(),
  employment_types: z.array(z.string()).optional(),
  experience_levels: z.array(z.string()).optional(),
  min_salary: z.number().int().nullable().optional(),
  salary_currency: z.string().max(10).optional(),
  max_commute_km: z.number().int().nullable().optional(),
  open_to_relocation: z.boolean().optional(),
  notice_period_days: z.number().int().nullable().optional(),
  availability: z.string().max(120).optional(),
  excluded_companies: z.array(z.string()).optional(),
  excluded_keywords: z.array(z.string()).optional(),
  mandatory_constraints: z.record(z.unknown()).optional(),
  match_weights: z
    .object({
      technical_skills: z.number().min(0).max(100),
      responsibilities_semantic: z.number().min(0).max(100),
      experience_eligibility: z.number().min(0).max(100),
      target_role_relevance: z.number().min(0).max(100),
      location_work_mode: z.number().min(0).max(100),
      job_freshness: z.number().min(0).max(100),
    })
    .optional(),
});

router.put(
  '/preferences',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = updatePrefsSchema.parse(req.body);
    const preferences = await updateCandidatePreferences(req.userId, body);
    res.json({ preferences });
  })
);

router.get(
  '/target-roles',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const roles = await listTargetRoles(req.userId);
    res.json({ items: roles });
  })
);

const createRoleSchema = z.object({
  role_name: z.string().min(1).max(160),
  priority_skills: z.array(z.string()).optional(),
  target_titles: z.array(z.string()).optional(),
  preferred_locations: z.array(z.string()).optional(),
  work_modes: z.array(z.string()).optional(),
  min_salary: z.number().int().nullable().optional(),
  resume_id: z.string().nullable().optional(),
  summary_override: z.string().optional(),
});

router.post(
  '/target-roles',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    const body = createRoleSchema.parse(req.body);
    const role = await createTargetRole(req.userId, body);
    res.status(201).json({ role });
  })
);

router.delete(
  '/target-roles/:id',
  asyncHandler<AuthenticatedRequest>(async (req, res) => {
    await deleteTargetRole(req.userId, String(req.params.id));
    res.json({ deleted: true });
  })
);

export default router;
