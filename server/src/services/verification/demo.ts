import type { CheckReport, ClaimResult, EvidenceItem, LinkCheck, OverallStatus, ResearchSummary, StageTrace } from '../../../../shared/types.js';

const T = '2026-01-10T09:00:00.000Z';

const demoResearch = (included: number, evidence: number, excluded = 0): ResearchSummary => ({
  queriesPlanned: 0, queriesExecuted: 0, resultsDiscovered: 0, uniqueCandidates: 0, pagesFetched: 0, pagesFailed: 0,
  sourcesAnalyzed: included + excluded, sourcesIncluded: included, sourcesUsedAsEvidence: evidence, sourcesExcluded: excluded,
  providersConfigured: [], providersUsed: [], failedProviders: [], cacheHits: 0, expansionRounds: 0, directUrlsChecked: 0,
});

const stages = (status: OverallStatus, demoNote: string): StageTrace[] => [
  { stage: 'INPUT_NORMALIZATION', label: 'تطبيع المدخلات', ok: true, detail: 'نص مثال توضيحي ثابت.' },
  { stage: 'ENTITY_EXTRACTION', label: 'استخراج الكيانات', ok: true, detail: 'كيانات المثال التوضيحي.' },
  { stage: 'CLAIM_EXTRACTION', label: 'استخراج الادعاءات', ok: true, detail: 'ادعاءات المثال التوضيحي.' },
  { stage: 'SOURCE_DISCOVERY', label: 'جمع المصادر', ok: true, detail: demoNote },
  { stage: 'CLAIM_MATCHING', label: 'مطابقة الادعاءات بالأدلة', ok: true, detail: 'مطابقة توضيحية ثابتة.' },
  { stage: 'LINK_REVIEW', label: 'مراجعة الروابط', ok: true, detail: 'مراجعة توضيحية ثابتة.' },
  { stage: 'REPORT_ASSEMBLY', label: 'تجميع التقرير', ok: true, detail: `الحالة العامة: ${status}.` },
  { stage: 'AUDIT_LOG', label: 'سجل التدقيق', ok: true, detail: 'مثال توضيحي ثابت غير مرتبط بفحص حقيقي.' },
];

const nextStepsBase = [
  'هذا مثال توضيحي فقط: النطاقات المستخدمة (example.com وexample.org وexample.net) محجوزة للتوضيح ولا تمثل جهة حقيقية.',
  'افتح الموقع الرسمي للجهة يدويًا، وتأكد من وجود الإعلان هناك.',
  'تواصل مع الجهة عبر بيانات الاتصال المنشورة على موقعها الرسمي فقط.',
  'لا ترسل كلمات مرور أو أرقام بطاقات أو صور مستندات شخصية.',
];

function ev(sourceId: string, title: string, url: string, tier: 'A' | 'B' | 'C' | 'D', excerpt: string, relation: EvidenceItem['relation'], reason: string): EvidenceItem {
  return { sourceId, title, url, publisher: new URL(url).hostname, tier, excerpt, publishedAt: null, fetchedAt: T, relation, reason };
}

const src1 = { id: 'demo_src_supported', title: '[توضيحي] صفحة برنامج التدريب', url: 'https://training.example.com/apply', publisher: 'training.example.com', tier: 'A' as const, fetchedAt: T, publishedAt: null, excerpt: 'يُغلق التقديم على برنامج التدريب الصيفي في 15 يناير 2027. التقديم مجاني ولا توجد أي رسوم للتسجيل. البرنامج متاح لطلاب المرحلة الثانوية من جميع المحافظات.' };
const src2 = { id: 'demo_src_conflict', title: '[توضيحي] صفحة المسابقة السنوية', url: 'https://contest.example.org/dates', publisher: 'contest.example.org', tier: 'A' as const, fetchedAt: T, publishedAt: null, excerpt: 'يُغلق باب التقديم على المسابقة السنوية في 28 فبراير 2027. المسابقة مخصصة لطلاب المدارس في المرحلتين الإعدادية والثانوية.' };

