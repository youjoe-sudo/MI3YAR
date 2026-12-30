// أنواع مشتركة بين الواجهة والخادم

export type OpportunityType = 'scholarship' | 'training' | 'competition' | 'job' | 'initiative' | 'other';

export type OverallStatus =
  | 'SUPPORTED'
  | 'CONFLICT_FOUND'
  | 'INSUFFICIENT_EVIDENCE'
  | 'MIXED'
  | 'CHECK_FAILED';

export type ClaimStatus =
  | 'SUPPORTED'
  | 'PARTIALLY_SUPPORTED'
  | 'CONTRADICTED'
  | 'CONFLICTING_EVIDENCE'
  | 'OUTDATED'
  | 'UNVERIFIED'
  | 'NOT_APPLICABLE'
  | 'NOT_CHECKED';

export type ClaimType =
  | 'deadline'
  | 'date'
  | 'fee'
  | 'funding'
  | 'benefit'
  | 'salary'
  | 'travel'
  | 'eligibility'
  | 'age'
  | 'qualification'
  | 'experience'
  | 'language'
  | 'institution'
  | 'program'
  | 'contact'
  | 'link'
  | 'location'
  | 'duration'
  | 'application'
  | 'description'
  | 'other';

export type EvidenceRelation = 'supports' | 'contradicts' | 'context';
export type MatchStrength = 'full' | 'partial';
export type SourceTier = 'A' | 'B' | 'C' | 'D';
export type SourceType = 'primary' | 'independent' | 'specialized' | 'contextual' | 'unknown';
export type FetchMode = 'full_page' | 'search_snippet' | 'direct_url';
export type LinkPageType =
  | 'official_program'
  | 'official_application'
  | 'official_organization'
  | 'registration_form'
  | 'social_media'
  | 'third_party_reference'
  | 'unknown';
export type LinkPageStatus =
  | 'available'
  | 'unavailable'
  | 'redirected'
  | 'login_required'
  | 'dynamic_content'
  | 'mismatch'
  | 'blocked'
  | 'not_checked';

export interface EvidenceItem {
  sourceId: string;
  title: string;
  url: string;
  publisher: string | null;
  tier: SourceTier;
  excerpt: string;
  publishedAt: string | null;
  fetchedAt: string;
  relation: EvidenceRelation;
  reason: string;
  sourceType?: SourceType;
  fetchMode?: FetchMode;
  provider?: string | null;
  query?: string | null;
  matchStrength?: MatchStrength;
}

export interface ClaimResult {
  id: string;
  text: string;
  type: ClaimType;
  status: ClaimStatus;
  originalExcerpt: string;
  explanation: string;
  evidence: EvidenceItem[];
  /** موضع الاقتباس داخل نص الإعلان الأصلي (0 = البداية) */
  position?: number;
  /** حدود التحقق الخاصة بهذا الادعاء */
  limits?: string[];
}

export interface LinkCheck {
  url: string;
  domain: string | null;
  valid: boolean;
  https: boolean;
  reachable: boolean | null;
  finalUrl: string | null;
  redirects: number;
  notes: string[];
  riskSignals: string[];
  lookedLikeOfficial: string | null;
  status: 'ok' | 'warning' | 'blocked' | 'unreachable' | 'invalid';
  pageType?: LinkPageType;
  pageStatus?: LinkPageStatus;
  pageTitle?: string | null;
  matchedOpportunity?: boolean | null;
}

export interface Entities {
  organizations: string[];
  programs?: string[];
  dates: string[];
  deadlines: string[];
  fees: string[];
  eligibility: string[];
  contacts: string[];
  urls: string[];
  emails: string[];
  phones: string[];
  amounts: string[];
}

