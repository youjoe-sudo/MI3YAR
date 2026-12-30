// تخطيط استعلامات البحث: استعلامات متعددة مرتبطة بالادعاءات، عربية/إنجليزية، وتوسّع محسوب.
import type { ClaimType, Entities } from '../../../../shared/types.js';
import type { SearchResult } from '../../providers/search.js';
import { normalizeArabic, normalizeForMatch, tokenize } from './text.js';
import type { RawClaim } from './extract.js';

export interface PlannedQuery {
  query: string;
  purpose: string;
  claimIds: string[];
  round: number;
  priority: number;
}

const TYPE_QUERY_HINT: Partial<Record<ClaimType, { ar: string; en: string }>> = {
  deadline: { ar: 'الموعد النهائي للتقديم', en: 'application deadline' },
  date: { ar: 'موعد البرنامج', en: 'program dates' },
  fee: { ar: 'رسوم التقديم', en: 'application fee' },
  funding: { ar: 'التمويل والمنحة', en: 'funding scholarship' },
  benefit: { ar: 'مزايا البرنامج', en: 'benefits coverage' },
  salary: { ar: 'الراتب', en: 'salary' },
  travel: { ar: 'السفر والإقامة', en: 'travel accommodation' },
  eligibility: { ar: 'شروط الأهلية', en: 'eligibility requirements' },
  age: { ar: 'الفئة العمرية', en: 'age requirement' },
  qualification: { ar: 'المؤهل المطلوب', en: 'qualification requirement' },
  experience: { ar: 'الخبرة المطلوبة', en: 'experience requirement' },
  language: { ar: 'اللغة المطلوبة', en: 'language requirement' },
  institution: { ar: 'الجهة المنظمة', en: 'organizer' },
  program: { ar: 'البرنامج الرسمي', en: 'official program' },
  contact: { ar: 'بيانات التواصل', en: 'contact information' },
  link: { ar: 'رابط التسجيل', en: 'registration link' },
  location: { ar: 'مكان التنفيذ', en: 'location' },
  duration: { ar: 'مدة البرنامج', en: 'program duration' },
  application: { ar: 'طريقة التقديم', en: 'how to apply' },
};

const CLAIM_PRIORITY: Partial<Record<ClaimType, number>> = {
  deadline: 10,
  date: 9,
  fee: 9,
  funding: 9,
  eligibility: 8,
  program: 8,
  institution: 7,
  benefit: 7,
  salary: 7,
  location: 6,
  application: 6,
  age: 6,
  qualification: 6,
  link: 5,
  contact: 5,
  travel: 5,
  duration: 5,
  experience: 4,
  language: 4,
  description: 1,
  other: 1,
};

export function detectLanguage(text: string): 'ar' | 'en' | 'mixed' {
  const ar = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const en = (text.match(/[A-Za-z]/g) || []).length;
  if (ar > 0 && en > 20 && en / Math.max(1, ar + en) > 0.2) return 'mixed';
  if (en > ar) return 'en';
  return 'ar';
}

