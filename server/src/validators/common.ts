import { z } from 'zod';

export const emailSchema = z.string().trim().email('البريد الإلكتروني غير صالح.').max(255);

export const opportunityTypeSchema = z.enum(['scholarship', 'training', 'competition', 'job', 'initiative', 'other']);

export const checkInputSchema = z.object({
  text: z
    .string()
    .trim()
    .min(30, 'النص قصير جدًا. الصق نص الإعلان كاملًا (30 حرفًا على الأقل).')
    .max(5000, 'النص أطول من الحد المسموح (5000 حرف).'),
  url: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null))
    .refine((v) => {
      if (!v) return true;
      try {
        const u = new URL(v);
        return u.protocol === 'http:' || u.protocol === 'https:';
      } catch {
        return false;
      }
    }, 'الرابط غير صالح. يجب أن يبدأ بـ http:// أو https://'),
  opportunityType: opportunityTypeSchema.default('other'),
});

export const userReportSchema = z.object({
  reason: z.enum(['incorrect_result', 'misleading_ad', 'source_issue', 'other']),
  details: z.string().trim().max(1000, 'التفاصيل أطول من الحد المسموح.').optional().default(''),
});

export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message || 'بيانات غير صالحة.';
}
