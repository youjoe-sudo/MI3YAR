// أدوات نصية: تطبيع، استخراج نص من HTML، تحليل تواريخ عربية

export function normalizeArabic(input: string): string {
  return input
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeForMatch(input: string): string {
  return normalizeArabic(input)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOPWORDS = new Set([
  'في','من','على','الى','عن','مع','هذا','هذه','ذلك','تلك','التي','الذي','الذين','ان','انه','كان','كانت','يكون','يتم','تم','قد','لقد','لا','لم','لن','ما','و','او','ثم','كل','بعض','جميع','حتي','عند','عندما','بعد','قبل','بين','خلال','حول','لدى','كما','اي','هو','هي','هم','انا','نحن','انت','ال','وقد','وهي','وهو','مثل','ايضا','فقط','غير','اكثر','اقل','جدا','عبر','ضمن','بناء','بحسب','حسب','لكل','لل','the','and','for','with','from','that','this','are','was','were','will','you','your','our','have','has','not','but','can','all','any','more','than','into','about',
]);

export function tokenize(input: string): string[] {
  return normalizeForMatch(input)
    .split(' ')
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

export function stripHtml(html: string): { title: string; description: string; text: string } {
  const clean = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const decode = (s: string) =>
    s.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').trim();
  const titleMatch = clean.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const ogTitle = clean.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)["']/i);
  const descMatch = clean.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i);
  const bodyText = decode(
    clean
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer|br)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
  return {
    title: decode((titleMatch?.[1] || ogTitle?.[1] || '').replace(/\s+/g, ' ')).slice(0, 200),
    description: decode(descMatch?.[1] || '').slice(0, 400),
    text: bodyText.slice(0, 60_000),
  };
}

export function splitSentences(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!؟?!؛;])\s+|(?<=\.)\s+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 12 && s.length <= 600);
}

// ---------- استخراج التواريخ ----------

const MONTHS: Record<string, number> = {
  'يناير': 1, 'كانون الثاني': 1, 'جانفي': 1, 'january': 1, 'jan': 1,
  'فبراير': 2, 'شباط': 2, 'فيفري': 2, 'february': 2, 'feb': 2,
  'مارس': 3, 'اذار': 3, 'march': 3, 'mar': 3,
  'ابريل': 4, 'نيسان': 4, 'افريل': 4, 'april': 4, 'apr': 4,
  'مايو': 5, 'ايار': 5, 'ماي': 5, 'may': 5,
  'يونيو': 6, 'حزيران': 6, 'جوان': 6, 'june': 6, 'jun': 6,
  'يوليو': 7, 'تموز': 7, 'جويلية': 7, 'july': 7, 'jul': 7,
  'اغسطس': 8, 'اب': 8, 'اوت': 8, 'august': 8, 'aug': 8,
  'سبتمبر': 9, 'ايلول': 9, 'september': 9, 'sep': 9, 'sept': 9,
  'اكتوبر': 10, 'تشرين الاول': 10, 'october': 10, 'oct': 10,
  'نوفمبر': 11, 'تشرين الثاني': 11, 'november': 11, 'nov': 11,
  'ديسمبر': 12, 'كانون الاول': 12, 'december': 12, 'dec': 12,
};

export interface ParsedDate {
  day: number | null;
  month: number;
  year: number | null;
  raw: string;
}

function validDayMonth(day: number | null, month: number) {
  if (month < 1 || month > 12) return false;
  if (day !== null && (day < 1 || day > 31)) return false;
  return true;
}

export function extractDates(text: string): ParsedDate[] {
  const norm = normalizeArabic(text);
  const found: ParsedDate[] = [];
  const monthNames = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');
  let m: RegExpExecArray | null;

  const re1 = new RegExp(`(\\d{1,2})\\s+(${monthNames})(?:\\s+(\\d{4}))?`, 'gi');
  while ((m = re1.exec(norm))) {
    const day = Number(m[1]);
    const month = MONTHS[m[2].toLowerCase()] ?? 0;
    const year = m[3] ? Number(m[3]) : null;
    if (validDayMonth(day, month)) found.push({ day, month, year, raw: m[0] });
  }
  const re2 = new RegExp(`(${monthNames})\\s+(\\d{1,2})(?!\\d)(?:\\s+(\\d{4}))?`, 'gi');
  while ((m = re2.exec(norm))) {
    const day = Number(m[2]);
    const month = MONTHS[m[1].toLowerCase()] ?? 0;
    const year = m[3] ? Number(m[3]) : null;
    if (validDayMonth(day, month)) found.push({ day, month, year, raw: m[0] });
  }
  const re3 = /(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/g;
  while ((m = re3.exec(norm))) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (validDayMonth(day, month) && year >= 2000 && year <= 2100) found.push({ day, month, year, raw: m[0] });
  }
  const re4 = /(?:^|[^\d])(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})(?!\d)/g;
  while ((m = re4.exec(norm))) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    let year: number | null = Number(m[3]);
    if (String(m[3]).length === 2) year += 2000;
    if (validDayMonth(day, month) && year >= 2000 && year <= 2100) found.push({ day, month, year, raw: m[0].trim() });
  }
  const seen = new Set<string>();
  return found.filter((d) => {
    const k = `${d.day}-${d.month}-${d.year}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function datesEqual(a: ParsedDate, b: ParsedDate): boolean {
  if (a.month !== b.month) return false;
  if (a.day !== null && b.day !== null && a.day !== b.day) return false;
  if (a.year !== null && b.year !== null && a.year !== b.year) return false;
  return true;
}

export function datesConflict(a: ParsedDate, b: ParsedDate): boolean {
  if (a.year !== null && b.year !== null && a.year !== b.year) return true;
  if (a.month !== b.month) return true;
  if (a.day !== null && b.day !== null && a.day !== b.day) return true;
  return false;
}

const AR_MONTHS = ['', 'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

export function formatDate(d: ParsedDate): string {
  const day = d.day ? `${d.day} ` : '';
  const year = d.year ? ` ${d.year}` : '';
  return `${day}${AR_MONTHS[d.month] || d.month}${year}`.trim();
}
