import net from 'node:net';
import type { LinkCheck, LinkPageStatus, LinkPageType } from '../../../../shared/types.js';
import { validatePublicUrl, type SafeFetchResult } from './safeFetch.js';
import { classifyLinkPage } from './sourceQuality.js';

export interface TrustedSourceRef {
  name: string;
  domain: string;
  category: string;
}

const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'cutt.ly', 'rb.gy', 'is.gd', 'shorturl.at', 'tiny.cc', 'ow.ly', 'buff.ly', 'rebrand.ly', 'lnkd.in', 's.id']);
const SUSPICIOUS_TLDS = new Set(['xyz', 'top', 'club', 'online', 'site', 'icu', 'tk', 'ml', 'ga', 'cf', 'gq', 'work', 'click', 'buzz', 'rest', 'cam', 'monster', 'quest', 'cyou']);
const OFFICIAL_TLDS = ['.gov.eg', '.edu.eg', '.gov', '.edu', '.gov.sa', '.gov.ae', '.ac.ae', '.edu.sa', '.edu.ae', '.gov.qa', '.gov.kw', '.gov.jo', '.gov.ma', '.gov.tn', '.gov.dz', '.mil'];

function levenshtein(a: string, b: string): number {
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

function matchesTrusted(host: string, trustedDomain: string): boolean {
  return host === trustedDomain || host.endsWith(`.${trustedDomain}`);
}

export interface LinkPageInfo {
  title?: string | null;
  text?: string;
  pageType?: LinkPageType;
  loginRequired?: boolean;
  dynamicContent?: boolean;
  matchedOpportunity?: boolean | null;
}

export function reviewLink(rawUrl: string, trusted: TrustedSourceRef[], fetched?: SafeFetchResult, pageInfo?: LinkPageInfo): LinkCheck {
  const notes: string[] = [];
  const riskSignals: string[] = [];
  let url: URL;
  try {
    url = validatePublicUrl(rawUrl);
  } catch (e) {
    return {
      url: rawUrl, domain: null, valid: false, https: false, reachable: null, finalUrl: null, redirects: 0,
      notes: ['تعذر فحص الرابط بأمان: ' + (e instanceof Error ? e.message : 'الرابط غير مسموح.')], riskSignals: [], lookedLikeOfficial: null, status: 'blocked',
      pageType: 'unknown', pageStatus: 'blocked', pageTitle: null, matchedOpportunity: null,
    };
  }
  if (fetched?.blocked) {
    return {
      url: rawUrl, domain: url.hostname, valid: true, https: url.protocol === 'https:', reachable: null, finalUrl: null, redirects: 0,
      notes: ['تعذر فحص الرابط بأمان: ' + (fetched.error || 'الرابط يشير إلى عنوان غير مسموح.')],
      riskSignals: [], lookedLikeOfficial: null, status: 'blocked',
      pageType: pageInfo?.pageType || classifyLinkPage(rawUrl, trusted), pageStatus: 'blocked', pageTitle: null, matchedOpportunity: null,
    };
  }

  const rawHost = url.hostname.toLowerCase().replace(/\.$/, '');
  const host = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
  const https = url.protocol === 'https:';
  if (!https) riskSignals.push('الرابط لا يستخدم HTTPS.');
  if (net.isIP(host)) riskSignals.push('الرابط يشير إلى عنوان IP مباشرة بدلًا من اسم نطاق.');
  if (host.startsWith('xn--') || host.includes('.xn--')) riskSignals.push('اسم النطاق يحتوي على رموز مشفّرة (Punycode) قد تحاكي أحرفًا عربية أو لاتينية.');
  if (SHORTENERS.has(host)) riskSignals.push('الرابط يستخدم خدمة اختصار روابط تخفي العنوان النهائي.');
  const tld = host.split('.').pop() || '';
  if (SUSPICIOUS_TLDS.has(tld)) notes.push(`الامتداد .${tld} شائع في المواقع غير الرسمية، وهذا مؤشر يستدعي التحقق لا دليل قاطع.`);

  let officialMatch: TrustedSourceRef | null = null;
  let lookedLikeOfficial: string | null = null;
  for (const t of trusted) {
    const d = t.domain.toLowerCase();
    if (matchesTrusted(host, d)) {
      officialMatch = t;
      continue;
    }
    const overlapsName = host.includes(d) && host !== d && !host.endsWith(`.${d}`);
    const baseHost = host.replace(/^www\./, '');
    const baseD = d.replace(/^www\./, '');
    const closeTypo = baseHost.length >= baseD.length - 2 && baseHost.length <= baseD.length + 4 && levenshtein(baseHost, baseD) <= 2;
    const sameCoreDifferentTld = baseHost.split('.')[0] === baseD.split('.')[0] && baseHost !== baseD;
    if (overlapsName || closeTypo || sameCoreDifferentTld) {
      lookedLikeOfficial = d;
      riskSignals.push(`اسم النطاق يشبه نطاق «${t.name}» الرسمي (${d}) لكنه مختلف عنه.`);
      break;
    }
  }
  if (officialMatch) notes.push(`النطاق يطابق النطاق الرسمي المسجل في قائمة المصادر الموثوقة: ${officialMatch.name}.`);
  else if (!lookedLikeOfficial && OFFICIAL_TLDS.some((s) => host.endsWith(s))) notes.push('النطاق يتبع امتدادًا حكوميًا أو أكاديميًا، وهو مؤشر مساعد لا يغني عن التحقق من الجهة.');

  let reachable: boolean | null = null;
  if (fetched) {
    reachable = fetched.ok;
    if (fetched.redirects > 0) {
      try {
        const finalHost = new URL(fetched.finalUrl).hostname.toLowerCase();
        notes.push(`تم تحويل الرابط ${fetched.redirects} مرة إلى: ${finalHost}`);
        if (finalHost.replace(/^www\./, '') !== host.replace(/^www\./, '')) {
          riskSignals.push('الرابط ينتهي إلى نطاق مختلف عن النطاق الظاهر في الإعلان.');
        }
      } catch {
        /* تجاهل */
      }
    }
    if (!fetched.ok && fetched.error) notes.push(fetched.error);
  }

  let status: LinkCheck['status'] = 'ok';
  if (riskSignals.length > 0) status = 'warning';
  else if (fetched && !fetched.ok) status = 'unreachable';

  const finalUrl = fetched?.ok ? fetched.finalUrl : null;
  const pageType: LinkPageType = pageInfo?.pageType || classifyLinkPage(finalUrl || rawUrl, trusted, pageInfo?.title || '', pageInfo?.text || '');
  let pageStatus: LinkPageStatus = 'not_checked';
  if (fetched) {
    if (!fetched.ok) pageStatus = 'unavailable';
    else if (pageInfo?.loginRequired) pageStatus = 'login_required';
    else if (pageInfo?.dynamicContent) pageStatus = 'dynamic_content';
    else if (pageInfo?.matchedOpportunity === false) pageStatus = 'mismatch';
    else if (fetched.redirects > 0) pageStatus = 'redirected';
    else pageStatus = 'available';
  }
  if (pageInfo?.loginRequired && pageStatus !== 'login_required') pageStatus = 'login_required';
  if (pageStatus === 'login_required') notes.push('الصفحة تبدو بحاجة إلى تسجيل دخول؛ لم نتجاوز أي جدار دخول.');
  if (pageStatus === 'dynamic_content') notes.push('محتوى الصفحة يبدو ديناميكيًا أو قصيرًا جدًا؛ قد لا يظهر النص الكامل عند الجلب.');
  if (pageStatus === 'mismatch') notes.push('محتوى الصفحة لا يتطابق مع تفاصيل الفرصة في الإعلان؛ لا نستنتج أنها مزيفة، لكنها لا تثبت الادعاء.');
  if (pageType === 'official_organization' && fetched?.ok) notes.push('الصفحة تابعة للجهة لكنها تبدو صفحة عامة؛ كون النطاق رسميًا لا يثبت تفاصيل الإعلان.');

  return {
    url: rawUrl, domain: host, valid: true, https, reachable, finalUrl: fetched?.finalUrl ?? null, redirects: fetched?.redirects ?? 0,
    notes, riskSignals, lookedLikeOfficial, status,
    pageType, pageStatus, pageTitle: pageInfo?.title ?? null, matchedOpportunity: pageInfo?.matchedOpportunity ?? null,
  };
}

export function tierForDomain(host: string, trusted: TrustedSourceRef[]): 'A' | 'B' | 'C' | 'D' {
  const h = host.toLowerCase();
  for (const t of trusted) {
    if (matchesTrusted(h, t.domain.toLowerCase())) {
      if (t.category.includes('حكومية') || t.category.includes('رسمية')) return 'A';
      if (t.category.includes('دولية') || t.category.includes('أكاديمية')) return 'B';
      return 'C';
    }
  }
  if (OFFICIAL_TLDS.some((s) => h.endsWith(s))) return 'B';
  return 'D';
}