const demo1Claims: ClaimResult[] = [
  {
    id: 'claim_01', text: 'آخر موعد للتقديم هو 15 يناير 2027.', type: 'deadline', status: 'SUPPORTED',
    originalExcerpt: 'آخر موعد للتقديم هو 15 يناير 2027.', explanation: 'المصدر التوضيحي يذكر الموعد النهائي نفسه.',
    evidence: [ev(src1.id, src1.title, src1.url, 'A', 'يُغلق التقديم على برنامج التدريب الصيفي في 15 يناير 2027.', 'supports', 'المصدر يذكر الموعد النهائي نفسه.')],
  },
  {
    id: 'claim_02', text: 'التقديم مجاني بالكامل.', type: 'fee', status: 'SUPPORTED',
    originalExcerpt: 'التقديم مجاني بالكامل.', explanation: 'المصدر يؤكد أن التقديم مجاني دون رسوم.',
    evidence: [ev(src1.id, src1.title, src1.url, 'A', 'التقديم مجاني ولا توجد أي رسوم للتسجيل.', 'supports', 'المصدر يؤكد أن الفرصة مجانية دون رسوم.')],
  },
  {
    id: 'claim_03', text: 'البرنامج متاح لطلاب المرحلة الثانوية.', type: 'eligibility', status: 'SUPPORTED',
    originalExcerpt: 'البرنامج متاح لطلاب المرحلة الثانوية.', explanation: 'الادعاء مدعوم بالمصدر التوضيحي.',
    evidence: [ev(src1.id, src1.title, src1.url, 'A', 'البرنامج متاح لطلاب المرحلة الثانوية من جميع المحافظات.', 'supports', 'المحتوى المذكور في الادعاء ورد في المصدر.')],
  },
];

const link1: LinkCheck = {
  url: 'https://apply.example.com/training', domain: 'apply.example.com', valid: true, https: true, reachable: true,
  finalUrl: 'https://apply.example.com/training', redirects: 0,
  notes: ['مثال توضيحي: النطاق example.com محجوز للتوضيح ولا يمثل جهة حقيقية.'],
  riskSignals: [], lookedLikeOfficial: null, status: 'ok',
};

const demo2Claims: ClaimResult[] = [
  {
    id: 'claim_01', text: 'آخر موعد للتقديم هو 20 مارس 2027.', type: 'deadline', status: 'CONTRADICTED',
    originalExcerpt: 'آخر موعد للتقديم هو 20 مارس 2027.',
    explanation: 'المصدر يذكر تاريخًا مختلفًا (28 فبراير 2027) عن التاريخ المذكور في الإعلان.',
    evidence: [ev(src2.id, src2.title, src2.url, 'A', 'يُغلق باب التقديم على المسابقة السنوية في 28 فبراير 2027.', 'contradicts', 'المصدر يذكر تاريخًا مختلفًا (28 فبراير 2027) عن التاريخ المذكور في الإعلان.')],
  },
  {
    id: 'claim_02', text: 'المسابقة مخصصة لطلاب المدارس.', type: 'eligibility', status: 'SUPPORTED',
    originalExcerpt: 'المسابقة مخصصة لطلاب المدارس.', explanation: 'الادعاء مدعوم بالمصدر التوضيحي.',
    evidence: [ev(src2.id, src2.title, src2.url, 'A', 'المسابقة مخصصة لطلاب المدارس في المرحلتين الإعدادية والثانوية.', 'supports', 'المحتوى المذكور في الادعاء ورد في المصدر.')],
  },
];

const link2: LinkCheck = {
  url: 'https://contest-portal.example.net/register', domain: 'contest-portal.example.net', valid: true, https: true, reachable: true,
  finalUrl: 'https://contest-portal.example.net/register', redirects: 0,
  notes: ['مثال توضيحي: النطاق example.net محجوز للتوضيح.'],
  riskSignals: [], lookedLikeOfficial: null, status: 'ok',
};

const demo3Claims: ClaimResult[] = [
  {
    id: 'claim_01', text: 'منحة دراسية كاملة لطلاب الثانوية العامة.', type: 'benefit', status: 'UNVERIFIED',
    originalExcerpt: 'منحة دراسية كاملة لطلاب الثانوية العامة.',
    explanation: 'لم تتوفر مصادر كافية لمقارنة هذا الادعاء. غياب الدليل لا يعني أن الادعاء خاطئ.', evidence: [],
  },
  {
    id: 'claim_02', text: 'آخر موعد للتقديم هو 1 مايو 2027.', type: 'deadline', status: 'UNVERIFIED',
    originalExcerpt: 'آخر موعد للتقديم هو 1 مايو 2027.',
    explanation: 'لم تتوفر مصادر كافية لمقارنة هذا الادعاء. غياب الدليل لا يعني أن الادعاء خاطئ.', evidence: [],
  },
  {
    id: 'claim_03', text: 'للتسجيل أرسل رسالة على واتساب.', type: 'contact', status: 'UNVERIFIED',
    originalExcerpt: 'للتسجيل أرسل رسالة على واتساب.',
    explanation: 'لم تتوفر مصادر كافية لمقارنة هذا الادعاء. غياب الدليل لا يعني أن الادعاء خاطئ.', evidence: [],
  },
];

const emptyEntities = { organizations: [], dates: [], deadlines: [], fees: [], eligibility: [], contacts: [], urls: [], emails: [], phones: [], amounts: [] };

