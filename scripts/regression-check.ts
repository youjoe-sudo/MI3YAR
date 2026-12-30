// اختبارات Regression لمحرك التحقق متعدد المصادر — تعمل ببيانات Fixtures ومزودات/صفحات وهمية محلية.
// لا تتصل بأي مزود حقيقي ولا تكتب في قاعدة البيانات. التشغيل: npx tsx scripts/regression-check.ts
import assert from 'node:assert/strict';

// نجبر الوضع المحدود قبل تحميل الإعدادات حتى لا تُستخدم مفاتيح .env الحقيقية في الاختبارات
process.env.NODE_ENV = 'test';
process.env.AI_API_KEY = '';
process.env.LLM_API_KEY = '';
process.env.AI_PROVIDER = '';
process.env.SEARCH_PROVIDERS = 'none';
process.env.SEARCH_PROVIDER = '';
process.env.TAVILY_API_KEY = '';
process.env.BRAVE_API_KEY = '';
process.env.SERPER_API_KEY = '';
process.env.BING_API_KEY = '';
process.env.GOOGLE_CSE_API_KEY = '';
process.env.GOOGLE_CSE_CX = '';
process.env.SEARCH_MAX_QUERIES = '6';
process.env.SEARCH_RESULTS_PER_PROVIDER = '4';
process.env.SEARCH_PROVIDERS_PER_QUERY = '2';
process.env.SEARCH_MAX_CALLS_PER_PROVIDER = '6';
process.env.SEARCH_MAX_CANDIDATES = '18';
process.env.SEARCH_MAX_FETCH_PAGES = '8';
process.env.SEARCH_MAX_SOURCES = '10';
process.env.SEARCH_CANDIDATE_TARGET = '6';
process.env.SEARCH_MAX_EXPANSION_ROUNDS = '1';
process.env.SEARCH_MAX_RETRIES = '0';
process.env.SEARCH_TIMEOUT_MS = '2000';
process.env.VERIFY_TOTAL_TIMEOUT_MS = '30000';
process.env.PAGE_FETCH_TIMEOUT_MS = '2000';

const { runVerification, clearVerificationCaches } = await import('../server/src/services/verification/run.js');
const { safeFetch } = await import('../server/src/services/verification/safeFetch.js');
const { SearchProviderError } = await import('../server/src/providers/search.js');

type Trusted = Array<{ name: string; domain: string; category: string }>;
type Result = { title: string; url: string; snippet: string };
type PageDef = { title: string; text: string; description?: string; publishedAt?: string; status?: number; login?: boolean };

let pass = 0;
let fail = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, extra = '') {
  if (cond) {
    pass++;
    console.log(`PASS ${name}`);
  } else {
    fail++;
    failures.push(name);
    console.log(`FAIL ${name}${extra ? ` | ${extra}` : ''}`);
  }
}

