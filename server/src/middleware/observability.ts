import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId: string;
    }
  }
}

export function requestId(req: Request, res: Response, next: NextFunction) {
  const incoming = req.header('x-request-id');
  req.requestId = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
}

// سجل طلبات مختصر دون query strings أو أجسام الطلبات (قد تحتوي بيانات حساسة)
export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const started = Date.now();
  res.on('finish', () => {
    const pathOnly = req.originalUrl.split('?')[0];
    console.log(`[${req.requestId}] ${req.method} ${pathOnly} ${res.statusCode} ${Date.now() - started}ms`);
  });
  next();
}
