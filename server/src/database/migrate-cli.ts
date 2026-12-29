// تشغيل الترحيلات فقط: npm run migrate (يُستخدم عند تجهيز قاعدة Supabase)
import { getDb, closeDb } from './connection/index.js';
import { runMigrations } from './migrate.js';

async function main() {
  const db = getDb();
  console.log(`[migrate] الاتصال: ${db.kind === 'postgres' ? 'PostgreSQL (DATABASE_POOL_URL أو DATABASE_URL)' : 'PGlite محلية للتطوير'}`);
  const ran = await runMigrations(db);
  console.log(ran.length ? `[migrate] تم تطبيق: ${ran.join(', ')}` : '[migrate] لا توجد ترحيلات جديدة.');
  // التحقق من أن الاتصال حي فعلًا بعد الترحيل
  await db.query('SELECT 1');
  console.log('[migrate] الاتصال بقاعدة البيانات سليم.');
  await closeDb();
}

main().catch((e) => {
  console.error('[migrate] فشل:', e instanceof Error ? e.message : e);
  process.exit(1);
});