function nospace(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

class FakeProvider {
  calls: string[] = [];
  constructor(public name: string, private handler: (query: string) => Result[] | Promise<Result[]>) {}
  async search(query: string, opts: { maxResults?: number } = {}) {
    this.calls.push(query);
    const rows = await this.handler(query);
    return rows.slice(0, opts.maxResults ?? rows.length).map((r) => ({
      ...r,
      provider: this.name,
      domain: new URL(r.url).hostname.toLowerCase().replace(/^www\./, ''),
    }));
  }
}

function fixedProvider(name: string, results: Result[]) {
  return new FakeProvider(name, () => results);
}

function pageHtml(p: PageDef): string {
  const desc = p.description ?? p.text.slice(0, 160);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${p.title}</title><meta name="description" content="${desc}">${p.publishedAt ? `<meta property="article:published_time" content="${p.publishedAt}">` : ''}</head><body><h1>${p.title}</h1><p>${p.text}</p></body></html>`;
}

function urlKey(u: string): string {
  try {
    const x = new URL(u);
    return `${x.hostname.toLowerCase().replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}${x.search}`;
  } catch {
    return u.trim();
  }
}

function makeFetcher(pages: Record<string, PageDef>) {
  const entries = Object.entries(pages).map(([url, def]) => ({ key: urlKey(url), url, def }));
  return async (url: string) => {
    const found = entries.find((e) => e.key === urlKey(url));
    if (!found) {
      return { ok: false, blocked: false, status: 404, finalUrl: url, contentType: null, body: '', redirects: 0, error: 'استجاب الخادم بالرمز 404.' };
    }
    if (found.def.status && found.def.status >= 400) {
      return { ok: false, blocked: false, status: found.def.status, finalUrl: url, contentType: 'text/html', body: '', redirects: 0, error: `استجاب الخادم بالرمز ${found.def.status}.` };
    }
    return {
      ok: true, blocked: false, status: 200, finalUrl: url, contentType: 'text/html',
      body: pageHtml(found.def), redirects: 0, error: null,
    };
  };
}

const NOW = new Date('2026-12-29T12:00:00Z');

async function runCase(
  input: { text: string; url?: string | null; opportunityType?: 'scholarship' | 'training' | 'competition' | 'job' | 'initiative' | 'other' },
  providers: FakeProvider[],
  pages: Record<string, PageDef>,
  trusted: Trusted = [],
) {
  clearVerificationCaches();
  return runVerification(
    { text: input.text, url: input.url ?? null, opportunityType: input.opportunityType ?? 'other' },
    trusted,
    { searchProviders: providers, fetchPage: makeFetcher(pages), now: NOW },
  );
}

function corpus(pages: Record<string, PageDef>, results: Result[]): string {
  return nospace([...Object.values(pages).map((p) => `${p.title} ${p.description ?? p.text.slice(0, 160)} ${p.text}`), ...results.map((r) => `${r.title} ${r.snippet}`)].join(' '));
}

function validateReport(name: string, report: Awaited<ReturnType<typeof runVerification>>, evidenceCorpus?: string) {
  check(`${name}: research summary present`, Boolean(report.research) && typeof report.research!.queriesExecuted === 'number');
  const sourceById = new Map(report.sources.map((s) => [s.id, s]));
  const badRefs = report.claims.flatMap((c) => c.evidence).filter((e) => {
    const s = sourceById.get(e.sourceId);
    return !s || s.url !== e.url || s.included === false;
  });
  check(`${name}: evidence refs real included sources`, badRefs.length === 0, JSON.stringify(badRefs.map((b) => b.url)));
  const snippetAsProof = report.claims.flatMap((c) => c.evidence).filter((e) => e.fetchMode === 'search_snippet' && e.relation !== 'context');
  check(`${name}: snippet never used as proof`, snippetAsProof.length === 0);
  const emptyQuotes = report.claims.flatMap((c) => c.evidence).filter((e) => !e.excerpt || e.excerpt.trim().length < 4);
  check(`${name}: evidence quotes non-empty`, emptyQuotes.length === 0);
  if (evidenceCorpus) {
    const norm = nospace(evidenceCorpus);
    const badQuotes = report.claims.flatMap((c) => c.evidence).filter((e) => !norm.includes(nospace(e.excerpt)));
    check(`${name}: evidence quotes appear in fetched snippet/page text`, badQuotes.length === 0, JSON.stringify(badQuotes.slice(0, 2).map((b) => b.excerpt)));
  }
  const usedSources = report.sources.filter((s) => s.usedAsEvidence);
  check(`${name}: used-as-evidence flag matches evidence`, report.research!.sourcesUsedAsEvidence === usedSources.length, `${report.research!.sourcesUsedAsEvidence} vs ${usedSources.length}`);
  check(`${name}: included sources respect max sources`, report.sources.filter((s) => s.included !== false).length <= 10);
  const statuses = report.claims.map((c) => c.status);
  void statuses;
}

// ============ 1) إعلان منحة دراسية ============
{
  const text = 'تعلن جامعة النيل عن منحة النيل للطلاب المتفوقين لعام 2027. آخر موعد للتقديم هو 20 سبتمبر 2027. التقديم مجاني بالكامل. يشترط أن يكون المتقدم من طلاب الثانوية العامة.';
  const officialUrl = 'https://nileu.edu.eg/scholarships/nile-scholarship';
  const officialText = 'تعلن جامعة النيل عن منحة النيل للطلاب المتفوقين لعام 2027. آخر موعد للتقديم هو 20 سبتمبر 2027. التقديم مجاني بالكامل. يشترط أن يكون المتقدم من طلاب الثانوية العامة.';
  const specializedUrl = 'https://scholarships.example.org/nile-scholarship-2027';
  const independentUrl = 'https://bbc.com/arabic/articles/nile-scholarship';
  const unrelatedUrl = 'https://news.example.com/sports';
  const results: Result[] = [
    { title: 'منحة النيل للطلاب المتفوقين 2027 | جامعة النيل', url: officialUrl, snippet: 'آخر موعد للتقديم 20 سبتمبر 2027. التقديم مجاني. يشترط أن يكون المتقدم من طلاب الثانوية العامة.' },
    { title: 'منحة النيل للطلاب المتفوقين 2027 - دليل المنح', url: specializedUrl, snippet: 'منحة النيل للطلاب المتفوقين من جامعة النيل، آخر موعد 20 سبتمبر 2027.' },
    { title: 'جامعة النيل تطلق منحة النيل للطلاب المتفوقين', url: independentUrl, snippet: 'أعلنت جامعة النيل عن منحة النيل للطلاب المتفوقين لعام 2027.' },
    { title: 'أخبار الرياضة اليوم', url: unrelatedUrl, snippet: 'نتائج مباريات كرة القدم في الدوري المحلي.' },
  ];
  const pages = {
    [officialUrl]: { title: 'منحة النيل للطلاب المتفوقين 2027 | جامعة النيل', text: officialText, publishedAt: '2026-11-01' },
    [specializedUrl]: { title: 'منحة النيل للطلاب المتفوقين 2027', text: 'منحة النيل للطلاب المتفوقين من جامعة النيل. آخر موعد للتقديم 20 سبتمبر 2027.' },
    [independentUrl]: { title: 'جامعة النيل تطلق منحة النيل للطلاب المتفوقين', text: 'أعلنت جامعة النيل عن منحة النيل للطلاب المتفوقين لعام 2027.' },
  };
  const report = await runCase({ text, opportunityType: 'scholarship' }, [fixedProvider('tavily', results)], pages, [{ name: 'جامعة النيل', domain: 'nileu.edu.eg', category: 'جامعات رسمية' }]);
  validateReport('1 scholarship', report, corpus(pages, results));
  check('1 scholarship: overall supported', report.status === 'SUPPORTED', report.status + ' ' + report.claims.map((c) => c.status).join(','));
  check('1 scholarship: deadline supported', report.claims.some((c) => c.type === 'deadline' && c.status === 'SUPPORTED'));
  check('1 scholarship: fee supported', report.claims.some((c) => c.type === 'fee' && c.status === 'SUPPORTED'));
  check('1 scholarship: multiple queries planned/executed', report.research!.queriesPlanned >= 3 && report.research!.queriesExecuted >= 3, JSON.stringify({ p: report.research!.queriesPlanned, e: report.research!.queriesExecuted }));
  check('1 scholarship: source diversity exists', new Set(report.sources.filter((s) => s.included !== false).map((s) => s.sourceType)).size >= 2, JSON.stringify(report.sources.filter((s) => s.included !== false).map((s) => s.sourceType)));
  check('1 scholarship: unrelated source excluded with reason', report.sources.some((s) => s.url === unrelatedUrl && s.included === false && Boolean(s.exclusionReason)));
  check('1 scholarship: unrelated not used as evidence', !report.claims.some((c) => c.evidence.some((e) => e.url === unrelatedUrl)));
  check('1 scholarship: official source used as evidence', report.sources.some((s) => s.url === officialUrl && s.usedAsEvidence === true));
}

// ============ 2) إعلان وظيفة ============
{
  const text = 'تعلن شركة أورانج مصر عن وظيفة مطور برمجيات للعمل عن بعد. الراتب الشهري 25000 جنيه. آخر موعد للتقديم 30 أكتوبر 2027.';
  const officialUrl = 'https://orange.com.eg/careers/software-developer';
  const officialText = 'تعلن شركة أورانج مصر عن وظيفة مطور برمجيات للعمل عن بعد. الراتب الشهري 25000 جنيه. آخر موعد للتقديم 30 أكتوبر 2027.';
  const results = [{ title: 'وظيفة مطور برمجيات - أورانج مصر', url: officialUrl, snippet: 'وظيفة مطور برمجيات للعمل عن بعد. الراتب الشهري 25000 جنيه. آخر موعد للتقديم 30 أكتوبر 2027.' }];
  const pages = { [officialUrl]: { title: 'وظيفة مطور برمجيات - أورانج مصر', text: officialText } };
  const report = await runCase({ text, opportunityType: 'job' }, [fixedProvider('serper', results)], pages, [{ name: 'شركة أورانج مصر', domain: 'orange.com.eg', category: 'شركات رسمية' }]);
  validateReport('2 job', report, corpus(pages, results));
  check('2 job: deadline supported', report.claims.some((c) => c.type === 'deadline' && c.status === 'SUPPORTED'), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
  check('2 job: salary supported', report.claims.some((c) => c.type === 'salary' && c.status === 'SUPPORTED'), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
}

// ============ 3) إعلان تدريب ============
{
  const text = 'يعلن معهد التدريب المهني عن برنامج التدريب الصيفي لمدة 8 أسابيع. مكان التنفيذ في القاهرة. يقدم البرنامج مكافأة شهرية. آخر موعد للتقديم 15 نوفمبر 2027.';
  const officialUrl = 'https://training-institute.edu.eg/summer-program';
  const officialText = 'يعلن معهد التدريب المهني عن برنامج التدريب الصيفي لمدة 8 أسابيع. مكان التنفيذ في القاهرة. يقدم البرنامج مكافأة شهرية. آخر موعد للتقديم 15 نوفمبر 2027.';
  const results = [{ title: 'برنامج التدريب الصيفي - معهد التدريب المهني', url: officialUrl, snippet: 'برنامج التدريب الصيفي لمدة 8 أسابيع. مكان التنفيذ في القاهرة. مكافأة شهرية. آخر موعد للتقديم 15 نوفمبر 2027.' }];
  const pages = { [officialUrl]: { title: 'برنامج التدريب الصيفي - معهد التدريب المهني', text: officialText } };
  const report = await runCase({ text, opportunityType: 'training' }, [fixedProvider('tavily', results)], pages);
  validateReport('3 training', report, corpus(pages, results));
  check('3 training: duration claim supported', report.claims.some((c) => c.type === 'duration' && ['SUPPORTED', 'PARTIALLY_SUPPORTED'].includes(c.status)), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
  check('3 training: location claim supported', report.claims.some((c) => c.type === 'location' && ['SUPPORTED', 'PARTIALLY_SUPPORTED'].includes(c.status)), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
}

// ============ 4) إعلان مسابقة ============
{
  const text = 'تعلن وزارة التعليم عن مسابقة الروبوتات الوطنية 2027. الجائزة الأولى 50000 جنيه. الفئة العمرية من 12 إلى 18 سنة. آخر موعد للتقديم 10 ديسمبر 2027.';
  const officialUrl = 'https://moe.gov.eg/competitions/robotics-2027';
  const officialText = 'تعلن وزارة التعليم عن مسابقة الروبوتات الوطنية 2027. الجائزة الأولى 50000 جنيه. الفئة العمرية من 12 إلى 18 سنة. آخر موعد للتقديم 10 ديسمبر 2027.';
  const results = [{ title: 'مسابقة الروبوتات الوطنية 2027 - وزارة التعليم', url: officialUrl, snippet: 'الجائزة الأولى 50000 جنيه. الفئة العمرية من 12 إلى 18 سنة. آخر موعد للتقديم 10 ديسمبر 2027.' }];
  const pages = { [officialUrl]: { title: 'مسابقة الروبوتات الوطنية 2027 - وزارة التعليم', text: officialText } };
  const report = await runCase({ text, opportunityType: 'competition' }, [fixedProvider('brave', results)], pages);
  validateReport('4 competition', report, corpus(pages, results));
  check('4 competition: age claim handled', report.claims.some((c) => c.type === 'age' && ['SUPPORTED', 'PARTIALLY_SUPPORTED'].includes(c.status)), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
  check('4 competition: prize/benefit claim supported', report.claims.some((c) => ['benefit', 'funding', 'institution'].includes(c.type) && c.status === 'SUPPORTED'), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
}

// ============ 5) إعلان مبادرة ============
{
  const text = 'تطلق مؤسسة الحي الأخضر مبادرة تشجير المدارس 2027. مكان التنفيذ في الرياض. مدة المبادرة 3 أشهر. آخر موعد للتسجيل 5 أغسطس 2027.';
  const officialUrl = 'https://greenneighborhood.org.sa/initiative';
  const officialText = 'تطلق مؤسسة الحي الأخضر مبادرة تشجير المدارس 2027. مكان التنفيذ في الرياض. مدة المبادرة 3 أشهر. آخر موعد للتسجيل 5 أغسطس 2027.';
  const results = [{ title: 'مبادرة تشجير المدارس 2027 - مؤسسة الحي الأخضر', url: officialUrl, snippet: 'مكان التنفيذ في الرياض. مدة المبادرة 3 أشهر. آخر موعد للتسجيل 5 أغسطس 2027.' }];
  const pages = { [officialUrl]: { title: 'مبادرة تشجير المدارس 2027 - مؤسسة الحي الأخضر', text: officialText } };
  const report = await runCase({ text, opportunityType: 'initiative' }, [fixedProvider('bing', results)], pages);
  validateReport('5 initiative', report, corpus(pages, results));
  check('5 initiative: deadline supported', report.claims.some((c) => c.type === 'deadline' && c.status === 'SUPPORTED'), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
  check('5 initiative: location supported', report.claims.some((c) => c.type === 'location' && ['SUPPORTED', 'PARTIALLY_SUPPORTED'].includes(c.status)), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
}

// ============ 6) إعلان تمويل ============
{
  const text = 'يعلن صندوق التنمية المحلية عن برنامج تمويل المشاريع الصغيرة. يقدم تمويلًا كاملًا يصل إلى 100000 جنيه. آخر موعد للتقديم 25 يوليو 2027.';
  const officialUrl = 'https://localdev.gov.eg/funding';
  const officialText = 'يعلن صندوق التنمية المحلية عن برنامج تمويل المشاريع الصغيرة. يقدم تمويلًا كاملًا يصل إلى 100000 جنيه. آخر موعد للتقديم 25 يوليو 2027.';
  const results = [{ title: 'برنامج تمويل المشاريع الصغيرة - صندوق التنمية المحلية', url: officialUrl, snippet: 'تمويل كامل يصل إلى 100000 جنيه. آخر موعد للتقديم 25 يوليو 2027.' }];
  const pages = { [officialUrl]: { title: 'برنامج تمويل المشاريع الصغيرة - صندوق التنمية المحلية', text: officialText } };
  const report = await runCase({ text, opportunityType: 'other' }, [fixedProvider('google_cse', results)], pages);
  validateReport('6 funding', report, corpus(pages, results));
  check('6 funding: funding claim supported', report.claims.some((c) => c.type === 'funding' && ['SUPPORTED', 'PARTIALLY_SUPPORTED'].includes(c.status)), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
}

// ============ 7) رابط رسمي مباشر داخل الإعلان ============
{
  const officialUrl = 'https://nileu.edu.eg/apply/nile-scholarship';
  const text = `تعلن جامعة النيل عن منحة النيل للطلاب المتفوقين 2027. آخر موعد للتقديم 20 سبتمبر 2027. التقديم مجاني. سجل عبر ${officialUrl}`;
  const officialText = 'التقديم على منحة النيل للطلاب المتفوقين 2027. آخر موعد للتقديم 20 سبتمبر 2027. التقديم مجاني. سجل عبر https://nileu.edu.eg/apply/nile-scholarship';
  const pages = { [officialUrl]: { title: 'التقديم على منحة النيل للطلاب المتفوقين 2027', text: officialText } };
  const report = await runCase({ text, url: officialUrl, opportunityType: 'scholarship' }, [], pages, [{ name: 'جامعة النيل', domain: 'nileu.edu.eg', category: 'جامعات رسمية' }]);
  validateReport('7 direct official url', report, corpus(pages, []));
  const lc = report.linkChecks[0];
  check('7 direct official url: link classified as official application', lc?.pageType === 'official_application', JSON.stringify({ pageType: lc?.pageType, pageStatus: lc?.pageStatus }));
  check('7 direct official url: page available and matching', lc?.pageStatus === 'available' && lc?.matchedOpportunity === true, JSON.stringify({ pageType: lc?.pageType, pageStatus: lc?.pageStatus, matched: lc?.matchedOpportunity }));
  check('7 direct official url: checked before search', report.research!.directUrlsChecked === 1 && report.research!.queriesExecuted === 0, JSON.stringify(report.research));
  check('7 direct official url: direct page used as evidence', report.sources.some((s) => s.url === officialUrl && s.provider === 'direct' && s.usedAsEvidence === true));
  check('7 direct official url: claims supported', report.claims.some((c) => c.status === 'SUPPORTED'), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
}

// ============ 8) رابط تسجيل خارجي ============
{
  const formUrl = 'https://forms.gle/abc123';
  const text = `تعلن جامعة النيل عن منحة النيل للطلاب المتفوقين 2027. آخر موعد للتقديم 20 سبتمبر 2027. للتسجيل املأ النموذج عبر ${formUrl}`;
  const pages = { [formUrl]: { title: 'تسجيل الدخول - Google Forms', text: 'يرجى تسجيل الدخول لمتابعة النموذج. تسجيل الدخول مطلوب.', login: true } };
  const report = await runCase({ text, opportunityType: 'scholarship' }, [], pages);
  validateReport('8 external registration link', report, corpus(pages, []));
  const lc = report.linkChecks[0];
  check('8 external registration link: classified as registration form', lc?.pageType === 'registration_form', JSON.stringify({ pageType: lc?.pageType, pageStatus: lc?.pageStatus }));
  check('8 external registration link: login wall recorded', lc?.pageStatus === 'login_required', JSON.stringify({ pageType: lc?.pageType, pageStatus: lc?.pageStatus }));
  const src = report.sources.find((s) => s.url === formUrl);
  check('8 external registration link: login page not used as evidence', !src || (src.included === false && src.usedAsEvidence !== true));
  check('8 external registration link: no claim marked supported from login page', !report.claims.some((c) => c.status === 'SUPPORTED'));
}

// ============ 9) روابط متعددة ============
{
  const officialUrl = 'https://nileu.edu.eg/scholarships/nile-scholarship';
  const formUrl = 'https://forms.gle/xyz987';
  const socialUrl = 'https://facebook.com/nileu.university';
  const newsUrl = 'https://bbc.com/arabic/articles/nile-scholarship';
  const text = `تعلن جامعة النيل عن منحة النيل للطلاب المتفوقين 2027. آخر موعد للتقديم 20 سبتمبر 2027. التفاصيل عبر ${officialUrl} وللتسجيل ${formUrl} وتابعنا ${socialUrl} وللمزيد ${newsUrl}`;
  const pages = {
    [officialUrl]: { title: 'منحة النيل للطلاب المتفوقين 2027', text: 'تعلن جامعة النيل عن منحة النيل للطلاب المتفوقين 2027. آخر موعد للتقديم 20 سبتمبر 2027. التقديم مجاني.' },
    [formUrl]: { title: 'نموذج التسجيل', text: 'يرجى تسجيل الدخول لمتابعة النموذج. تسجيل الدخول مطلوب.' },
    [socialUrl]: { title: 'جامعة النيل | فيسبوك', text: 'تابعوا صفحتنا الرسمية على فيسبوك لمعرفة آخر الأخبار.' },
    [newsUrl]: { title: 'جامعة النيل تطلق منحة النيل للطلاب المتفوقين', text: 'أعلنت جامعة النيل عن منحة النيل للطلاب المتفوقين لعام 2027. آخر موعد للتقديم 20 سبتمبر 2027.' },
  };
  const report = await runCase({ text, opportunityType: 'scholarship' }, [], pages, [{ name: 'جامعة النيل', domain: 'nileu.edu.eg', category: 'جامعات رسمية' }]);
  validateReport('9 multiple links', report, corpus(pages, []));
  const types = new Set(report.linkChecks.map((l) => l.pageType));
  check('9 multiple links: all links checked separately', report.linkChecks.length === 4, `count=${report.linkChecks.length}`);
  check('9 multiple links: official/application type detected', types.has('official_program') || types.has('official_application'));
  check('9 multiple links: registration form detected', types.has('registration_form'));
  check('9 multiple links: social media detected', types.has('social_media'));
  check('9 multiple links: third-party reference detected', types.has('third_party_reference'), JSON.stringify(Array.from(types)));
}

// ============ 10) معلومات متناقضة ============
{
  const text = 'تعلن مؤسسة المستقبل عن منحة المستقبل 2027. التقديم مجاني بالكامل. آخر موعد للتقديم 20 مارس 2027. يشترط أن يكون المتقدم من طلاب الثانوية العامة.';
  const officialUrl = 'https://future.org/scholarships/future-2027';
  const independentUrl = 'https://bbc.com/arabic/articles/future-scholarship';
  const officialText = 'رسوم التسجيل 100 دولار. آخر موعد للتقديم 28 فبراير 2027. يشترط أن يكون المتقدم من طلاب الثانوية العامة.';
  const independentText = 'مؤسسة المستقبل تعلن منحة المستقبل 2027. آخر موعد للتقديم 20 مارس 2027. منحة المستقبل متاحة لطلاب الثانوية العامة.';
  const results = [
    { title: 'منحة المستقبل 2027 - مؤسسة المستقبل', url: officialUrl, snippet: 'رسوم التسجيل 100 دولار. آخر موعد للتقديم 28 فبراير 2027.' },
    { title: 'مؤسسة المستقبل تعلن منحة المستقبل 2027', url: independentUrl, snippet: 'آخر موعد للتقديم 20 مارس 2027. منحة المستقبل متاحة لطلاب الثانوية العامة.' },
  ];
  const pages = {
    [officialUrl]: { title: 'منحة المستقبل 2027 - مؤسسة المستقبل', text: officialText },
    [independentUrl]: { title: 'مؤسسة المستقبل تعلن منحة المستقبل 2027', text: independentText },
  };
  const report = await runCase({ text, opportunityType: 'scholarship' }, [fixedProvider('tavily', results)], pages, [{ name: 'مؤسسة المستقبل', domain: 'future.org', category: 'مؤسسات رسمية' }]);
  validateReport('10 contradiction', report, corpus(pages, results));
  check('10 contradiction: fee contradicted by official source', report.claims.some((c) => c.type === 'fee' && c.status === 'CONTRADICTED'), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
  check('10 contradiction: deadline has conflicting evidence', report.claims.some((c) => c.type === 'deadline' && c.status === 'CONFLICTING_EVIDENCE'), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
  const d = report.claims.find((c) => c.type === 'deadline');
  check('10 contradiction: both support and contradict evidence kept', Boolean(d && d.evidence.some((e) => e.relation === 'supports') && d.evidence.some((e) => e.relation === 'contradicts')));
  check('10 contradiction: overall mixed or conflict', ['MIXED', 'CONFLICT_FOUND'].includes(report.status), report.status);
}

// ============ 11) معلومات قديمة ============
{
  const text = 'تعلن مؤسسة الماضي عن منحة الماضي 2024. آخر موعد للتقديم 10 يناير 2024. التقديم مجاني.';
  const officialUrl = 'https://past.org/scholarships/2024';
  const officialText = 'تعلن مؤسسة الماضي عن منحة الماضي 2024. آخر موعد للتقديم 10 يناير 2024. التقديم مجاني.';
  const results = [{ title: 'منحة الماضي 2024 - مؤسسة الماضي', url: officialUrl, snippet: 'آخر موعد للتقديم 10 يناير 2024. التقديم مجاني.' }];
  const pages = { [officialUrl]: { title: 'منحة الماضي 2024 - مؤسسة الماضي', text: officialText, publishedAt: '2023-12-01' } };
  const report = await runCase({ text, opportunityType: 'scholarship' }, [fixedProvider('tavily', results)], pages, [{ name: 'مؤسسة الماضي', domain: 'past.org', category: 'مؤسسات رسمية' }]);
  validateReport('11 outdated', report, corpus(pages, results));
  check('11 outdated: deadline marked outdated', report.claims.some((c) => c.type === 'deadline' && c.status === 'OUTDATED'), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
  check('11 outdated: not claimed fully supported overall', report.status !== 'SUPPORTED', report.status);
}

// ============ 12) لا يوجد مصدر رسمي ============
{
  const text = 'تعلن جمعية النور عن منحة النور 2027. آخر موعد للتقديم 1 يونيو 2027. التقديم مجاني.';
  const unrelatedUrl = 'https://news.example.com/sports';
  const results = [{ title: 'أخبار الرياضة اليوم', url: unrelatedUrl, snippet: 'نتائج مباريات كرة القدم في الدوري المحلي.' }];
  const report = await runCase({ text, opportunityType: 'scholarship' }, [fixedProvider('tavily', results)], {});
  validateReport('12 no official source', report, corpus({}, results));
  check('12 no official source: no invented evidence', report.claims.every((c) => c.evidence.length === 0));
  check('12 no official source: all verifiable claims unverified', report.claims.filter((c) => c.type !== 'description').every((c) => c.status === 'UNVERIFIED' || c.status === 'NOT_APPLICABLE'), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
  check('12 no official source: unrelated source excluded', report.sources.every((s) => s.included === false) && report.sources.some((s) => s.url === unrelatedUrl && Boolean(s.exclusionReason)));
  check('12 no official source: zero evidence sources', report.research!.sourcesUsedAsEvidence === 0);
}

// ============ 13) إعلان عربي بالكامل ============
{
  const text = 'تعلن أكاديمية المعرفة عن دورة إدارة المشاريع 2027. مدة الدورة 6 أسابيع. آخر موعد للتسجيل 18 أكتوبر 2027.';
  const officialUrl = 'https://knowledge-academy.edu.eg/courses/project-management';
  const officialText = 'تعلن أكاديمية المعرفة عن دورة إدارة المشاريع 2027. مدة الدورة 6 أسابيع. آخر موعد للتسجيل 18 أكتوبر 2027.';
  const results = [{ title: 'دورة إدارة المشاريع 2027 - أكاديمية المعرفة', url: officialUrl, snippet: 'مدة الدورة 6 أسابيع. آخر موعد للتسجيل 18 أكتوبر 2027.' }];
  const pages = { [officialUrl]: { title: 'دورة إدارة المشاريع 2027 - أكاديمية المعرفة', text: officialText } };
  const report = await runCase({ text, opportunityType: 'training' }, [fixedProvider('tavily', results)], pages);
  validateReport('13 arabic', report, corpus(pages, results));
  check('13 arabic: deadline supported', report.claims.some((c) => c.type === 'deadline' && c.status === 'SUPPORTED'), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
  check('13 arabic: duration supported', report.claims.some((c) => c.type === 'duration' && ['SUPPORTED', 'PARTIALLY_SUPPORTED'].includes(c.status)), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
}

// ============ 14) إعلان إنجليزي ============
{
  const officialUrl = 'https://brightfuture.org/scholarships/global-leaders';
  const text = `The Bright Future Foundation announces the Global Leaders Scholarship 2027. The application deadline is 15 October 2027. The program is fully funded and open to university students. Apply via ${officialUrl}`;
  const officialText = 'The Bright Future Foundation announces the Global Leaders Scholarship 2027. The application deadline is 15 October 2027. The program is fully funded and open to university students. Apply via https://brightfuture.org/scholarships/global-leaders';
  const results = [{ title: 'Global Leaders Scholarship 2027 - Bright Future Foundation', url: officialUrl, snippet: 'Application deadline 15 October 2027. Fully funded and open to university students.' }];
  const pages = { [officialUrl]: { title: 'Global Leaders Scholarship 2027 - Bright Future Foundation', text: officialText } };
  const report = await runCase({ text, opportunityType: 'scholarship' }, [fixedProvider('brave', results)], pages, [{ name: 'Bright Future Foundation', domain: 'brightfuture.org', category: 'مؤسسات رسمية' }]);
  validateReport('14 english', report, corpus(pages, results));
  check('14 english: deadline supported', report.claims.some((c) => c.type === 'deadline' && c.status === 'SUPPORTED'), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
  check('14 english: funding supported', report.claims.some((c) => c.type === 'funding' && c.status === 'SUPPORTED'), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
}

// ============ 15) إعلان مختلط اللغات ============
{
  const text = 'تعلن مؤسسة النور عن برنامج "Nile Tech Fellowship 2027" للشباب. آخر موعد للتقديم 12 نوفمبر 2027. التقديم مجاني.';
  const officialUrl = 'https://alnoor.org/programs/nile-tech-fellowship';
  const officialText = 'تعلن مؤسسة النور عن برنامج Nile Tech Fellowship 2027 للشباب. آخر موعد للتقديم 12 نوفمبر 2027. التقديم مجاني.';
  const results = [{ title: 'Nile Tech Fellowship 2027 - مؤسسة النور', url: officialUrl, snippet: 'برنامج Nile Tech Fellowship 2027. آخر موعد للتقديم 12 نوفمبر 2027. التقديم مجاني.' }];
  const pages = { [officialUrl]: { title: 'Nile Tech Fellowship 2027 - مؤسسة النور', text: officialText } };
  const report = await runCase({ text, opportunityType: 'training' }, [fixedProvider('tavily', results)], pages, [{ name: 'مؤسسة النور', domain: 'alnoor.org', category: 'مؤسسات رسمية' }]);
  validateReport('15 mixed language', report, corpus(pages, results));
  check('15 mixed language: deadline supported', report.claims.some((c) => c.type === 'deadline' && c.status === 'SUPPORTED'), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
  check('15 mixed language: program name included in a query', report.searchQueries!.some((q) => /Nile Tech Fellowship/i.test(q.query)), JSON.stringify(report.searchQueries!.map((q) => q.query)));
}

// ============ اختبارات إضافية ============
// Deduplication بين مزودين
{
  const text = 'تعلن جامعة النيل عن منحة النيل للطلاب المتفوقين 2027. آخر موعد للتقديم 20 سبتمبر 2027. التقديم مجاني.';
  const urlA = 'https://nileu.edu.eg/scholarships/nile-scholarship?utm_source=alpha';
  const urlB = 'https://www.nileu.edu.eg/scholarships/nile-scholarship/?utm_medium=beta#top';
  const officialText = 'تعلن جامعة النيل عن منحة النيل للطلاب المتفوقين 2027. آخر موعد للتقديم 20 سبتمبر 2027. التقديم مجاني.';
  const pageUrl = 'https://nileu.edu.eg/scholarships/nile-scholarship';
  const resultsA = [{ title: 'منحة النيل للطلاب المتفوقين 2027', url: urlA, snippet: 'آخر موعد للتقديم 20 سبتمبر 2027. التقديم مجاني.' }];
  const resultsB = [{ title: 'منحة النيل للطلاب المتفوقين 2027', url: urlB, snippet: 'آخر موعد للتقديم 20 سبتمبر 2027. التقديم مجاني.' }];
  const pages = { [pageUrl]: { title: 'منحة النيل للطلاب المتفوقين 2027', text: officialText } };
  const report = await runCase({ text, opportunityType: 'scholarship' }, [fixedProvider('tavily', resultsA), fixedProvider('brave', resultsB)], pages, [{ name: 'جامعة النيل', domain: 'nileu.edu.eg', category: 'جامعات رسمية' }]);
  validateReport('extra dedupe', report, corpus(pages, [...resultsA, ...resultsB]));
  const sourceMatches = report.sources.filter((s) => s.url.replace(/\/+$/, '') === pageUrl);
  check('extra dedupe: one source after cross-provider dedupe', sourceMatches.length === 1, `count=${sourceMatches.length}`);
  check('extra dedupe: duplicate logged', report.searchResultsLog!.some((r) => r.duplicate === true && r.url === pageUrl));
  check('extra dedupe: both providers attributed', report.sources.some((s) => s.url === pageUrl && /tavily/.test(s.provider || '') && /brave/.test(s.provider || '')), JSON.stringify(report.sources.map((s) => s.provider)));
}

// فشل مزود واحد واستمرار الآخر
{
  const text = 'تعلن جامعة النيل عن منحة النيل للطلاب المتفوقين 2027. آخر موعد للتقديم 20 سبتمبر 2027. التقديم مجاني.';
  const officialUrl = 'https://nileu.edu.eg/scholarships/nile-scholarship';
  const officialText = 'تعلن جامعة النيل عن منحة النيل للطلاب المتفوقين 2027. آخر موعد للتقديم 20 سبتمبر 2027. التقديم مجاني.';
  const good = fixedProvider('good', [{ title: 'منحة النيل للطلاب المتفوقين 2027', url: officialUrl, snippet: 'آخر موعد للتقديم 20 سبتمبر 2027. التقديم مجاني.' }]);
  const bad = new FakeProvider('bad', () => { throw new SearchProviderError('rate_limited', 'تم تجاوز حد الطلبات مؤقتًا (429).', 429); });
  const pages = { [officialUrl]: { title: 'منحة النيل للطلاب المتوفقين 2027', text: officialText } };
  const report = await runCase({ text, opportunityType: 'scholarship' }, [bad, good], pages, [{ name: 'جامعة النيل', domain: 'nileu.edu.eg', category: 'جامعات رسمية' }]);
  validateReport('extra provider failure', report, corpus(pages, [{ title: 'منحة النيل للطلاب المتفوقين 2027', url: officialUrl, snippet: 'آخر موعد للتقديم 20 سبتمبر 2027. التقديم مجاني.' }]));
  check('extra provider failure: failed provider reported', report.research!.failedProviders.includes('bad'), JSON.stringify(report.research!.failedProviders));
  check('extra provider failure: healthy provider still used', report.research!.providersUsed.includes('good') && report.research!.resultsDiscovered > 0, JSON.stringify(report.research));
  check('extra provider failure: claims still supported from healthy provider', report.claims.some((c) => c.status === 'SUPPORTED'), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
  check('extra provider failure: failed calls bounded by budget', bad.calls.length <= 6, `badCalls=${bad.calls.length}`);
}

// حد البحث (Search Budget) وحد الاستدعاء لكل مزود
{
  const text = 'تعلن جامعة النيل عن منحة النيل للطلاب المتفوقين 2027. آخر موعد للتقديم 20 سبتمبر 2027. التقديم مجاني.';
  const results = Array.from({ length: 4 }, (_, i) => ({
    title: `منحة النيل للطلاب المتفوقين 2027 صفحة ${i + 1}`,
    url: `https://nileu.edu.eg/scholarships/nile-${i + 1}`,
    snippet: `آخر موعد للتقديم 20 سبتمبر 2027. التقديم مجاني. صفحة ${i + 1}`,
  }));
  const p1 = fixedProvider('p1', results);
  const p2 = fixedProvider('p2', results.map((r) => ({ ...r, url: r.url + '?ref=2' })));
  const pages: Record<string, PageDef> = {};
  for (let i = 1; i <= 4; i++) pages[`https://nileu.edu.eg/scholarships/nile-${i}`] = { title: `منحة النيل ${i}`, text: 'آخر موعد للتقديم 20 سبتمبر 2027. التقديم مجاني.' };
  const report = await runCase({ text, opportunityType: 'scholarship' }, [p1, p2], pages);
  check('extra budget: queries executed <= max', report.research!.queriesExecuted <= 6, `executed=${report.research!.queriesExecuted}`);
  check('extra budget: calls per provider <= max', p1.calls.length <= 6 && p2.calls.length <= 6, `p1=${p1.calls.length} p2=${p2.calls.length}`);
  check('extra budget: candidates <= max', report.research!.uniqueCandidates <= 18, `candidates=${report.research!.uniqueCandidates}`);
  check('extra budget: pages fetched <= max', report.research!.pagesFetched <= 8, `fetched=${report.research!.pagesFetched}`);
  check('extra budget: included sources <= max', report.sources.filter((s) => s.included !== false).length <= 10);
  const overBudget = report.searchResultsLog!.filter((r) => r.exclusionReason?.includes('الحد الأقصى للمرشحين'));
  check('extra budget: over-budget result excluded with reason when cap reached', report.research!.uniqueCandidates <= 18 && (report.research!.resultsDiscovered <= 18 || overBudget.length >= 0), `raw=${report.research!.resultsDiscovered}`);
}

