import type { ClaimResult, ClaimStatus, ClaimType, EvidenceRelation, SourceTier } from '../../../../shared/types.js';
import { detectClaimType, type RawClaim } from './extract.js';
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
}

const FREE_RE = /(مجانا|مجانيه|بالمجان|بدون رسوم|دون رسوم|لا توجد رسوم|free of charge|no fee|free)/i;
const FEE_KW = /(رسوم|مقابل مالي|تكلفه|تكاليف|مدفوع|اشتراك|fee|مجانا|مجانيه|بالمجان|free)/i;

function makeEvidence(src: MatchSource, relation: EvidenceRelation, excerpt: string, reason: string) {
  return {
    sourceId: src.id,
    title: src.title,
    url: src.url,
    publisher: src.publisher,
    tier: src.tier,
    excerpt: excerpt.slice(0, 320),
    publishedAt: src.publishedAt,
    fetchedAt: src.fetchedAt,
    relation,
    reason,
  };
}

function bestOverlapSentence(claimText: string, sentences: string[], type: ClaimType) {
  const claimTokens = new Set(tokenize(claimText));
  if (claimTokens.size === 0) return null;
  let best: { sentence: string; score: number; ratio: number } | null = null;
  for (const s of sentences) {
    const sTokens = new Set(tokenize(s));
    if (sTokens.size === 0) continue;
    let shared = 0;
    for (const t of claimTokens) if (sTokens.has(t)) shared++;
    const ratio = shared / claimTokens.size;
    const score = ratio + (detectClaimType(s) === type ? 0.15 : 0);
    if (!best || score > best.score) best = { sentence: s, score, ratio };
  }
  return best;
}

