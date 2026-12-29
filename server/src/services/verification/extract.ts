import type { ClaimType, Entities } from '../../../../shared/types.js';
import { normalizeArabic, normalizeForMatch, splitSentences, extractDates, formatDate } from './text.js';

const KEYWORDS: Record<ClaimType, RegExp[]> = {
  deadline: [/اخر موعد/, /الموعد النهائي/, /موعد نهائي/, /موعد التقديم/, /يغلق التقديم/, /اخر يوم/, /deadline/i, /closing date/i, /apply before/i, /ينتهي التقديم/, /تسجيل قبل/],
  date: [/(\d{1,2})\s*(يناير|فبراير|مارس|ابريل|مايو|يونيو|يوليو|اغسطس|سبتمبر|اكتوبر|نوفمبر|ديسمبر)/, /\d{4}[/\-]\d{1,2}[/\-]\d{1,2}/],
  fee: [/رسوم/, /مقابل مالي/, /تكلفه/, /تكاليف/, /مدفوع/, /اشتراك/, /fee/i, /مجانا/, /مجانيه/, /بالمجان/, /free/i],
  eligibility: [/يشترط/, /شروط/, /مؤهل/, /اهليه/, /العمر/, /الفئه العمريه/, /يجب ان/, /يستطيع/, /مفتوح ل/, /مخصص ل/, /مطلوب من/, /eligib/i, /requirement/i],
  institution: [/جامعه/, /وزاره/, /مؤسسه/, /منظمه/, /هيئه/, /اكاديميه/, /جائزه/, /شركه/, /مجلس/, /مركز/, /اتحاد/, /جمعيه/, /برنامج/, /معهد/, /سفاره/, /ملحقيه/, /صندوق/],
  contact: [/للتواصل/, /للاستفسار/, /تواصل/, /واتساب/, /واتس اب/, /تليجرام/, /تيليجرام/, /بريد/, /ايميل/, /contact/i, /whatsapp/i, /@/],
  link: [/https?:\/\//i, /www\./i],
  benefit: [/تمويل/, /تغطيه/, /مكافئه/, /راتب/, /شهاده معتمده/, /تذاكر/, /اقامه/, /سكن/, /مصاريف/, /مكافاه/, /منحه كامله/, /scholarship/i, /stipend/i, /covered/i],
  location: [/المكان/, /المدينه/, /القاهره/, /الرياض/, /دبي/, /عن بعد/, /اونلاين/, /online/i, /مقر/, /مكان الانعقاد/],
  description: [/./],
};

const TYPE_ORDER: ClaimType[] = ['deadline', 'fee', 'eligibility', 'institution', 'contact', 'link', 'benefit', 'location', 'date'];

export function detectClaimType(sentence: string): ClaimType | null {
  const norm = normalizeArabic(sentence).toLowerCase();
  for (const t of TYPE_ORDER) {
    if (KEYWORDS[t].some((re) => re.test(norm))) return t;
  }
  return null;
}

// رابط مع دعم عناوين IPv6 بين قوسين (http://[::1]/) وإزالة ترقيم الجملة الملتصق بالنهاية
const URL_RE = /https?:\/\/[^\s<>"']+|www\.[^\s<>"']+\.[a-z]{2,}[^\s<>"']*/gi;
function cleanTrailingUrl(u: string): string {
  let out = u;
  while (/[.,،؛;:)\]}]$/.test(out)) {
    if (out.endsWith(']') && out.includes('[')) break; // قوس IPv6 جزء من الرابط
    out = out.slice(0, -1);
  }
  return out;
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

  const orgRe = /(?:جامعة|جامعه|وزارة|وزاره|مؤسسة|مؤسسه|منظمة|منظمه|هيئة|هيئه|أكاديمية|اكاديمية|جائزة|جائزه|شركة|شركه|مجلس|مركز|اتحاد|جمعية|جمعيه|برنامج|معهد|سفارة|سفاره|ملحقية|ملحقيه|صندوق|اليونيسف|يونيسف|الأمم المتحدة|الامم المتحده)(?:\s+[\p{L}\d]+){0,3}/gu;
  const organizations = Array.from(
    new Set(
      (norm.match(orgRe) || [])
        .map((o) => o.replace(/\s+(في|من|على|الى|عن|مع|التي|الذي|هذا|هذه|لعام|لـ|بـ|خلال|حتى|قبل|بعد|وهي|وهو)$/u, '').trim())
        .filter((o) => o.length >= 6),
    ),
  ).slice(0, 8);

  const allDates = extractDates(text);
  const deadlines: string[] = [];
  const fees: string[] = [];
  const eligibility: string[] = [];
  const contacts: string[] = [];

  for (const s of sentences) {
    const t = detectClaimType(s);
    if (t === 'deadline') {
      const ds = extractDates(s);
      deadlines.push(ds.length ? ds.map(formatDate).join('، ') : s.slice(0, 120));
    }
    if (t === 'fee') fees.push(s.slice(0, 140));
    if (t === 'eligibility') eligibility.push(s.slice(0, 140));
    if (t === 'contact') contacts.push(s.slice(0, 140));
  }
  contacts.push(...emails, ...phones);

  const amounts = Array.from(new Set((norm.match(/\d+(?:[.,]\d+)?\s*(?:دولار|ريال|درهم|دينار|جنيه|يورو|usd|eur|egp|sar|aed)/gi) || []).map((a) => a.trim())));

  return {
    organizations: organizations.slice(0, 8),
    dates: allDates.map(formatDate),
    deadlines: Array.from(new Set(deadlines)).slice(0, 4),
    fees: Array.from(new Set(fees)).slice(0, 3),
    eligibility: Array.from(new Set(eligibility)).slice(0, 4),
    contacts: Array.from(new Set(contacts)).slice(0, 6),
    urls: urls.slice(0, 5),
    emails: emails.slice(0, 5),
    phones: phones.slice(0, 5),
    amounts: amounts.slice(0, 5),
  };
}

export interface RawClaim {
  text: string;
  type: ClaimType;
  originalExcerpt: string;
}

export function extractClaims(text: string, maxClaims = 12): RawClaim[] {
  const sentences = splitSentences(text);
  const claims: RawClaim[] = [];
  const seen = new Set<string>();
  for (const s of sentences) {
    const type = detectClaimType(s);
    if (!type) continue;
    const key = normalizeForMatch(s).slice(0, 80);
    if (seen.has(key)) continue;
    seen.add(key);
    claims.push({ text: s.length > 220 ? s.slice(0, 217) + '…' : s, type, originalExcerpt: s });
    if (claims.length >= maxClaims) break;
  }
  if (claims.length < 2) {
    for (const s of sentences) {
      const key = normalizeForMatch(s).slice(0, 80);
      if (seen.has(key)) continue;
      seen.add(key);
      claims.push({ text: s.length > 220 ? s.slice(0, 217) + '…' : s, type: 'description', originalExcerpt: s });
      if (claims.length >= 2) break;
    }
  }
  return claims;
}
