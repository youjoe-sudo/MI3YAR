import type { ClaimResult, ClaimStatus, ClaimType, EvidenceItem, EvidenceRelation, FetchMode, MatchStrength, SourceTier, SourceType } from '../../../../shared/types.js';
import { detectClaimType, isClaimContentUseful, type RawClaim } from './extract.js';
import { datesConflict, datesEqual, extractDates, formatDate, normalizeArabic, splitSentences, tokenize } from './text.js';

export interface MatchSource {
  id: string;
  title: string;
  url: string;
  publisher: string | null;
  tier: SourceTier;
  excerpt: string;
  publishedAt: string | null;
  fetchedAt: string;
  text: string;
  sourceType?: SourceType;
  fetchMode?: FetchMode;
  provider?: string | null;
  query?: string | null;
  relevanceScore?: number | null;
}

const FREE_RE = /(مجانا|مجاني|مجانيه|بالمجان|بدون رسوم|دون رسوم|لا توجد رسوم|لا يوجد رسوم|free of charge|no fee|tuition[- ]free|\bfree\b)/i;
const FEE_KW = /(رسوم|مقابل مالي|تكلفه|تكاليف|مدفوع|اشتراك|fee|fees|مجانا|مجاني|مجانيه|بالمجان|free of charge|tuition)/i;
const FUNDING_KW = /(تمويل|منحه|تغطيه|مكافاه|grant|funding|funded|scholarship|stipend|covered|tuition)/i;
const FULL_FUND_RE = /(تمويل كامل|تمويل كاملا|تغطيه كامله|منحه كامله|منحة كاملة|fully funded|full funding|full scholarship|all expenses covered|covers all)/i;
const PARTIAL_FUND_RE = /(تمويل جزئي|تمويل جزئيا|تغطيه جزئيه|منحه جزئيه|partial funding|partially funded|partial scholarship|partially covered)/i;
const CLOSED_RE = /(اغلق التقديم|اغلاق التقديم|تم اغلاق|تم إغلاق|انتهي التقديم|انتهى التقديم|غلق باب التقديم|التقديم مغلق|التقديم متوقف|applications? (?:are |is )?closed|application closed|no longer accepting|closed for applications|تم إلغاء|الغاء البرنامج|ألغي|ملغي|cancelled|canceled|postponed|تم تأجيل|تم سحب)/i;
const OPEN_RE = /(التقديم مفتوح|باب التقديم مفتوح|التقديم متاح|مفتوح الان|مفتوح الآن|applications? (?:are |is )?open|now accepting applications|apply now|registration is open)/i;
const DEADLINE_KW = /(اخر موعد|الموعد النهائي|موعد التقديم|يغلق|ينتهي التقديم|deadline|closing date|apply before|applications? close)/i;

const GENERIC_TOKENS = new Set([
  'تقديم', 'موعد', 'نهائي', 'رسوم', 'تمويل', 'شروط', 'اهليه', 'مطلوب', 'متاح', 'مجاني', 'مجانيه', 'برنامج', 'برامج',
  'منحه', 'منح', 'فرصه', 'فرص', 'تدريب', 'مسابقه', 'مسابقات', 'جائزه', 'جوائز', 'مبادره', 'مبادرات', 'مؤتمر', 'دوره', 'دورات',
  'وظيفه', 'وظائف', 'موقع', 'رسمي', 'رابط', 'تسجيل', 'معلومات', 'مزايا', 'ميزه', 'قيمه', 'سنه', 'عام', 'دراسي', 'دراسيه',
  'طلاب', 'طالبات', 'شباب', 'فئه', 'عمرية', 'يقام', 'يعقد', 'يوجد', 'يتضمن', 'يشمل', 'يوفر', 'يمنح', 'يقدم', 'يمكن', 'يجب',
  'دولي', 'دوليه', 'محلي', 'محليه', 'مجال', 'مجالات', 'بالكامل', 'كامل', 'كامله', 'جزئي', 'جزئيه', 'شامل', 'تشمل', 'تتضمن',
  'application', 'program', 'scholarship', 'training', 'competition', 'opportunity', 'requirements', 'deadline', 'fee', 'fees',
  'funding', 'benefits', 'official', 'available', 'open', 'closed', 'free',
]);

