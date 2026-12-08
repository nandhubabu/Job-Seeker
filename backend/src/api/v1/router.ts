import { Router } from 'express';
import aiRouter from './ai';
import analyticsRouter from './analytics';
import applicationsRouter from './applications';
import authRouter from './auth';
import candidateRouter from './candidate';
import documentsRouter from './documents';
import exportsRouter from './exports';
import jobsRouter from './jobs';
import matchesRouter from './matches';
import resumeStudioRouter from './resumeStudio';
import resumesRouter from './resumes';
import settingsRouter from './settings';
import sourcesRouter from './sources';

const v1Router = Router();

v1Router.use('/auth', authRouter);
v1Router.use('/resumes', resumesRouter);
v1Router.use('/resume-studio', resumeStudioRouter);
v1Router.use('/candidate', candidateRouter);
v1Router.use('/jobs', jobsRouter);
v1Router.use('/matches', matchesRouter);
v1Router.use('/applications', applicationsRouter);
v1Router.use('/documents', documentsRouter);
v1Router.use('/export', exportsRouter);
v1Router.use('/sources', sourcesRouter);
v1Router.use('/ai', aiRouter);
v1Router.use('/analytics', analyticsRouter);
v1Router.use('/settings', settingsRouter);

export default v1Router;
