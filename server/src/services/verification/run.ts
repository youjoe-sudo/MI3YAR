import crypto from 'node:crypto';
import type {
  CheckReport,
  ClaimResult,
  ClaimStatus,
  ClaimType,
  Entities,
  EvidenceRelation,
  FetchMode,
  LinkCheck,
  LinkPageStatus,
  LinkPageType,
  OverallStatus,
  ProviderQueryAttempt,
  ReportSource,
  ResearchSummary,
  SearchQueryLog,
  SearchResultLog,
  SourceTier,
  SourceType,
  StageTrace,
  OpportunityType,
} from '../../../../shared/types.js';
import { STAGE_LABELS } from '../../../../shared/types.js';
import { config } from '../../config/env.js';
import { safeFetch, type SafeFetchResult } from './safeFetch.js';
import { extractClaims, extractEntityBundle, isClaimContentUseful, isHeadingLike, type RawClaim } from './extract.js';
import { reviewLink, tierForDomain, type TrustedSourceRef } from './linkReview.js';
import { matchClaims, sourceAddressesClaim, type MatchSource } from './match.js';
import {
  canonicalizeUrl,
  domainOf,
  getSearchProviders,
  SearchProviderError,
  type SearchProvider,
  type SearchResult,
} from '../../providers/search.js';
import { llmJsonDetailed, hasLlm } from '../../providers/llm.js';
import { stripHtml, normalizeArabic, normalizeForMatch, splitSentences, tokenize } from './text.js';
import {
  buildRelevanceContext,
  planExpansionQueries,
  planInitialQueries,
  scoreCandidate,
  type PlannedQuery,
  type RelevanceContext,
} from './searchPlan.js';
import { classifyLinkPage, classifySourceType, scoreSourceQuality } from './sourceQuality.js';

export const ENGINE_VERSION = '2.0.0';

export interface RunInput {
  text: string;
  url: string | null;
  opportunityType: OpportunityType;
}

export interface VerificationDeps {
  searchProviders?: SearchProvider[];
  fetchPage?: (url: string, opts?: { timeoutMs?: number; signal?: AbortSignal }) => Promise<SafeFetchResult>;
  now?: Date;
}

interface CachedSearch {
  expires: number;
  results: SearchResult[];
}
interface CachedPage {
  expires: number;
  result: SafeFetchResult;
}

const searchCache = new Map<string, CachedSearch>();
const pageCache = new Map<string, CachedPage>();

export function clearVerificationCaches(): void {
  searchCache.clear();
  pageCache.clear();
}

function stage(name: string, ok: boolean, detail: string): StageTrace {
  return { stage: name, label: STAGE_LABELS[name] || name, ok, detail };
}

function normalizeDate(raw: unknown): string | null {
  if (!raw) return null;
  const t = Date.parse(String(raw));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function extractPublishedAt(html: string): string | null {
  const patterns = [
    /<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']article:published_time["']/i,
    /<meta[^>]+name=["'](?:date|pubdate|publish-date|article:published_time)["'][^>]+content=["']([^"']+)["']/i,
    /"datePublished"\s*:\s*"([^"]+)"/i,
    /<time[^>]+datetime=["']([^"']+)["']/i,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m) {
      const d = normalizeDate(m[1]);
      if (d) return d;
    }
  }
  return null;
}

function isLoginWall(title: string, text: string, url: string): boolean {
  const hay = `${title} ${text.slice(0, 1200)}`;
  const loginHint = /(?:تسجيل الدخول|تسجيل دخول|الدخول إلى الحساب|sign in to continue|log in to continue|login required|يجب تسجيل الدخول|please sign in|please log in)/i.test(hay);
  if (!loginHint) return false;
  if (/\/login(?:\/|$)|signin|sign-in/i.test(url)) return true;
  return text.length < 1500;
}

function decodeUrlForMatch(url: string): string {
  try {
    const u = new URL(url);
    return decodeURIComponent(`${u.pathname} ${u.search}`).replace(/[\/_\-+.]/g, ' ');
  } catch {
    return '';
  }
}

function pageMatch(
  title: string,
  text: string,
  url: string,
  ctx: RelevanceContext,
  claims: RawClaim[],
): { relevant: boolean; score: number; reason: string; claimRelevant: boolean } {
  const candidate = scoreCandidate({ title, snippet: text.slice(0, 1600), url }, ctx);
  let claimRelevant = false;
  const pseudo: MatchSource = {
    id: 'tmp', title, url, publisher: domainOf(url) || null, tier: 'D', excerpt: text.slice(0, 300),
    publishedAt: null, fetchedAt: new Date().toISOString(), text: `${title}\n${text}`,
  };
  for (const c of claims) {
    if (sourceAddressesClaim(pseudo, c)) {
      claimRelevant = true;
      break;
    }
  }
  const relevant = candidate.relevant || claimRelevant;
  const reason = candidate.relevant ? candidate.reason : claimRelevant ? 'الصفحة تتناول تفاصيل ادعاء محدد من الإعلان.' : candidate.reason;
  return { relevant, score: Math.max(candidate.score, claimRelevant ? 1 : candidate.score), reason, claimRelevant };
}

function makeSummary(status: OverallStatus, claims: ClaimResult[], evidenceSources: number, includedSources: number): string {
  const count = (s: ClaimStatus) => claims.filter((c) => c.status === s).length;
  const supported = count('SUPPORTED');
  const partial = count('PARTIALLY_SUPPORTED');
  const contradicted = count('CONTRADICTED');
  const conflicting = count('CONFLICTING_EVIDENCE');
  const outdated = count('OUTDATED');
  const unverified = count('UNVERIFIED') + count('NOT_CHECKED');
  const notApplicable = count('NOT_APPLICABLE');
  const verifiable = claims.length - notApplicable;
  switch (status) {
    case 'SUPPORTED':
      return `فُحص ${verifiable} ادعاءً قابلاً للتحقق، وكلها مدعومة بالأدلة المتاحة (${evidenceSources} مصدر دليل من أصل ${includedSources} مصدرًا ذا صلة). هذا لا يعني ضمان صحة الإعلان بالكامل.`;
    case 'CONFLICT_FOUND':
      return `ظهر تعارض بين ${contradicted + conflicting} من الادعاءات والمصادر المتاحة. راجع الادعاء المتعارض ومقتطف الدليل وتاريخ المصدر قبل أي قرار.`;
    case 'MIXED':
      return `فُحص ${verifiable} ادعاءً: ${supported} مدعوم كاملًا، ${partial} مدعوم جزئيًا، ${contradicted + conflicting} متعارض أو بأدلة متعارضة، ${outdated} قديم، ${unverified} غير محسوم. بعض التفاصيل مدعومة وبعضها يحتاج تحققًا إضافيًا.`;
    case 'CHECK_FAILED':
      return 'تعذر إكمال الفحص تقنيًا. لم نتمكن من الوصول إلى نتيجة موثوقة.';
    default:
      return `لم تتوفر أدلة كافية للحكم على الإعلان (${verifiable} ادعاءً قابلًا للتحقق، ${evidenceSources} مصدر دليل، ${includedSources} مصدرًا ذا صلة). غياب الدليل لا يعني أن الإعلان مزيف، لكنه يعني أنك تحتاج إلى التحقق يدويًا من الجهة.`;
  }
}

