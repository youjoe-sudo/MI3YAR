import crypto from 'node:crypto';
import type { CheckReport, ClaimResult, Entities, LinkCheck, OverallStatus, StageTrace, OpportunityType } from '../../../../shared/types.js';
import { STAGE_LABELS } from '../../../../shared/types.js';
import { safeFetch, type SafeFetchResult } from './safeFetch.js';
import { extractClaims, extractEntityBundle } from './extract.js';
import { reviewLink, tierForDomain, type TrustedSourceRef } from './linkReview.js';
import { matchClaims, type MatchSource } from './match.js';
import { getSearchProvider, SearchProviderError } from '../../providers/search.js';
import { llmJsonDetailed, hasLlm } from '../../providers/llm.js';
import { stripHtml, normalizeArabic, tokenize } from './text.js';

export const ENGINE_VERSION = '1.1.0';

export interface RunInput {
  text: string;
  url: string | null;
  opportunityType: OpportunityType;
}

function stage(name: string, ok: boolean, detail: string): StageTrace {
  return { stage: name, label: STAGE_LABELS[name] || name, ok, detail };
}

function makeSummary(status: OverallStatus, claims: ClaimResult[], sourcesCount: number): string {
  const supported = claims.filter((c) => c.status === 'SUPPORTED').length;
  const contradicted = claims.filter((c) => c.status === 'CONTRADICTED').length;
  const unverified = claims.filter((c) => c.status === 'UNVERIFIED' || c.status === 'NOT_CHECKED').length;
  switch (status) {
    case 'SUPPORTED':
      return `فُحص ${claims.length} ادعاءً، وكل ما أمكن فحصه مدعوم بالمصادر المتاحة (${sourcesCount} مصدر). هذا لا يعني ضمان صحة الإعلان بالكامل.`;
    case 'CONFLICT_FOUND':
      return `ظهر تعارض واضح بين ${contradicted} من الادعاءات والمصادر المتاحة. راجع الادعاء المتعارض ومقتطف الدليل قبل اتخاذ أي قرار.`;
    case 'MIXED':
      return `فُحص ${claims.length} ادعاءً: ${supported} مدعوم، ${contradicted} متعارض، ${unverified} غير محسوم. بعض التفاصيل مدعومة بالأدلة وبعضها يحتاج تحققًا إضافيًا.`;
    case 'CHECK_FAILED':
      return 'تعذر إكمال الفحص تقنيًا. لم نتمكن من الوصول إلى نتيجة موثوقة.';
    default:
      return `لم تتوفر أدلة كافية للحكم على الإعلان (${claims.length} ادعاءً، ${sourcesCount} مصدر). غياب الدليل لا يعني أن الإعلان مزيف، لكنه يعني أنك تحتاج إلى التحقق يدويًا من الجهة.`;
  }
}

export function computeOverallStatus(claims: ClaimResult[]): OverallStatus {
  if (claims.length === 0) return 'INSUFFICIENT_EVIDENCE';
  const supported = claims.filter((c) => c.status === 'SUPPORTED').length;
  const contradicted = claims.filter((c) => c.status === 'CONTRADICTED').length;
  const unverified = claims.filter((c) => c.status === 'UNVERIFIED' || c.status === 'NOT_CHECKED').length;
  if (contradicted > 0) return supported > 0 ? 'MIXED' : 'CONFLICT_FOUND';
  if (supported > 0) return unverified === 0 ? 'SUPPORTED' : 'MIXED';
  return 'INSUFFICIENT_EVIDENCE';
}

