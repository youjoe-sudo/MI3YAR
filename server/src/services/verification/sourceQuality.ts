// تصنيف المصادر وتقييم جودتها داخليًا. التقييم لا يُعرض كنسبة ثقة للنتيجة النهائية.
import type { FetchMode, LinkPageType, SourceTier, SourceType } from '../../../../shared/types.js';
import type { TrustedSourceRef } from './linkReview.js';

const SOCIAL_DOMAINS = [
  'facebook.com', 'fb.com', 'instagram.com', 'twitter.com', 'x.com', 'tiktok.com', 'linkedin.com',
  'youtube.com', 'youtu.be', 't.me', 'telegram.me', 'telegram.org', 'whatsapp.com', 'wa.me', 'snapchat.com',
  'threads.net', 'reddit.com', 'pinterest.com', 'discord.com', 'discord.gg',
];

const FORM_DOMAINS = [
  'forms.gle', 'docs.google.com', 'forms.office.com', 'forms.microsoft.com', 'typeform.com', 'jotform.com',
  'airtable.com', 'forms.zohopublic.com', 'tally.so', 'surveyheart.com', 'form.jotform.com',
];

const INDEPENDENT_DOMAINS = [
  'bbc.com', 'bbc.co.uk', 'aljazeera.net', 'aljazeera.com', 'reuters.com', 'apnews.com', 'cnn.com', 'dw.com',
  'france24.com', 'skynewsarabia.com', 'aawsat.com', 'alarabiya.net', 'youm7.com', 'masrawy.com', 'elwatannews.com',
  'nytimes.com', 'theguardian.com', 'washingtonpost.com', 'economist.com', 'forbes.com', 'edition.cnn.com',
  'nature.com', 'science.org', 'unesco.org', 'undp.org', 'unicef.org', 'un.org', 'worldbank.org', 'oecd.org',
];

const SPECIALIZED_HINT = /(?:scholarship|scholarships|grant|grants|opportunit|for9a|mina7|opportunities|internship|internships|training|competition|competitions|contest|conference|course|courses|jobs|careers|wuzzuf|bayt|tanqeeb|akhtaboot|edx|coursera|udemy|futurelearn|studyabroad|study-abroad|منح|زمالات|وظائف|تدريب|مسابقات|فرص|دورات|مؤتمرات)/i;
const WARNING_HINT = /(?:تحذير|تحذيرات|احتيال|انتحال|مزيف|مزورة|إغلاق التقديم|اغلاق التقديم|تم إغلاق|تم سحب|إلغاء البرنامج|الغاء البرنامج|تصحيح|توضيح|تنويه|scam|fraud|phishing|impersonat|warning|advisory|cancelled|canceled|postponed|closed|correction|update)/i;

function hostMatches(host: string, domain: string): boolean {
  const d = domain.toLowerCase().replace(/^www\./, '');
  const h = host.toLowerCase().replace(/^www\./, '');
  return h === d || h.endsWith(`.${d}`);
}

export function isSocialDomain(host: string): boolean {
  return SOCIAL_DOMAINS.some((d) => hostMatches(host, d));
}

export function isFormDomain(host: string, path = ''): boolean {
  if (hostMatches(host, 'docs.google.com') && /\/forms/i.test(path)) return true;
  return FORM_DOMAINS.some((d) => hostMatches(host, d)) || /(?:^|\/)(?:forms?|apply-form|registration-form)(?:\/|$)/i.test(path);
}

function trustedRef(host: string, trusted: TrustedSourceRef[]): TrustedSourceRef | null {
  return trusted.find((t) => hostMatches(host, t.domain)) || null;
}

function isOfficialLike(host: string, tier: SourceTier, trusted: TrustedSourceRef[]): boolean {
  if (trustedRef(host, trusted)) return true;
  return tier === 'A' || tier === 'B';
}