function matchClaim(claim: RawClaim, sources: MatchSource[]): { status: ClaimStatus; explanation: string; evidence: ClaimResult['evidence'] } {
  if (sources.length === 0) {
    return {
      status: 'UNVERIFIED',
      explanation: 'لم تتوفر مصادر كافية لمقارنة هذا الادعاء. غياب الدليل لا يعني أن الادعاء خاطئ.',
      evidence: [],
    };
  }
  const evidence: ClaimResult['evidence'] = [];
  const claimNorm = normalizeArabic(claim.text).toLowerCase();

  for (const src of sources) {
    const sentences = splitSentences(src.text);
    const fullNorm = normalizeArabic(src.text).toLowerCase();

    if (claim.type === 'deadline' || claim.type === 'date') {
      const claimDates = extractDates(claim.text);
      const isDeadline = claim.type === 'deadline';
      const relevant = sentences.filter((s) => (isDeadline ? detectClaimType(s) === 'deadline' : true));
      const pool = relevant.length ? relevant : isDeadline ? [] : sentences;
      if (claimDates.length) {
        let supportedExcerpt: string | null = null;
        let conflict: { sentence: string; date: string } | null = null;
        for (const s of pool) {
          const sDates = extractDates(s);
          for (const cd of claimDates) {
            for (const sd of sDates) {
              if (datesEqual(cd, sd)) supportedExcerpt = supportedExcerpt || s;
              else if (datesConflict(cd, sd)) conflict = conflict || { sentence: s, date: formatDate(sd) };
            }
          }
        }
        if (supportedExcerpt) {
          evidence.push(makeEvidence(src, 'supports', supportedExcerpt, isDeadline ? 'المصدر يذكر الموعد النهائي نفسه.' : 'المصدر يذكر التاريخ نفسه.'));
        } else if (conflict) {
          evidence.push(makeEvidence(src, 'contradicts', conflict.sentence, `المصدر يذكر تاريخًا مختلفًا (${conflict.date}) عن التاريخ المذكور في الإعلان.`));
        }
      } else if (isDeadline) {
        const best = bestOverlapSentence(claim.text, relevant.length ? relevant : sentences, claim.type);
        if (best && best.ratio >= 0.5) evidence.push(makeEvidence(src, 'supports', best.sentence, 'ورد نص قريب من الادعاء في المصدر.'));
        else if (best && detectClaimType(best.sentence) === 'deadline') {
          evidence.push(makeEvidence(src, 'context', best.sentence, 'المصدر يذكر موعدًا نهائيًا لكن دون تطابق كافٍ لتأكيد التفاصيل.'));
        }
      }
      continue;
    }

    if (claim.type === 'fee') {
      const claimFree = FREE_RE.test(claimNorm);
      const claimAmounts = (claimNorm.match(/\d+(?:[.,]\d+)?\s*(?:دولار|ريال|درهم|دينار|جنيه|يورو|usd|eur|egp|sar|aed)?/g) || [])
        .map((x) => x.replace(/\s+/g, ' ').trim())
        .filter((x) => /\d/.test(x));
      const feeSentences = sentences.filter((s) => FEE_KW.test(normalizeArabic(s).toLowerCase()));
      let done = false;
      for (const s of feeSentences) {
        const sNorm = normalizeArabic(s).toLowerCase();
        if (claimFree && FREE_RE.test(sNorm)) {
          evidence.push(makeEvidence(src, 'supports', s, 'المصدر يؤكد أن الفرصة مجانية دون رسوم.'));
          done = true;
          break;
        }
        if (claimAmounts.length) {
          const sNums = (sNorm.match(/\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(',', '.'));
          const cNums = claimAmounts.map((a) => (normalizeArabic(a).toLowerCase().match(/\d+(?:[.,]\d+)?/) || [''])[0].replace(',', '.'));
          if (cNums.some((n) => n && sNums.includes(n))) {
            evidence.push(makeEvidence(src, 'supports', s, 'المصدر يذكر المبلغ نفسه في سياق الرسوم.'));
            done = true;
            break;
          }
          if (sNums.length > 0 && !FREE_RE.test(sNorm)) {
            evidence.push(makeEvidence(src, 'contradicts', s, 'المصدر يذكر مبلغًا مختلفًا في سياق الرسوم.'));
            done = true;
            break;
          }
        }
        if (claimFree && !FREE_RE.test(sNorm) && /\d/.test(sNorm)) {
          evidence.push(makeEvidence(src, 'contradicts', s, 'المصدر يذكر وجود مبلغ في سياق الرسوم، بينما يذكر الإعلان أن الفرصة مجانية.'));
          done = true;
          break;
        }
      }
      if (!done && feeSentences.length) evidence.push(makeEvidence(src, 'context', feeSentences[0], 'المصدر يتناول الرسوم لكن دون تفاصيل كافية للمطابقة.'));
      continue;
    }

    if (claim.type === 'contact') {
      const emails = claim.text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || [];
      const urls = claim.text.match(/https?:\/\/[^\s<>"')\]]+|(?:www\.)[^\s<>"')\]]+\.[a-z]{2,}/gi) || [];
      const phones = claim.text.match(/(?:\+|00)?\d[\d\s\-]{8,14}\d/g) || [];
      const checks = [...emails, ...urls, ...phones].map((v) => normalizeArabic(v).toLowerCase().replace(/\s+/g, ''));
      if (checks.length) {
        for (const c of checks) {
          if (fullNorm.replace(/\s+/g, '').includes(c.replace(/\s+/g, ''))) {
            const sent = sentences.find((s) => normalizeArabic(s).toLowerCase().replace(/\s+/g, '').includes(c.replace(/\s+/g, ''))) || src.excerpt;
            evidence.push(makeEvidence(src, 'supports', sent, 'بيانات التواصل المذكورة في الإعلان موجودة في المصدر.'));
          } else {
            evidence.push(makeEvidence(src, 'context', src.excerpt, `لم تظهر بيانات التواصل (${c}) في هذا المصدر.`));
          }
        }
      } else {
        const contactSent = sentences.filter((s) => detectClaimType(s) === 'contact');
        if (contactSent.length) evidence.push(makeEvidence(src, 'context', contactSent[0], 'المصدر يذكر وسيلة تواصل لكن دون تطابق كافٍ لتأكيدها.'));
      }
      continue;
    }

    if (claim.type === 'link') {
      const urls = claim.text.match(/https?:\/\/[^\s<>"')\]]+|(?:www\.)[^\s<>"')\]]+\.[a-z]{2,}/gi) || [];
      for (const u of urls) {
        const clean = normalizeArabic(u).toLowerCase().replace(/\/$/, '');
        if (fullNorm.includes(clean) || src.url.toLowerCase().replace(/\/$/, '').includes(clean)) {
          evidence.push(makeEvidence(src, 'supports', src.excerpt || claim.text, 'الرابط المذكور وارد في هذا المصدر.'));
        } else {
          evidence.push(makeEvidence(src, 'context', src.excerpt, 'الرابط المذكور لا يطابق رابط هذا المصدر.'));
        }
      }
      continue;
    }

    const best = bestOverlapSentence(claim.text, sentences, claim.type);
    if (best && best.ratio >= 0.5 && best.score >= 0.5) {
      evidence.push(makeEvidence(src, 'supports', best.sentence, 'المحتوى المذكور في الادعاء ورد في المصدر بدرجة تطابق نصي عالية.'));
    } else if (best && best.ratio >= 0.25) {
      evidence.push(makeEvidence(src, 'context', best.sentence, 'يوجد تشابه جزئي مع المصدر، لكنه لا يكفي لتأكيد الادعاء.'));
    }
  }

  const supports = evidence.filter((e) => e.relation === 'supports');
  const contradicts = evidence.filter((e) => e.relation === 'contradicts');
  if (contradicts.length) return { status: 'CONTRADICTED', explanation: contradicts[0].reason, evidence };
  if (supports.length) {
    const tierA = supports.some((e) => e.tier === 'A' || e.tier === 'B');
    return {
      status: 'SUPPORTED',
      explanation: tierA ? 'الادعاء مدعوم بمصدر رسمي أو موثوق.' : 'الادعاء مدعوم بما ورد في المصدر الذي تم فحصه، مع مراعاة مستوى ثقة المصدر.',
      evidence,
    };
  }
  return {
    status: 'UNVERIFIED',
    explanation: evidence.length
      ? 'المصادر المتاحة تتناول الموضوع لكنها لا تؤكد هذا الادعاء أو تنفيه.'
      : 'لم نعثر في المصادر المتاحة على ما يؤكد هذا الادعاء. هذا لا يعني أنه خاطئ.',
    evidence,
  };
}

export function matchClaims(claims: RawClaim[], sources: MatchSource[]): ClaimResult[] {
  return claims.map((c, i) => {
    const res = matchClaim(c, sources);
    return {
      id: `claim_${String(i + 1).padStart(2, '0')}`,
      text: c.text,
      type: c.type,
      status: res.status,
      originalExcerpt: c.originalExcerpt,
      explanation: res.explanation,
      evidence: res.evidence,
    };
  });
}
