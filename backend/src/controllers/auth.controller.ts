import type { CookieOptions, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import User from '../models/User';
import HttpError from '../utils/httpError';
import { AUTH_COOKIE, sessionIsCurrent } from '../middleware/auth';
import { recordQuietly } from '../services/audit.service';
import { disconnectUser } from '../services/events.service';
import { lockRemaining, recordFailure, clearFailures } from '../services/loginThrottle.service';
import { jwtSecret, jwtExpiresIn, nodeEnv } from '../config/env';

// Compared against when the user doesn't exist, so response time doesn't reveal valid IDs.
const DUMMY_HASH = bcrypt.hashSync('dummy-password', 12);

const cookieOptions: CookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: nodeEnv === 'production',
  path: '/',
};

// "1 minute", "2 minutes", "45 seconds".
function waitText(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

// 429 with how long to wait, in the body (retryAfter, seconds) and the Retry-After header.
function tooManyAttempts(ms: number) {
  const retryAfter = Math.ceil(ms / 1000);
  return new HttpError(429, `Too many failed login attempts. Please wait ${waitText(ms)} before trying again.`, {
    extra: { retryAfter },
    headers: { 'Retry-After': String(retryAfter) },
  });
}

// POST /api/auth/login. After 3 wrong passwords for a username (or 10 from one computer), logging in
// is blocked for a minute, then longer after each further lockout (services/loginThrottle.service.js).
export async function login(req: Request, res: Response) {
  const userId = String(req.body?.userId ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  if (!userId || !password) throw new HttpError(400, 'Enter your username and password');

  // Checked before the password, so waiting can't be skipped by guessing right.
  const waitMs = await lockRemaining(userId, req.ip);
  if (waitMs) {
    await recordQuietly(req, { action: 'auth.login_failed', actor: null, details: { userId: userId.slice(0, 64), reason: 'locked' } });
    throw tooManyAttempts(waitMs);
  }

  const user = await User.findOne({ userId }).select('+passwordHash');
  const valid = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  // The log says why; the response doesn't, so it can't be used to find valid IDs.
  const failure = !user ? 'unknown_id' : !valid ? 'wrong_password' : !user.isActive ? 'disabled' : null;
  if (failure) {
    await recordQuietly(req, { action: 'auth.login_failed', actor: null, details: { userId: userId.slice(0, 64), reason: failure } });
    if (failure === 'disabled') throw new HttpError(403, 'This account is disabled. Contact your administrator.');
    // Unknown IDs count the same as wrong passwords, so the wait doesn't reveal which IDs exist.
    const { lockedMs, attemptsLeft } = await recordFailure(userId, req.ip);
    if (lockedMs) throw tooManyAttempts(lockedMs);
    const left = attemptsLeft === 1 ? ' 1 attempt left before you have to wait.' : '';
    throw new HttpError(401, `Incorrect username or password.${left}`, { extra: { attemptsLeft } });
  }

  await clearFailures(userId, req.ip);

  // failure is null, so user is set. jwtExpiresIn: a time span such as "8h" (config/env).
  // sv: signing out changes the user's sessionVersion, which ends this token (middleware/auth.ts).
  const token = jwt.sign({ sub: user!.id, role: user!.role, sv: user!.sessionVersion ?? 0 }, jwtSecret, { expiresIn: jwtExpiresIn as jwt.SignOptions['expiresIn'] });
  // Signed just above with expiresIn, so it decodes to an object with exp.
  const { exp } = jwt.decode(token) as jwt.JwtPayload & { exp: number };

  user!.lastLoginAt = new Date();
  await user!.save();

  res.cookie(AUTH_COOKIE, token, { ...cookieOptions, maxAge: exp * 1000 - Date.now() });
  await recordQuietly(req, { action: 'auth.login', actor: user });
  res.json({ user });
}

// Ends the user's sessions on the server: every token they hold, on every computer, stops
// working, and their open live-update streams close. Works without a valid session (so a stale
// tab can always log out); an expired, bad or already-ended cookie only clears the cookie, so it
// can't end the newer sessions the user signed in to since.
export async function logout(req: Request, res: Response) {
  const user = await userFromCookie(req);
  if (user) {
    // Only if no other sign-out got there first, so two at once end the sessions once.
    // Accounts saved before sessionVersion don't have it (null matches a missing field).
    const current = user.sessionVersion || { $in: [0, null] };
    const ended = await User.updateOne({ _id: user._id, sessionVersion: current }, { $inc: { sessionVersion: 1 } });
    if (ended.modifiedCount) {
      disconnectUser(user._id);
      await recordQuietly(req, { action: 'auth.logout', actor: user });
    }
  }
  res.clearCookie(AUTH_COOKIE, cookieOptions);
  res.status(204).end();
}

// The user whose session the cookie holds, or null when it is missing, bad, expired or ended.
async function userFromCookie(req: Request) {
  try {
    // A missing or bad cookie throws, which returns null.
    const payload = jwt.verify(req.cookies?.[AUTH_COOKIE], jwtSecret) as jwt.JwtPayload;
    const user = await User.findById(payload.sub).lean();
    return user && sessionIsCurrent(payload, user) ? user : null;
  } catch {
    return null;
  }
}

export function me(req: Request, res: Response) {
  res.json({ user: req.user });
}

