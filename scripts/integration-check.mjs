// اختبار تكامل شامل عبر HTTP مع الخادم المتصل بقاعدة PostgreSQL حقيقية (Supabase).
// ينشئ مستخدم اختبار فريدًا ثم يحذف حسابه في النهاية (حذف الحساب يحذف فحوصاته أيضًا) — لا يترك بيانات تجريبية.
// التشغيل: node scripts/integration-check.mjs
// متغيرات اختيارية: ADMIN_EMAIL_FOR_TEST / ADMIN_PASS_FOR_TEST لاختبار حساب المدير.
try { process.loadEnvFile(); } catch { /* لا يوجد .env */ }
const base = 'http://localhost:8787';
const api = base + '/api/v1';
let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
}

let cookie = '';
async function req(method, path, body, opts = {}) {
  const headers = { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) };
  if (!opts.noCsrf) headers['X-Requested-With'] = 'miyar-web';
  if (cookie) headers.Cookie = cookie;
  const r = await fetch(path.startsWith('http') ? path : api + path, {
    method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual',
  });
  for (const c of r.headers.getSetCookie?.() || []) {
    const kv = c.split(';')[0];
    if (kv.startsWith('miyar_session=')) cookie = kv === 'miyar_session=' ? '' : kv;
  }
  const t = await r.text();
  let json = null;
  try { json = JSON.parse(t); } catch { /* html */ }
  return { status: r.status, json, text: t };
}

const health = await req('GET', '/health');
check('health connected', health.status === 200 && health.json?.data?.database === 'connected', JSON.stringify(health.json));
check('database is postgres', health.json?.data?.databaseKind === 'postgres', JSON.stringify(health.json));
const meta = await req('GET', '/meta');
console.log('INFO meta:', JSON.stringify({ dbKind: meta.json?.data?.databaseKind, dbSource: meta.json?.data?.databaseSource, providers: meta.json?.data?.providers }));
check('meta shows real providers', meta.json?.data?.providers?.llm === true && typeof meta.json?.data?.providers?.search === 'string' && typeof meta.json?.data?.providers?.llmModel === 'string', JSON.stringify(meta.json?.data?.providers));

const email = `it_${Date.now()}@test.example`;
const password = 'ItPass!2026x';
const reg = await req('POST', '/auth/register', { email, password, displayName: 'مستخدم تكامل' });
check('register on postgres', reg.status === 201 && Boolean(reg.json?.data?.user?.id), JSON.stringify(reg.json));
const uid = reg.json?.data?.user?.id;

const text = 'برنامج التدريب الصيفي لطلاب المرحلة الثانوية تنظمه جامعة القاهرة. التقديم مجاني بالكامل. آخر موعد للتقديم هو 15 يناير 2026. للتسجيل زيارة https://example.com/apply';
const started = Date.now();
const created = await req('POST', '/checks', { text, url: 'https://example.com/', opportunityType: 'training' });
const report = created.json?.data?.report;
console.log(`INFO check durationMs: ${Date.now() - started} | status: ${report?.status} | mode: ${report?.mode} | claims: ${report?.claims?.length} | sources: ${report?.sources?.length}`);
check('create check on postgres', created.status === 201 && Boolean(report?.id), JSON.stringify(created.json).slice(0, 300));
check('report persisted & returned', (report?.claims?.length || 0) >= 2 && (report?.stages?.length || 0) >= 7);
check('evidence references only fetched/search sources', (report?.claims || []).every((c) => (c.evidence || []).every((e) => report.sources.some((s) => s.id === e.sourceId && s.url === e.url))));

const list = await req('GET', '/checks');
check('listed in own history', list.json?.data?.checks?.some((c) => c.id === report?.id));
const fetched = await req('GET', `/checks/${report.id}`);
check('get check by id', fetched.status === 200 && fetched.json?.data?.report?.id === report.id && fetched.json?.data?.report?.claims?.[0]?.text === report.claims[0].text);

