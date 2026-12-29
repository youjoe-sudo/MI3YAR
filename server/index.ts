import { config } from './src/config/env.js';
import { getDb, closeDb } from './src/database/connection/index.js';
import { runMigrations } from './src/database/migrate.js';
import { seedDatabase } from './src/database/seed.js';
import { deleteExpiredSessions } from './src/database/repositories/sessions.repo.js';
import { createApp } from './src/app.js';
import { createServer } from 'node:http';

async function main() {
  const db = getDb();
  console.log(
    `[miyar] قاعدة البيانات: ${db.kind === 'postgres' ? `PostgreSQL (عبر ${config.databaseSource === 'pool' ? 'DATABASE_POOL_URL' : 'DATABASE_URL'})` : 'PGlite محلية للتطوير (لم يُضبط رابط PostgreSQL صالح)'}`,
  );

  const applied = await runMigrations(db);
  if (applied.length) console.log(`[miyar] تم تطبيق الترحيلات: ${applied.join(', ')}`);

  await seedDatabase();
  await deleteExpiredSessions().catch(() => {});
  setInterval(() => deleteExpiredSessions().catch(() => {}), 60 * 60_000).unref();

  const app = createApp();
  const server = createServer(app);
  server.listen(config.port, () => {
    console.log(`[miyar] الخادم يعمل على المنفذ ${config.port} (${config.nodeEnv})`);
  });

  const shutdown = async () => {
    server.close();
    await closeDb().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((e) => {
  console.error('[miyar] فشل بدء التشغيل:', e instanceof Error ? e.message : e);
  process.exit(1);
});
