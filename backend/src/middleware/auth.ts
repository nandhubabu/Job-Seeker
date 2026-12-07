import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../core/errors';
import { verifyAccessToken } from '../core/security';

export interface AuthenticatedRequest extends Request {
  userId: string;
  userEmail: string;
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new UnauthorizedError('Missing Bearer authentication token');
  }
  const token = authHeader.slice(7).trim();
  const payload = verifyAccessToken(token);
  (req as AuthenticatedRequest).userId = payload.sub;
  (req as AuthenticatedRequest).userEmail = payload.email;
  next();
}

export function asyncHandler<T extends Request = AuthenticatedRequest>(
  fn: (req: T, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    fn(req as T, res, next).catch(next);
  };
}
