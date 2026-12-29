// فحص بصري آلي: يلتقط لقطات Desktop/Mobile بالوضعين الفاتح والداكن ويفحص overflow وأخطاء الكونسول.
// يتطلب خادمًا يعمل على 8790 (بيانات QA منفصلة). التشغيل: node scripts/visual-qa.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'http://localhost:8790';
const API = BASE + '/api/v1';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = path.resolve('scripts/shots');
const PROFILE = path.resolve('data/chrome-qa-profile');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.rmSync(PROFILE, { recursive: true, force: true });

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function apiLogin(pathname, body) {
  const r = await fetch(API + pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'miyar-web' },
    body: JSON.stringify(body),
  });
  const sc = r.headers.getSetCookie?.() || [];
  const c = sc.find((x) => x.startsWith('miyar_session='));
  return c ? c.split(';')[0].split('=')[1] : '';
}

// تجهيز بيانات QA: مستخدم + فحص + مشاركة + مدير
const ts = Date.now();
const userCookie = await apiLogin('/auth/register', { email: `qa_${ts}@test.example`, password: 'QaPass!2026', displayName: 'مستخدم الفحص البصري' });
const created = await fetch(API + '/checks', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'miyar-web', Cookie: `miyar_session=${userCookie}` },
  body: JSON.stringify({
    text: 'برنامج التدريب الصيفي لطلاب المرحلة الثانوية. التقديم مجاني بالكامل. آخر موعد للتقديم هو 15 يناير 2026. للتسجيل زيارة https://example.com/apply',
    url: 'https://example.com/',
    opportunityType: 'training',
  }),
});
const reportId = (await created.json())?.data?.report?.id;
const shareRes = await fetch(`${API}/checks/${reportId}/share`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'miyar-web', Cookie: `miyar_session=${userCookie}` },
  body: '{}',
});
const shareToken = (await shareRes.json())?.data?.token;
const adminCookie = await apiLogin('/auth/login', { email: 'qa@test.local', password: 'QA-Pass-2026' });
console.log('QA data:', JSON.stringify({ reportId: Boolean(reportId), share: Boolean(shareToken), user: Boolean(userCookie), admin: Boolean(adminCookie) }));

const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check',
  '--disable-gpu', '--hide-scrollbars', '--disable-extensions', 'about:blank',
], { stdio: 'ignore' });

let wsUrl = '';
for (let i = 0; i < 50; i++) {
  try {
    const list = await (await fetch('http://127.0.0.1:9333/json/list')).json();
    const page = list.find((t) => t.type === 'page');
    if (page?.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
  } catch { /* retry */ }
  await sleep(200);
}
if (!wsUrl) { console.error('FAIL could not connect to Chrome'); chrome.kill(); process.exit(1); }

const ws = new WebSocket(wsUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let nextId = 1;
const pending = new Map();
const events = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const p = pending.get(msg.id); pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
  } else if (msg.method) {
    events.push(msg);
  }
};
function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Network.enable');

