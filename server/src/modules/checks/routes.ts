import { Router } from 'express';
import { asyncH, ok, HttpError } from '../../core/http.js';
import { requireAuth } from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { checkInputSchema, firstIssue, userReportSchema } from '../../validators/common.js';
import { listTrustedSources } from '../../database/repositories/sources.repo.js';
import { runVerification, failedReport, type RunInput } from '../../services/verification/run.js';
import {
  deleteCheckById,
  getCheckById,
  insertCheck,
  listChecksByUser,
  type CheckRow,
} from '../../database/repositories/checks.repo.js';
import { insertShare, insertUserReport, revokeSharesForCheck } from '../../database/repositories/reports.repo.js';
import { newId, randomToken, sha256Hex } from '../../utils/tokens.js';
import type { CheckReport } from '../../../../shared/types.js';

export const checksRouter = Router();

function canView(check: CheckRow, userId: string | null, isAdmin: boolean): boolean {
  if (check.is_demo) return true;
  if (check.user_id === null) return true; // فحص زائر: الرابط العشوائي غير القابل للتخمين هو صلاحية الوصول
  if (userId && check.user_id === userId) return true;
  return isAdmin;
}

function canManage(check: CheckRow, userId: string | null, isAdmin: boolean): boolean {
  if (isAdmin) return true;
  return Boolean(userId && check.user_id === userId);
}

// إنشاء فحص جديد (متاح للزائر والمستخدم المسجل)
checksRouter.post(
  '/',
  rateLimit('checks', 15, 10 * 60_000),
  asyncH(async (req, res) => {
    const parsed = checkInputSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    const input: RunInput = { text: parsed.data.text, url: parsed.data.url ?? null, opportunityType: parsed.data.opportunityType };
    const trusted = await listTrustedSources(true);
    let report: CheckReport;
    try {
      report = await runVerification(input, trusted);
    } catch (e) {
      console.error('[checks] فشل المحرك:', e instanceof Error ? e.message : e);
      report = failedReport(input, 'خطأ داخلي أثناء التحليل.');
    }
    await insertCheck(report, req.user?.id ?? null, false);
    return ok(res, { report: { ...report, isAdminView: false } }, 201);
  }),
);

// سجل فحوصات المستخدم الحالي
checksRouter.get(
  '/',
  requireAuth,
  asyncH(async (req, res) => {
    const rows = await listChecksByUser(req.user!.id);
    return ok(res, { checks: rows });
  }),
);

checksRouter.get(
  '/:id',
  asyncH(async (req, res) => {
    const check = await getCheckById(req.params.id);
    if (!check || check.is_demo) throw new HttpError(404, 'التقرير غير موجود.');
    if (!canView(check, req.user?.id ?? null, req.user?.role === 'admin')) {
      throw new HttpError(404, 'التقرير غير موجود.');
    }
    // فحص الزائر يُحفظ دون ربط بحساب؛ لا نعيد أي بيانات شخصية
    return ok(res, { report: check.report_json });
  }),
);

checksRouter.delete(
  '/:id',
  requireAuth,
  asyncH(async (req, res) => {
    const check = await getCheckById(req.params.id);
    if (!check || check.is_demo) throw new HttpError(404, 'التقرير غير موجود.');
    if (!canManage(check, req.user!.id, req.user!.role === 'admin')) throw new HttpError(403, 'لا تملك صلاحية حذف هذا التقرير.');
    await deleteCheckById(check.id);
    return ok(res, { ok: true });
  }),
);

// إنشاء رابط مشاركة محدود الصلاحية
checksRouter.post(
  '/:id/share',
  requireAuth,
  asyncH(async (req, res) => {
    const check = await getCheckById(req.params.id);
    if (!check || check.is_demo) throw new HttpError(404, 'التقرير غير موجود.');
    if (!canManage(check, req.user!.id, req.user!.role === 'admin')) throw new HttpError(403, 'لا تملك صلاحية مشاركة هذا التقرير.');
    const token = randomToken(24);
    const days = 7;
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    await insertShare(check.id, sha256Hex(token), expiresAt);
    return ok(res, { token, path: `/share/${token}`, expiresAt: expiresAt.toISOString() }, 201);
  }),
);

checksRouter.delete(
  '/:id/share',
  requireAuth,
  asyncH(async (req, res) => {
    const check = await getCheckById(req.params.id);
    if (!check) throw new HttpError(404, 'التقرير غير موجود.');
    if (!canManage(check, req.user!.id, req.user!.role === 'admin')) throw new HttpError(403, 'لا تملك صلاحية تعديل مشاركة هذا التقرير.');
    await revokeSharesForCheck(check.id);
    return ok(res, { ok: true });
  }),
);

// إبلاغ عن نتيجة أو الإعلان
checksRouter.post(
  '/:id/reports',
  rateLimit('reports', 10, 10 * 60_000),
  asyncH(async (req, res) => {
    const parsed = userReportSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    const check = await getCheckById(req.params.id);
    if (!check) throw new HttpError(404, 'التقرير غير موجود.');
    if (!canView(check, req.user?.id ?? null, req.user?.role === 'admin')) throw new HttpError(404, 'التقرير غير موجود.');
    await insertUserReport({
      id: newId('urp'),
      checkId: check.id,
      userId: req.user?.id ?? null,
      reason: parsed.data.reason,
      details: parsed.data.details || '',
    });
    return ok(res, { ok: true }, 201);
  }),
);
