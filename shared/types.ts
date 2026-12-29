// أنواع مشتركة بين الواجهة والخادم

export type OpportunityType = 'scholarship' | 'training' | 'competition' | 'job' | 'initiative' | 'other';

export type OverallStatus =
  | 'SUPPORTED'
  | 'CONFLICT_FOUND'
  | 'INSUFFICIENT_EVIDENCE'
  | 'MIXED'
  | 'CHECK_FAILED';

export type ClaimStatus = 'SUPPORTED' | 'CONTRADICTED' | 'UNVERIFIED' | 'NOT_CHECKED';

export type ClaimType =
  | 'deadline'
  | 'fee'
  | 'eligibility'
  | 'institution'
  | 'contact'
  | 'link'
  | 'benefit'
  | 'location'
  | 'date'
  | 'description';

export type EvidenceRelation = 'supports' | 'contradicts' | 'context';

export type SourceTier = 'A' | 'B' | 'C' | 'D';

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
}

export interface ClaimResult {
  id: string;
  text: string;
  type: ClaimType;
  status: ClaimStatus;
  originalExcerpt: string;
  explanation: string;
  evidence: EvidenceItem[];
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
}

export interface Entities {
  organizations: string[];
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

export interface CheckReport {
  id: string;
  status: OverallStatus;
  summary: string;
  claims: ClaimResult[];
  linkChecks: LinkCheck[];
  entities: Entities;
  limitations: string[];
  nextSteps: string[];
  sources: Array<{
    id: string;
    title: string;
    url: string;
    publisher: string | null;
    tier: SourceTier;
    fetchedAt: string;
    publishedAt: string | null;
    excerpt: string;
  }>;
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
  SUPPORTED: 'مدعوم',
  CONTRADICTED: 'متعارض',
  UNVERIFIED: 'غير محسوم',
  NOT_CHECKED: 'لم يُفحص',
};

export const CLAIM_TYPE_LABELS: Record<ClaimType, string> = {
  deadline: 'موعد نهائي',
  fee: 'رسوم',
  eligibility: 'شروط أهلية',
  institution: 'جهة',
  contact: 'تواصل',
  link: 'رابط',
  benefit: 'ميزة / تمويل',
  location: 'مكان',
  date: 'تاريخ',
  description: 'وصف عام',
};

export const STAGE_LABELS: Record<string, string> = {
  INPUT_NORMALIZATION: 'تطبيع المدخلات',
  ENTITY_EXTRACTION: 'استخراج الكيانات',
  CLAIM_EXTRACTION: 'استخراج الادعاءات',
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
