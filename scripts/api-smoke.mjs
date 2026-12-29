// فحص تشغيل وأمان أساسي للمسارات الحرجة (لا يحفظ أي بيانات في المستودع)
const base = 'http://localhost:8787';
const api = base + '/api/v1';

function client() {
  let cookie = '';
  async function req(method, path, body, opts = {}) {
    const headers = { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) };
    if (!opts.noCsrf) headers['X-Requested-With'] = 'miyar-web';
    if (cookie) headers.Cookie = cookie;
    if (opts.origin) headers.Origin = opts.origin;
    const r = await fetch(path.startsWith('http') ? path : api + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
    const sc = r.headers.getSetCookie?.() || [];
    for (const c of sc) {
      const kv = c.split(';')[0];
      if (kv.startsWith('miyar_session=')) cookie = kv;
    }
    const t = await r.text();
    let json = null;
    try { json = JSON.parse(t); } catch { /* html */ }
    return { status: r.status, json, text: t, headers: r.headers };
  }
  return { req, getCookie: () => cookie, clearCookie: () => { cookie = ''; } };
}

let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
}

const g = client();
const admin = client();
const u1 = client();
const u2 = client();

// 1. الصحة والواجهة
const html = await g.req('GET', base + '/');
check('SPA served', html.status === 200 && html.text.includes('id="root"'));
const health = await g.req('GET', '/health');
check('health', health.status === 200 && health.json?.data?.database === 'connected', JSON.stringify(health.json));
const meta = await g.req('GET', '/meta');
const providers = meta.json?.data?.providers || {};
check('meta providers', meta.status === 200 && (providers.search === null || typeof providers.search === 'string') && typeof providers.llm === 'boolean', JSON.stringify(meta.json));
const limitedMode = providers.search === null && providers.llm === false;
console.log(`INFO providers search=${providers.search} llm=${providers.llm} model=${providers.llmModel} db=${meta.json?.data?.databaseKind} source=${meta.json?.data?.databaseSource}`);
const sec = await g.req('GET', '/health');
check('security headers', Boolean(sec.headers.get('x-content-type-options')) && Boolean(sec.headers.get('content-security-policy')));

// 2. أمثلة توضيحية ومعرفة ومصادر
const demo = await g.req('GET', '/demo');
check('demo list 3', demo.json?.data?.demos?.length === 3);
const demoR = await g.req('GET', '/demo/demo-conflict');
check('demo conflict report', demoR.json?.data?.report?.isDemo === true && demoR.json?.data?.report?.status === 'CONFLICT_FOUND');
check('knowledge list', (await g.req('GET', '/knowledge')).json?.data?.articles?.length >= 4);
check('trusted sources', (await g.req('GET', '/trusted-sources')).json?.data?.sources?.length >= 8);

// 3. فحص حقيقي مع رابط عام
const text = 'برنامج التدريب الصيفي لطلاب المرحلة الثانوية. التقديم مجاني بالكامل. آخر موعد للتقديم هو 15 يناير 2026. سجل عبر https://example.com/apply';
const c1 = await g.req('POST', '/checks', { text, url: 'https://example.com/', opportunityType: 'training' });
const rep1 = c1.json?.data?.report;
check('guest check created', c1.status === 201 && Boolean(rep1?.id), JSON.stringify(c1.json).slice(0, 300));
check('claims extracted', (rep1?.claims?.length || 0) >= 2, JSON.stringify(rep1?.claims?.map((c) => c.type)));
check('link reviewed ok', rep1?.linkChecks?.[0]?.status === 'ok', JSON.stringify(rep1?.linkChecks?.[0]));
if (limitedMode) check('limited mode declared', rep1?.mode === 'limited' && rep1?.limitations?.length > 0, JSON.stringify({ mode: rep1?.mode, limits: rep1?.limitations?.length }));
else check('live mode declared', rep1?.mode === 'live', JSON.stringify({ mode: rep1?.mode }));

