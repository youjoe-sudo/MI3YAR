import type { Request, Response, NextFunction } from 'express';
import { randomToken, sha256Hex } from '../utils/tokens.js';
import { deleteSession, findSessionUser, insertSession } from '../database/repositories/sessions.repo.js';
import { findProfileRole } from '../database/repositories/profiles.repo.js';
import { config } from '../config/env.js';

export const SESSION_COOKIE = 'miyar_session';
const SESSION_DAYS = 14;
const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: config.cookieSecure,
  path: '/',
};

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  role: 'user' | 'admin';
  disabled: boolean;
  createdAt: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser | null;
      sessionHash?: string;
    }
  }
}

export async function createSession(res: Response, userId: string) {
  const token = randomToken(32);
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await insertSession(sha256Hex(token), userId, expires);
  res.cookie(SESSION_COOKIE, token, { ...SESSION_COOKIE_OPTIONS, maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000 });
}

export async function destroySession(req: Request, res: Response) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) await deleteSession(sha256Hex(token));
  res.clearCookie(SESSION_COOKIE, SESSION_COOKIE_OPTIONS);
}

export async function attachUser(req: Request, _res: Response, next: NextFunction) {
  req.user = null;
  try {
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token) return next();
    const hash = sha256Hex(token);
    const found = await findSessionUser(hash);
    if (!found) return next();
    if (new Date(found.expiresAt).getTime() < Date.now() || found.user.disabled) {
      await deleteSession(hash);
      return next();
    }
    req.sessionHash = hash;
    req.user = {
      id: found.user.id,
      email: found.user.email,
      displayName: found.user.display_name,
      role: found.user.role,
      disabled: found.user.disabled,
      createdAt: found.user.created_at,
    };
    next();
  } catch (e) {
    next(e);
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'يجب تسجيل الدخول لتنفيذ هذا الإجراء.', requestId: req.requestId });
  next();
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'يجب تسجيل الدخول.', requestId: req.requestId });
  try {
    // الصلاحية تُقرأ من قاعدة البيانات في كل طلب ولا تُقبل أي قيمة من العميل
    const fresh = await findProfileRole(req.user.id);
    if (!fresh || fresh.role !== 'admin' || fresh.disabled) {
      return res.status(403).json({ error: 'هذه الصفحة تتطلب صلاحية مدير.', requestId: req.requestId });
    }
    next();
  } catch (e) {
    next(e);
  }
}