export function classifySourceType(input: {
  url: string;
  title: string;
  snippet?: string;
  text?: string;
  tier: SourceTier;
  trusted: TrustedSourceRef[];
}): { sourceType: SourceType; reason: string } {
  let host = '';
  let path = '';
  try {
    const u = new URL(input.url);
    host = u.hostname.toLowerCase().replace(/^www\./, '');
    path = u.pathname;
  } catch {
    return { sourceType: 'unknown', reason: 'تعذر قراءة النطاق.' };
  }
  const trustedMatch = trustedRef(host, input.trusted);
  const hay = `${input.title || ''} ${input.snippet || ''} ${input.text?.slice(0, 2500) || ''}`;
  if (WARNING_HINT.test(hay)) {
    return { sourceType: 'contextual', reason: 'الصفحة تتضمن تحذيرًا أو إغلاقًا أو تصحيحًا أو سياقًا زمنيًا.' };
  }
  if (isSocialDomain(host)) {
    return { sourceType: 'unknown', reason: 'الصفحة على شبكة تواصل اجتماعي وليست مصدرًا رسميًا أو مستقلًا.' };
  }
  if (trustedMatch) {
    const cat = trustedMatch.category || '';
    if (cat.includes('إعلام')) return { sourceType: 'independent', reason: `جهة إعلامية مدرجة في قائمة المصادر الموثوقة (${trustedMatch.name}).` };
    if (cat.includes('منص') || cat.includes('متخصص')) return { sourceType: 'specialized', reason: `منصة متخصصة مدرجة في قائمة المصادر الموثوقة (${trustedMatch.name}).` };
    return { sourceType: 'primary', reason: `النطاق يطابق جهة مدرجة في قائمة المصادر الموثوقة (${trustedMatch.name}).` };
  }
  if (isOfficialLike(host, input.tier, input.trusted)) {
    return { sourceType: 'primary', reason: 'نطاق حكومي أو أكاديمي أو رسمي (مؤشر يحتاج تأكيد المحتوى).' };
  }
  if (INDEPENDENT_DOMAINS.some((d) => hostMatches(host, d))) {
    return { sourceType: 'independent', reason: 'نطاق معروف لجهة إعلامية أو بحثية أو منظمة مستقلة.' };
  }
  if (SPECIALIZED_HINT.test(host) || SPECIALIZED_HINT.test(path) || SPECIALIZED_HINT.test(input.title || '') && SPECIALIZED_HINT.test(host + path)) {
    return { sourceType: 'specialized', reason: 'الموقع أو المسار يشير إلى منصة متخصصة في الفرص أو الوظائف أو التدريب.' };
  }
  return { sourceType: 'unknown', reason: 'لم يتطابق النطاق مع تصنيف رسمي أو مستقل أو متخصص معروف.' };
}

export function classifyLinkPage(rawUrl: string, trusted: TrustedSourceRef[], title = '', text = ''): LinkPageType {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return 'unknown';
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const path = u.pathname.toLowerCase();
  const hay = `${title} ${text.slice(0, 1500)}`;
  if (isSocialDomain(host)) return 'social_media';
  const official = Boolean(trustedRef(host, trusted)) || /\.(?:gov|edu|ac|mil)(?:\.[a-z]{2})?$/i.test(host);
  if (isFormDomain(host, path)) return 'registration_form';
  if (official) {
    if (/(?:apply|application|register|registration|admission|enroll|enrol|submit|تقديم|تسجيل|قبول)/i.test(`${path} ${title}`)) return 'official_application';
    if (/(?:program|programs|scholarship|scholarships|fellowship|training|competition|award|grant|initiative|course|منح|برنامج|زمالة|مسابقة|تدريب|جائزة|مبادرة|دورة)/i.test(`${path} ${hay}`)) return 'official_program';
    return 'official_organization';
  }
  if (/(?:forms?|register|registration|apply|application)(?:[/-]|$)/i.test(path) && /(?:docs\.google|forms|typeform|jotform|airtable|tally)/i.test(host)) return 'registration_form';
  if (INDEPENDENT_DOMAINS.some((d) => hostMatches(host, d)) || SPECIALIZED_HINT.test(host)) return 'third_party_reference';
  return 'unknown';
}

export interface QualityInput {
  sourceType: SourceType;
  tier: SourceTier;
  fetchMode: FetchMode;
  relevanceScore?: number | null;
  usedAsEvidence: boolean;
  publishedAt: string | null;
  textLength: number;
  https: boolean;
  direct: boolean;
  now?: Date;
}