// 4. SSRF
const ssrf1 = await g.req('POST', '/checks', { text, url: 'http://127.0.0.1:8787/api/v1/health', opportunityType: 'other' });
check('SSRF loopback blocked', ssrf1.status === 201 && ssrf1.json?.data?.report?.linkChecks?.[0]?.status === 'blocked', JSON.stringify(ssrf1.json?.data?.report?.linkChecks?.[0]));
const ssrf2 = await g.req('POST', '/checks', { text, url: 'http://169.254.169.254/latest/meta-data/', opportunityType: 'other' });
check('SSRF metadata blocked', ssrf2.status === 201 && ssrf2.json?.data?.report?.linkChecks?.[0]?.status === 'blocked');
const ssrf3 = await g.req('POST', '/checks', { text, url: 'file:///etc/passwd', opportunityType: 'other' });
check('file:// URL rejected', ssrf3.status === 400);
const ssrf6 = await g.req('POST', '/checks', { text, url: 'http://[::1]/', opportunityType: 'other' });
check('SSRF IPv6 loopback blocked', ssrf6.status === 201 && ssrf6.json?.data?.report?.linkChecks?.[0]?.status === 'blocked', JSON.stringify(ssrf6.json?.data?.report?.linkChecks?.[0]));
const ssrf7 = await g.req('POST', '/checks', { text, url: 'http://[0:0:0:0:0:0:0:1]/', opportunityType: 'other' });
check('SSRF expanded IPv6 loopback blocked', ssrf7.status === 201 && ssrf7.json?.data?.report?.linkChecks?.[0]?.status === 'blocked', JSON.stringify(ssrf7.json?.data?.report?.linkChecks?.[0]));
const ssrf8 = await g.req('POST', '/checks', { text, url: 'http://[::ffff:127.0.0.1]/', opportunityType: 'other' });
check('SSRF IPv4-mapped IPv6 blocked', ssrf8.status === 201 && ssrf8.json?.data?.report?.linkChecks?.[0]?.status === 'blocked', JSON.stringify(ssrf8.json?.data?.report?.linkChecks?.[0]));
const ssrf9 = await g.req('POST', '/checks', { text: text + ' http://[::1]/secret', opportunityType: 'other' });
check('embedded IPv6 loopback link blocked', ssrf9.json?.data?.report?.linkChecks?.some((l) => l.status === 'blocked' && l.url.includes('::1')), JSON.stringify(ssrf9.json?.data?.report?.linkChecks));
const ssrf4 = await g.req('POST', '/checks', { text: text + ' http://localhost:8787/secret', opportunityType: 'other' });
check('localhost link flagged blocked', ssrf4.json?.data?.report?.linkChecks?.some((l) => l.status === 'blocked'), JSON.stringify(ssrf4.json?.data?.report?.linkChecks));

// 5. CSRF + Origin
const noCsrf = await g.req('POST', '/checks', { text }, { noCsrf: true });
check('CSRF header required', noCsrf.status === 403);
const badOrigin = await g.req('POST', '/checks', { text }, { origin: 'https://evil.example' });
check('foreign Origin rejected', badOrigin.status === 403);

// 6. تسجيل الدخول والصلاحيات
const reg1 = await u1.req('POST', '/auth/register', { email: `u1_${Date.now()}@test.example`, password: 'Passw0rd!123', displayName: 'مستخدم تجريبي' });
check('register user', reg1.status === 201 && Boolean(reg1.json?.data?.user?.id), JSON.stringify(reg1.json));
const reg2 = await u2.req('POST', '/auth/register', { email: `u2_${Date.now()}@test.example`, password: 'Passw0rd!123', displayName: 'مستخدم ثانٍ' });
check('register second user', reg2.status === 201);
const me1 = await u1.req('GET', '/auth/me');
check('session cookie works', me1.json?.data?.user?.email?.startsWith('u1_'));
check('cookie is httpOnly', /HttpOnly/i.test(reg1.headers.getSetCookie?.()[0] || ''));

const priv = await u1.req('POST', '/checks', { text, opportunityType: 'training' });
const pid = priv.json?.data?.report?.id;
const mine = await u1.req('GET', '/checks');
check('user check in own list', mine.json?.data?.checks?.some((c) => c.id === pid));
const otherView = await u2.req('GET', `/checks/${pid}`);
check('other user cannot view private check', otherView.status === 404);
const guestView = await g.req('GET', `/checks/${pid}`);
check('guest cannot view user check', guestView.status === 404);