function stemToken(t: string): string {
  if (t.length > 4 && t.startsWith('ال')) return t.slice(2);
  if (t.length > 4 && t.startsWith('لل')) return t.slice(2);
  if (t.length > 4 && t.startsWith('بال')) return t.slice(3);
  return t;
}

function keyTokens(text: string): { all: string[]; distinctive: string[] } {
  const all = tokenize(text).map(stemToken);
  const distinctive = all.filter((t) => !GENERIC_TOKENS.has(t) && t.length >= 3);
  return { all, distinctive };
}

function sentenceTokens(text: string): Set<string> {
  return new Set(tokenize(text).map(stemToken));
}

function overlap(tokens: string[], sTokens: Set<string>): { shared: number; ratio: number; sharedTokens: string[] } {
  const unique = Array.from(new Set(tokens));
  const sharedTokens = unique.filter((t) => sTokens.has(t));
  return { shared: sharedTokens.length, ratio: unique.length ? sharedTokens.length / unique.length : 0, sharedTokens };
}

function claimIsOutdated(claim: RawClaim, now: Date): { outdated: boolean; reason: string | null } {
  if (claim.type !== 'deadline' && claim.type !== 'date') return { outdated: false, reason: null };
  const dates = extractDates(claim.text).filter((d) => d.year !== null);
  if (!dates.length) return { outdated: false, reason: null };
  const nowYear = now.getFullYear();
  const todayStart = new Date(nowYear, now.getMonth(), now.getDate()).getTime();
  if (claim.type === 'deadline') {
    const latest = Math.max(...dates.map((d) => new Date(d.year!, d.month - 1, d.day || 28, 23, 59, 59).getTime()));
    if (latest < todayStart) {
      const shown = dates.map(formatDate).join('، ');
      return { outdated: true, reason: `الموعد المذكور في الإعلان (${shown}) مضى بالفعل. قد يعود الإعلان إلى دورة سابقة.` };
    }
  } else {
    const latestYear = Math.max(...dates.map((d) => d.year!));
    if (latestYear < nowYear) {
      return { outdated: true, reason: `التاريخ المذكور في الإعلان يعود إلى سنة سابقة (${latestYear}).` };
    }
  }
  return { outdated: false, reason: null };
}

function makeEvidence(
  src: MatchSource,
  relation: EvidenceRelation,
  excerpt: string,
  reason: string,
  strength: MatchStrength | undefined,
): EvidenceItem {
  return {
    sourceId: src.id,
    title: src.title,
    url: src.url,
    publisher: src.publisher,
    tier: src.tier,
    excerpt: excerpt.replace(/\s+/g, ' ').trim().slice(0, 360),
    publishedAt: src.publishedAt,
    fetchedAt: src.fetchedAt,
    relation,
    reason,
    sourceType: src.sourceType,
    fetchMode: src.fetchMode,
    provider: src.provider ?? null,
    query: src.query ?? null,
    matchStrength: strength,
  };
}

function effectiveRelation(src: MatchSource, relation: EvidenceRelation): EvidenceRelation {
  // مقتطف البحث لا يُستخدم كدليل إثبات أو تعارض؛ يبقى سياقًا فقط
  if (src.fetchMode === 'search_snippet' && relation !== 'context') return 'context';
  return relation;
}

interface MatchResult {
  status: ClaimStatus;
  explanation: string;
  evidence: EvidenceItem[];
  limits: string[];
}

function addEvidence(
  list: EvidenceItem[],
  src: MatchSource,
  relation: EvidenceRelation,
  excerpt: string,
  reason: string,
  strength?: MatchStrength,
) {
  if (!excerpt || excerpt.trim().length < 4) return;
  const effective = effectiveRelation(src, relation);
  const finalReason = effective === 'context' && relation !== 'context'
    ? `مقتطف بحث فقط (لم تُجلب الصفحة كاملة)، لذلك لا يُعتد به كدليل ${relation === 'supports' ? 'إثبات' : 'تعارض'}: ${reason}`
    : reason;
  list.push(makeEvidence(src, effective, excerpt, finalReason, effective === relation ? strength : undefined));
}

