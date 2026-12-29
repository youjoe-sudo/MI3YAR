// فحص اتصال قاعدة البيانات دون طباعة أي بيانات اتصال سرية
process.loadEnvFile();
const { default: pg } = await import('pg');
const raw = process.env.DATABASE_POOL_URL || process.env.DATABASE_URL || '';
const dbUrlLooksPg = /^postgres(ql)?:\/\//i.test((process.env.DATABASE_URL || '').trim());
console.log('DATABASE_URL valid postgres URL:', dbUrlLooksPg, '| DATABASE_POOL_URL set:', Boolean(process.env.DATABASE_POOL_URL));
const which = process.env.DATABASE_POOL_URL ? 'DATABASE_POOL_URL' : process.env.DATABASE_URL ? 'DATABASE_URL' : 'none';
let conn = raw.trim();
// pg لا يتعامل مع sslmode=require في الرابط كما نتوقع، نزيله ونضبط ssl يدويًا
const isPgUrl = /^postgres(ql)?:\/\//i.test(conn);
console.log('source:', which, '| isPostgresUrl:', isPgUrl, '| host:', (() => { try { return new URL(conn).host; } catch { return '-'; } })());
if (!isPgUrl) {
  console.log('SKIP: not a postgres connection string');
  process.exit(0);
}
const sslDisabled = /[?&]sslmode=disable/i.test(conn);
const pool = new pg.Pool({
  connectionString: conn,
  ssl: sslDisabled ? undefined : { rejectUnauthorized: false },
  connectionTimeoutMillis: 15000,
  max: 2,
});
pool.on('error', (e) => console.log('pool error:', e.message));
try {
  const r = await pool.query('select version() as version, current_user as usr, current_database() as db, inet_server_port() as port, current_setting(\'server_version_num\') as ver');
  const row = r.rows[0];
  console.log('OK:', JSON.stringify({ version: row.version, user: row.usr, db: row.db, port: row.port, verNum: row.ver }));
  const t = await pool.query("select table_name from information_schema.tables where table_schema='public' order by table_name");
  console.log('tables:', t.rows.map((x) => x.table_name).join(', ') || '(none)');
  const m = await pool.query("select name from schema_migrations order by name").catch(() => ({ rows: [] }));
  console.log('migrations:', m.rows.map((x) => x.name).join(', ') || '(none)');
  const rls = await pool.query(
    "select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' order by c.relname",
  );
  console.log('rls:', rls.rows.map((x) => `${x.relname}=${x.relrowsecurity ? 'on' : 'off'}${x.relforcerowsecurity ? '(force)' : ''}`).join(', '));
  const roles = await pool.query("select rolname, rolbypassrls, rolsuper from pg_roles where rolname in (current_user, 'anon', 'authenticated')");
  console.log('roles:', JSON.stringify(roles.rows));
  const grants = await pool.query(
    "select grantee, count(*)::int as n from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated') group by grantee",
  );
  console.log('grants to anon/authenticated:', JSON.stringify(grants.rows));
} catch (e) {
  console.log('FAIL:', e.code || '', e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