// التحقق من تخزين بيانات المحرك متعدد المصادر في PostgreSQL الحقيقية
const conn = (process.env.DATABASE_POOL_URL || process.env.DATABASE_URL || '').trim();
if (/^postgres(ql)?:\/\//i.test(conn)) {
  const { default: pg } = await import('pg');
  const sslDisabled = /[?&]sslmode=disable/i.test(conn);
  const pool = new pg.Pool({ connectionString: conn, ssl: sslDisabled ? undefined : { rejectUnauthorized: false }, max: 2, connectionTimeoutMillis: 15000 });
  try {
    const id = report.id;
    const q = await pool.query('SELECT COUNT(*)::int AS n FROM search_queries WHERE check_id=$1', [id]);
    const r = await pool.query('SELECT COUNT(*)::int AS n FROM search_results WHERE check_id=$1', [id]);
    const s = await pool.query('SELECT COUNT(*)::int AS n, COUNT(fetch_mode)::int AS modes, COUNT(provider)::int AS providers, COUNT(source_type)::int AS types FROM sources WHERE check_id=$1', [id]);
    const c = await pool.query("SELECT COUNT(*)::int AS n FROM claims WHERE check_id=$1 AND claim_status IN ('SUPPORTED','PARTIALLY_SUPPORTED','CONTRADICTED','CONFLICTING_EVIDENCE','OUTDATED','UNVERIFIED','NOT_APPLICABLE','NOT_CHECKED')", [id]);
    const chk = await pool.query('SELECT research_summary, engine_version FROM checks WHERE id=$1', [id]);
    check('search queries persisted in postgres', q.rows[0].n > 0, JSON.stringify(q.rows[0]));
    check('search results persisted in postgres', r.rows[0].n >= q.rows[0].n, JSON.stringify(r.rows[0]));
    check('sources new columns populated', s.rows[0].n > 0 && s.rows[0].modes === s.rows[0].n && s.rows[0].providers > 0 && s.rows[0].types === s.rows[0].n, JSON.stringify(s.rows[0]));
    check('expanded claim statuses accepted by constraint', c.rows[0].n === report.claims.length, JSON.stringify({ db: c.rows[0].n, report: report.claims.length }));
    check('research summary and engine version stored', chk.rows[0]?.engine_version === '2.0.0' && Boolean(chk.rows[0]?.research_summary), JSON.stringify({ v: chk.rows[0]?.engine_version, hasResearch: Boolean(chk.rows[0]?.research_summary) }));
  } finally {
    await pool.end();
  }
} else {
  console.log('SKIP direct postgres persistence checks (no postgres connection string)');
}

const share = await req('POST', `/checks/${report.id}/share`);
const token = share.json?.data?.token;
const shared = await req('GET', `/share/${token}`);
check('share works, hides input', share.status === 201 && shared.status === 200 && shared.json?.data?.report?.inputText === '');
const revoke = await req('DELETE', `/checks/${report.id}/share`);
check('share revoked', revoke.status === 200 && (await req('GET', `/share/${token}`)).status === 404);

const adminEmail = process.env.ADMIN_EMAIL_FOR_TEST || process.env.ADMIN_EMAIL;
const adminPassword = process.env.ADMIN_PASS_FOR_TEST || process.env.ADMIN_PASSWORD;
if (adminEmail && adminPassword) {
  const savedCookie = cookie;
  cookie = '';
  const login = await req('POST', '/auth/login', { email: adminEmail, password: adminPassword });
  check('admin login on postgres', login.status === 200 && login.json?.data?.user?.role === 'admin', `status=${login.status}`);
  if (login.status === 200) {
    const ov = await req('GET', '/admin/overview');
    check('admin overview on postgres', ov.status === 200 && typeof ov.json?.data?.users === 'number');
    const auditBefore = (await req('GET', '/admin/audit')).json?.data?.logs?.length ?? 0;
    const note = await req('PATCH', `/admin/checks/${report.id}/review`, { note: 'ملاحظة تكامل مؤقتة' });
    check('admin note stored on postgres', note.status === 200);
    const after = await req('GET', `/checks/${report.id}`);
    // JSONB قد يعيد ترتيب مفاتيح الكائنات؛ نقارن المحتوى بترتيب مفاتيح ثابت
    const canon = (v) => JSON.stringify(v, (_k, val) => (val && typeof val === 'object' && !Array.isArray(val) ? Object.fromEntries(Object.keys(val).sort().map((k) => [k, val[k]])) : val));
    check(
      'evidence unchanged after admin note',
      after.status === 200 && after.json?.data?.report?.humanReviewNote === 'ملاحظة تكامل مؤقتة' && canon(after.json?.data?.report?.claims) === canon(report.claims) && after.json?.data?.report?.status === report.status && canon(after.json?.data?.report?.sources) === canon(report.sources),
      JSON.stringify({ note: after.json?.data?.report?.humanReviewNote, claimsEq: canon(after.json?.data?.report?.claims) === canon(report.claims), srcEq: canon(after.json?.data?.report?.sources) === canon(report.sources) }),
    );
    check('audit log in postgres', ((await req('GET', '/admin/audit')).json?.data?.logs?.length ?? 0) === auditBefore + 1);
  }
  cookie = savedCookie;
}

const del = await req('DELETE', '/auth/account', { password });
check('delete test account (cascades checks)', del.status === 200 && (await req('GET', '/auth/me')).json?.data?.user === null);
cookie = '';
const afterDel = await req('GET', `/checks/${report.id}`);
check('deleted account check is gone', afterDel.status === 404);
void uid;

console.log(`\nSUMMARY pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