// نضمن ألا يضيف النموذج تفاصيل (أرقام أو كلمات) غير موجودة في الاقتباس الحرفي من نص الإعلان
function groundClaimText(text: string, excerpt: string): string {
  const numsOf = (s: string) => (normalizeArabic(s).toLowerCase().match(/\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(',', '.'));
  const exNums = new Set(numsOf(excerpt));
  if (numsOf(text).some((n) => !exNums.has(n))) return excerpt.slice(0, 240);
  const exTokens = new Set(tokenize(excerpt));
  const textTokens = tokenize(text);
  if (!textTokens.length) return excerpt.slice(0, 240);
  const shared = textTokens.filter((t) => exTokens.has(t)).length;
  return shared / textTokens.length >= 0.5 ? text : excerpt.slice(0, 240);
}

async function llmClaims(text: string): Promise<{ claims: Array<{ text: string; type: string; excerpt: string }> | null; errorMessage: string | null }> {
  const res = await llmJsonDetailed<{ claims?: Array<{ text?: string; type?: string; excerpt?: string }> }>(
    'أنت محلل يساعد في استخراج الادعاءات القابلة للتحقق من نص إعلان عربي. أخرج JSON فقط بالشكل: {"claims":[{"text":"ادعاء مختصر","type":"deadline|fee|eligibility|institution|contact|link|benefit|location|date|description","excerpt":"الجملة الأصلية من النص حرفيًا"}]}. لا تضف حقائق غير موجودة في النص، ولا تخترع روابط أو أسماء. الحد الأقصى 10 ادعاءات. الـ excerpt يجب أن يكون منقولًا حرفيًا من النص.',
    `النص:\n${text.slice(0, 5000)}`,
  );
  if (res.error) return { claims: null, errorMessage: res.message || 'تعذر استخدام نموذج اللغة.' };
  const raw = res.data;
  if (!raw?.claims || !Array.isArray(raw.claims)) return { claims: null, errorMessage: 'استجابة نموذج اللغة لا تحتوي ادعاءات صالحة.' };
  const flat = text.replace(/\s+/g, ' ').trim();
  const allowed = new Set(['deadline', 'fee', 'eligibility', 'institution', 'contact', 'link', 'benefit', 'location', 'date', 'description']);
  const valid: Array<{ text: string; type: string; excerpt: string }> = [];
  for (const c of raw.claims) {
    if (!c?.text || !c?.excerpt) continue;
    const ex = String(c.excerpt).replace(/\s+/g, ' ').trim();
    if (!ex || !flat.includes(ex)) continue; // نرفض أي اقتباس غير موجود حرفيًا في النص
    const claimText = groundClaimText(String(c.text).slice(0, 240), ex);
    valid.push({ text: claimText, type: allowed.has(String(c.type)) ? String(c.type) : 'description', excerpt: ex });
    if (valid.length >= 10) break;
  }
  if (!valid.length) return { claims: null, errorMessage: 'لم يُعد نموذج اللغة أي اقتباس مطابق لنص الإعلان.' };
  return { claims: valid, errorMessage: null };
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

export async function runVerification(input: RunInput, trusted: TrustedSourceRef[]): Promise<CheckReport> {
  const id = `chk_${crypto.randomBytes(8).toString('hex')}`;
  const createdAt = new Date().toISOString();
  const stages: StageTrace[] = [];
  const limitations: string[] = [];
  const search = getSearchProvider();
  const llmAvailable = hasLlm();

  // 1) تطبيع المدخلات
  const original = input.text.replace(/\r\n/g, '\n').trim();
  const normalized = original.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  const inputUrl = input.url?.trim() || null;
  stages.push(stage('INPUT_NORMALIZATION', true, `تم تطبيع النص (${normalized.length} حرفًا) دون تغيير النص الأصلي.`));

  // 2) استخراج الكيانات
  const entities: Entities = extractEntityBundle(normalized);
  stages.push(
    stage(
      'ENTITY_EXTRACTION',
      true,
      `كيانات: ${entities.organizations.length} جهة محتملة، ${entities.dates.length} تاريخ، ${entities.urls.length} رابط، ${entities.emails.length + entities.phones.length} وسيلة تواصل.`,
    ),
  );

  // 3) استخراج الادعاءات
  let usedLlm = false;
  let claimsRaw = extractClaims(normalized);
  if (llmAvailable) {
    const llm = await llmClaims(normalized);
    if (llm.claims) {
      claimsRaw = llm.claims.map((c) => ({ text: c.text, type: c.type as never, originalExcerpt: c.excerpt }));
      usedLlm = true;
    } else {
      limitations.push(
        `تعذر استخدام نموذج اللغة لاستخراج الادعاءات${llm.errorMessage ? ` (${llm.errorMessage})` : ''}، فاعتمد الفحص على الاستخراج القائم على القواعد.`,
      );
    }
  }
  stages.push(
    stage(
      'CLAIM_EXTRACTION',
      claimsRaw.length > 0,
      claimsRaw.length
        ? `تم استخراج ${claimsRaw.length} ادعاءً${usedLlm ? ' بمساعدة نموذج لغوي مع التحقق من الاقتباسات' : ' بقواعد نصية'}.`
        : 'لم نعثر على جمل قابلة للفحص في النص.',
    ),
  );
  if (usedLlm) {
    limitations.push('استُخدم نموذج لغوي لاستخراج الادعاءات فقط. لم يُستخدم كمصدر للأدلة، وكل الأدلة مأخوذة من صفحات جُلب محتواها فعليًا.');
  }

  // 4) جمع المصادر
  const sources: Array<MatchSource & { contentHash: string | null }> = [];
  let snippetOnly = 0;
  let inputFetch: SafeFetchResult | undefined;
  const discoveryNotes: string[] = [];

  if (inputUrl) {
    inputFetch = await safeFetch(inputUrl);
    if (inputFetch.ok && inputFetch.body) {
      const isHtml = (inputFetch.contentType || '').includes('html');
      const parsed = isHtml ? stripHtml(inputFetch.body) : { title: '', description: '', text: inputFetch.body };
      const host = hostOf(inputFetch.finalUrl);
      const title = parsed.title || host || 'الصفحة المرفقة';
      const textForMatch = [title, parsed.description, parsed.text].filter(Boolean).join('\n');
      if (textForMatch.trim().length > 30) {
        sources.push({
          id: `src_${crypto.randomBytes(6).toString('hex')}`,
          title,
          url: inputFetch.finalUrl,
          publisher: host || null,
          tier: tierForDomain(host, trusted),
          excerpt: (parsed.description || parsed.text).replace(/\s+/g, ' ').slice(0, 300),
          publishedAt: null,
          fetchedAt: new Date().toISOString(),
          text: textForMatch,
          contentHash: crypto.createHash('sha256').update(inputFetch.body).digest('hex'),
        });
      } else {
        discoveryNotes.push('الصفحة المرفقة لا تحتوي على نص كافٍ لتحليله.');
      }
    } else if (inputFetch.blocked) {
      discoveryNotes.push('تعذر فحص الرابط المرفق بأمان: ' + (inputFetch.error || 'الرابط غير مسموح.'));
    } else {
      discoveryNotes.push('تعذر جلب الصفحة المرفقة: ' + (inputFetch.error || 'خطأ غير معروف.'));
    }
  }

  let searchUsed = false;
  if (search) {
    const queryBase = entities.organizations[0] || normalized.slice(0, 90);
    try {
      const results = await search.search(queryBase);
      searchUsed = true;
      const seenUrls = new Set(sources.map((s) => s.url));
      if (inputUrl) {
        try {
          seenUrls.add(new URL(inputUrl).toString());
        } catch {
          /* ignore */
        }
      }
      let added = 0;
      for (const r of results) {
        if (added >= 4) break;
        if (!r.url || seenUrls.has(r.url)) continue;
        seenUrls.add(r.url);
        const f = await safeFetch(r.url, { timeoutMs: 7000 });
        if (f.ok && f.body) {
          const isHtml = (f.contentType || '').includes('html');
          const parsed = isHtml ? stripHtml(f.body) : { title: '', description: '', text: f.body };
          const combined = [parsed.title || r.title, parsed.description, parsed.text].filter(Boolean).join('\n');
          if (combined.trim().length < 30) continue;
          const host = hostOf(f.finalUrl);
          sources.push({
            id: `src_${crypto.randomBytes(6).toString('hex')}`,
            title: parsed.title || r.title || host,
            url: f.finalUrl,
            publisher: host || null,
            tier: tierForDomain(host, trusted),
            excerpt: (parsed.description || parsed.text || r.snippet).replace(/\s+/g, ' ').slice(0, 300),
            publishedAt: null,
            fetchedAt: new Date().toISOString(),
            text: combined,
            contentHash: crypto.createHash('sha256').update(f.body).digest('hex'),
          });
          added++;
        } else if (r.snippet) {
          const host = hostOf(r.url);
          // نتيجة بحث لم نتمكن من جلب صفحتها: نستخدم المقتطف فقط ونذكر ذلك
          snippetOnly += 1;
          const host2 = host;
          sources.push({
            id: `src_${crypto.randomBytes(6).toString('hex')}`,
            title: r.title || host2,
            url: r.url,
            publisher: host2 || null,
            tier: tierForDomain(host2, trusted),
            excerpt: r.snippet.replace(/\s+/g, ' ').slice(0, 300),
            publishedAt: null,
            fetchedAt: new Date().toISOString(),
            text: `${r.title}\n${r.snippet}`,
            contentHash: null,
          });
          added++;
        }
      }
      if (added === 0) discoveryNotes.push('لم يعد مزود البحث نتائج يمكن الوصول إليها.');
    } catch (e) {
      const detail = e instanceof SearchProviderError ? ` ${e.message}` : '';
      discoveryNotes.push(`تعذر استدعاء مزود البحث حاليًا.${detail} لم تُستخدم نتائج مختلقة.`);
    }
  } else {
    limitations.push('لم يُضبط مزود بحث خارجي على الخادم، لذلك اقتصر جمع المصادر على الرابط المرفق (إن وُجد). هذا يحدّ من نطاق الأدلة المتاحة.');
  }

  stages.push(
    stage(
      'SOURCE_DISCOVERY',
      sources.length > 0,
      sources.length ? `تم جمع ${sources.length} مصدرًا${searchUsed ? ' عبر البحث والجلب المباشر' : ' من الرابط المرفق'}.` : 'لم يُجمع أي مصدر.',
    ),
  );
  if (sources.length === 0) {
    limitations.push(
      inputUrl
        ? 'لم نتمكن من جلب أي صفحة من الروابط المتاحة، لذلك لم تُقارن الادعاءات بأي مصدر خارجي.'
        : 'لم يُدخل رابط، ولم يُضبط مزود بحث، لذلك لم تُجمع مصادر خارجية للمقارنة.',
    );
  }
  if (snippetOnly > 0) {
    limitations.push(
      `اعتمد ${snippetOnly} من المصادر على مقتطف نتائج البحث فقط لأن صفحتها لم تُجلب؛ هذه المقتطفات نتائج بحث حقيقية وليست من توليد النموذج، لكنها أقل قوة من صفحة جُلبت بالكامل.`,
    );
  }
  limitations.push(...discoveryNotes);

  // 5) المطابقة
  const claims = claimsRaw.length ? matchClaims(claimsRaw, sources) : [];
  stages.push(
    stage(
      'CLAIM_MATCHING',
      true,
      claims.length
        ? `مدعوم: ${claims.filter((c) => c.status === 'SUPPORTED').length}، متعارض: ${claims.filter((c) => c.status === 'CONTRADICTED').length}، غير محسوم: ${claims.filter((c) => c.status === 'UNVERIFIED').length}.`
        : 'لا توجد ادعاءات للمطابقة.',
    ),
  );

  // 6) مراجعة الروابط
  const linkChecks: LinkCheck[] = [];
  const seenLink = new Set<string>();
  if (inputUrl) {
    linkChecks.push(reviewLink(inputUrl, trusted, inputFetch));
    seenLink.add(inputUrl);
  }
  for (const u of entities.urls.slice(0, 3)) {
    if (seenLink.has(u)) continue;
    linkChecks.push(reviewLink(/^https?:\/\//i.test(u) ? u : `https://${u}`, trusted));
    seenLink.add(u);
  }
  stages.push(
    stage(
      'LINK_REVIEW',
      true,
      linkChecks.length
        ? `تمت مراجعة ${linkChecks.length} رابط. مؤشرات تحتاج انتباهًا: ${linkChecks.filter((l) => l.riskSignals.length > 0).length}.`
        : 'لا توجد روابط لمراجعتها.',
    ),
  );

  // 7) تجميع التقرير
  const status = computeOverallStatus(claims);
  const nextSteps = [
    'افتح الموقع الرسمي للجهة يدويًا بالبحث عن اسمها، وتأكد من وجود الإعلان هناك.',
    'تواصل مع الجهة عبر بيانات الاتصال المنشورة على موقعها الرسمي فقط، وليس عبر أرقام وردت في منشور.',
    'تحقق من الموعد النهائي والرسوم والشروط في صفحة الإعلان الرسمية قبل التقديم.',
    'لا ترسل كلمات مرور أو أرقام بطاقات أو صور مستندات شخصية لأي جهة غير موثوقة.',
  ];
  if (linkChecks.some((l) => l.riskSignals.length > 0)) {
    nextSteps.unshift('الرابط يحتوي مؤشرات تستدعي الانتباه. اكتب عنوان الموقع الرسمي بنفسك ولا تفتح الرابط من الإعلان.');
  }
  if (status === 'CONFLICT_FOUND' || status === 'MIXED') {
    nextSteps.unshift('قارن نص الادعاء المتعارض بمقتطف الدليل ورابط المصدر الظاهر في التقرير.');
  }
  limitations.push('الفحص آلي وقائم على مطابقة نصية للمصادر التي أمكن جلبها، وقد تفوته فروق لغوية أو سياقية.');
  limitations.push('المصادر التي لم نتمكن من جلبها لا تُعتبر أدلة، ولا يُستنتج من غياب الدليل أن الإعلان مزيف.');

  const completedAt = new Date().toISOString();
  stages.push(stage('REPORT_ASSEMBLY', true, `الحالة العامة: ${status}.`));
  stages.push(stage('AUDIT_LOG', true, `إصدار المحرك ${ENGINE_VERSION}، وقت الإكمال ${completedAt}.`));

  return {
    id,
    status,
    summary: makeSummary(status, claims, sources.length),
    claims,
    linkChecks,
    entities,
    limitations: Array.from(new Set(limitations)),
    nextSteps: Array.from(new Set(nextSteps)),
    sources: sources.map((s) => ({
      id: s.id,
      title: s.title,
      url: s.url,
      publisher: s.publisher,
      tier: s.tier,
      fetchedAt: s.fetchedAt,
      publishedAt: s.publishedAt,
      excerpt: s.excerpt,
    })),
    mode: search || llmAvailable ? 'live' : 'limited',
    engineVersion: ENGINE_VERSION,
    isDemo: false,
    humanReviewNote: null,
    opportunityType: input.opportunityType,
    inputText: original,
    inputUrl,
    createdAt,
    completedAt,
    stages,
  };
}

export function failedReport(input: RunInput, reason: string): CheckReport {
  const now = new Date().toISOString();
  return {
    id: `chk_${crypto.randomBytes(8).toString('hex')}`,
    status: 'CHECK_FAILED',
    summary: 'تعذر إكمال الفحص تقنيًا. لم نتمكن من الوصول إلى نتيجة موثوقة.',
    claims: [],
    linkChecks: [],
    entities: extractEntityBundle(input.text),
    limitations: ['حدث خطأ أثناء تنفيذ الفحص: ' + reason, 'لا تعتبر هذه النتيجة حكمًا على الإعلان. حاول مرة أخرى أو تحقق يدويًا من الجهة.'],
    nextSteps: ['أعد المحاولة بعد قليل.', 'تحقق من الجهة عبر موقعها الرسمي.'],
    sources: [],
    mode: 'limited',
    engineVersion: ENGINE_VERSION,
    isDemo: false,
    humanReviewNote: null,
    opportunityType: input.opportunityType,
    inputText: input.text,
    inputUrl: input.url,
    createdAt: now,
    completedAt: now,
    stages: [stage('REPORT_ASSEMBLY', false, 'فشل الفحص: ' + reason)],
  };
}
