import type { Request, Response, NextFunction } from 'express';
import { config } from '../config/env.js';

// ترويسات أمان أساسية
export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (config.cookieSecure) {
    // نُفعّل HSTS فقط عندما يعمل الموقع عبر HTTPS (cookieSecure يُفعّل في الإنتاج)
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  );
  next();
}

// هل الطلب من نفس أصل الخادم (أو من APP_URL المضبوط)؟
function isSameOrigin(req: Request, rawOrigin: string): boolean {
  let origin: URL;
  try {
    origin = new URL(rawOrigin);
  } catch {
    return false;
  }
  if (origin.protocol !== 'http:' && origin.protocol !== 'https:') return false;
  if (origin.origin === config.appUrl) return true;
  const host = req.headers.host;
  if (!host) return false;
  // مقارنة منفذ/مضيف صريحة بدل مقارنة نصية كاملة
  const forwardedProto = req.header('x-forwarded-proto');
  const proto = (forwardedProto ? forwardedProto.split(',')[0].trim() : req.protocol) === 'https' ? 'https:' : 'http:';
  return origin.host === host && origin.protocol === proto;
}

// حماية CSRF: الدخول عبر كوكي + ضرورة ترويسة مخصصة + تطابق Origin عند وجوده
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function csrfProtection(req: Request, res: Response, next: NextFunction) {
  if (SAFE_METHODS.has(req.method)) return next();
  // المتصفحات لا تسمح لموقع آخر بإرسال ترويسة مخصصة دون اجتياز CORS (المقفل هنا على نفس الأصل)
  if (req.header('x-requested-with') !== 'miyar-web') {
    return res.status(403).json({ error: 'طلب غير موثوق: ترويسة الحماية مفقودة.', requestId: req.requestId });
  }
  const origin = req.header('origin');
  if (origin && !isSameOrigin(req, origin)) {
    return res.status(403).json({ error: 'طلب من مصدر غير مسموح.', requestId: req.requestId });
  }
  const referer = req.header('referer');
  if (!origin && referer) {
    let refererOrigin = '';
    try {
      refererOrigin = new URL(referer).origin;
    } catch {
      refererOrigin = '';
    }
    if (refererOrigin && !isSameOrigin(req, refererOrigin)) {
      return res.status(403).json({ error: 'طلب من مصدر غير مسموح.', requestId: req.requestId });
    }
  }
  next();
}

// إعداد CORS: لا نسمح بالطلبات المتصفحية من نطاقات أخرى (الواجهة تُخدم من نفس الأصل أو عبر بروكسي التطوير)
export function corsLockdown(req: Request, res: Response, next: NextFunction) {
  const origin = req.header('origin');
  if (!origin) return next();
  const allowed = isSameOrigin(req, origin);
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With, X-Request-Id');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
}
