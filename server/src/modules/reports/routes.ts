import { Router } from 'express';
import { asyncH, ok, HttpError } from '../../core/http.js';
import { findActiveShare } from '../../database/repositories/reports.repo.js';
import { getCheckById } from '../../database/repositories/checks.repo.js';
import { sha256Hex } from '../../utils/tokens.js';
import type { CheckReport } from '../../../../shared/types.js';

export const reportsRouter = Router();

// عرض تقرير عبر رابط مشاركة: نخفي نص الإعلان الأصلي (قد يحتوي بيانات شخصية) ولا نكشف من أنشأ الفحص
reportsRouter.get(
  '/share/:token',
  asyncH(async (req, res) => {
    const token = String(req.params.token || '');
    if (!/^[a-f0-9]{32,96}$/i.test(token)) throw new HttpError(404, 'رابط المشاركة غير صالح أو منتهي الصلاحية.');
    const share = await findActiveShare(sha256Hex(token));
    if (!share) throw new HttpError(404, 'رابط المشاركة غير صالح أو منتهي الصلاحية.');
    const check = await getCheckById(share.checkId);
    if (!check) throw new HttpError(404, 'التقرير غير موجود.');
    const report: CheckReport & { shared: boolean; sharedUntil: string } = {
      ...check.report_json,
      inputText: '',
      inputUrl: null,
      shared: true,
      sharedUntil: share.expiresAt,
    };
    return ok(res, { report });
  }),
);