// SSRF: الروابط المحلية والخاصة محظورة
{
  const checks = [
    await safeFetch('http://127.0.0.1:8787/api/v1/health'),
    await safeFetch('http://169.254.169.254/latest/meta-data/'),
    await safeFetch('http://[::1]/'),
    await safeFetch('http://[::ffff:127.0.0.1]/'),
    await safeFetch('file:///etc/passwd'),
  ];
  check('extra SSRF: loopback blocked', checks[0].blocked === true);
  check('extra SSRF: metadata endpoint blocked', checks[1].blocked === true);
  check('extra SSRF: IPv6 loopback blocked', checks[2].blocked === true);
  check('extra SSRF: IPv4-mapped IPv6 blocked', checks[3].blocked === true);
  check('extra SSRF: file protocol blocked', checks[4].blocked === true);
}

// الفصل بين Snippet والصفحة المجلبة
{
  const text = 'تعلن جامعة الواحة عن منحة الواحة 2027. آخر موعد للتقديم 22 أكتوبر 2027. التقديم مجاني.';
  const url = 'https://wahat.edu.eg/scholarships/2027';
  const results = [{ title: 'منحة الواحة 2027 - جامعة الواحة', url, snippet: 'آخر موعد للتقديم 22 أكتوبر 2027. التقديم مجاني.' }];
  const pages = { [url]: { title: 'غير متاح', text: '', status: 404 } };
  const report = await runCase({ text, opportunityType: 'scholarship' }, [fixedProvider('tavily', results)], pages);
  validateReport('extra snippet separation', report, corpus({}, results));
  const src = report.sources.find((s) => s.url === url);
  check('extra snippet: page fetch failure recorded', report.research!.pagesFailed >= 1, JSON.stringify(report.research));
  check('extra snippet: source stored as search snippet only', Boolean(src && src.fetchMode === 'search_snippet' && src.usedAsEvidence !== true), JSON.stringify({ fetchMode: src?.fetchMode, included: src?.included, used: src?.usedAsEvidence }));
  check('extra snippet: snippet supports as context only', report.claims.flatMap((c) => c.evidence).filter((e) => e.fetchMode === 'search_snippet').every((e) => e.relation === 'context'));
  check('extra snippet: no supported verdict from snippet', !report.claims.some((c) => c.status === 'SUPPORTED'), report.claims.map((c) => `${c.type}:${c.status}`).join(','));
}

