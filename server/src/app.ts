import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { requestId, requestLogger } from './middleware/observability.js';
import { corsLockdown, csrfProtection, securityHeaders } from './middleware/security.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { attachUser } from './middleware/auth.js';
import { authRouter } from './modules/auth/routes.js';
import { checksRouter } from './modules/checks/routes.js';
import { reportsRouter } from './modules/reports/routes.js';
import { publicRouter } from './modules/public/routes.js';
import { adminRouter } from './modules/admin/routes.js';
import { config } from './config/env.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(here, '../../dist');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // عدد الوكلاء العكسيين الموثوقين (TRUST_PROXY) — يمنع تزوير X-Forwarded-For لتجاوز حدود الطلبات
  app.set('trust proxy', config.trustProxy);

  app.use(requestId);
  app.use(requestLogger);
  app.use(securityHeaders);
  app.use(corsLockdown);
  app.use(express.json({ limit: '64kb' }));
  app.use(cookieParser());
  app.use(attachUser);

  // واجهة API بإصدار واضح
  const api = express.Router();
  api.use(csrfProtection);
  api.use('/auth', authRouter);
  api.use('/checks', checksRouter);
  api.use('/admin', adminRouter);
  api.use('/', publicRouter);
  api.use('/', reportsRouter);

  app.use('/api/v1', api);

  // توافق بسيط مع المسارات القديمة غير المستخدمة
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'استخدم مسارات /api/v1/.', requestId: req.requestId });
  });

  // خدمة الواجهة المبنية في الإنتاج
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, { index: false, maxAge: '1h' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
