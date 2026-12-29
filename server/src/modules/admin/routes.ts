import { Router } from 'express';
import { z } from 'zod';
import { asyncH, ok, HttpError } from '../../core/http.js';
import { requireAdmin } from '../../middleware/auth.js';
import { firstIssue } from '../../validators/common.js';
import { newId } from '../../utils/tokens.js';
import {
  countActiveAdmins,
  countProfiles,
  findProfileById,
  listProfilesWithStats,
  setProfileDisabled,
  setProfileRole,
} from '../../database/repositories/profiles.repo.js';
import { countChecks, getCheckById, listRecentChecks, setHumanReviewNote } from '../../database/repositories/checks.repo.js';
import { countOpenReports, listUserReports, updateUserReport } from '../../database/repositories/reports.repo.js';
import {
  countActiveTrustedSources,
  createTrustedSource,
  deleteTrustedSource,
  listTrustedSources,
  updateTrustedSource,
} from '../../database/repositories/sources.repo.js';
import { createArticle, deleteArticle, listArticles, updateArticle } from '../../database/repositories/knowledge.repo.js';
import { insertAudit, listAudit } from '../../database/repositories/audit.repo.js';

export const adminRouter = Router();

adminRouter.use(requireAdmin);

async function log(adminId: string, action: string, targetType?: string, targetId?: string, metadata?: Record<string, unknown>) {
  await insertAudit({ id: newId('log'), adminId, action, targetType, targetId, metadata: metadata ?? null });
}

adminRouter.get(
  '/overview',
  asyncH(async (_req, res) => {
    const [users, checks, openReports, activeSources, audit] = await Promise.all([
      countProfiles(),
      countChecks(),
      countOpenReports(),
      countActiveTrustedSources(),
      listAudit(8),
    ]);
    return ok(res, { users, checks, openReports, activeSources, recentAudit: audit });
  }),
);

// ---------- المستخدمون ----------
adminRouter.get(
  '/users',
  asyncH(async (_req, res) => ok(res, { users: await listProfilesWithStats() })),
);

adminRouter.patch(
  '/users/:id',
  asyncH(async (req, res) => {
    const parsed = z.object({ disabled: z.boolean().optional(), role: z.enum(['user', 'admin']).optional() }).safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    const target = await findProfileById(req.params.id);
    if (!target) throw new HttpError(404, 'المستخدم غير موجود.');
    if (target.id === req.user!.id && (parsed.data.disabled === true || parsed.data.role === 'user')) {
      throw new HttpError(400, 'لا يمكنك إيقاف حسابك أو إزالة صلاحية المدير عن نفسك.');
    }
    // حماية آخر مدير نشط من الإيقاف أو إزالة الصلاحية
    const losesAdmin = parsed.data.disabled === true || parsed.data.role === 'user';
    if (losesAdmin && target.role === 'admin' && !target.disabled && (await countActiveAdmins()) <= 1) {
      throw new HttpError(400, 'لا يمكن إيقاف أو إزالة صلاحية المدير النشط الوحيد.');
    }
    if (parsed.data.disabled !== undefined) {
      await setProfileDisabled(target.id, parsed.data.disabled);
      await log(req.user!.id, parsed.data.disabled ? 'user.disabled' : 'user.enabled', 'user', target.id);
    }
    if (parsed.data.role !== undefined) {
      await setProfileRole(target.id, parsed.data.role);
      await log(req.user!.id, 'user.role_changed', 'user', target.id, { role: parsed.data.role });
    }
    return ok(res, { ok: true });
  }),
);

// ---------- البلاغات ----------
adminRouter.get(
  '/reports',
  asyncH(async (_req, res) => ok(res, { reports: await listUserReports() })),
);

adminRouter.patch(
  '/reports/:id',
  asyncH(async (req, res) => {
    const parsed = z
      .object({ status: z.enum(['open', 'reviewing', 'resolved', 'dismissed']), adminNote: z.string().trim().max(1000).optional().nullable() })
      .safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    const updated = await updateUserReport(req.params.id, parsed.data.status, parsed.data.adminNote ?? null);
    if (!updated) throw new HttpError(404, 'البلاغ غير موجود.');
    await log(req.user!.id, 'report.reviewed', 'user_report', req.params.id, { status: parsed.data.status });
    return ok(res, { ok: true });
  }),
);

// ---------- المصادر الموثوقة ----------
adminRouter.get(
  '/sources',
  asyncH(async (_req, res) => ok(res, { sources: await listTrustedSources(false) })),
);

const sourceSchema = z.object({
  name: z.string().trim().min(2).max(120),
  domain: z.string().trim().min(3).max(120).regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, 'اسم النطاق غير صالح.'),
  category: z.string().trim().min(2).max(60),
  officialUrl: z.string().trim().url('رابط الموقع الرسمي غير صالح.'),
  verificationNotes: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().optional(),
});

