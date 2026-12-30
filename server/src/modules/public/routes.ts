import { Router } from 'express';
import { asyncH, ok } from '../../core/http.js';
import { getDb } from '../../database/connection/index.js';
import { listTrustedSources } from '../../database/repositories/sources.repo.js';
import { getArticleBySlug, listArticles } from '../../database/repositories/knowledge.repo.js';
import { getSearchProvider } from '../../providers/search.js';
import { hasLlm } from '../../providers/llm.js';
import { DEMO_REPORTS } from '../../services/verification/demo.js';
import { ENGINE_VERSION } from '../../services/verification/run.js';
import { HttpError } from '../../core/http.js';
import { config } from '../../config/env.js';

export const publicRouter = Router();

publicRouter.get(
  '/health',
  asyncH(async (_req, res) => {
    let dbOk = false;
    try {
      await getDb().query('SELECT 1');
      dbOk = true;
    } catch {
      dbOk = false;
    }
    return ok(res, { status: dbOk ? 'ok' : 'degraded', database: dbOk ? 'connected' : 'unavailable', databaseKind: getDb().kind });
  }),
);

publicRouter.get('/meta', (_req, res) => {
  const db = getDb();
  return ok(res, {
    engineVersion: ENGINE_VERSION,
    providers: {
      search: getSearchProvider()?.name ?? null,
      searchProviders: config.searchProviders,
      llm: hasLlm(),
      llmProvider: hasLlm() ? config.aiProvider || null : null,
      llmModel: hasLlm() ? config.aiModel : null,
    },
    databaseKind: db.kind, // 'postgres' عند رابط PostgreSQL صالح (Supabase) أو 'pglite' للتطوير المحلي
    databaseMode: db.kind === 'postgres' ? 'supabase-or-postgres' : 'local-dev-fallback',
    configuredDatabaseUrl: config.databaseSource !== 'none',
    databaseSource: config.databaseSource,
  });
});

publicRouter.get(
  '/trusted-sources',
  asyncH(async (_req, res) => {
    const sources = await listTrustedSources(true);
    return ok(res, {
      sources: sources.map((s) => ({
        id: s.id, name: s.name, domain: s.domain, category: s.category, officialUrl: s.official_url, verificationNotes: s.verification_notes, updatedAt: s.updated_at,
      })),
    });
  }),
);

publicRouter.get(
  '/knowledge',
  asyncH(async (_req, res) => {
    const rows = await listArticles(true);
    return ok(res, { articles: rows.map((a) => ({ slug: a.slug, title: a.title, summary: a.summary, updatedAt: a.updated_at })) });
  }),
);

publicRouter.get(
  '/knowledge/:slug',
  asyncH(async (req, res) => {
    const article = await getArticleBySlug(String(req.params.slug), true);
    if (!article) throw new HttpError(404, 'المقال غير موجود.');
    return ok(res, { article });
  }),
);

publicRouter.get('/demo', (_req, res) => {
  return ok(res, {
    demos: DEMO_REPORTS.map((d) => ({ id: d.id, status: d.status, title: d.summary, opportunityType: d.opportunityType, claims: d.claims.length })),
  });
});

publicRouter.get('/demo/:id', (req, res) => {
  const demo = DEMO_REPORTS.find((d) => d.id === req.params.id);
  if (!demo) throw new HttpError(404, 'المثال التوضيحي غير موجود.');
  return ok(res, { report: demo });
});
