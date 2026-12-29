import { Router } from 'express';
import { z } from 'zod';
import { asyncH, ok, HttpError } from '../../core/http.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { attachUser, createSession, destroySession, requireAuth, type SessionUser } from '../../middleware/auth.js';
import { firstIssue, emailSchema } from '../../validators/common.js';
import { hashPassword, verifyPasswordConstantTime } from '../../security/password.js';
import {
  countActiveAdmins,
  createProfile,
  deleteProfileCascade,
  findProfileByEmail,
  findProfileById,
  updateDisplayName,
} from '../../database/repositories/profiles.repo.js';
import { newId } from '../../utils/tokens.js';
import type { ProfileRow } from '../../database/repositories/profiles.repo.js';

function toUser(p: ProfileRow): SessionUser {
  return { id: p.id, email: p.email, displayName: p.display_name, role: p.role, disabled: p.disabled, createdAt: p.created_at };
}

export const authRouter = Router();

authRouter.use(attachUser);

const registerSchema = z.object({
  email: emailSchema,
  password: z.string().min(8, 'كلمة المرور يجب ألا تقل عن 8 أحرف.').max(128),
  displayName: z.string().trim().min(2, 'الاسم قصير جدًا.').max(60),
});

authRouter.post(
  '/register',
  rateLimit('register', 10, 15 * 60_000),
  asyncH(async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    const { email, password, displayName } = parsed.data;
    if (await findProfileByEmail(email)) throw new HttpError(409, 'يوجد حساب مسجل بهذا البريد بالفعل.');
    let profile: ProfileRow;
    try {
      profile = await createProfile({ id: newId('usr'), email, passwordHash: hashPassword(password), displayName, role: 'user' });
    } catch (e) {
      // تسجيل متزامن بنفس البريد: قيد UNIQUE في قاعدة البيانات
      if ((e as { code?: string })?.code === '23505') throw new HttpError(409, 'يوجد حساب مسجل بهذا البريد بالفعل.');
      throw e;
    }
    await createSession(res, profile.id);
    return ok(res, { user: toUser(profile) }, 201);
  }),
);

authRouter.post(
  '/login',
  rateLimit('login', 15, 15 * 60_000),
  asyncH(async (req, res) => {
    const parsed = z.object({ email: z.string().trim().max(255), password: z.string().max(128) }).safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, 'بيانات غير صالحة.');
    const profile = await findProfileByEmail(parsed.data.email);
    // التحقق يجري دائمًا (حتى لو لم يوجد الحساب) لموازنة زمن الاستجابة
    const passwordOk = verifyPasswordConstantTime(parsed.data.password, profile?.password_hash);
    if (!profile || !passwordOk) {
      throw new HttpError(401, 'البريد الإلكتروني أو كلمة المرور غير صحيحة.');
    }
    if (profile.disabled) throw new HttpError(403, 'هذا الحساب موقوف. تواصل مع إدارة المنصة.');
    await createSession(res, profile.id);
    return ok(res, { user: toUser(profile) });
  }),
);

authRouter.post(
  '/logout',
  asyncH(async (req, res) => {
    await destroySession(req, res);
    return ok(res, { ok: true });
  }),
);

authRouter.get('/me', (req, res) => ok(res, { user: req.user || null }));

authRouter.patch(
  '/profile',
  requireAuth,
  asyncH(async (req, res) => {
    const parsed = z.object({ displayName: z.string().trim().min(2, 'الاسم قصير جدًا.').max(60) }).safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    await updateDisplayName(req.user!.id, parsed.data.displayName);
    return ok(res, { ok: true });
  }),
);

authRouter.delete(
  '/account',
  requireAuth,
  asyncH(async (req, res) => {
    const parsed = z.object({ password: z.string().min(1, 'أدخل كلمة المرور لتأكيد الحذف.') }).safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    const profile = await findProfileById(req.user!.id);
    if (!profile || !verifyPasswordConstantTime(parsed.data.password, profile.password_hash)) {
      throw new HttpError(401, 'كلمة المرور غير صحيحة.');
    }
    if (profile.role === 'admin' && (await countActiveAdmins()) <= 1) {
      throw new HttpError(400, 'لا يمكن حذف حساب المدير الوحيد.');
    }
    await deleteProfileCascade(profile.id);
    await destroySession(req, res);
    return ok(res, { ok: true });
  }),
);