function matchDeadlineOrDate(claim: RawClaim, src: MatchSource): { relation: EvidenceRelation; sentence: string; reason: string; strength: MatchStrength } | null {
  const sentences = splitSentences(src.text);
  const claimDates = extractDates(claim.text);
  const isDeadline = claim.type === 'deadline';
  const relevantSentences = sentences.filter((s) => {
    const norm = normalizeArabic(s).toLowerCase();
    if (isDeadline) {
      if (DEADLINE_KW.test(norm) || detectClaimType(s) === 'deadline') return true;
      // جملة فيها تاريخ مع كلمات موضوعية مشتركة
      const kt = keyTokens(claim.text);
      const sT = sentenceTokens(s);
      const ov = overlap(kt.distinctive.length ? kt.distinctive : kt.all, sT);
      return extractDates(s).length > 0 && ov.shared >= 1 && ov.ratio >= 0.34;
    }
    return extractDates(s).length > 0;
  });
  if (!relevantSentences.length) return null;

  if (claimDates.length) {
    for (const s of relevantSentences) {
      const sDates = extractDates(s);
      if (!sDates.length) continue;
      for (const cd of claimDates) {
        for (const sd of sDates) {
          if (datesEqual(cd, sd)) {
            return {
              relation: 'supports',
              sentence: s,
              reason: isDeadline ? 'المصدر يذكر الموعد النهائي نفسه الوارد في الإعلان.' : 'المصدر يذكر التاريخ نفسه الوارد في الإعلان.',
              strength: 'full',
            };
          }
        }
      }
    }
    for (const s of relevantSentences) {
      const sDates = extractDates(s);
      if (!sDates.length) continue;
      const isDeadlineSentence = DEADLINE_KW.test(normalizeArabic(s).toLowerCase()) || detectClaimType(s) === 'deadline';
      const kt = keyTokens(claim.text);
      const sT = sentenceTokens(s);
      const ov = overlap(kt.distinctive.length ? kt.distinctive : kt.all, sT);
      if (isDeadline || isDeadlineSentence || ov.shared >= 1) {
        for (const cd of claimDates) {
          for (const sd of sDates) {
            if (datesConflict(cd, sd)) {
              return {
                relation: 'contradicts',
                sentence: s,
                reason: `المصدر يذكر تاريخًا مختلفًا (${formatDate(sd)}) عن التاريخ المذكور في الإعلان (${formatDate(cd)}). قد يعود الاختلاف إلى تحديث زمني أو دورة مختلفة؛ راجع تاريخ المصدر.`,
                strength: 'full',
              };
            }
          }
        }
      }
    }
    return null;
  }
  if (isDeadline) {
    const kt = keyTokens(claim.text);
    let best: { s: string; ratio: number } | null = null;
    for (const s of relevantSentences) {
      const ov = overlap(kt.distinctive.length ? kt.distinctive : kt.all, sentenceTokens(s));
      if (!best || ov.ratio > best.ratio) best = { s, ratio: ov.ratio };
    }
    if (best && best.ratio >= 0.5) {
      return { relation: 'supports', sentence: best.s, reason: 'المصدر يتناول الموعد النهائي بتفاصيل قريبة من الادعاء.', strength: 'full' };
    }
    if (best) return { relation: 'context', sentence: best.s, reason: 'المصدر يذكر موعدًا نهائيًا لكن دون تطابق كافٍ لتأكيد التفاصيل.', strength: 'full' };
  }
  return null;
}