adminRouter.post(
  '/sources',
  asyncH(async (req, res) => {
    const parsed = sourceSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    try {
      const created = await createTrustedSource({
        id: newId('src'),
        name: parsed.data.name,
        domain: parsed.data.domain,
        category: parsed.data.category,
        officialUrl: parsed.data.officialUrl,
        verificationNotes: parsed.data.verificationNotes ?? null,
      });
      await log(req.user!.id, 'source.created', 'trusted_source', created.id, { domain: created.domain });
      return ok(res, { source: created }, 201);
    } catch {
      throw new HttpError(409, 'يوجد مصدر مسجل بهذا النطاق بالفعل.');
    }
  }),
);

adminRouter.patch(
  '/sources/:id',
  asyncH(async (req, res) => {
    const parsed = sourceSchema.partial().safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    const updated = await updateTrustedSource(req.params.id, parsed.data);
    if (!updated) throw new HttpError(404, 'المصدر غير موجود.');
    await log(req.user!.id, 'source.updated', 'trusted_source', updated.id, { domain: updated.domain, isActive: updated.is_active });
    return ok(res, { source: updated });
  }),
);

adminRouter.delete(
  '/sources/:id',
  asyncH(async (req, res) => {
    const done = await deleteTrustedSource(req.params.id);
    if (!done) throw new HttpError(404, 'المصدر غير موجود.');
    await log(req.user!.id, 'source.deleted', 'trusted_source', req.params.id);
    return ok(res, { ok: true });
  }),
);

// ---------- الفحوصات وملاحظات المراجعة البشرية ----------
adminRouter.get(
  '/checks',
  asyncH(async (_req, res) => ok(res, { checks: await listRecentChecks(60) })),
);

adminRouter.get(
  '/checks/:id',
  asyncH(async (req, res) => {
    const check = await getCheckById(req.params.id);
    if (!check) throw new HttpError(404, 'الفحص غير موجود.');
    return ok(res, { report: check.report_json });
  }),
);

// المدير يضيف ملاحظة مراجعة بشرية فقط؛ لا يستطيع تعديل الأدلة الأصلية
adminRouter.patch(
  '/checks/:id/review',
  asyncH(async (req, res) => {
    const parsed = z.object({ note: z.string().trim().max(1500) }).safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    const check = await getCheckById(req.params.id);
    if (!check) throw new HttpError(404, 'الفحص غير موجود.');
    const note = parsed.data.note ? parsed.data.note : null;
    await setHumanReviewNote(check.id, note);
    await log(req.user!.id, 'check.review_note_set', 'check', check.id, { hasNote: Boolean(note) });
    return ok(res, { ok: true });
  }),
);

// ---------- مركز المعرفة ----------
adminRouter.get(
  '/knowledge',
  asyncH(async (_req, res) => ok(res, { articles: await listArticles(false) })),
);

const articleSchema = z.object({
  slug: z.string().trim().min(3).max(80).regex(/^[a-z0-9-]+$/, 'المعرف يجب أن يحتوي أحرفًا إنجليزية صغيرة وأرقامًا وشرطات فقط.'),
  title: z.string().trim().min(3).max(160),
  summary: z.string().trim().min(3).max(400),
  body: z.string().trim().min(20).max(20000),
  published: z.boolean().optional(),
});

adminRouter.post(
  '/knowledge',
  asyncH(async (req, res) => {
    const parsed = articleSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    try {
      const created = await createArticle({ id: newId('kn'), ...parsed.data, published: parsed.data.published ?? true });
      await log(req.user!.id, 'knowledge.created', 'knowledge', created.id, { slug: created.slug });
      return ok(res, { article: created }, 201);
    } catch {
      throw new HttpError(409, 'يوجد مقال بهذا المعرف بالفعل.');
    }
  }),
);

adminRouter.patch(
  '/knowledge/:id',
  asyncH(async (req, res) => {
    const parsed = articleSchema.partial().safeParse(req.body ?? {});
    if (!parsed.success) throw new HttpError(400, firstIssue(parsed.error));
    const updated = await updateArticle(req.params.id, parsed.data);
    if (!updated) throw new HttpError(404, 'المقال غير موجود.');
    await log(req.user!.id, 'knowledge.updated', 'knowledge', updated.id);
    return ok(res, { article: updated });
  }),
);

adminRouter.delete(
  '/knowledge/:id',
  asyncH(async (req, res) => {
    const done = await deleteArticle(req.params.id);
    if (!done) throw new HttpError(404, 'المقال غير موجود.');
    await log(req.user!.id, 'knowledge.deleted', 'knowledge', req.params.id);
    return ok(res, { ok: true });
  }),
);

// ---------- سجل التدقيق ----------
adminRouter.get(
  '/audit',
  asyncH(async (_req, res) => ok(res, { logs: await listAudit(150) })),
);
