import type { ClaimType, Entities } from '../../../../shared/types.js';
import { normalizeArabic, normalizeForMatch, splitSentences, extractDates, formatDate, tokenize } from './text.js';

const KEYWORDS: Partial<Record<ClaimType, RegExp[]>> = {
  deadline: [/اخر موعد/, /الموعد النهائي/, /موعد نهائي/, /موعد التقديم/, /يغلق التقديم/, /اخر يوم/, /ينتهي التقديم/, /تسجيل قبل/, /deadline/i, /closing date/i, /apply before/i, /applications? close/i],
  date: [/(\d{1,2})\s*(يناير|فبراير|مارس|ابريل|مايو|يونيو|يوليو|اغسطس|سبتمبر|اكتوبر|نوفمبر|ديسمبر)/, /\d{4}[/\-]\d{1,2}[/\-]\d{1,2}/, /\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}/i],
  fee: [/رسوم/, /مقابل مالي/, /تكلفه/, /تكاليف/, /مدفوع/, /اشتراك/, /fee/i, /مجانا/, /مجاني/, /مجانيه/, /بالمجان/, /بدون رسوم/, /دون رسوم/, /free of charge/i, /no fee/i],
  funding: [/تمويل/, /منحه كامله/, /تغطيه كامله/, /fully funded/i, /full scholarship/i, /partial funding/i, /تمويل جزئي/, /تمويل كامل/, /grant/i],
  salary: [/راتب/, /اجر/, /مكافاه شهريه/, /راتب شهري/, /salary/i, /stipend/i, /monthly pay/i],
  travel: [/تذاكر طيران/, /تذاكر سفر/, /الإقامة/, /الاقامه/, /سكن/, /تأشيرة/, /تاشيره/, /flights?/i, /accommodation/i, /visa/i, /travel costs?/i],
  age: [/الفئه العمرية/, /الفئة العمرية/, /العمر/, /من\s+\d{1,2}\s+الى\s+\d{1,2}\s+سنه/, /من\s+\d{1,2}\s+إلى\s+\d{1,2}\s+سنة/, /ages?\s+\d/i, /age limit/i],
  eligibility: [/يشترط/, /شروط/, /مؤهل/, /اهليه/, /يجب ان/, /يستطيع/, /مفتوح ل/, /مخصص ل/, /مطلوب من/, /أن يكون/, /ان يكون/, /eligib/i, /requirement/i, /open to/i],
  qualification: [/المؤهل المطلوب/, /بكالوريوس/, /دبلوم/, /الثانوية العامة/, /درجة جامعية/, /bachelor/i, /master'?s? degree/i, /high school diploma/i, /degree in/i],
  experience: [/سنوات خبرة/, /سنوات من الخبرة/, /الخبرة المطلوبة/, /خبرة عملية/, /years? of experience/i, /work experience/i],
  language: [/مستوى اللغة/, /إجادة اللغة/, /اجادة اللغة/, /اللغة الإنجليزية/, /اللغه الانجليزيه/, /ielts/i, /toefl/i, /english proficiency/i, /language requirement/i],
  application: [/طريقة التقديم/, /طريقه التقديم/, /آلية التقديم/, /اليه التقديم/, /كيفية التقديم/, /للتسجيل/, /للتقديم/, /سجل عبر/, /قدم عبر/, /apply via/i, /how to apply/i, /application process/i],
  duration: [/مدة البرنامج/, /مده البرنامج/, /مدة التدريب/, /مده التدريب/, /مده\s+[\p{L}]+\s+\d+/u, /لمدة\s+\d+/, /لمده\s+\d+/, /duration/i, /lasts?\s+\d+\s+(?:weeks?|months?|years?)/i, /(?:weeks?|months?|years?)\s+program/i],
  location: [/المكان/, /مكان التنفيذ/, /مكان الانعقاد/, /المدينة/, /القاهرة/, /الرياض/, /دبي/, /عن بعد/, /اونلاين/, /أونلاين/, /online/i, /remote/i, /hybrid/i, /\blocation\b/i, /\bvenue\b/i, /in-person/i],
  contact: [/للتواصل/, /للاستفسار/, /تواصل/, /واتساب/, /واتس اب/, /تليجرام/, /تيليجرام/, /بريد/, /ايميل/, /contact/i, /whatsapp/i, /telegram/i, /@/],
  link: [/https?:\/\//i, /www\./i],
  program: [/اسم البرنامج/, /اسم الفرصة/, /اسم المبادة/, /اسم المبادرة/, /(?:^|\s)(?:برنامج|منحة|زمالة|مسابقة|جائزة|مبادرة|مؤتمر|دورة)\s+[\p{L}]+/u, /(?:^|\s)(?:scholarship|fellowship|program|competition|award|initiative|conference|course)\s+[A-Z]/],
  institution: [/جامعة/, /جامعه/, /وزارة/, /وزاره/, /مؤسسة/, /مؤسسه/, /منظمة/, /منظمه/, /هيئة/, /هيئه/, /أكاديمية/, /اكاديمية/, /جائزة/, /جائزه/, /شركة/, /شركه/, /مجلس/, /مركز/, /اتحاد/, /جمعية/, /جمعيه/, /معهد/, /سفارة/, /سفاره/, /ملحقية/, /ملحقيه/, /صندوق/, /ministry/i, /university/i, /foundation/i, /organization/i, /company/i, /institute/i],
  benefit: [/مزايا/, /مميزات/, /تغطيه/, /شهاده معتمده/, /تذاكر/, /تأمين/, /تامين/, /مكافاه/, /جائزه/, /benefits?/i, /covered/i, /certificate/i, /insurance/i, /\bprize\b/i, /\baward\b/i],
};

const TYPE_ORDER: ClaimType[] = [
  'deadline', 'date', 'fee', 'funding', 'salary', 'travel', 'age', 'qualification', 'experience', 'language',
  'eligibility', 'application', 'duration', 'location', 'contact', 'link', 'program', 'benefit', 'institution',
];

const SECTION_HEADINGS = new Set([
  'التمويل يشمل', 'شروط التقديم', 'اماكن البرنامج', 'أماكن البرنامج', 'مميزات الفرصة', 'مزايا البرنامج', 'مزايا الفرصة',
  'طريقة التقديم', 'طريقه التقديم', 'آلية التقديم', 'اليه التقديم', 'كيفية التقديم', 'رابط التقديم', 'رابط التسجيل',
  'المؤهل المطلوب', 'الفئة المستهدفة', 'الفئه المستهدفه', 'الفئة العمرية', 'الفئه العمريه', 'مدة البرنامج', 'مده البرنامج',
  'مكان التنفيذ', 'موعد التقديم', 'الموعد النهائي', 'الرسوم', 'التمويل', 'المزايا', 'الشروط', 'الجهة المنظمة',
  'اسم البرنامج', 'اسم الفرصة', 'تفاصيل الفرصة', 'تفاصيل البرنامج', 'عن الفرصة', 'عن البرنامج', 'معلومات مهمة',
  'ملاحظات', 'متطلبات التقديم', 'المستندات المطلوبة', 'كيفية التسجيل', 'طريقة التسجيل', 'مواعيد مهمة', 'معلومات عن الفرصة',
]);

function stripBulletPrefix(s: string): string {
  return s
    .replace(/^[\s\u200f\u200e]+/u, '')
    .replace(/^(?:[-–—•*#✅🔥📌⭐️📣📢❗️]+|\d{1,2}[.)\-:])\s*/u, '')
    .replace(/^\*{1,2}|\*{1,2}$/g, '')
    .trim();
}

export function isHeadingLike(raw: string): boolean {
  const cleaned = stripBulletPrefix(raw).replace(/\s+/g, ' ').trim();
  if (!cleaned) return true;
  const norm = normalizeArabic(cleaned).replace(/[:：.]+$/u, '').trim();
  if (SECTION_HEADINGS.has(norm) || SECTION_HEADINGS.has(cleaned)) return true;
  const tokens = norm.split(' ').filter(Boolean);
  const hasConcrete = /\d/.test(norm) || /https?:\/\/|www\.|@/.test(norm);
  if (!hasConcrete && /[:：]\s*$/u.test(cleaned) && tokens.length <= 8) return true;
  if (!hasConcrete && tokens.length <= 5) {
    if (/^(?:التمويل|شروط|اماكن|مميزات|مزايا|طريقه|طريقة|اليه|آلية|رابط|موعد|رسوم|الفئه|الفئة|المؤهل|مده|مدة|مكان|الجهة|اسم|تفاصيل|عن|معلومات|ملاحظات|متطلبات|المستندات|كيفيه|كيفية)\b/u.test(norm)) {
      if (!/(?:يشمل|تشمل|تتضمن|مطلوب|مفتوح|مجاني|مجانية|يغلق|ينتهي|يبدأ|تبدأ|\d)/u.test(norm)) return true;
    }
  }
  return false;
}

function hasVerifiableSignal(sentence: string): boolean {
  const norm = normalizeArabic(sentence).toLowerCase();
  return (
    /\d/.test(norm) ||
    /https?:\/\/|www\.|@/.test(norm) ||
    /(?:يشترط|مطلوب|متاح|مجانا|مجانيه|بالمجان|يغلق|ينتهي|يبدأ|تبدأ|يستمر|لمده|راتب|تمويل|تغطي|تشمل|يساوي|يعادل|يوجد|لا توجد|يوفر|يمنح|يقدم|يقام|يعقد|عن بعد|اونلاين|مفتوح|مغلق|ملغي|مؤجل)/u.test(norm) ||
    extractDates(sentence).length > 0
  );
}

export function detectClaimType(sentence: string): ClaimType | null {
  const norm = normalizeArabic(sentence).toLowerCase();
  for (const t of TYPE_ORDER) {
    if ((KEYWORDS[t] || []).some((re) => re.test(norm))) return t;
  }
  return null;
}

// رابط مع دعم عناوين IPv6 بين قوسين (http://[::1]/) وإزالة ترقيم الجملة الملتصق بالنهاية
const URL_RE = /https?:\/\/[^\s<>"']+|www\.[^\s<>"']+\.[a-z]{2,}[^\s<>"']*/gi;
function cleanTrailingUrl(u: string): string {
  let out = u;
  while (/[.,،؛;:)\\]}]$/.test(out)) {
    if (out.endsWith(']') && out.includes('[')) break; // قوس IPv6 جزء من الرابط
    out = out.slice(0, -1);
  }
  return out;
}

const ORG_AR_RE = /(?:جامعة|جامعه|وزارة|وزاره|مؤسسة|مؤسسه|منظمة|منظمه|هيئة|هيئه|أكاديمية|اكاديمية|جائزة|جائزه|شركة|شركه|مجلس|مركز|اتحاد|جمعية|جمعيه|معهد|سفارة|سفاره|ملحقية|ملحقيه|صندوق|اليونيسف|يونيسف|الأمم المتحدة|الامم المتحده)(?:\s+[\p{L}\d]+){0,3}/gu;
const ORG_EN_RE = /\b(?:Ministry of|University of|University|Foundation|Organization|Organisation|Institute|Company|Council|Fund|Agency|Embassy|World Bank|UNICEF|UNESCO|UNDP)\s+(?:[A-Z][\w-]*\s*){0,4}/g;

function extractOrganizations(norm: string, original: string): string[] {
  const ar = (norm.match(ORG_AR_RE) || [])
    .map((o) => {
      let p = o;
      const stop = p.search(/\s+(?:في|من|على|الى|عن|مع|التي|الذي|هذا|هذه|لعام|خلال|حتى|قبل|بعد|وهي|وهو|تنظمه|تنظم|ينظمه|ينظم|يقدمه|تقدمه|يعلن|تعلن|للتقديم|للتسجيل|للطلاب|للطالبات|للشباب)\b/u);
      if (stop > 0) p = p.slice(0, stop);
      return p.replace(/\s+/g, ' ').trim();
    })
    .filter((o) => o.length >= 6);
  const en = (original.match(ORG_EN_RE) || []).map((o) => o.replace(/\s+/g, ' ').trim()).filter((o) => o.length >= 6);
  return Array.from(new Set([...ar, ...en])).slice(0, 8);
}

function extractPrograms(norm: string, original: string): string[] {
  const out: string[] = [];
  const normClean = norm.replace(/["“”«»']/g, ' ');
  const originalClean = original.replace(/["“”«»']/g, ' ');
  for (const raw of normClean.split(/\n|[.!؟?؛;]/)) {
    const s = raw.trim();
    if (!s) continue;
    const m = s.match(/(?:برنامج|منحة|منحه|زمالة|زماله|مسابقة|مسابقه|جائزة|جائزه|مبادرة|مبادره|مؤتمر|دورة|دوره|تدريب|وظيفة|وظيفه)\s+([\p{L}\d]+(?:\s+[\p{L}\d]+){0,5})/u);
    if (m) {
      let phrase = m[0].trim();
      const stop = phrase.search(/\s+(?:في|من|على|الى|عن|مع|التي|الذي|لعام|خلال|حتى|قبل|بعد|للطلاب|للطالبات|للشباب|بجامعة|بوزارة|بمؤسسة|بشركة|لطلاب|لطالبات|للخريجين)\b/u);
      if (stop > 0) phrase = phrase.slice(0, stop);
      phrase = phrase.replace(/\s+/g, ' ').trim();
      if (phrase.length >= 8) out.push(phrase);
    }
    const enBefore = s.match(/\b(?:[A-Z][\w-]*\s+){1,4}(?:Scholarship|Fellowship|Program|Training|Competition|Award|Initiative|Grant|Conference|Course)\b(?:\s+20\d{2})?/);
    if (enBefore && enBefore[0].trim().length >= 8) out.push(enBefore[0].trim());
    const en = originalClean.match(/\b(?:Scholarship|Fellowship|Program|Training|Competition|Award|Initiative|Grant|Conference|Course|Job)\s+(?:[A-Z][\w-]*\s*){0,4}/);
    if (en && en[0].trim().length >= 8) out.push(en[0].trim());
  }
  return Array.from(new Set(out)).slice(0, 4);
}

export function extractEntityBundle(text: string): Entities {
  const norm = normalizeArabic(text);
  const sentences = splitSentences(text);

  const urls = Array.from(new Set((text.match(URL_RE) || []).map(cleanTrailingUrl)));
  const emails = Array.from(new Set(text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || []));
  const phones = Array.from(
    new Set(
      (text.match(/(?:\+|00)\d[\d\s\-]{7,15}\d|\b01\d[\d\s\-]{8,11}\d|\b05\d[\d\s\-]{7,9}\d|\b\d{3}[\s\-]\d{3}[\s\-]\d{4}\b/g) || [])
        .map((p) => p.replace(/\s+/g, ' ').trim())
        .filter((p) => {
          const n = p.replace(/\D/g, '').length;
          return n >= 9 && n <= 15;
        }),
    ),
  );

  const organizations = extractOrganizations(norm, text);
  const programs = extractPrograms(norm, text);
  const allDates = extractDates(text);
  const deadlines: string[] = [];
  const fees: string[] = [];
  const eligibility: string[] = [];
  const contacts: string[] = [];

  for (const s of sentences) {
    if (isHeadingLike(s)) continue;
    const t = detectClaimType(s);
    if (t === 'deadline') {
      const ds = extractDates(s);
      deadlines.push(ds.length ? ds.map(formatDate).join('، ') : s.slice(0, 120));
    }
    if (t === 'fee' || t === 'funding') fees.push(s.slice(0, 140));
    if (t === 'eligibility' || t === 'age' || t === 'qualification') eligibility.push(s.slice(0, 140));
    if (t === 'contact') contacts.push(s.slice(0, 140));
  }
  contacts.push(...emails, ...phones);

  const amounts = Array.from(new Set((norm.match(/\d+(?:[.,]\d+)?\s*(?:دولار|ريال|درهم|دينار|جنيه|يورو|usd|eur|egp|sar|aed)/gi) || []).map((a) => a.trim())));

  return {
    organizations: organizations.slice(0, 8),
    programs,
    dates: allDates.map(formatDate),
    deadlines: Array.from(new Set(deadlines)).slice(0, 4),
    fees: Array.from(new Set(fees)).slice(0, 3),
    eligibility: Array.from(new Set(eligibility)).slice(0, 4),
    contacts: Array.from(new Set(contacts)).slice(0, 6),
    urls: urls.slice(0, 20),
    emails: emails.slice(0, 5),
    phones: phones.slice(0, 5),
    amounts: amounts.slice(0, 5),
  };
}

export interface RawClaim {
  text: string;
  type: ClaimType;
  originalExcerpt: string;
  position?: number;
  notApplicable?: boolean;
}

function claimKey(text: string): string {
  return normalizeForMatch(text).split(' ').slice(0, 14).join(' ');
}

export function extractClaims(text: string, maxClaims = 14): RawClaim[] {
  const sentences = splitSentences(text);
  const claims: RawClaim[] = [];
  const seen = new Set<string>();
  let cursor = 0;
  for (const rawSentence of sentences) {
    let idx = text.indexOf(rawSentence, cursor);
    if (idx < 0) idx = text.indexOf(rawSentence);
    if (idx >= 0) cursor = idx + rawSentence.length;
    const sentence = rawSentence.trim();
    if (!sentence || isHeadingLike(sentence)) continue;
    let type = detectClaimType(sentence);
    if (!type) {
      // لا نحوّل العبارات الإنشائية أو العناوين إلى ادعاءات
      if (!hasVerifiableSignal(sentence)) continue;
      type = 'description';
    }
    if (type === 'description' && !hasVerifiableSignal(sentence)) continue;
    const key = claimKey(sentence);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    claims.push({
      text: sentence.length > 220 ? sentence.slice(0, 217) + '…' : sentence,
      type,
      originalExcerpt: sentence,
      position: idx >= 0 ? idx : undefined,
    });
    if (claims.length >= maxClaims) break;
  }
  // إن لم نعثر على أي جمل مصنفة، نتحقق من وجود جملة وصفية ذات إشارة قابلة للتحقق
  if (claims.length === 0) {
    for (const rawSentence of sentences) {
      if (isHeadingLike(rawSentence)) continue;
      if (!hasVerifiableSignal(rawSentence)) continue;
      const sentence = rawSentence.trim();
      const key = claimKey(sentence);
      if (seen.has(key)) continue;
      seen.add(key);
      claims.push({
        text: sentence.length > 220 ? sentence.slice(0, 217) + '…' : sentence,
        type: 'description',
        originalExcerpt: sentence,
        position: Math.max(0, text.indexOf(sentence)),
      });
      if (claims.length >= 3) break;
    }
  }
  return claims;
}

export function isClaimContentUseful(text: string): boolean {
  if (isHeadingLike(text)) return false;
  return hasVerifiableSignal(text) || tokenize(text).length >= 2;
}