function numbersIn(text: string): string[] {
  return (normalizeArabic(text).match(/\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(',', '.'));
}

function matchFeeOrFunding(claim: RawClaim, src: MatchSource): { relation: EvidenceRelation; sentence: string; reason: string; strength: MatchStrength } | null {
  const sentences = splitSentences(src.text);
  const claimNorm = normalizeArabic(claim.text).toLowerCase();
  const isFee = claim.type === 'fee';
  const claimFree = FREE_RE.test(claimNorm);
  const claimFull = FULL_FUND_RE.test(claimNorm);
  const claimPartial = PARTIAL_FUND_RE.test(claimNorm);
  const claimNums = numbersIn(claim.text).filter((n) => !/^(?:20\d{2})$/.test(n)); // لا نعدّ السنة مبلغًا
  const claimTokens = keyTokens(claim.text);
  const relevant = sentences.filter((s) => {
    const norm = normalizeArabic(s).toLowerCase();
    if (isFee ? FEE_KW.test(norm) : FUNDING_KW.test(norm) || FEE_KW.test(norm)) return true;
    return false;
  });
  if (!relevant.length) return null;

  const matchesContext = (s: string): boolean => {
    const ov = overlap(claimTokens.distinctive.length ? claimTokens.distinctive : claimTokens.all, sentenceTokens(s));
    if (ov.ratio >= 0.34 && ov.shared >= 1) return true;
    if (claimNums.length && numbersIn(s).some((n) => claimNums.includes(n))) return true;
    const normS = normalizeArabic(s).toLowerCase();
    if (claimFree && (FREE_RE.test(normS) || (FEE_KW.test(normS) && numbersIn(s).length > 0))) return true;
    if ((claimFull && (FULL_FUND_RE.test(normS) || PARTIAL_FUND_RE.test(normS))) || (claimPartial && FUNDING_KW.test(normS))) return true;
    return false;
  };

  for (const s of relevant) {
    if (!matchesContext(s)) continue;
    const sNorm = normalizeArabic(s).toLowerCase();
    const srcFree = FREE_RE.test(sNorm);
    const srcNums = numbersIn(s).filter((n) => !/^(?:20\d{2})$/.test(n));

    if (isFee) {
      if (claimFree && srcFree) {
        return { relation: 'supports', sentence: s, reason: 'المصدر يؤكد أن التقديم أو الفرصة مجانية دون رسوم.', strength: 'full' };
      }
      if (claimFree && !srcFree && srcNums.length > 0) {
        return { relation: 'contradicts', sentence: s, reason: 'المصدر يذكر مبلغًا في سياق الرسوم، بينما يذكر الإعلان أن الفرصة مجانية.', strength: 'full' };
      }
      if (claimNums.length && srcNums.length) {
        if (claimNums.some((n) => srcNums.includes(n))) {
          return { relation: 'supports', sentence: s, reason: 'المصدر يذكر المبلغ نفسه في سياق الرسوم.', strength: 'full' };
        }
        return { relation: 'contradicts', sentence: s, reason: 'المصدر يذكر مبلغًا مختلفًا في سياق الرسوم عن المبلغ الوارد في الإعلان.', strength: 'full' };
      }
      if (!claimFree && !claimNums.length) {
        const ov = overlap(claimTokens.distinctive.length ? claimTokens.distinctive : claimTokens.all, sentenceTokens(s));
        return { relation: 'supports', sentence: s, reason: 'المصدر يتناول الرسوم بتفاصيل متفقة مع الادعاء.', strength: ov.ratio >= 0.5 ? 'full' : 'partial' };
      }
    } else {
      if (claimFull && PARTIAL_FUND_RE.test(sNorm) && !FULL_FUND_RE.test(sNorm)) {
        return { relation: 'contradicts', sentence: s, reason: 'المصدر يذكر تمويلًا جزئيًا بينما يذكر الإعلان تمويلًا كاملًا أو تغطية كاملة.', strength: 'full' };
      }
      if (claimFree && !srcFree && srcNums.length > 0 && FEE_KW.test(sNorm)) {
        return { relation: 'contradicts', sentence: s, reason: 'المصدر يذكر رسومًا بينما يذكر الإعلان أن الفرصة مجانية.', strength: 'full' };
      }
      if (claimNums.length && srcNums.length) {
        if (claimNums.some((n) => srcNums.includes(n))) {
          return { relation: 'supports', sentence: s, reason: 'المصدر يذكر المبلغ نفسه في سياق التمويل.', strength: 'full' };
        }
        if (FUNDING_KW.test(sNorm)) {
          return { relation: 'contradicts', sentence: s, reason: 'المصدر يذكر مبلغ تمويل مختلفًا عن المبلغ الوارد في الإعلان.', strength: 'full' };
        }
      }
      if (claimFull && srcFree) {
        return { relation: 'supports', sentence: s, reason: 'المصدر يتناول التمويل أو التغطية دون رسوم تتعارض مع الادعاء.', strength: 'partial' };
      }
      const ov = overlap(claimTokens.distinctive.length ? claimTokens.distinctive : claimTokens.all, sentenceTokens(s));
      return {
        relation: 'supports',
        sentence: s,
        reason: 'المصدر يتناول التمويل أو الرسوم بتفاصيل متفقة مع الادعاء.',
        strength: ov.ratio >= 0.5 ? 'full' : 'partial',
      };
    }
  }
  return null;
}

function matchAge(claim: RawClaim, src: MatchSource): { relation: EvidenceRelation; sentence: string; reason: string; strength: MatchStrength } | null {
  const sentences = splitSentences(src.text).filter((s) => /(?:العمر|الفئه العمريه|الفئة العمرية|سنه|سنة|age|ages|years old)/i.test(normalizeArabic(s).toLowerCase()));
  if (!sentences.length) return null;
  const claimNums = numbersIn(claim.text).filter((n) => Number(n) >= 5 && Number(n) <= 99);
  const claimTokens = keyTokens(claim.text);
  for (const s of sentences) {
    const sNorm = normalizeArabic(s).toLowerCase();
    const sNums = numbersIn(s).filter((n) => Number(n) >= 5 && Number(n) <= 99);
    const ov = overlap(claimTokens.distinctive.length ? claimTokens.distinctive : claimTokens.all, sentenceTokens(s));
    if (ov.shared === 0 && ov.ratio < 0.34) continue;
    if (claimNums.length && sNums.length) {
      if (claimNums.every((n) => sNums.includes(n))) {
        return { relation: 'supports', sentence: s, reason: 'المصدر يذكر الفئة العمرية نفسها الواردة في الإعلان.', strength: 'full' };
      }
      return { relation: 'contradicts', sentence: s, reason: 'المصدر يذكر فئة عمرية مختلفة عن الفئة المذكورة في الإعلان.', strength: 'full' };
    }
    if (ov.ratio >= 0.5) return { relation: 'supports', sentence: s, reason: 'المصدر يتناول شرط العمر بتفاصيل قريبة من الادعاء.', strength: 'full' };
    if (ov.ratio >= 0.3) return { relation: 'context', sentence: s, reason: 'المصدر يذكر العمر لكن دون تطابق كافٍ.', strength: 'full' };
  }
  return null;
}

function matchContact(claim: RawClaim, src: MatchSource): { relation: EvidenceRelation; sentence: string; reason: string; strength: MatchStrength } | null {
  const emails = claim.text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || [];
  const urls = claim.text.match(/https?:\/\/[^\s<>"')\]]+|(?:www\.)[^\s<>"')\]]+\.[a-z]{2,}/gi) || [];
  const phones = claim.text.match(/(?:\+|00)?\d[\d\s\-]{8,14}\d/g) || [];
  const checks = [...emails, ...urls, ...phones].map((v) => normalizeArabic(v).toLowerCase().replace(/[\s\-()+]/g, ''));
  if (!checks.length) return null;
  const sentences = splitSentences(src.text);
  const fullNorm = normalizeArabic(`${src.title} ${src.text} ${src.url}`).toLowerCase().replace(/[\s\-()+]/g, '');
  for (const c of checks) {
    if (!c) continue;
    if (fullNorm.includes(c)) {
      const sent = sentences.find((s) => normalizeArabic(s).toLowerCase().replace(/[\s\-()+]/g, '').includes(c)) || src.excerpt;
      return { relation: 'supports', sentence: sent, reason: 'بيانات التواصل المذكورة في الإعلان موجودة في هذا المصدر.', strength: 'full' };
    }
  }
  return null;
}

function matchLink(claim: RawClaim, src: MatchSource): { relation: EvidenceRelation; sentence: string; reason: string; strength: MatchStrength } | null {
  const urls = claim.text.match(/https?:\/\/[^\s<>"')\]]+|(?:www\.)[^\s<>"')\]]+\.[a-z]{2,}/gi) || [];
  if (!urls.length) return null;
  const fullNorm = normalizeArabic(`${src.text} ${src.url}`).toLowerCase();
  for (const u of urls) {
    const clean = normalizeArabic(u).toLowerCase().replace(/\/+$/, '');
    if (fullNorm.includes(clean) || src.url.toLowerCase().replace(/\/+$/, '').includes(clean)) {
      return { relation: 'supports', sentence: src.excerpt || claim.text, reason: 'الرابط المذكور في الإعلان يطابق هذا المصدر.', strength: 'full' };
    }
  }
  return null;
}

function matchGeneric(claim: RawClaim, src: MatchSource): { relation: EvidenceRelation; sentence: string; reason: string; strength: MatchStrength } | null {
  const sentences = splitSentences(src.text);
  const kt = keyTokens(claim.text);
  const probe = kt.distinctive.length ? kt.distinctive : kt.all;
  if (!probe.length) return null;
  let best: { sentence: string; ratio: number; shared: number; sameType: boolean } | null = null;
  for (const s of sentences) {
    const sT = sentenceTokens(s);
    const ov = overlap(probe, sT);
    if (ov.shared === 0) continue;
    const sameType = detectClaimType(s) === claim.type;
    const score = ov.ratio + (sameType ? 0.1 : 0);
    if (!best || score > best.ratio + (best.sameType ? 0.1 : 0)) best = { sentence: s, ratio: ov.ratio, shared: ov.shared, sameType };
  }
  if (!best) return null;
  const claimNorm = normalizeArabic(claim.text).toLowerCase();
  const sNorm = normalizeArabic(best.sentence).toLowerCase();

  // تعارض الإغلاق/الإلغاء مع إعلان يقول إن التقديم مفتوح
  if (OPEN_RE.test(claimNorm) && CLOSED_RE.test(sNorm)) {
    return { relation: 'contradicts', sentence: best.sentence, reason: 'الإعلان يذكر أن التقديم مفتوح، بينما يذكر المصدر إغلاق التقديم أو إلغاء البرنامج أو تأجيله. راجع تاريخ المصدر.', strength: 'full' };
  }
  if (CLOSED_RE.test(claimNorm) && OPEN_RE.test(sNorm)) {
    return { relation: 'contradicts', sentence: best.sentence, reason: 'الإعلان يذكر إغلاق التقديم، بينما يذكر المصدر أن التقديم مفتوح.', strength: 'full' };
  }

  if (best.ratio >= 0.6 && (best.shared >= 2 || probe.length === 1)) {
    return {
      relation: 'supports',
      sentence: best.sentence,
      reason: best.sameType
        ? 'المصدر يتناول نوع التفصيل نفسه بتطابق نصي عالٍ مع الادعاء.'
        : 'المحتوى المذكور في الادعاء ورد في المصدر بدرجة تطابق نصي عالية.',
      strength: 'full',
    };
  }
  if (best.ratio >= 0.35 && best.shared >= 2) {
    return {
      relation: 'supports',
      sentence: best.sentence,
      reason: best.sameType ? 'المصدر يتناول الموضوع نفسه ويذكر جزءًا من تفاصيل الادعاء.' : 'المصدر يشترك مع الادعاء في تفاصيل موضوعية متعددة.',
      strength: 'partial',
    };
  }
  if (best.ratio >= 0.34 && (best.shared >= 2 || best.sameType)) {
    return {
      relation: 'context',
      sentence: best.sentence,
      reason: 'المصدر يتناول الموضوع نفسه لكن التطابق جزئي ولا يكفي لتأكيد الادعاء أو نفيه.',
      strength: 'full',
    };
  }
  return null;
}

function matchClaim(claim: RawClaim, sources: MatchSource[], now: Date): MatchResult {
  const limits: string[] = [];
  if (claim.notApplicable || (claim.type === 'description' && !isClaimContentUseful(claim.text))) {
    return {
      status: 'NOT_APPLICABLE',
      explanation: 'هذا النص وصفي أو عنوان أو عبارة إنشائية وليس ادعاءً مستقلًا قابلًا للتحقق. لم يُعامل كدليل على صحة الإعلان أو خطئه.',
      evidence: [],
      limits: ['لم يُدرج ضمن الادعاءات القابلة للتحقق.'],
    };
  }
  if (sources.length === 0) {
    const outdated = claimIsOutdated(claim, now);
    if (outdated.outdated) {
      return {
        status: 'OUTDATED',
        explanation: `${outdated.reason} لم تتوفر مصادر خارجية كافية لمقارنة هذا الادعاء.`,
        evidence: [],
        limits: ['لم تتوفر مصادر خارجية كافية.', outdated.reason || ''].filter(Boolean),
      };
    }
    return {
      status: 'UNVERIFIED',
      explanation: 'لم تتوفر مصادر كافية لمقارنة هذا الادعاء. غياب الدليل لا يعني أن الادعاء خاطئ.',
      evidence: [],
      limits: ['لم تتوفر مصادر خارجية كافية لمقارنة هذا الادعاء.'],
    };
  }

  const evidence: EvidenceItem[] = [];
  for (const src of sources) {
    let m: ReturnType<typeof matchDeadlineOrDate> = null;
    if (claim.type === 'deadline' || claim.type === 'date') {
      m = matchDeadlineOrDate(claim, src);
    } else if (claim.type === 'fee' || claim.type === 'funding') {
      m = matchFeeOrFunding(claim, src);
    } else if (claim.type === 'age') {
      m = matchAge(claim, src);
    } else if (claim.type === 'contact') {
      m = matchContact(claim, src);
    } else if (claim.type === 'link') {
      m = matchLink(claim, src);
    } else {
      m = matchGeneric(claim, src);
    }
    if (m) addEvidence(evidence, src, m.relation, m.sentence, m.reason, m.strength);
  }

  const supports = evidence.filter((e) => e.relation === 'supports');
  const contradicts = evidence.filter((e) => e.relation === 'contradicts');
  const contexts = evidence.filter((e) => e.relation === 'context');
  const fullSupports = supports.filter((e) => e.matchStrength !== 'partial');
  const partialSupports = supports.filter((e) => e.matchStrength === 'partial');
  const outdated = claimIsOutdated(claim, now);

  if (contexts.some((e) => e.fetchMode === 'search_snippet')) {
    limits.push('اعتمد بعض ما ورد في هذا الادعاء على مقتطف بحث فقط؛ لم يُعتد به كدليل إثبات أو تعارض.');
  }
  if (contexts.length) limits.push('توجد مصادر تتناول الموضوع نفسه دون أن تكفي لتأكيد الادعاء أو نفيه، وهي معروضة كمصادر سياق لا كأدلة.');

  if (supports.length && contradicts.length) {
    limits.push('توجد أدلة مؤيدة وأخرى متعارضة؛ لم نحسم التعارض آليًا. قد يعود ذلك إلى تحديث زمني أو اختلاف دورة البرنامج.');
    return {
      status: 'CONFLICTING_EVIDENCE',
      explanation: `توجد أدلة تدعم الادعاء (${supports.length}) وأخرى تعارضه (${contradicts.length}). لم نرجّح أحدها آليًا؛ راجع تاريخ كل مصدر وسياقه.`,
      evidence,
      limits,
    };
  }
  if (contradicts.length) {
    limits.push('التعارض يحتاج مراجعة تاريخ المصدر؛ قد يعود إلى تحديث أو اختلاف دورة.');
    return { status: 'CONTRADICTED', explanation: contradicts[0].reason, evidence, limits };
  }
  if (outdated.outdated) {
    limits.push(outdated.reason || '');
    const supNote = supports.length ? ' المصدر يذكر التفاصيل نفسها، لكن التاريخ المذكور مضى.' : '';
    return {
      status: 'OUTDATED',
      explanation: `${outdated.reason}${supNote} راجع إعلان الدورة الحالية على الموقع الرسمي.`,
      evidence,
      limits: limits.filter(Boolean),
    };
  }
  if (fullSupports.length) {
    const tierA = fullSupports.some((e) => e.tier === 'A' || e.tier === 'B');
    return {
      status: 'SUPPORTED',
      explanation: tierA ? 'الادعاء مدعوم بمصدر رسمي أو موثوق وبمقتطف مباشر من الصفحة.' : 'الادعاء مدعوم بما ورد في المصدر الذي تم فحصه، مع مراعاة نوع المصدر وطريقة جلبه.',
      evidence,
      limits,
    };
  }
  if (partialSupports.length) {
    limits.push('الأدلة المتاحة تدعم جزءًا من الادعاء فقط ولا تؤكد كل تفاصيله.');
    return {
      status: 'PARTIALLY_SUPPORTED',
      explanation: 'المصدر يتناول الموضوع ويذكر جزءًا من التفاصيل، لكن التطابق غير كافٍ لتأكيد الادعاء بالكامل.',
      evidence,
      limits,
    };
  }
  return {
    status: 'UNVERIFIED',
    explanation: contexts.length
      ? 'المصادر المتاحة تتناول الموضوع لكنها لا تؤكد هذا الادعاء أو تنفيه.'
      : 'لم نعثر في المصادر المتاحة على ما يؤكد هذا الادعاء. هذا لا يعني أنه خاطئ.',
    evidence,
    limits,
  };
}

export function matchClaims(claims: RawClaim[], sources: MatchSource[], opts: { now?: Date } = {}): ClaimResult[] {
  const now = opts.now || new Date();
  return claims.map((c, i) => {
    const res = matchClaim(c, sources, now);
    return {
      id: `claim_${String(i + 1).padStart(2, '0')}`,
      text: c.text,
      type: c.type,
      status: res.status,
      originalExcerpt: c.originalExcerpt,
      explanation: res.explanation,
      evidence: res.evidence,
      position: c.position,
      limits: Array.from(new Set(res.limits.filter(Boolean))),
    };
  });
}

// هل يتناول المصدر موضوع الادعاء بشكل مباشر؟ يُستخدم لاستبعاد المصادر غير المرتبطة قبل المطابقة.
export function sourceAddressesClaim(src: MatchSource, claim: RawClaim): boolean {
  if (claim.notApplicable) return false;
  const fullNorm = normalizeArabic(`${src.title} ${src.text} ${src.url}`).toLowerCase();
  if (claim.type === 'contact' && typeof matchContact === 'function') {
    if (matchContact(claim, src)) return true;
  }
  if (claim.type === 'link' && matchLink(claim, src)) return true;
  if (claim.type === 'deadline' || claim.type === 'date') {
    const claimDates = extractDates(claim.text);
    if (claimDates.length) {
      const sDates = extractDates(src.text);
      if (sDates.some((sd) => claimDates.some((cd) => datesEqual(cd, sd) || datesConflict(cd, sd)))) {
        const hasDeadlineContext = DEADLINE_KW.test(fullNorm) || detectClaimType(claim.text) !== 'deadline';
        if (hasDeadlineContext) return true;
      }
    }
  }
  const kt = keyTokens(claim.text);
  const probe = kt.distinctive.length ? kt.distinctive : kt.all;
  if (!probe.length) return false;
  const ov = overlap(probe, sentenceTokens(src.text));
  if (ov.shared >= 2 && ov.ratio >= 0.34) return true;
  if (claim.type === 'fee' || claim.type === 'funding') {
    const claimNums = numbersIn(claim.text).filter((n) => !/^(?:20\d{2})$/.test(n));
    if (claimNums.length && numbersIn(src.text).some((n) => claimNums.includes(n)) && (FEE_KW.test(fullNorm) || FUNDING_KW.test(fullNorm))) return true;
    if (FREE_RE.test(claim.text) && (FREE_RE.test(src.text) || FEE_KW.test(fullNorm) || FUNDING_KW.test(fullNorm))) return true;
    if (FULL_FUND_RE.test(claim.text) && (FUNDING_KW.test(src.text) || PARTIAL_FUND_RE.test(src.text))) return true;
    if (PARTIAL_FUND_RE.test(claim.text) && FUNDING_KW.test(src.text)) return true;
  }
  return false;
}