export function computeOverallStatus(claims: ClaimResult[]): OverallStatus {
  const verifiable = claims.filter((c) => c.status !== 'NOT_APPLICABLE');
  if (verifiable.length === 0) return 'INSUFFICIENT_EVIDENCE';
  const supported = verifiable.filter((c) => c.status === 'SUPPORTED').length;
  const partial = verifiable.filter((c) => c.status === 'PARTIALLY_SUPPORTED').length;
  const contradicted = verifiable.filter((c) => c.status === 'CONTRADICTED' || c.status === 'CONFLICTING_EVIDENCE').length;
  const unverified = verifiable.filter((c) => c.status === 'UNVERIFIED' || c.status === 'NOT_CHECKED' || c.status === 'OUTDATED').length;
  if (contradicted > 0) return supported + partial > 0 ? 'MIXED' : 'CONFLICT_FOUND';
  if (supported > 0 && partial === 0 && unverified === 0) return 'SUPPORTED';
  if (supported + partial > 0) return 'MIXED';
  return 'INSUFFICIENT_EVIDENCE';
}

// نضمن ألا يضيف النموذج تفاصيل (أرقام أو شروط) غير موجودة في الاقتباس الحرفي من نص الإعلان
function groundClaimText(text: string, excerpt: string): string {
  const numsOf = (s: string) => (normalizeArabic(s).toLowerCase().match(/\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(',', '.'));
  const exNums = new Set(numsOf(excerpt));
  if (numsOf(text).some((n) => !exNums.has(n))) return excerpt.slice(0, 240);
  const exTokens = new Set(tokenize(excerpt));
  const textTokens = tokenize(text);
  if (!textTokens.length) return excerpt.slice(0, 240);
  const shared = textTokens.filter((t) => exTokens.has(t)).length;
  return shared / textTokens.length >= 0.6 ? text : excerpt.slice(0, 240);
}

const LLM_ALLOWED_TYPES = new Set<ClaimType>([
  'deadline', 'date', 'fee', 'funding', 'benefit', 'salary', 'travel', 'eligibility', 'age', 'qualification', 'experience',
  'language', 'institution', 'program', 'contact', 'link', 'location', 'duration', 'application', 'description', 'other',
]);

async function llmClaims(text: string): Promise<{ claims: RawClaim[] | null; errorMessage: string | null }> {
  const res = await llmJsonDetailed<{ claims?: Array<{ text?: string; type?: string; excerpt?: string; applicable?: boolean }> }>(
    'أنت محلل يساعد في استخراج الادعاءات القابلة للتحقق من نص إعلان. أخرج JSON فقط بالشكل: {"claims":[{"text":"ادعاء مختصر","type":"deadline|date|fee|funding|benefit|salary|travel|eligibility|age|qualification|experience|language|institution|program|contact|link|location|duration|application|description|other","excerpt":"الجملة الأصلية من النص حرفيًا"}]}. استخرج الحقائق المستقلة القابلة للتحقق فقط (موعد، رسوم، تمويل، شروط، مكان، مدة، راتب، سفر، طريقة تقديم، جهة، برنامج، تواصل، رابط). لا تعتبر العناوين أو العبارات الإنشائية مثل «التمويل يشمل» أو «شروط التقديم» أو «أماكن البرنامج» أو «مميزات الفرصة» ادعاءات. ادمج الجمل التي تصف حقيقة واحدة ولا تضف أي رقم أو شرط أو تفصيل غير موجود في النص. الحد الأقصى 12 ادعاءً. الـ excerpt يجب أن يكون منقولًا حرفيًا من النص.',
    `النص:\n${text.slice(0, 5000)}`,
  );
  if (res.error) return { claims: null, errorMessage: res.message || 'تعذر استخدام نموذج اللغة.' };
  const raw = res.data;
  if (!raw?.claims || !Array.isArray(raw.claims)) return { claims: null, errorMessage: 'استجابة نموذج اللغة لا تحتوي ادعاءات صالحة.' };
  const flat = text.replace(/\s+/g, ' ').trim();
  const valid: RawClaim[] = [];
  const seen = new Set<string>();
  for (const c of raw.claims) {
    if (!c?.text || !c?.excerpt) continue;
    const ex = String(c.excerpt).replace(/\s+/g, ' ').trim();
    if (!ex || !flat.includes(ex)) continue; // نرفض أي اقتباس غير موجود حرفيًا في النص
    if (isHeadingLike(ex)) continue; // العناوين ليست ادعاءات
    const typeStr = String(c.type || 'description');
    let type: ClaimType = LLM_ALLOWED_TYPES.has(typeStr as ClaimType) ? (typeStr as ClaimType) : 'other';
    if (typeStr === 'not_applicable') {
      // النموذج صنّفه غير قابل للتحقق: لا نعرضه كادعاء مستقل
      continue;
    }
    const notApplicable = (type === 'description' || type === 'other') && (!isClaimContentUseful(ex) || c.applicable === false);
    const claimText = notApplicable ? ex.slice(0, 240) : groundClaimText(String(c.text).slice(0, 240), ex);
    const key = normalizeForMatch(claimText).slice(0, 80);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const idx = flat.indexOf(ex);
    valid.push({ text: claimText, type, originalExcerpt: ex, position: idx >= 0 ? idx : undefined, notApplicable });
    if (valid.length >= 12) break;
  }
  if (!valid.length) return { claims: null, errorMessage: 'لم يُعد نموذج اللغة أي اقتباس مطابق أو قابل للتحقق.' };
  return { claims: valid, errorMessage: null };
}

function normalizeDirectUrl(raw: string): string {
  const s = raw.trim();
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

interface Candidate {
  key: string;
  url: string;
  title: string;
  snippet: string;
  provider: string;
  providers: string[];
  query: string;
  score: number;
  relevant: boolean;
  relevanceReason: string;
  tier: SourceTier;
  domain: string;
  sourceType: SourceType;
  sourceTypeReason: string;
  directUrlSeen?: boolean;
}

interface SourceRecord extends MatchSource {
  finalUrl: string | null;
  domain: string;
  contentHash: string | null;
  relevanceScore: number;
  relevanceReason: string;
  qualityScore: number;
  qualityReasons: string[];
  included: boolean;
  exclusionReason: string | null;
  excludedBeforeMatch?: boolean;
  usedAsEvidence: boolean;
  claimIds: string[];
  direct: boolean;
  textLength: number;
}

function emptyEntities(): Entities {
  return { organizations: [], programs: [], dates: [], deadlines: [], fees: [], eligibility: [], contacts: [], urls: [], emails: [], phones: [], amounts: [] };
}

export async function runVerification(input: RunInput, trusted: TrustedSourceRef[], deps: VerificationDeps = {}): Promise<CheckReport> {
  const id = `chk_${crypto.randomBytes(8).toString('hex')}`;
  const createdAt = new Date().toISOString();
  const now = deps.now || new Date();
  const stages: StageTrace[] = [];
  const limitations: string[] = [];
  const providers = deps.searchProviders ?? getSearchProviders();
  const llmAvailable = hasLlm();
  const fetchPage = deps.fetchPage ?? ((url: string, opts?: { timeoutMs?: number; signal?: AbortSignal }) => safeFetch(url, opts));
  const search = config.search;
  const controller = new AbortController();
  const totalTimer = setTimeout(() => controller.abort(), search.totalTimeoutMs);
  const cacheHits = { search: 0, page: 0 };

  const getPage = async (url: string, timeoutMs = search.pageTimeoutMs): Promise<{ result: SafeFetchResult; cached: boolean }> => {
    const key = canonicalizeUrl(url) || url;
    const hit = pageCache.get(key);
    if (hit && hit.expires > Date.now()) {
      cacheHits.page += 1;
      return { result: hit.result, cached: true };
    }
    let result: SafeFetchResult;
    try {
      result = await fetchPage(url, { timeoutMs, signal: controller.signal });
    } catch (e) {
      result = {
        ok: false, blocked: false, status: null, finalUrl: url, contentType: null, body: '', redirects: 0,
        error: controller.signal.aborted ? 'أُلغي الطلب.' : 'تعذر الوصول إلى الرابط.',
      };
    }
    if (search.pageCacheTtlMs > 0 && !(controller.signal.aborted && result.error === 'أُلغي الطلب.')) {
      pageCache.set(key, { expires: Date.now() + search.pageCacheTtlMs, result });
    }
    return { result, cached: false };
  };

  const queryLogs: SearchQueryLog[] = [];
  const resultLogs: SearchResultLog[] = [];
  const providerFailures = new Map<string, string>();
  const providersUsed = new Set<string>();
  const callsByProvider = new Map<string, number>();
  const seenResultUrls = new Set<string>();
  const candidates = new Map<string, Candidate>();
  const candidateRelevantCount = () => Array.from(candidates.values()).filter((c) => c.relevant).length;
  const directCanonical = new Set<string>();
  const records: SourceRecord[] = [];
  const linkChecks: LinkCheck[] = [];
  let resultsDiscovered = 0;
  let pagesFetched = 0;
  let pagesFailed = 0;
  let expansionRounds = 0;
  let directUrlsChecked = 0;
  let snippetOnlyCount = 0;
  let providerCursor = 0;
  let totalPlanned = 0;

  try {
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
        `كيانات: ${entities.organizations.length} جهة محتملة، ${entities.programs?.length || 0} برنامج، ${entities.dates.length} تاريخ، ${entities.urls.length} رابط، ${entities.emails.length + entities.phones.length} وسيلة تواصل.`,
      ),
    );

    // 3) استخراج الادعاءات
    let usedLlm = false;
    let claimsRaw: RawClaim[] = extractClaims(normalized);
    if (llmAvailable) {
      const llm = await llmClaims(normalized);
      if (llm.claims) {
        claimsRaw = llm.claims;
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
          ? `تم استخراج ${claimsRaw.length} ادعاءً${usedLlm ? ' بمساعدة نموذج لغوي مع التحقق من الاقتباسات' : ' بقواعد نصية'}، منها ${claimsRaw.filter((c) => c.notApplicable).length} غير قابل للتحقق.`
          : 'لم نعثر على جمل قابلة للفحص في النص.',
      ),
    );
    if (usedLlm) {
      limitations.push('استُخدم نموذج لغوي لاستخراج الادعاءات فقط. لم يُستخدم كمصدر للأدلة، وكل الأدلة مأخوذة من نتائج بحث حقيقية أو صفحات جُلبت فعليًا.');
    }

    const ctx = buildRelevanceContext(normalized, claimsRaw, entities);

    // 4) التحقق من الروابط المباشرة قبل البحث العام
    const rawDirect: string[] = [];
    if (inputUrl) rawDirect.push(inputUrl);
    for (const u of entities.urls) {
      const n = normalizeDirectUrl(u);
      if (!rawDirect.some((x) => (canonicalizeUrl(normalizeDirectUrl(x)) || x) === (canonicalizeUrl(n) || n))) rawDirect.push(n);
    }
    const directList: string[] = [];
    const seenDirect = new Set<string>();
    for (const raw of rawDirect) {
      const key = canonicalizeUrl(normalizeDirectUrl(raw)) || raw;
      if (seenDirect.has(key)) continue;
      seenDirect.add(key);
      directList.push(raw);
    }
    const directInBudget = directList.slice(0, search.maxDirectUrls);
    const directPartnerNote: string[] = [];
    for (const raw of directList) {
      if (directInBudget.includes(raw)) continue;
      const lc = reviewLink(normalizeDirectUrl(raw), trusted);
      lc.notes.push('لم يُفحص محتوى هذا الرابط بسبب حد الروابط المباشرة في الفحص الواحد؛ بقي فحص المؤشرات الشكلية فقط.');
      linkChecks.push(lc);
      directPartnerNote.push('بعض الروابط المباشرة تجاوزت حد الفحص التفصيلي، ففُحصت مؤشراتها الشكلية فقط.');
    }

    for (const raw of directInBudget) {
      if (controller.signal.aborted) break;
      const url = normalizeDirectUrl(raw);
      const canonical = canonicalizeUrl(url);
      if (canonical) directCanonical.add(canonical);
      directUrlsChecked += 1;
      const { result: fetched } = await getPage(url);
      const host = domainOf(fetched.finalUrl || url);
      let title = '';
      let bodyText = '';
      let excerpt = '';
      let loginRequired = false;
      let dynamicContent = false;
      let matchedOpportunity: boolean | null = null;
      let pageType: LinkPageType = classifyLinkPage(fetched.finalUrl || url, trusted);
      let publishedAt: string | null = null;
      let pageScore = 0;
      let pageReason = '';
      let contentHash: string | null = null;
      let parsedDescription = '';

      if (fetched.ok && fetched.body) {
        pagesFetched += 1;
        const isHtml = (fetched.contentType || '').includes('html');
        const parsed = isHtml ? stripHtml(fetched.body) : { title: '', description: '', text: fetched.body };
        title = parsed.title || host || 'الصفحة المباشرة';
        parsedDescription = parsed.description;
        bodyText = [title, parsed.description, parsed.text].filter(Boolean).join('\n');
        excerpt = (parsed.description || parsed.text || '').replace(/\s+/g, ' ').slice(0, 400);
        publishedAt = extractPublishedAt(fetched.body);
        contentHash = crypto.createHash('sha256').update(fetched.body).digest('hex');
        loginRequired = isLoginWall(title, parsed.text, fetched.finalUrl || url);
        pageType = classifyLinkPage(fetched.finalUrl || url, trusted, title, parsed.text);
        dynamicContent = !loginRequired && parsed.text.trim().length < 120;
        if (bodyText.trim().length >= 30) {
          const pm = pageMatch(title, parsed.text, fetched.finalUrl || url, ctx, claimsRaw);
          matchedOpportunity = pm.relevant && !loginRequired && !dynamicContent;
          pageScore = pm.score;
          pageReason = pm.reason;
        } else {
          matchedOpportunity = false;
          pageReason = 'الصفحة لا تحتوي نصًا كافيًا للتحليل.';
        }
      } else if (fetched.blocked) {
        limitations.push(`تعذر فحص الرابط المباشر (${host || url}) بأمان: ${fetched.error || 'الرابط غير مسموح.'}`);
      } else if (fetched.error && fetched.error !== 'أُلغي الطلب.') {
        limitations.push(`تعذر جلب الرابط المباشر (${host || url}): ${fetched.error}`);
      }

      const pageInfo = {
        title: title || null,
        text: bodyText,
        pageType,
        loginRequired,
        dynamicContent,
        matchedOpportunity,
      };
      const lc = reviewLink(url, trusted, fetched, pageInfo);
      linkChecks.push(lc);

      if (fetched.ok && bodyText.trim().length >= 30) {
        const srcType = classifySourceType({ url: fetched.finalUrl || url, title, snippet: parsedDescription, text: bodyText, tier: tierForDomain(host, trusted), trusted });
        const included = matchedOpportunity === true && !loginRequired;
        let exclusionReason: string | null = null;
        if (loginRequired) exclusionReason = 'الصفحة تتطلب تسجيل دخول؛ لم نتجاوز جدار الدخول ولم نستخدم محتواها كدليل.';
        else if (dynamicContent) exclusionReason = 'محتوى الصفحة ديناميكي أو قصير جدًا؛ لم نتمكن من قراءة تفاصيل كافية.';
        else if (!included) exclusionReason = 'محتوى الصفحة لا يتعلق بتفاصيل الفرصة أو لا يدعم أي ادعاء مباشرة.';
        records.push({
          id: `src_${crypto.randomBytes(6).toString('hex')}`,
          title,
          url: fetched.finalUrl || url,
          finalUrl: fetched.finalUrl || url,
          domain: host,
          publisher: host || null,
          tier: tierForDomain(host, trusted),
          excerpt: excerpt || title,
          publishedAt,
          fetchedAt: new Date().toISOString(),
          text: bodyText,
          sourceType: srcType.sourceType,
          fetchMode: 'direct_url',
          provider: 'direct',
          query: null,
          relevanceScore: pageScore,
          relevanceReason: pageReason,
          qualityScore: 0,
          qualityReasons: [srcType.reason],
          included,
          exclusionReason,
          excludedBeforeMatch: !included,
          usedAsEvidence: false,
          claimIds: [],
          contentHash,
          direct: true,
          textLength: bodyText.length,
        });
      }
    }
    stages.push(
      stage(
        'DIRECT_URL_VERIFICATION',
        true,
        directInBudget.length
          ? `تم فحص ${directInBudget.length} رابط مباشر قبل البحث العام: ${linkChecks.filter((l) => l.pageStatus === 'available').length} متاح، ${linkChecks.filter((l) => l.pageStatus === 'redirected').length} يحوّل، ${linkChecks.filter((l) => l.pageStatus === 'login_required').length} يتطلب دخولًا، ${linkChecks.filter((l) => l.pageStatus === 'mismatch').length} غير مطابق، ${linkChecks.filter((l) => l.status === 'blocked' || l.status === 'unreachable').length} تعذر الوصول إليه.`
          : 'لا توجد روابط مباشرة في الإعلان لفحصها قبل البحث العام.',
      ),
    );

    // 5) جمع المصادر: تخطيط الاستعلامات ثم تنفيذها عبر المزودات المتاحة
    const configuredProviderNames = providers.map((p) => p.name);
    const providerByName = new Map(providers.map((p) => [p.name, p]));
    const maxQueries = search.maxQueries;
    let queriesPlanned = 0;
    let queriesExecuted = 0;

    const pickProviders = (): SearchProvider[] => {
      if (!providers.length) return [];
      const count = Math.max(1, Math.min(search.providersPerQuery, providers.length));
      const picked: SearchProvider[] = [];
      for (let k = 0; k < providers.length && picked.length < count; k++) {
        const p = providers[(providerCursor + k) % providers.length];
        if ((callsByProvider.get(p.name) || 0) < search.maxCallsPerProvider) picked.push(p);
      }
      providerCursor = (providerCursor + 1) % providers.length;
      return picked;
    };

    const callOneProvider = async (p: SearchProvider, planned: PlannedQuery): Promise<{ attempt: ProviderQueryAttempt; results: SearchResult[] }> => {
      const started = Date.now();
      const cacheKey = `${p.name}|${planned.query}|${search.resultsPerProvider}`;
      const cached = searchCache.get(cacheKey);
      if (cached && cached.expires > Date.now()) {
        cacheHits.search += 1;
        return {
          attempt: { provider: p.name, status: 'ok', resultCount: cached.results.length, durationMs: 0, errorKind: null, errorMessage: null },
          results: cached.results,
        };
      }
      callsByProvider.set(p.name, (callsByProvider.get(p.name) || 0) + 1);
      try {
        const results = await p.search(planned.query, {
          maxResults: search.resultsPerProvider,
          timeoutMs: search.timeoutMs,
          signal: controller.signal,
        });
        if (search.searchCacheTtlMs > 0) searchCache.set(cacheKey, { expires: Date.now() + search.searchCacheTtlMs, results });
        return {
          attempt: { provider: p.name, status: 'ok', resultCount: results.length, durationMs: Date.now() - started, errorKind: null, errorMessage: null },
          results,
        };
      } catch (e) {
        const err = e instanceof SearchProviderError ? e : new SearchProviderError('network', 'تعذر الاتصال بمزود البحث.');
        const message = err.kind === 'rate_limited' ? 'تم تجاوز حد الطلبات مؤقتًا (429).' : err.message;
        providerFailures.set(p.name, `${err.kind}: ${message}`);
        console.warn(`[search] فشل المزود ${p.name} (${err.kind}) أثناء تنفيذ استعلام.`);
        return {
          attempt: { provider: p.name, status: 'error', resultCount: 0, durationMs: Date.now() - started, errorKind: err.kind, errorMessage: message },
          results: [],
        };
      }
    };

    const executePlanned = async (planned: PlannedQuery): Promise<{ uniqueNew: number; allFailed: boolean }> => {
      if (controller.signal.aborted) return { uniqueNew: 0, allFailed: false };
      const selected = pickProviders();
      if (!selected.length) return { uniqueNew: 0, allFailed: false };
      const attempts: ProviderQueryAttempt[] = [];
      const collected: Array<{ result: SearchResult; attemptProvider: string }> = [];

      const runBatch = async (batch: SearchProvider[]) => {
        const outs = await Promise.all(batch.map((p) => callOneProvider(p, planned)));
        for (let i = 0; i < batch.length; i++) {
          attempts.push(outs[i].attempt);
          if (outs[i].attempt.status === 'ok') {
            providersUsed.add(batch[i].name);
            for (const r of outs[i].results) collected.push({ result: r, attemptProvider: batch[i].name });
          }
        }
      };

      await runBatch(selected);
      // إن فشلت كل المزودات المختارة، نجرب مزودًا آخر ضمن الحدود قبل اعتبار الاستعلام فاشلًا
      const allFailed = attempts.every((a) => a.status === 'error');
      if (allFailed && providers.length > 1 && !controller.signal.aborted) {
        const tried = new Set(selected.map((p) => p.name));
        const fallback = providers.find(
          (p) => !tried.has(p.name) && (callsByProvider.get(p.name) || 0) < search.maxCallsPerProvider,
        );
        if (fallback) {
          const fb = await callOneProvider(fallback, planned);
          attempts.push(fb.attempt);
          if (fb.attempt.status === 'ok') {
            providersUsed.add(fallback.name);
            for (const r of fb.results) collected.push({ result: r, attemptProvider: fallback.name });
          }
        }
      }

      queriesExecuted += 1;
      let uniqueNew = 0;
      for (const { result, attemptProvider } of collected) {
        resultsDiscovered += 1;
        const canonical = canonicalizeUrl(result.url);
        if (!canonical) continue;
        const dupDirect = directCanonical.has(canonical);
        const already = candidates.has(canonical);
        if (already || dupDirect || seenResultUrls.has(canonical)) {
          if (already) {
            const existing = candidates.get(canonical)!;
            if (!existing.providers.includes(attemptProvider)) existing.providers.push(attemptProvider);
            existing.provider = existing.providers.join(', ');
          } else if (dupDirect) {
            // الرابط نفسه فُحص مباشرة؛ لا نكرر جلبه أو إضافته
          }
          seenResultUrls.add(canonical);
          resultLogs.push({
            query: planned.query, provider: attemptProvider, title: result.title, url: canonical, snippet: result.snippet,
            duplicate: true, relevant: already ? candidates.get(canonical)!.relevant : null,
            relevanceScore: already ? candidates.get(canonical)!.score : null,
            exclusionReason: dupDirect ? 'مكرر مع رابط مباشر فُحص مسبقًا.' : 'نتيجة مكررة لنفس الرابط.',
          });
          continue;
        }
        seenResultUrls.add(canonical);
        const domain = domainOf(canonical);
        const tier = tierForDomain(domain, trusted);
        const sc = scoreCandidate(result, ctx);
        if (candidates.size >= search.maxCandidates) {
          resultLogs.push({
            query: planned.query, provider: attemptProvider, title: result.title, url: canonical, snippet: result.snippet,
            duplicate: false, relevant: sc.relevant, relevanceScore: sc.score,
            exclusionReason: 'تجاوز الحد الأقصى للمرشحين في الفحص الواحد.',
          });
          continue;
        }
        uniqueNew += 1;
        const st = classifySourceType({ url: canonical, title: result.title, snippet: result.snippet, tier, trusted });
        const cand: Candidate = {
          key: canonical,
          url: canonical,
          title: result.title || domain,
          snippet: result.snippet,
          provider: attemptProvider,
          providers: [attemptProvider],
          query: planned.query,
          score: sc.score,
          relevant: sc.relevant,
          relevanceReason: sc.reason,
          tier,
          domain,
          sourceType: st.sourceType,
          sourceTypeReason: st.reason,
        };
        candidates.set(canonical, cand);
        resultLogs.push({
          query: planned.query, provider: attemptProvider, title: result.title, url: canonical, snippet: result.snippet,
          duplicate: false, relevant: sc.relevant, relevanceScore: sc.score,
          exclusionReason: sc.relevant ? null : sc.reason,
        });
      }
      const queryAllFailed = attempts.length > 0 && attempts.every((a) => a.status === 'error');
      queryLogs.push({
        query: planned.query, purpose: planned.purpose, claimIds: planned.claimIds, round: planned.round,
        providers: attempts, uniqueNewResults: uniqueNew,
      });
      return { uniqueNew, allFailed: queryAllFailed };
    };

    let failedQueryCount = 0;
    if (providers.length > 0) {
      const initial = planInitialQueries(normalized, claimsRaw, entities, maxQueries);
      totalPlanned += initial.length;
      queriesPlanned = totalPlanned;
      // تنفيذ الاستعلامات الأولية بحد توازن محدود لتقليل زمن الانتظار مع احترام حدود المزودات
      let initialCursor = 0;
      const initialWorkers = Array.from({ length: Math.min(search.queryConcurrency, initial.length) }, async () => {
        while (initialCursor < initial.length) {
          if (controller.signal.aborted || queriesExecuted >= maxQueries) return;
          const my = initialCursor++;
          const r = await executePlanned(initial[my]);
          if (r.allFailed) failedQueryCount += 1;
        }
      });
      await Promise.all(initialWorkers);

      const executedQueries: string[] = queryLogs.map((q) => q.query);
      for (let round = 1; round <= search.maxExpansionRounds; round++) {
        if (controller.signal.aborted || queriesExecuted >= maxQueries) break;
        if (candidateRelevantCount() >= search.candidateTarget) break;
        const pseudoSources: MatchSource[] = Array.from(candidates.values())
          .filter((c) => c.relevant)
          .map((c) => ({
            id: c.key, title: c.title, url: c.url, publisher: c.domain, tier: c.tier, excerpt: c.snippet,
            publishedAt: null, fetchedAt: new Date().toISOString(), text: `${c.title}\n${c.snippet}`,
          }));
        const uncovered = claimsRaw
          .map((c, i) => ({ c, id: `claim_${String(i + 1).padStart(2, '0')}` }))
          .filter(({ c, id }) => !c.notApplicable && !pseudoSources.some((s) => sourceAddressesClaim(s, c)) && id)
          .map(({ id }) => id);
        if (!uncovered.length) break;
        const maxNew = Math.min(4, maxQueries - queriesExecuted);
        if (maxNew <= 0) break;
        const expansions = planExpansionQueries(normalized, claimsRaw, entities, uncovered, executedQueries, round + 1, maxNew);
        if (!expansions.length) break;
        totalPlanned += expansions.length;
        queriesPlanned = totalPlanned;
        expansionRounds += 1;
        let newRelevant = 0;
        for (const q of expansions) {
          if (queriesExecuted >= maxQueries) break;
          const beforeRelevant = candidateRelevantCount();
          const r = await executePlanned(q);
          if (r.allFailed) failedQueryCount += 1;
          executedQueries.push(q.query);
          newRelevant += Math.max(0, candidateRelevantCount() - beforeRelevant);
        }
        // نتوقف إذا لم يضف التوسع نتائج جديدة ذات صلة (تكرار أو ضعف صلة)
        if (newRelevant === 0) break;
      }
    }

    if (providers.length === 0) {
      limitations.push('لم يُضبط أي مزود بحث خارجي على الخادم (مثل TAVILY_API_KEY أو BRAVE_API_KEY أو SERPER_API_KEY أو BING_API_KEY أو GOOGLE_CSE_API_KEY)، لذلك اقتصر جمع المصادر على الروابط المباشرة (إن وُجدت). هذا يحدّ من نطاق الأدلة المتاحة.');
    } else if (failedQueryCount > 0) {
      limitations.push(`تعذر استدعاء مزودات البحث في ${failedQueryCount} استعلامًا. استمر الفحص بما أمكن جمعه، ولم تُستخدم نتائج مختلقة.`);
    }
    for (const [name, detail] of providerFailures) {
      limitations.push(`فشل مزود البحث «${name}» في بعض الطلبات (${detail})؛ لم يوقف ذلك بقية المزودات.`);
    }

    // 6) جلب الصفحات المرشحة وتحليلها
    const relevantCandidates = Array.from(candidates.values()).filter((c) => c.relevant);
    const irrelevantCandidates = Array.from(candidates.values()).filter((c) => !c.relevant);
    relevantCandidates.sort((a, b) => b.score - a.score || a.domain.localeCompare(b.domain));
    const chosen: Candidate[] = [];
    const perDomain = new Map<string, number>();
    for (const c of relevantCandidates) {
      if (chosen.length >= search.maxFetchPages) break;
      const cap = c.tier === 'A' || c.tier === 'B' ? 3 : 2;
      if ((perDomain.get(c.domain) || 0) >= cap) continue;
      perDomain.set(c.domain, (perDomain.get(c.domain) || 0) + 1);
      chosen.push(c);
    }

    const addSearchSnippetSource = (
      c: Candidate,
      fetchMode: FetchMode,
      extra: { title?: string; text?: string; excerpt?: string; exclusionReason?: string; included?: boolean; score?: number; reason?: string } = {},
    ) => {
      const title = extra.title || c.title || c.domain;
      const text = extra.text || `${c.title}\n${c.snippet}`;
      const excerpt = (extra.excerpt || c.snippet || c.title || '').replace(/\s+/g, ' ').slice(0, 400);
      const included = extra.included ?? c.relevant;
      const exclusionReason = extra.exclusionReason ?? (included ? null : c.relevanceReason);
      records.push({
        id: `src_${crypto.randomBytes(6).toString('hex')}`,
        title,
        url: c.url,
        finalUrl: c.url,
        domain: c.domain,
        publisher: c.domain || null,
        tier: c.tier,
        excerpt,
        publishedAt: null,
        fetchedAt: new Date().toISOString(),
        text,
        sourceType: c.sourceType,
        fetchMode,
        provider: c.providers.join(', '),
        query: c.query,
        relevanceScore: extra.score ?? c.score,
        relevanceReason: extra.reason ?? c.relevanceReason,
        qualityScore: 0,
        qualityReasons: [c.sourceTypeReason, c.relevanceReason],
        included,
        exclusionReason,
        excludedBeforeMatch: !included,
        usedAsEvidence: false,
        claimIds: [],
        contentHash: null,
        direct: false,
        textLength: text.length,
      });
      if (fetchMode === 'search_snippet' && included) snippetOnlyCount += 1;
    };

    const processCandidate = async (c: Candidate) => {
      if (controller.signal.aborted) return;
      const { result: f } = await getPage(c.url);
      if (controller.signal.aborted) return;
      if (f.ok && f.body) {
        pagesFetched += 1;
        const isHtml = (f.contentType || '').includes('html');
        const parsed = isHtml ? stripHtml(f.body) : { title: '', description: '', text: f.body };
        const title = parsed.title || c.title || c.domain;
        const combined = [title, parsed.description, parsed.text].filter(Boolean).join('\n');
        if (combined.trim().length < 30) {
          pagesFailed += 1;
          limitations.push(`صفحة من نتائج البحث (${c.domain}) لم تعرض نصًا كافًا للتحليل (قد تكون ديناميكية)؛ لم تُستخدم كدليل.`);
          return;
        }
        const login = isLoginWall(title, parsed.text, f.finalUrl || c.url);
        const dynamic = !login && parsed.text.trim().length < 120;
        const pm = pageMatch(title, parsed.text, f.finalUrl || c.url, ctx, claimsRaw);
        const included = !login && !dynamic && (c.relevant || pm.relevant);
        let exclusionReason: string | null = null;
        if (login) exclusionReason = 'الصفحة تتطلب تسجيل دخول؛ لم نتجاوز جدار الدخول ولم نستخدم محتواها كدليل.';
        else if (dynamic) exclusionReason = 'محتوى الصفحة ديناميكي أو قصير جدًا؛ لم نتمكن من قراءة تفاصيل كافية.';
        else if (!included) exclusionReason = 'محتوى الصفحة لا يتعلق بتفاصيل الفرصة أو لا يدعم أي ادعاء.';
        const srcType = classifySourceType({ url: f.finalUrl || c.url, title, snippet: parsed.description, text: combined, tier: tierForDomain(domainOf(f.finalUrl || c.url), trusted), trusted });
        records.push({
          id: `src_${crypto.randomBytes(6).toString('hex')}`,
          title,
          url: f.finalUrl || c.url,
          finalUrl: f.finalUrl || c.url,
          domain: domainOf(f.finalUrl || c.url),
          publisher: domainOf(f.finalUrl || c.url) || null,
          tier: tierForDomain(domainOf(f.finalUrl || c.url), trusted),
          excerpt: (parsed.description || parsed.text || c.snippet || '').replace(/\s+/g, ' ').slice(0, 400),
          publishedAt: extractPublishedAt(f.body),
          fetchedAt: new Date().toISOString(),
          text: combined,
          sourceType: srcType.sourceType,
          fetchMode: 'full_page',
          provider: c.providers.join(', '),
          query: c.query,
          relevanceScore: Math.max(c.score, pm.score),
          relevanceReason: pm.relevant ? pm.reason : c.relevanceReason,
          qualityScore: 0,
          qualityReasons: [srcType.reason, c.relevanceReason],
          included,
          exclusionReason,
          excludedBeforeMatch: !included,
          usedAsEvidence: false,
          claimIds: [],
          contentHash: crypto.createHash('sha256').update(f.body).digest('hex'),
          direct: false,
          textLength: combined.length,
        });
      } else if (f.blocked) {
        pagesFailed += 1;
        limitations.push(`تعذر جلب إحدى الصفحات المرشحة (${c.domain}) بأمان؛ لم تُستخدم نتائجها كدليل.`);
      } else {
        pagesFailed += 1;
        if (c.snippet && c.relevant) {
          // نتيجة بحث لم تُجلب صفحتها: نحتفظ بالمقتطف كمصدر سياق فقط
          addSearchSnippetSource(c, 'search_snippet', { included: true });
        } else if (c.snippet) {
          addSearchSnippetSource(c, 'search_snippet', {
            included: false,
            exclusionReason: 'تعذر جلب الصفحة، والمقتطف المتاح غير مرتبط بشكل كافٍ بالفرصة.',
          });
        }
      }
    };

    // جلب الصفحات بحد توازن محدود (مع تخزين مؤقت ومنع إعادة الجلب)
    let fetchCursor = 0;
    const fetchWorkers = Array.from({ length: Math.min(search.fetchConcurrency, chosen.length) }, async () => {
      while (fetchCursor < chosen.length) {
        if (controller.signal.aborted) return;
        const my = fetchCursor++;
        await processCandidate(chosen[my]);
      }
    });
    await Promise.all(fetchWorkers);

    for (const c of relevantCandidates) {
      if (chosen.includes(c)) continue;
      // مرشحات ذات صلة تجاوزت حد الجلب: تبقى مقتطفات بحث سياقية إن كان لها مقتطف
      if (c.snippet) {
        addSearchSnippetSource(c, 'search_snippet', {
          included: false,
          exclusionReason: 'تجاوز حد الصفحات التي يمكن جلبها في الفحص الواحد؛ لم تُستخدم كدليل.',
        });
      }
    }
    for (const c of irrelevantCandidates) {
      if (c.snippet) {
        addSearchSnippetSource(c, 'search_snippet', { included: false });
      }
    }

    // 7) مطابقة الادعاءات مع المصادر ذات الصلة فقط
    let includedRecords = records.filter((r) => r.included && !r.excludedBeforeMatch);
    const excludedRecords = records.filter((r) => !r.included || r.excludedBeforeMatch);
    if (includedRecords.length === 0 && chosen.length === 0 && relevantCandidates.length === 0) {
      limitations.push(
        directInBudget.length
          ? 'لم نتمكن من جمع أي صفحة ذات صلة من الروابط المباشرة أو البحث، لذلك لم تُقارن الادعاءات بأي مصدر خارجي.'
          : 'لم نتمكن من جمع أي مصدر ذي صلة، لذلك لم تُقارن الادعاءات بأي مصدر خارجي.',
      );
    }
    if (directPartnerNote.length) limitations.push(...directPartnerNote);
    if (directInBudget.length && records.filter((r) => r.direct).length === 0) {
      limitations.push('لم نتمكن من قراءة محتوى أي رابط مباشر بشكل كافٍ؛ فُحصت مؤشرات الروابط فقط دون استخدام محتواها كدليل.');
    }

    const matchSources = includedRecords.map((r) => r as MatchSource);
    const claims = claimsRaw.length ? matchClaims(claimsRaw, matchSources, { now }) : [];

    const usedSourceIds = new Set(
      claims.flatMap((c) => c.evidence.filter((e) => e.relation !== 'context').map((e) => e.sourceId)),
    );
    const claimIdsBySource = new Map<string, string[]>();
    for (const c of claims) {
      for (const e of c.evidence) {
        const arr = claimIdsBySource.get(e.sourceId) || [];
        if (!arr.includes(c.id)) arr.push(c.id);
        claimIdsBySource.set(e.sourceId, arr);
      }
    }
    for (const r of records) {
      r.usedAsEvidence = usedSourceIds.has(r.id);
      r.claimIds = claimIdsBySource.get(r.id) || [];
      if (r.included) {
        const q = scoreSourceQuality({
          sourceType: r.sourceType || 'unknown',
          tier: r.tier,
          fetchMode: r.fetchMode || 'search_snippet',
          relevanceScore: r.relevanceScore,
          usedAsEvidence: r.usedAsEvidence,
          publishedAt: r.publishedAt,
          textLength: r.textLength,
          https: r.url.startsWith('https://'),
          direct: r.direct,
          now,
        });
        r.qualityScore = q.score;
        r.qualityReasons = Array.from(new Set([...(r.qualityReasons || []), ...q.reasons]));
      } else {
        r.qualityScore = 0;
      }
    }

    // المصادر النهائية: كل مصدر استُخدم كدليل + أعلى المصادر ذات الصلة حتى الحد، ثم المستبعدة مع أسبابها
    const referencedIds = new Set(claims.flatMap((c) => c.evidence.map((e) => e.sourceId)));
    includedRecords.sort((a, b) => {
      const usedDiff = Number(b.usedAsEvidence) - Number(a.usedAsEvidence);
      if (usedDiff) return usedDiff;
      if (b.qualityScore !== a.qualityScore) return b.qualityScore - a.qualityScore;
      return (b.relevanceScore || 0) - (a.relevanceScore || 0);
    });
    const keptIncluded: SourceRecord[] = [];
    for (const r of includedRecords) {
      const mustKeep = referencedIds.has(r.id);
      if (mustKeep || keptIncluded.length < search.maxSources) {
        keptIncluded.push(r);
      } else {
        r.included = false;
        r.exclusionReason = 'تجاوز حد المصادر المعروضة بعد الترتيب حسب الصلة والجودة؛ لم يُستخدم كدليل.';
        r.excludedBeforeMatch = true;
        excludedRecords.push(r);
      }
    }
    // إعادة ترتيب المستبعدين حسب الصلة
    excludedRecords.sort((a, b) => (b.relevanceScore || 0) - (a.relevanceScore || 0));
    const finalRecords = [...keptIncluded, ...excludedRecords];

    const finalIncludedCount = keptIncluded.length;
    const finalUsedCount = keptIncluded.filter((r) => r.usedAsEvidence).length;
    if (excludedRecords.length > 0) {
      limitations.push(`استُبعد ${excludedRecords.length} مصدرًا (غير مرتبط أو غير قابل للاستخدام كدليل)؛ أسباب الاستبعاد ظاهرة في دليل المصادر.`);
    }
    if (snippetOnlyCount > 0) {
      limitations.push(`اعتمد ${snippetOnlyCount} مصدرًا على مقتطف نتائج البحث فقط لأن صفحتها لم تُجلب؛ هذه المقتطفات نتائج بحث حقيقية وليست من توليد النموذج، ولا تُستخدم كأدلة إثبات أو تعارض.`);
    }
    if (queriesExecuted > 0 && candidateRelevantCount() > chosen.length) {
      limitations.push('بعض النتائج ذات الصلة لم تُجلب صفحاتها بسبب حد الصفحات في الفحص الواحد؛ ظهرت كمقتطفات بحث مستبعدة من الأدلة.');
    }
    if (controller.signal.aborted) {
      limitations.push('توقف جزء من البحث أو الجلب عند بلوغ الحد الزمني الإجمالي للفحص؛ النتيجة تعكس ما اكتمل فقط.');
    }
    stages.push(
      stage(
        'SOURCE_DISCOVERY',
        keptIncluded.length > 0,
        providers.length
          ? `نُفذ ${queriesExecuted} استعلامًا (${queriesPlanned} مخططًا) عبر ${providersUsed.size ? Array.from(providersUsed).join('، ') : 'لا مزود ناجح'}؛ نتائج خام ${resultsDiscovered}، مرشحات فريدة ${candidates.size}، صفحات جُلبت ${pagesFetched}، مصادر ذات صلة ${finalIncludedCount}، أدلة فعلية ${finalUsedCount}، مستبعدة ${excludedRecords.length}.`
          : `لم يُضبط مزود بحث؛ المصادر من الروابط المباشرة فقط: ${finalIncludedCount} ذا صلة، ${excludedRecords.length} مستبعد.`,
      ),
    );

    stages.push(
      stage(
        'CLAIM_MATCHING',
        true,
        claims.length
          ? `مدعوم: ${claims.filter((c) => c.status === 'SUPPORTED').length}، جزئي: ${claims.filter((c) => c.status === 'PARTIALLY_SUPPORTED').length}، متعارض: ${claims.filter((c) => c.status === 'CONTRADICTED').length}، أدلة متعارضة: ${claims.filter((c) => c.status === 'CONFLICTING_EVIDENCE').length}، قديم: ${claims.filter((c) => c.status === 'OUTDATED').length}، غير محسوم: ${claims.filter((c) => c.status === 'UNVERIFIED').length}، غير قابل للتحقق: ${claims.filter((c) => c.status === 'NOT_APPLICABLE').length}.`
          : 'لا توجد ادعاءات للمطابقة.',
      ),
    );

    // 8) مراجعة الروابط (اكتملت مراجعة الروابط المباشرة أعلاه؛ نضيف هنا ملخصًا فقط)
    stages.push(
      stage(
        'LINK_REVIEW',
        true,
        linkChecks.length
          ? `تمت مراجعة ${linkChecks.length} رابط مباشر. مؤشرات تحتاج انتباهًا: ${linkChecks.filter((l) => l.riskSignals.length > 0).length}.`
          : 'لا توجد روابط لمراجعتها.',
      ),
    );

    // 9) تجميع التقرير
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
      nextSteps.unshift('قارن نص الادعاء المتعارض بمقتطف الدليل وتاريخ المصدر ورابطه الظاهر في التقرير.');
    }
    if (claims.some((c) => c.status === 'OUTDATED')) {
      nextSteps.unshift('راجع إعلان الدورة الحالية؛ بعض التواريخ أو الشروط في النص تعود لفترة سابقة.');
    }
    limitations.push('الفحص آلي وقائم على مطابقة نصية للمصادر التي أمكن جلبها أو مقتطفات البحث، وقد تفوته الفروق اللغوية أو السياقية.');
    limitations.push('المصادر التي لم نتمكن من جلبها لا تُعتبر أدلة، ولا يُستنتج من غياب الدليل أن الإعلان مزيف.');
    limitations.push('المصادر المستقلة والمتخصصة تساعد في اكتشاف الفرصة أو التنبيه، لكنها لا تستبدل المصدر الرسمي للجهة في شروط البرنامج أو التمويل أو الموعد.');

    const research: ResearchSummary = {
      queriesPlanned,
      queriesExecuted,
      resultsDiscovered,
      uniqueCandidates: candidates.size,
      pagesFetched,
      pagesFailed,
      sourcesAnalyzed: finalRecords.length,
      sourcesIncluded: finalIncludedCount,
      sourcesUsedAsEvidence: finalUsedCount,
      sourcesExcluded: excludedRecords.length,
      providersConfigured: configuredProviderNames,
      providersUsed: Array.from(providersUsed),
      failedProviders: Array.from(providerFailures.keys()),
      cacheHits: cacheHits.search + cacheHits.page,
      expansionRounds,
      directUrlsChecked,
    };

    const reportSources: ReportSource[] = finalRecords.map((r) => ({
      id: r.id,
      title: r.title,
      url: r.url,
      finalUrl: r.finalUrl,
      domain: r.domain,
      publisher: r.publisher,
      tier: r.tier,
      fetchedAt: r.fetchedAt,
      publishedAt: r.publishedAt,
      excerpt: r.excerpt,
      sourceType: r.sourceType,
      fetchMode: r.fetchMode,
      provider: r.provider,
      query: r.query,
      relevanceScore: r.relevanceScore,
      relevanceReason: r.relevanceReason,
      qualityScore: r.included ? r.qualityScore : null,
      qualityReasons: r.qualityReasons,
      included: r.included,
      exclusionReason: r.exclusionReason,
      usedAsEvidence: r.usedAsEvidence,
      claimIds: r.claimIds,
      contentHash: r.contentHash,
    }));

    const completedAt = new Date().toISOString();
    stages.push(stage('REPORT_ASSEMBLY', true, `الحالة العامة: ${status}. المصادر ذات الصلة: ${finalIncludedCount}، المستخدمة كأدلة: ${finalUsedCount}، المستبعدة: ${excludedRecords.length}.`));
    stages.push(stage('AUDIT_LOG', true, `إصدار المحرك ${ENGINE_VERSION}، وقت الإكمال ${completedAt}.`));

    return {
      id,
      status,
      summary: makeSummary(status, claims, finalUsedCount, finalIncludedCount),
      claims,
      linkChecks,
      entities,
      limitations: Array.from(new Set(limitations.filter(Boolean))),
      nextSteps: Array.from(new Set(nextSteps)),
      sources: reportSources,
      research,
      searchQueries: queryLogs,
      searchResultsLog: resultLogs,
      mode: providers.length > 0 || llmAvailable ? 'live' : 'limited',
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
  } finally {
    clearTimeout(totalTimer);
    // إلغاء أي مهام متبقية عند انتهاء الفحص
    if (!controller.signal.aborted) controller.abort();
  }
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
    research: {
      queriesPlanned: 0, queriesExecuted: 0, resultsDiscovered: 0, uniqueCandidates: 0, pagesFetched: 0, pagesFailed: 0,
      sourcesAnalyzed: 0, sourcesIncluded: 0, sourcesUsedAsEvidence: 0, sourcesExcluded: 0, providersConfigured: [], providersUsed: [],
      failedProviders: [], cacheHits: 0, expansionRounds: 0, directUrlsChecked: 0,
    },
    searchQueries: [],
    searchResultsLog: [],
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