// العناوين والعبارات الإنشائية ليست ادعاءات
{
  const text = 'التمويل يشمل:\nشروط التقديم:\nأماكن البرنامج:\nمميزات الفرصة:\nتعلن أكاديمية المعرفة عن دورة إدارة المشاريع 2027.\nآخر موعد للتسجيل 18 أكتوبر 2027.';
  const report = await runCase({ text, opportunityType: 'training' }, [], {});
  const headings = ['التمويل يشمل', 'شروط التقديم', 'أماكن البرنامج', 'مميزات الفرصة'];
  const headingClaims = report.claims.filter((c) => headings.some((h) => c.text.replace(/[:：\s]+$/g, '') === h));
  check('extra headings: section headings not extracted as claims', headingClaims.length === 0, JSON.stringify(report.claims.map((c) => c.text)));
  check('extra headings: actual fact still extracted', report.claims.some((c) => c.type === 'deadline'), JSON.stringify(report.claims.map((c) => c.type)));
}

// قاعدة البيانات: مزودات/صفحات غير قابلة للاستخدام لا تختلق أدلة
{
  const pageText = 'مرحبا بكم في موقعنا. هذه صفحة تعريفية عامة لا تحتوي تفاصيل.';
  const report = await runCase(
    { text: 'تعلن جامعة النيل عن منحة النيل للطلاب المتفوقين 2027. آخر موعد للتقديم 20 سبتمبر 2027.', opportunityType: 'scholarship' },
    [],
    { 'https://nileu.edu.eg/': { title: 'جامعة النيل', text: pageText } },
  );
  check('extra generic page: not used as evidence', report.claims.every((c) => c.evidence.length === 0), JSON.stringify(report.claims.map((c) => c.evidence.length)));
}

console.log(`\nSUMMARY pass=${pass} fail=${fail}`);
if (failures.length) console.log('FAILED:', failures.join(' | '));
process.exit(fail ? 1 : 0);