// مشاركة
const share = await u1.req('POST', `/checks/${pid}/share`);
const token = share.json?.data?.token;
check('share token created', share.status === 201 && /^[a-f0-9]{48}$/.test(token || ''));
const shareView = await g.req('GET', `/share/${token}`);
check('shared report hides input', shareView.status === 200 && shareView.json?.data?.report?.inputText === '' && shareView.json?.data?.report?.shared === true);
const otherShare = await u2.req('POST', `/checks/${pid}/share`);
check('other user cannot share', otherShare.status === 403);
const revoke = await u1.req('DELETE', `/checks/${pid}/share`);
check('share revoked', revoke.status === 200 && (await g.req('GET', `/share/${token}`)).status === 404);

// تصعيد الصلاحيات
const escalate = await u1.req('PATCH', '/admin/users/' + reg1.json.data.user.id, { role: 'admin' });
check('user cannot self-escalate', escalate.status === 403);
const adminAsUser = await u1.req('GET', '/admin/overview');
check('user denied admin endpoint', adminAsUser.status === 403);

// 7. المدير
const adminEmail = process.env.ADMIN_EMAIL_FOR_TEST || 'admin@miyar.local';
const adminPass = process.env.ADMIN_PASS_FOR_TEST || '';
if (adminPass) {
  const login = await admin.req('POST', '/auth/login', { email: adminEmail, password: adminPass });
  check('admin login', login.status === 200 && login.json?.data?.user?.role === 'admin', JSON.stringify(login.json));
  const ov = await admin.req('GET', '/admin/overview');
  check('admin overview', ov.status === 200 && typeof ov.json?.data?.users === 'number');
  const review = await admin.req('PATCH', `/admin/checks/${rep1.id}/review`, { note: 'ملاحظة مراجعة تجريبية' });
  check('admin adds review note', review.status === 200);
  const after = await g.req('GET', `/checks/${rep1.id}`);
  const r0 = rep1.claims[0];
  const r1 = after.json?.data?.report?.claims?.[0];
  check('review note visible', after.json?.data?.report?.humanReviewNote === 'ملاحظة مراجعة تجريبية');
  check('original evidence unchanged', Boolean(r0 && r1) && r0.status === r1.status && r0.text === r1.text && r0.explanation === r1.explanation && JSON.stringify(r0.evidence) === JSON.stringify(r1.evidence) && after.json?.data?.report?.status === rep1.status, JSON.stringify({ r0: r0?.status, r1: r1?.status }));
  const audit = await admin.req('GET', '/admin/audit');
  check('audit log recorded', audit.json?.data?.logs?.some((l) => l.action === 'check.review_note_set'));
  const flag = await g.req('POST', `/checks/${rep1.id}/reports`, { reason: 'incorrect_result', details: 'بلاغ تجريبي' });
  check('guest can flag result', flag.status === 201);
  const reports = await admin.req('GET', '/admin/reports');
  const rid = reports.json?.data?.reports?.find((r) => r.checkId === rep1.id)?.id;
  check('flag listed for admin', Boolean(rid));
  if (rid) check('admin updates report', (await admin.req('PATCH', `/admin/reports/${rid}`, { status: 'resolved', adminNote: 'تمت المراجعة' })).status === 200);
  const addSrc = await admin.req('POST', '/admin/sources', { name: 'جهة اختبار', domain: `test-${Date.now()}.example`, category: 'اختبار', officialUrl: 'https://example.org/' });
  check('admin adds source', addSrc.status === 201);
  if (addSrc.status === 201) check('admin deletes source', (await admin.req('DELETE', `/admin/sources/${addSrc.json.data.source.id}`)).status === 200);
  const selfDisable = await admin.req('PATCH', `/admin/users/${login.json.data.user.id}`, { disabled: true });
  check('admin cannot disable self', selfDisable.status === 400);
} else {
  console.log('SKIP admin tests (ADMIN_PASS_FOR_TEST not set)');
}

// 8. حذف الحساب
const del = await u2.req('DELETE', '/auth/account', { password: 'Passw0rd!123' });
check('delete account', del.status === 200 && (await u2.req('GET', '/auth/me')).json?.data?.user === null);
const delWrong = await u1.req('DELETE', '/auth/account', { password: 'wrong-password' });
check('delete account needs password', delWrong.status === 401);

// 9. logout
await u1.req('POST', '/auth/logout');
check('logout clears session', (await u1.req('GET', '/auth/me')).json?.data?.user === null);

console.log(`\nSUMMARY pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