export const DEMO_REPORTS: CheckReport[] = [
  {
    id: 'demo-supported',
    status: 'SUPPORTED',
    summary: 'مثال توضيحي: فُحصت 3 ادعاءات، وكل ما أمكن فحصه مدعوم بالمصادر التوضيحية. هذا لا يعني ضمان صحة الإعلان.',
    claims: demo1Claims,
    linkChecks: [link1],
    entities: { ...emptyEntities, organizations: ['برنامج التدريب الصيفي'], dates: ['15 يناير 2027'], deadlines: ['15 يناير 2027'], fees: ['التقديم مجاني بالكامل'], eligibility: ['البرنامج متاح لطلاب المرحلة الثانوية'], urls: ['https://apply.example.com/training'] },
    limitations: ['بيانات توضيحية ثابتة وليست ناتج فحص مباشر.', 'الفحص الآلي لا يضمن صحة الإعلان بالكامل.'],
    nextSteps: nextStepsBase,
    sources: [src1],
    research: demoResearch(1, 1),
    searchQueries: [],
    searchResultsLog: [],
    mode: 'demo', engineVersion: 'demo', isDemo: true, humanReviewNote: null, opportunityType: 'training',
    inputText: 'مثال توضيحي: برنامج التدريب الصيفي لطلاب المرحلة الثانوية. التقديم مجاني بالكامل. آخر موعد للتقديم هو 15 يناير 2027. سجل عبر https://apply.example.com/training',
    inputUrl: 'https://apply.example.com/training', createdAt: T, completedAt: T,
    stages: stages('SUPPORTED', 'مصادر توضيحية ثابتة.'),
  },
  {
    id: 'demo-conflict',
    status: 'CONFLICT_FOUND',
    summary: 'مثال توضيحي: ظهر تعارض واضح بين ادعاء الموعد النهائي والمصدر التوضيحي. راجع الادعاء المتعارض ومقتطف الدليل.',
    claims: demo2Claims,
    linkChecks: [link2],
    entities: { ...emptyEntities, organizations: ['المسابقة السنوية'], dates: ['20 مارس 2027', '28 فبراير 2027'], deadlines: ['20 مارس 2027'], eligibility: ['المسابقة مخصصة لطلاب المدارس'], urls: ['https://contest-portal.example.net/register'] },
    limitations: ['بيانات توضيحية ثابتة وليست ناتج فحص مباشر.', 'التعارض هنا بين الإعلان والمصدر التوضيحي، ويجب مراجعة المصدر الرسمي يدويًا.'],
    nextSteps: ['قارن نص الادعاء المتعارض بمقتطف الدليل ورابط المصدر الظاهر في التقرير.', ...nextStepsBase],
    sources: [src2],
    research: demoResearch(1, 1),
    searchQueries: [],
    searchResultsLog: [],
    mode: 'demo', engineVersion: 'demo', isDemo: true, humanReviewNote: null, opportunityType: 'competition',
    inputText: 'مثال توضيحي: المسابقة السنوية مخصصة لطلاب المدارس. آخر موعد للتقديم هو 20 مارس 2027. سجل عبر https://contest-portal.example.net/register',
    inputUrl: 'https://contest-portal.example.net/register', createdAt: T, completedAt: T,
    stages: stages('CONFLICT_FOUND', 'مصادر توضيحية ثابتة.'),
  },
  {
    id: 'demo-insufficient',
    status: 'INSUFFICIENT_EVIDENCE',
    summary: 'مثال توضيحي: لم تتوفر أدلة كافية للحكم على الإعلان. غياب الدليل لا يعني أن الإعلان مزيف، لكنه يستدعي التحقق يدويًا.',
    claims: demo3Claims,
    linkChecks: [],
    entities: { ...emptyEntities, organizations: ['منحة دراسية'], dates: ['1 مايو 2027'], deadlines: ['1 مايو 2027'], contacts: ['للتسجيل أرسل رسالة على واتساب.'] },
    limitations: ['بيانات توضيحية ثابتة وليست ناتج فحص مباشر.', 'لم يُرفق رابط ولم تُجمع مصادر في هذا المثال.', 'غياب الدليل لا يُعد دليلًا على أن الإعلان مزيف.'],
    nextSteps: nextStepsBase,
    sources: [],
    research: demoResearch(0, 0),
    searchQueries: [],
    searchResultsLog: [],
    mode: 'demo', engineVersion: 'demo', isDemo: true, humanReviewNote: null, opportunityType: 'scholarship',
    inputText: 'مثال توضيحي: منحة دراسية كاملة لطلاب الثانوية العامة. آخر موعد للتقديم هو 1 مايو 2027. للتسجيل أرسل رسالة على واتساب.',
    inputUrl: null, createdAt: T, completedAt: T,
    stages: stages('INSUFFICIENT_EVIDENCE', 'لا توجد مصادر في المثال.'),
  },
];