export function scoreSourceQuality(input: QualityInput): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;

  const relevance = typeof input.relevanceScore === 'number' ? input.relevanceScore : 0;
  const relevancePoints = Math.max(0, Math.min(30, relevance * 8));
  score += relevancePoints;
  if (relevance >= 1.2) reasons.push('صلة قوية بموضوع الإعلان وادعاءاته.');
  else if (relevance >= 0.5) reasons.push('صلة متوسطة بموضوع الإعلان.');
  else reasons.push('صلة محدودة أو غير مؤكدة بموضوع الإعلان.');

  const tierPoints = input.tier === 'A' ? 20 : input.tier === 'B' ? 16 : input.tier === 'C' ? 12 : 5;
  score += tierPoints;
  if (input.tier === 'A') reasons.push('النطاق يطابق مصدرًا رسميًا مسجلًا (المستوى A).');
  else if (input.tier === 'B') reasons.push('نطاق حكومي أو أكاديمي (المستوى B).');
  else if (input.tier === 'C') reasons.push('مصدر إعلامي أو متخصص معروف (المستوى C).');
  else reasons.push('المصدر غير رسمي وغير مصنف (المستوى D).');

  const typePoints = input.sourceType === 'primary' ? 15 : input.sourceType === 'independent' ? 10 : input.sourceType === 'specialized' ? 8 : input.sourceType === 'contextual' ? 8 : 3;
  score += typePoints;
  if (input.sourceType === 'primary') reasons.push('صفحة تابعة للجهة المنظمة أو لجهة رسمية (مصدر أولي).');
  else if (input.sourceType === 'independent') reasons.push('مصدر مستقل لا يتبع الجهة المنظمة.');
  else if (input.sourceType === 'specialized') reasons.push('منصة متخصصة في هذا النوع من الفرص.');
  else if (input.sourceType === 'contextual') reasons.push('مصدر سياق أو تحذير، لا يُستخدم وحده كدليل إثبات.');
  else reasons.push('تصنيف المصدر غير مؤكد؛ لا يُمنح وزنًا مرتفعًا.');

  const fetchPoints = input.usedAsEvidence ? 15 : input.fetchMode === 'full_page' || input.fetchMode === 'direct_url' ? 10 : 2;
  score += fetchPoints;
  if (input.usedAsEvidence) reasons.push('النص المقتطف من الصفحة يدعم أو يعارض ادعاءً محددًا.');
  else if (input.fetchMode === 'search_snippet') reasons.push('اعتمد على مقتطف نتائج البحث فقط؛ لم تُجلب الصفحة كاملة.');
  else reasons.push('جُلبت الصفحة كاملة لكنها لم تُستخدم كدليل مباشر على ادعاء.');

  if (input.publishedAt) {
    const t = Date.parse(input.publishedAt);
    const now = input.now ? input.now.getTime() : Date.now();
    const months = Number.isFinite(t) ? (now - t) / (30 * 24 * 3600 * 1000) : 0;
    if (Number.isFinite(t) && months <= 18) {
      score += 10;
      reasons.push('تاريخ نشر أو تحديث حديث نسبيًا.');
    } else {
      reasons.push('تاريخ المصدر قديم أو غير مؤكد؛ قد تعكس المعلومات دورة سابقة.');
    }
  } else {
    score += 4;
    reasons.push('لا يتوفر تاريخ نشر واضح للصفحة.');
  }

  if (input.textLength >= 2000) {
    score += 10;
    reasons.push('الصفحة تحتوي نصًا كافيًا للمراجعة.');
  } else if (input.textLength >= 400) {
    score += 6;
    reasons.push('الصفحة تحتوي نصًا محدودًا لكنه قابل للمراجعة.');
  } else {
    score += 2;
    reasons.push('محتوى الصفحة قصير أو ديناميكي وقد يكون ناقصًا.');
  }

  if (input.https) {
    score += 5;
    reasons.push('يُستخدم HTTPS للاتصال.');
  } else {
    reasons.push('الاتصال لا يستخدم HTTPS.');
  }
  if (input.direct) {
    score += 5;
    reasons.push('الرابط ورد مباشرة داخل نص الإعلان.');
  }
  return { score: Math.max(0, Math.min(100, Math.round(score))), reasons };
}
