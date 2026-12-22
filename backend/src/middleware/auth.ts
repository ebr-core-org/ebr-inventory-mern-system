import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User';
import HttpError from '../utils/httpError';
import { jwtSecret } from '../config/env';
import { DEFAULT_COST_CENTER, isCostCenter, userCostCenters, type CostCenter } from '../config/costCenters';
import { can } from '../config/permissions';

export const AUTH_COOKIE = 'ebr_token';

// False once the user has signed out since the token was issued (models/User.ts sessionVersion).
// Tokens signed before sessions could be ended have no sv, and count as 0.
export function sessionIsCurrent(payload: jwt.JwtPayload, user: { sessionVersion?: number | null }) {
  return (payload.sv ?? 0) === (user.sessionVersion ?? 0);
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[AUTH_COOKIE];
  if (!token) throw new HttpError(401, 'Not signed in');

  let payload: jwt.JwtPayload;
  try {
    // Signed by auth.controller.js with { sub: user id }, so it is an object.
    payload = jwt.verify(token, jwtSecret) as jwt.JwtPayload;
  } catch {
    throw new HttpError(401, 'Session expired, please sign in again');
  }

  const user = await User.findById(payload.sub);
  if (!user || !user.isActive) throw new HttpError(401, 'Not signed in');
  if (!sessionIsCurrent(payload, user)) throw new HttpError(401, 'Session ended, please sign in again');

  req.user = user;
  next();
}

export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!roles.includes(req.user?.role as string)) throw new HttpError(403, 'You do not have access to this action');
    next();
  };
}

// Sets req.costCenter, the cost center whose data the request reads and writes, picked with the
// X-Cost-Center header (frontend api/client.js). Warehouse users and encoders may only pick one
// of their assigned cost centers (their first when the header is missing); admins may pick any,
// the default cost center (Servitek) when it's missing.
// Runs after requireAuth, so req.user is set.
export function resolveCostCenter(req: Request, res: Response, next: NextFunction) {
  const requested = req.get('X-Cost-Center');
  if (req.user!.role !== 'admin') {
    const allowed = userCostCenters(req.user);
    if (!allowed.length) throw new HttpError(403, 'Your account has no cost center. Ask an admin to set one.');
    if (requested && !allowed.includes(requested as CostCenter)) throw new HttpError(403, "You don't have access to that cost center");
    req.costCenter = (requested as CostCenter | undefined) || allowed[0];
    return next();
  }
  if (requested && !isCostCenter(requested)) throw new HttpError(400, `Unknown cost center: ${requested}`);
  // Checked by isCostCenter just above.
  req.costCenter = (requested as CostCenter | undefined) || DEFAULT_COST_CENTER;
  next();
}

// Lets the request through when the user has any of `permissions` (admins always do).
export function requirePermission(...permissions: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!permissions.some((p) => can(req.user, p))) throw new HttpError(403, 'You do not have access to this action');
    next();
  };
}