export interface StageTrace {
  stage: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface ReportSource {
  id: string;
  title: string;
  url: string;
  finalUrl?: string | null;
  domain?: string | null;
  publisher: string | null;
  tier: SourceTier;
  fetchedAt: string;
  publishedAt: string | null;
  excerpt: string;
  sourceType?: SourceType;
  fetchMode?: FetchMode;
  provider?: string | null;
  query?: string | null;
  relevanceScore?: number | null;
  relevanceReason?: string | null;
  qualityScore?: number | null;
  qualityReasons?: string[];
  included?: boolean;
  exclusionReason?: string | null;
  usedAsEvidence?: boolean;
  claimIds?: string[];
  contentHash?: string | null;
}

export interface ProviderQueryAttempt {
  provider: string;
  status: 'ok' | 'error';
  resultCount: number;
  durationMs: number;
  errorKind?: string | null;
  errorMessage?: string | null;
}

export interface SearchQueryLog {
  query: string;
  purpose: string;
  claimIds: string[];
  round: number;
  providers: ProviderQueryAttempt[];
  uniqueNewResults: number;
}

export interface SearchResultLog {
  query: string;
  provider: string;
  title: string;
  url: string;
  snippet: string;
  duplicate: boolean;
  relevant: boolean | null;
  relevanceScore: number | null;
  exclusionReason: string | null;
}

export interface ResearchSummary {
  queriesPlanned: number;
  queriesExecuted: number;
  resultsDiscovered: number;
  uniqueCandidates: number;
  pagesFetched: number;
  pagesFailed: number;
  sourcesAnalyzed: number;
  sourcesIncluded: number;
  sourcesUsedAsEvidence: number;
  sourcesExcluded: number;
  providersConfigured: string[];
  providersUsed: string[];
  failedProviders: string[];
  cacheHits: number;
  expansionRounds: number;
  directUrlsChecked: number;
}

export interface CheckReport {
  id: string;
  status: OverallStatus;
  summary: string;
  claims: ClaimResult[];
  linkChecks: LinkCheck[];
  entities: Entities;
  limitations: string[];
  nextSteps: string[];
  sources: ReportSource[];
  research?: ResearchSummary;
  searchQueries?: SearchQueryLog[];
  searchResultsLog?: SearchResultLog[];
  mode: 'live' | 'limited' | 'demo';
  engineVersion: string;
  isDemo: boolean;
  humanReviewNote: string | null;
  opportunityType: OpportunityType;
  inputText: string;
  inputUrl: string | null;
  createdAt: string;
  completedAt: string | null;
  stages: StageTrace[];
}

export interface UserInfo {
  id: string;
  email: string;
  displayName: string;
  role: 'user' | 'admin';
  createdAt: string;
  disabled: boolean;
}

export const OPPORTUNITY_LABELS: Record<OpportunityType, string> = {
  scholarship: 'منحة دراسية',
  training: 'تدريب',
  competition: 'مسابقة',
  job: 'وظيفة / تطوع',
  initiative: 'مبادرة',
  other: 'أخرى',
};

export const STATUS_LABELS: Record<OverallStatus, string> = {
  SUPPORTED: 'مدعوم بالأدلة',
  CONFLICT_FOUND: 'تعارض واضح',
  INSUFFICIENT_EVIDENCE: 'أدلة غير كافية',
  MIXED: 'نتائج مختلطة',
  CHECK_FAILED: 'تعذر إكمال الفحص',
};

export const CLAIM_STATUS_LABELS: Record<ClaimStatus, string> = {
  SUPPORTED: 'مدعوم بالأدلة',
  PARTIALLY_SUPPORTED: 'مدعوم جزئيًا',
  CONTRADICTED: 'متعارض مع الأدلة',
  CONFLICTING_EVIDENCE: 'أدلة متعارضة',
  OUTDATED: 'معلومات قديمة',
  UNVERIFIED: 'غير محسوم',
  NOT_APPLICABLE: 'ليس ادعاءً قابلًا للتحقق',
  NOT_CHECKED: 'لم يُفحص',
};

export const CLAIM_TYPE_LABELS: Record<ClaimType, string> = {
  deadline: 'موعد نهائي',
  fee: 'رسوم',
  funding: 'تمويل',
  benefit: 'مزايا',
  salary: 'راتب',
  travel: 'سفر وإقامة',
  eligibility: 'شروط أهلية',
  age: 'فئة عمرية',
  qualification: 'مؤهل مطلوب',
  experience: 'خبرة',
  language: 'لغة',
  institution: 'الجهة المنظمة',
  program: 'البرنامج / الفرصة',
  contact: 'تواصل',
  link: 'رابط',
  location: 'مكان',
  duration: 'مدة',
  application: 'آلية التقديم',
  date: 'تاريخ',
  description: 'وصف عام',
  other: 'أخرى',
};

export const STAGE_LABELS: Record<string, string> = {
  INPUT_NORMALIZATION: 'تطبيع المدخلات',
  ENTITY_EXTRACTION: 'استخراج الكيانات',
  CLAIM_EXTRACTION: 'استخراج الادعاءات',
  DIRECT_URL_VERIFICATION: 'التحقق من الروابط المباشرة',
  SOURCE_DISCOVERY: 'جمع المصادر',
  CLAIM_MATCHING: 'مطابقة الادعاءات بالأدلة',
  LINK_REVIEW: 'مراجعة الروابط',
  REPORT_ASSEMBLY: 'تجميع التقرير',
  AUDIT_LOG: 'سجل التدقيق',
};

export const TIER_LABELS: Record<SourceTier, string> = {
  A: 'المستوى A — الموقع الرسمي للجهة',
  B: 'المستوى B — جهة حكومية أو أكاديمية أو شريكة',
  C: 'المستوى C — إعلام معروف أو مصدر متخصص',
  D: 'المستوى D — منشور عام أو غير مؤكد',
};

export const SOURCE_TYPE_LABELS: Record<SourceType, string> = {
  primary: 'مصدر أولي / رسمي',
  independent: 'مصدر مستقل',
  specialized: 'مصدر متخصص',
  contextual: 'مصدر سياق أو تحذير',
  unknown: 'تصنيف غير مؤكد',
};

export const FETCH_MODE_LABELS: Record<FetchMode, string> = {
  full_page: 'صفحة كاملة جُلبت',
  direct_url: 'رابط مباشر من الإعلان',
  search_snippet: 'مقتطف بحث فقط',
};

export const LINK_PAGE_TYPE_LABELS: Record<LinkPageType, string> = {
  official_program: 'صفحة البرنامج الرسمية',
  official_application: 'صفحة التقديم الرسمية',
  official_organization: 'صفحة الجهة الرسمية',
  registration_form: 'نموذج تسجيل',
  social_media: 'شبكة تواصل اجتماعي',
  third_party_reference: 'مرجع طرف ثالث',
  unknown: 'وجهة غير معروفة',
};

export const LINK_PAGE_STATUS_LABELS: Record<LinkPageStatus, string> = {
  available: 'الصفحة متاحة',
  unavailable: 'الصفحة غير متاحة',
  redirected: 'يحول إلى صفحة أخرى',
  login_required: 'يتطلب تسجيل دخول',
  dynamic_content: 'محتوى ديناميكي تعذر قراءته',
  mismatch: 'لا يتطابق مع الفرصة',
  blocked: 'تعذر الفحص بأمان',
  not_checked: 'لم تُفحص',
};
