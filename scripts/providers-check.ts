// اختبار مباشر لمحرك التحقق مع مزودي البحث/النموذج الحقيقيين (بدون قاعدة بيانات)
// لا يطبع أي مفاتيح أو بيانات اتصال. التشغيل: npx tsx scripts/providers-check.ts
import { hasLlm, llmInfo } from '../server/src/providers/llm.js';
import { getSearchProvider } from '../server/src/providers/search.js';
import { runVerification } from '../server/src/services/verification/run.js';

const info = llmInfo();
const search = getSearchProvider();
console.log('llm:', JSON.stringify(info), '| search:', search?.name ?? null);

const text =
  'برنامج التدريب الصيفي لطلاب المرحلة الثانوية تنظمه جامعة القاهرة. التقديم مجاني بالكامل. آخر موعد للتقديم هو 15 يناير 2026. للتسجيل زيارة https://example.com/apply';
const started = Date.now();
const report = await runVerification({ text, url: 'https://example.com/', opportunityType: 'training' }, []);
const ms = Date.now() - started;

console.log('mode:', report.mode, '| durationMs:', ms);
console.log('claims:', report.claims.length, '| types:', report.claims.map((c) => `${c.type}:${c.status}`).join(', '));
console.log('claims source:', report.stages.find((s) => s.stage === 'CLAIM_EXTRACTION')?.detail);
console.log('sources:', report.sources.length);
for (const s of report.sources) console.log(`  - [${s.tier}] ${new URL(s.url).host} | ${s.url}`);
console.log('limitations:');
for (const l of report.limitations) console.log('  -', l);

// تحقق: كل الأدلة تشير إلى مصادر حقيقية جُلبت/وردت من البحث فقط
const sourceIds = new Set(report.sources.map((s) => s.id));
const sourceUrls = new Set(report.sources.map((s) => s.url));
const badEv = report.claims.flatMap((c) => c.evidence).filter((e) => !sourceIds.has(e.sourceId) || !sourceUrls.has(e.url));
console.log('evidence refs real sources:', badEv.length === 0, '| bad:', badEv.length);
const fakeSource = report.sources.filter((s) => !/^https?:\/\//.test(s.url));
console.log('all source urls http(s):', fakeSource.length === 0);

const llmLive = hasLlm();
const searchLive = Boolean(search);
if (!llmLive && !searchLive) {
  console.log('NO PROVIDERS CONFIGURED: limited mode verified only.');
} else {
  console.log(`live check: llm=${report.stages.find((s) => s.stage === 'CLAIM_EXTRACTION')?.detail?.includes('بمساعدة نموذج') ?? false} search=${report.stages.find((s) => s.stage === 'SOURCE_DISCOVERY')?.detail}`);
}
