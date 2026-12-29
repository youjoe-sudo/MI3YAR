import type { Request, Response, NextFunction } from 'express';
import { HttpError } from '../core/http.js';

export function notFound(req: Request, res: Response) {
  res.status(404).json({ error: 'المسار المطلوب غير موجود.', requestId: req.requestId });
}

// معالج أخطاء مركزي: لا يكشف تفاصيل قاعدة البيانات أو stack traces للعميل
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return;
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, requestId: req.requestId });
  }
  const anyErr = err as { type?: string; status?: number; code?: string };
  if (anyErr?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'حجم الطلب أكبر من المسموح.', requestId: req.requestId });
  }
  if (anyErr?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'صيغة الطلب غير صالحة.', requestId: req.requestId });
  }
  // تسجيل الخطأ على الخادم فقط دون أجسام الطلبات أو أسرار
  console.error(`[${req.requestId}] خطأ غير متوقع:`, err instanceof Error ? err.message : String(err));
  res.status(500).json({ error: 'حدث خطأ غير متوقع. حاول مرة أخرى.', requestId: req.requestId });
}