let scriptId = null;
async function capture({ name, route, width, height, theme, cookie }) {
  const errors = [];
  const startIdx = events.length;
  await send('Network.deleteCookies', { name: 'miyar_session', url: BASE });
  if (cookie) await send('Network.setCookie', { name: 'miyar_session', value: cookie, url: BASE, httpOnly: true });
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  await send('Page.resetNavigationHistory').catch(() => {});
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
  if (scriptId) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId });
  const added = await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `try{localStorage.setItem('miyar_theme','${theme}')}catch(e){}`,
  });
  scriptId = added.identifier;

  const loaded = new Promise((resolve) => {
    const check = () => {
      if (events.some((e, i) => i >= startIdx && e.method === 'Page.loadEventFired')) return resolve();
      setTimeout(check, 50);
    };
    check();
  });
  await send('Page.navigate', { url: BASE + route });
  await Promise.race([loaded, sleep(12000)]);
  // انتظار زوال هياكل التحميل واكتمال جلب البيانات
  for (let i = 0; i < 30; i++) {
    const r = await send('Runtime.evaluate', {
      expression: `(document.querySelectorAll('.skeleton').length === 0 && document.querySelector('.page') !== null && document.fonts.status === 'loaded')`,
      returnByValue: true,
    });
    if (r.result?.value) break;
    await sleep(200);
  }
  await sleep(500);
  const metrics = await send('Runtime.evaluate', {
    expression: `JSON.stringify({
      title: document.title,
      h1: document.querySelector('h1')?.textContent?.trim()?.slice(0,60) || '',
      overflowX: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth,
      bodyOverflowX: Math.abs(window.scrollX) > 1 ? Math.abs(window.scrollX) : 0,
      innerW: window.innerWidth,
      clientW: document.documentElement.clientWidth,
      themeAttr: document.documentElement.getAttribute('data-theme'),
      skeletons: document.querySelectorAll('.skeleton').length,
      alerts: Array.from(document.querySelectorAll('[role=alert]')).map(e=>e.textContent.trim().slice(0,80)),
      hasMain: Boolean(document.querySelector('main')),
      lang: document.documentElement.getAttribute('lang'),
      dir: document.documentElement.getAttribute('dir')
    })`,
    returnByValue: true,
  });
  const m = JSON.parse(metrics.result.value);
  for (const e of events.slice(startIdx)) {
    if (e.method === 'Runtime.exceptionThrown') errors.push('exception: ' + (e.params?.exceptionDetails?.exception?.description || e.params?.exceptionDetails?.text || '').slice(0, 200));
    if (e.method === 'Log.entryAdded' && e.params?.entry?.level === 'error') {
      const t = e.params.entry.text || '';
      if (!/favicon/i.test(t)) errors.push('log: ' + t.slice(0, 200));
    }
    if (e.method === 'Runtime.consoleAPICalled' && e.params?.type === 'error') {
      const t = (e.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 200);
      if (!/favicon/i.test(t)) errors.push('console: ' + t);
    }
  }
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 72 });
  fs.writeFileSync(path.join(OUT, `${name}.jpeg`), Buffer.from(shot.data, 'base64'));
  return { ...m, errors };
}

const publicPages = [
  ['home', '/'], ['check', '/check'], ['demo-list', '/demo'], ['demo-conflict', '/demo/demo-conflict'],
  ['knowledge', '/knowledge'], ['knowledge-article', '/knowledge/how-to-read-opportunity-ads'],
  ['sources', '/sources'], ['how-it-works', '/how-it-works'], ['about', '/about'], ['privacy', '/privacy'],
  ['login', '/login'], ['register', '/register'], ['not-found', '/no-such-page'], ['share', `/share/${shareToken}`],
];
const mobilePages = new Set(['home', 'check', 'demo-conflict', 'knowledge-article', 'sources', 'login', 'dashboard', 'report', 'admin', 'share']);
const narrowPages = new Set(['home', 'check', 'demo-conflict', 'report', 'admin']);
const authPages = [
  ['dashboard', '/dashboard', () => userCookie], ['report', `/report/${reportId}`, () => userCookie], ['admin', '/admin', () => adminCookie],
];

let problems = 0;
const results = [];
async function runSet(label, width, height, theme, pages) {
  for (const [name, route, cookieFn] of pages) {
    const cookie = cookieFn ? cookieFn() : undefined;
    const m = await capture({ name: `${name}-${label}-${theme}`, route, width, height, theme, cookie });
    const flag = (m.overflowX > 1 || m.bodyOverflowX > 1) ? `OVERFLOW(doc=${m.overflowX},scrollX=${m.bodyOverflowX})` : '';
    if (flag || m.errors.length) problems++;
    results.push({ name, label, theme, overflow: m.overflowX, h1: m.h1, flag, errors: m.errors, dir: m.dir });
    console.log(`${flag || (m.errors.length ? 'ERR' : 'OK')} ${name}-${label}-${theme} overflow=${m.overflowX} dir=${m.dir} h1="${m.h1}"${m.errors.length ? ' errors=' + JSON.stringify(m.errors) : ''}${m.alerts?.length ? ' alerts=' + JSON.stringify(m.alerts) : ''}`);
  }
}

for (const theme of ['light', 'dark']) {
  await runSet('desktop', 1440, 900, theme, [...publicPages, ...authPages]);
}
for (const theme of ['light', 'dark']) {
  await runSet('mobile', 390, 844, theme, [...publicPages, ...authPages].filter(([n]) => mobilePages.has(n)));
}
for (const theme of ['light', 'dark']) {
  await runSet('narrow', 320, 700, theme, [...publicPages, ...authPages].filter(([n]) => narrowPages.has(n)));
}

console.log(`\nSUMMARY pages=${results.length} problems=${problems}`);
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(results, null, 2));
ws.close();
chrome.kill();
process.exit(problems ? 1 : 0);