function trimQuery(q: string, max = 220): string {
  return q.replace(/["'«»\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

function isSimilarQuery(a: string, b: string): boolean {
  const na = normalizeForMatch(a);
  const nb = normalizeForMatch(b);
  if (!na || !nb) return true;
  if (na === nb) return true;
  const ta = new Set(na.split(' ').filter((w) => w.length >= 2));
  const tb = new Set(nb.split(' ').filter((w) => w.length >= 2));
  if (!ta.size || !tb.size) return false;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  const union = new Set([...ta, ...tb]).size;
  return shared / union >= 0.86;
}

interface CandidateLike {
  title?: string | null;
  snippet?: string | null;
  url: string;
}

export interface RelevanceContext {
  adTokens: Set<string>;
  entityTokens: Set<string>;
  programTokens: Set<string>;
  organizerTokens: Set<string>;
  claimTokens: Set<string>;
  typeKeywords: Set<string>;
  numbers: Set<string>;
  program: string;
  organizer: string;
  year: string | null;
}

const GENERIC_QUERY_WORDS = new Set([
  'برنامج', 'منحه', 'منحة', 'فرصه', 'فرصة', 'تدريب', 'مسابقه', 'مسابقة', 'جائزه', 'جائزة', 'مبادره', 'مبادرة',
  'وظيفه', 'وظيفة', 'تقديم', 'التقديم', 'شروط', 'موعد', 'الموعد', 'رسوم', 'تمويل', 'مزايا', 'البرنامج', 'الفرصه',
  'program', 'scholarship', 'training', 'competition', 'opportunity', 'grant', 'apply', 'application', 'official',
  'requirements', 'deadline', 'fee', 'benefits', 'funding', 'the', 'and', 'for', 'with',
]);

function contentTokens(text: string): string[] {
  return tokenize(text).filter((t) => !GENERIC_QUERY_WORDS.has(t));
}

function stripHeadingWords(s: string): string {
  return normalizeArabic(s)
    .replace(/^(?:عن|حول|إعلان|اعلان|فرصة|فرصه|برنامج|منحة|منحه|زمالة|زماله|مسابقة|مسابقه|جائزة|جائزه|مبادرة|مبادره|مؤتمر|مؤتمر|دورة|دوره|تدريب|وظيفة|وظيفه)\s+/u, '')
    .replace(/\s+(?:في|من|على|الى|عن|مع|التي|الذي|لعام|خلال|حتى|قبل|بعد|للطلاب|للطالبات|للشباب|للفئة)$/u, '')
    .trim();
}

export function extractProgramName(text: string, entities: Entities): string {
  if (entities.programs?.length) return entities.programs[0];
  const sentences = text.split(/\n|[.!؟?؛;]/).map((s) => s.trim()).filter(Boolean);
  for (const s of sentences) {
    const ar = normalizeArabic(s);
    const mAr = ar.match(/(?:برنامج|منحة|منحه|زمالة|زماله|مسابقة|مسابقه|جائزة|جائزه|مبادرة|مبادره|مؤتمر|دورة|دوره|تدريب|وظيفة|وظيفه)\s+([\p{L}\d]+(?:\s+[\p{L}\d]+){0,5})/u);
    if (mAr) {
      let phrase = `${mAr[0]}`.trim();
      const stop = phrase.search(/\s+(?:في|من|على|الى|عن|مع|التي|الذي|لعام|خلال|حتى|قبل|بعد|للطلاب|للطالبات|للشباب|بجامعة|بوزارة|بمؤسسة|بشركة)\b/u);
      if (stop > 0) phrase = phrase.slice(0, stop);
      const cleaned = phrase.replace(/\s+/g, ' ').trim();
      if (cleaned.length >= 8) return cleaned;
    }
    const mEn = s.match(/\b(?:scholarship|fellowship|program|training|competition|award|initiative|grant|conference|course|job)\s+(?:[A-Z][\w-]*\s*){0,4}/);
    if (mEn && mEn[0].trim().length >= 6) return mEn[0].trim();
  }
  // اسم قد يكون أول جملة قصيرة معرّفة
  const first = sentences[0] || '';
  if (first.length >= 6 && first.length <= 70 && /[\p{L}]/u.test(first)) return stripHeadingWords(first);
  return '';
}

export function extractYear(text: string): string | null {
  const m = normalizeArabic(text).match(/\b(20\d{2})\b/);
  return m ? m[1] : null;
}

export function buildRelevanceContext(text: string, claims: RawClaim[], entities: Entities): RelevanceContext {
  const program = extractProgramName(text, entities);
  const organizer = entities.organizations[0] || '';
  const adTokens = new Set(contentTokens(text));
  const programTokens = new Set(contentTokens(program));
  const organizerTokens = new Set(contentTokens(`${organizer} ${entities.organizations.join(' ')}`));
  const entityTokens = new Set(contentTokens(`${program} ${organizer} ${entities.organizations.join(' ')}`));
  const claimTokens = new Set<string>();
  const typeKeywords = new Set<string>();
  for (const c of claims) {
    if (c.notApplicable) continue;
    for (const t of contentTokens(c.text)) claimTokens.add(t);
    const hint = TYPE_QUERY_HINT[c.type];
    if (hint) {
      for (const t of contentTokens(hint.ar)) typeKeywords.add(t);
      for (const t of contentTokens(hint.en)) typeKeywords.add(t);
    }
  }
  const numbers = new Set<string>((normalizeArabic(text).match(/\d{1,4}/g) || []).filter((n) => n.length >= 2));
  return { adTokens, entityTokens, programTokens, organizerTokens, claimTokens, typeKeywords, numbers, program, organizer, year: extractYear(text) };
}

export function scoreCandidate(result: CandidateLike, ctx: RelevanceContext): { score: number; relevant: boolean; reason: string } {
  const title = result.title || '';
  const snippet = result.snippet || '';
  let urlText = '';
  try {
    const u = new URL(result.url);
    urlText = decodeURIComponent(`${u.pathname} ${u.search}`).replace(/[\/_\-+.]/g, ' ');
  } catch {
    urlText = '';
  }
  const hay = normalizeForMatch(`${title} ${snippet} ${urlText}`);
  const hayTokens = new Set(hay.split(' ').filter((w) => w.length >= 2));
  const hayNumbers = new Set(hay.match(/\d{1,4}/g) || []);

  let adOverlap = 0;
  for (const t of ctx.adTokens) if (hayTokens.has(t)) adOverlap++;
  let claimOverlap = 0;
  for (const t of ctx.claimTokens) if (hayTokens.has(t)) claimOverlap++;
  let claimOverlapNonEntity = 0;
  for (const t of ctx.claimTokens) if (!ctx.entityTokens.has(t) && hayTokens.has(t)) claimOverlapNonEntity++;
  let entityOverlap = 0;
  for (const t of ctx.entityTokens) if (hayTokens.has(t)) entityOverlap++;
  let programOverlap = 0;
  for (const t of ctx.programTokens) if (hayTokens.has(t)) programOverlap++;
  let organizerOverlap = 0;
  for (const t of ctx.organizerTokens) if (hayTokens.has(t)) organizerOverlap++;
  let typeOverlap = 0;
  for (const t of ctx.typeKeywords) if (hayTokens.has(t)) typeOverlap++;
  let numberOverlap = 0;
  for (const n of ctx.numbers) if (hayNumbers.has(n)) numberOverlap++;

  const adRatio = ctx.adTokens.size ? adOverlap / ctx.adTokens.size : 0;
  const hasOrganizer = ctx.organizerTokens.size > 0;
  const hasProgram = ctx.programTokens.size > 0;
  // نطلب ارتباطًا باسم البرنامج والجهة معًا عند توفرهما، لتفادي الصفحات العامة عن الجامعة أو صفحات فرص مشابهة
  const entityAnchor = hasProgram && hasOrganizer
    ? programOverlap > 0 && organizerOverlap > 0
    : hasProgram
      ? programOverlap > 0
      : hasOrganizer
        ? organizerOverlap > 0
        : entityOverlap > 0;
  const entityMatch = entityOverlap > 0;
  const specific = typeOverlap > 0 || numberOverlap > 0 || claimOverlapNonEntity >= 2;
  let score =
    adRatio * 2.2 +
    Math.min(claimOverlap, 6) * 0.22 +
    Math.min(entityOverlap, 3) * 0.35 +
    Math.min(organizerOverlap, 2) * 0.5 +
    Math.min(programOverlap, 2) * 0.4 +
    Math.min(typeOverlap, 2) * 0.35 +
    Math.min(numberOverlap, 2) * 0.3;
  // صفحة تذكر اسم الجهة فقط دون تفاصيل الفرصة = غير كافية
  if (entityMatch && !specific && adOverlap <= Math.max(2, entityOverlap + 1)) score *= 0.35;
  const relevant = (entityAnchor && specific) || (entityAnchor && adOverlap >= 3 && claimOverlapNonEntity >= 1);
  let reason = '';
  if (relevant) {
    const parts: string[] = [];
    if (organizerOverlap > 0) parts.push('تذكر الجهة المنظمة الواردة في الإعلان');
    if (programOverlap > 0) parts.push('تذكر اسم البرنامج أو الفرصة');
    if (numberOverlap > 0) parts.push('تتضمن رقمًا أو تاريخًا ورد في الإعلان');
    if (typeOverlap > 0) parts.push('تتناول نوع التفصيل المطلوب (موعد/رسوم/شروط...)');
    if (claimOverlap >= 2) parts.push('تشترك مع الادعاءات في كلمات موضوعية');
    reason = parts.join('، ') || 'تشترك مع نص الإعلان في تفاصيل موضوعية.';
  } else if (entityMatch) {
    if (hasProgram && programOverlap === 0) reason = 'لا تذكر اسم البرنامج أو الفرصة بشكل كافٍ.';
    else if (hasOrganizer && organizerOverlap === 0) reason = 'تذكر البرنامج أو كلمات مشتركة مع الإعلان لكنها لا تذكر الجهة المنظمة بشكل كافٍ.';
    else reason = 'تذكر الجهة أو البرنامج فقط دون تفاصيل تدعم ادعاءً محددًا.';
  } else {
    reason = 'لا تتناول الفرصة أو ادعاءاتها بشكل مباشر.';
  }
  return { score: Math.round(score * 100) / 100, relevant, reason };
}

function baseQueries(text: string, claims: RawClaim[], entities: Entities, ctx: RelevanceContext): PlannedQuery[] {
  const lang = detectLanguage(text);
  const program = ctx.program;
  const organizer = ctx.organizer;
  const year = ctx.year;
  const out: PlannedQuery[] = [];
  const add = (query: string, purpose: string, claimIds: string[] = [], priority = 5) => {
    const q = trimQuery(query);
    if (q.length < 3) return;
    out.push({ query: q, purpose, claimIds, round: 1, priority });
  };

  if (program) {
    add(lang === 'en' ? `${program} official` : `${program} الموقع الرسمي`, 'program', [], 10);
    if (organizer) add(lang === 'en' ? `${program} ${organizer}` : `${program} ${organizer}`, 'program_organizer', [], 9);
    if (year) add(lang === 'en' ? `${program} ${year}` : `${program} ${year}`, 'program_cycle', [], 8);
  } else if (organizer) {
    add(lang === 'en' ? `${organizer} official website` : `${organizer} الموقع الرسمي`, 'organizer', [], 9);
  } else {
    add(normalizeArabic(text).slice(0, 110), 'opportunity_name', [], 8);
  }
  if (organizer && program && !isSimilarQuery(`${program} ${organizer}`, `${organizer} الموقع الرسمي`)) {
    add(lang === 'en' ? `${organizer} ${program} announcement` : `${organizer} إعلان ${program}`, 'organizer_announcement', [], 7);
  }

  const sortedClaims = claims
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => !c.notApplicable && c.type !== 'description' && c.type !== 'other')
    .sort((a, b) => (CLAIM_PRIORITY[b.c.type] || 0) - (CLAIM_PRIORITY[a.c.type] || 0));

  for (const { c, i } of sortedClaims) {
    const claimId = `claim_${String(i + 1).padStart(2, '0')}`;
    const hint = TYPE_QUERY_HINT[c.type];
    const langForClaim = detectLanguage(c.text);
    const cleaned = c.text.replace(/^[\s\-•*#]+/, '').replace(/[«»"]/g, '').trim();
    let q = cleaned;
    if (hint && !normalizeForMatch(cleaned).includes(normalizeForMatch(langForClaim === 'en' ? hint.en : hint.ar).split(' ')[0] || '')) {
      q = `${cleaned} ${hint.ar}`;
    }
    if (organizer && !normalizeForMatch(q).includes(normalizeForMatch(organizer).split(' ')[0] || '')) q = `${q} ${organizer}`;
    add(q, `claim:${c.type}`, [claimId], CLAIM_PRIORITY[c.type] || 5);
  }

  // استعلامات تحقق من التحذيرات أو الإلغاء أو انتحال الهوية
  const warningSubject = program || organizer;
  if (warningSubject) {
    add(lang === 'en' ? `${warningSubject} scam OR warning OR cancelled` : `${warningSubject} تحذير OR احتيال OR إلغاء`, 'warning_check', [], 4);
  }

  // نسخة إنجليزية إضافية عند اختلاط اللغة أو وجود اسم لاتيني
  const hasLatinName = /[A-Za-z]{3,}/.test(`${program} ${organizer}`) || lang !== 'ar';
  if (hasLatinName) {
    const enSubject = /[A-Za-z]{3,}/.test(program) ? program : /[A-Za-z]{3,}/.test(organizer) ? organizer : '';
    if (enSubject) add(`${enSubject} official ${year || ''}`, 'english_variant', [], 3);
  }
  return out;
}

export function planInitialQueries(text: string, claims: RawClaim[], entities: Entities, maxQueries: number): PlannedQuery[] {
  const ctx = buildRelevanceContext(text, claims, entities);
  const candidates = baseQueries(text, claims, entities, ctx)
    .map((q, idx) => ({ ...q, _idx: idx, priority: q.priority - idx * 0.01 }))
    .sort((a, b) => b.priority - a.priority);
  const selected: PlannedQuery[] = [];
  for (const q of candidates) {
    if (selected.length >= maxQueries) break;
    if (selected.some((s) => isSimilarQuery(s.query, q.query))) continue;
    selected.push({ query: q.query, purpose: q.purpose, claimIds: q.claimIds, round: 1, priority: q.priority });
  }
  return selected;
}

// توسّع الاستعلامات للادعاءات التي لم تحصل على أدلة كافية، مع منع التكرار
export function planExpansionQueries(
  text: string,
  claims: RawClaim[],
  entities: Entities,
  uncoveredClaimIds: string[],
  existingQueries: string[],
  round: number,
  maxNew: number,
): PlannedQuery[] {
  const ctx = buildRelevanceContext(text, claims, entities);
  const lang = detectLanguage(text);
  const out: PlannedQuery[] = [];
  const allQueries = [...existingQueries];
  const uncovered = claims
    .map((c, i) => ({ c, i, id: `claim_${String(i + 1).padStart(2, '0')}` }))
    .filter(({ c, id }) => uncoveredClaimIds.includes(id) && !c.notApplicable);

  const tryAdd = (query: string, purpose: string, claimIds: string[], priority: number) => {
    if (out.length >= maxNew) return;
    const q = trimQuery(query);
    if (q.length < 3) return;
    if (allQueries.some((e) => isSimilarQuery(e, q))) return;
    allQueries.push(q);
    out.push({ query: q, purpose, claimIds, round, priority });
  };

  for (const { c, id } of uncovered) {
    const hint = TYPE_QUERY_HINT[c.type];
    if (!hint) continue;
    const subject = ctx.program || ctx.organizer || '';
    const isEn = detectLanguage(c.text) === 'en';
    const generic = isEn ? hint.en : hint.ar;
    const year = ctx.year ? ` ${ctx.year}` : '';
    tryAdd(`${subject} ${generic}${year}`, `expand:${c.type}`, [id], 8);
    if (out.length >= maxNew) break;
    const altKeyword = isEn ? 'official announcement' : 'إعلان رسمي';
    tryAdd(`${subject} ${generic} ${altKeyword}`, `expand:${c.type}`, [id], 6);
    if (out.length >= maxNew) break;
  }
  // استعلام تحقق إضافي عند ضعف النتائج
  if (out.length < maxNew) {
    const subject = ctx.program || ctx.organizer;
    if (subject) {
      tryAdd(lang === 'en' ? `${subject} application closed OR postponed` : `${subject} إغلاق التقديم OR تأجيل`, 'expand:status_check', [], 4);
      if (out.length < maxNew) tryAdd(lang === 'en' ? `${subject} official page` : `${subject} الصفحة الرسمية`, 'expand:official_page', [], 4);
    }
  }
  return out.slice(0, maxNew);
}
