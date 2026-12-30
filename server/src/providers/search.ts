// مزودو البحث على الويب — واجهة موحدة، كل مزود مستقل ويعمل على الخادم فقط.
// لا تُطبع المفاتيح أو عناوين الطلبات الكاملة (بعض المزودات تضع المفتاح في query string).
import { config, type SearchProviderName } from '../config/env.js';

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  provider: string;
  domain: string;
  publishedAt?: string | null;
}

export interface SearchOptions {
  maxResults?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface SearchProvider {
  readonly name: string;
  search(query: string, opts?: SearchOptions): Promise<SearchResult[]>;
}

export type SearchErrorKind = 'timeout' | 'rate_limited' | 'http_error' | 'network' | 'invalid_response' | 'cancelled';

export class SearchProviderError extends Error {
  constructor(public kind: SearchErrorKind, message: string, public status?: number) {
    super(message);
    this.name = 'SearchProviderError';
  }
}

export function domainOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

// توحيد الرابط لاكتشاف التكرار بين المزودات: إزالة Fragment ومعاملات التتبع فقط
export function canonicalizeUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    u.hash = '';
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    if ((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443')) u.port = '';
    const remove = new Set(['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid', 'msclkid', 'mc_cid', 'mc_eid', 'ref', 'ref_src']);
    for (const k of Array.from(u.searchParams.keys())) {
      if (remove.has(k.toLowerCase()) || k.toLowerCase().startsWith('utm_')) u.searchParams.delete(k);
    }
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
    // ترتيب ثابت للمعاملات الباقية
    u.searchParams.sort();
    return u.toString();
  } catch {
    return '';
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new SearchProviderError('cancelled', 'أُلغي البحث.'));
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new SearchProviderError('cancelled', 'أُلغي البحث.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchOnce(url: string, init: RequestInit, timeoutMs: number, external?: AbortSignal): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onExternal = () => ctrl.abort();
  if (external) {
    if (external.aborted) {
      clearTimeout(timer);
      throw new SearchProviderError('cancelled', 'أُلغي البحث.');
    }
    external.addEventListener('abort', onExternal, { once: true });
  }
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    if (external?.aborted) throw new SearchProviderError('cancelled', 'أُلغي البحث.');
    if ((e as { name?: string })?.name === 'AbortError') throw new SearchProviderError('timeout', 'انتهت مهلة مزود البحث.');
    throw new SearchProviderError('network', 'تعذر الاتصال بمزود البحث.');
  } finally {
    clearTimeout(timer);
    external?.removeEventListener('abort', onExternal);
  }
}

function retryDelayMs(res: Response | null, attempt: number): number {
  const retryAfter = res?.headers.get('retry-after');
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (Number.isFinite(secs) && secs >= 0) return Math.min(secs * 1000, 2000);
  }
  return Math.min(300 * attempt, 1500);
}

async function fetchJsonWithRetry(
  provider: string,
  url: string,
  init: RequestInit,
  opts: SearchOptions | undefined,
): Promise<unknown> {
  const timeoutMs = opts?.timeoutMs ?? config.search.timeoutMs;
  const maxAttempts = 1 + config.search.maxRetries;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let res: Response | null = null;
    try {
      res = await fetchOnce(url, init, timeoutMs, opts?.signal);
      if (res.status === 429) {
        console.warn(`[search] ${provider} أعاد HTTP 429 (محاولة ${attempt}/${maxAttempts}).`);
        if (attempt < maxAttempts) {
          await sleep(retryDelayMs(res, attempt), opts?.signal);
          continue;
        }
        throw new SearchProviderError('rate_limited', 'مزود البحث حدّ من الطلبات مؤقتًا (429).', 429);
      }
      if (res.status >= 500) {
        console.warn(`[search] ${provider} أعاد HTTP ${res.status} (محاولة ${attempt}/${maxAttempts}).`);
        if (attempt < maxAttempts) {
          await sleep(retryDelayMs(res, attempt), opts?.signal);
          continue;
        }
        throw new SearchProviderError('http_error', `مزود البحث غير متاح حاليًا (HTTP ${res.status}).`, res.status);
      }
      if (!res.ok) {
        console.warn(`[search] ${provider} أعاد HTTP ${res.status}.`);
        throw new SearchProviderError('http_error', `رفض مزود البحث الطلب (HTTP ${res.status}).`, res.status);
      }
      try {
        return await res.json();
      } catch {
        throw new SearchProviderError('invalid_response', 'أعاد مزود البحث استجابة غير صالحة.');
      }
    } catch (e) {
      const err = e instanceof SearchProviderError ? e : new SearchProviderError('network', 'تعذر الاتصال بمزود البحث.');
      if (err.kind === 'cancelled' || err.kind === 'invalid_response' || err.kind === 'rate_limited' || err.kind === 'http_error') throw err;
      if (attempt < maxAttempts) {
        await sleep(retryDelayMs(null, attempt), opts?.signal);
        continue;
      }
      throw err;
    }
  }
  throw new SearchProviderError('network', 'تعذر الاتصال بمزود البحث.');
}

function normalizeResults(provider: string, rows: Array<{ title?: string; url?: string; snippet?: string; publishedAt?: string | null }>): SearchResult[] {
  const out: SearchResult[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r.url) continue;
    const canonical = canonicalizeUrl(r.url);
    if (!canonical || seen.has(canonical)) continue;
    seen.add(canonical);
    out.push({
      title: String(r.title || '').trim().slice(0, 250),
      url: canonical,
      snippet: String(r.snippet || '').replace(/\s+/g, ' ').trim().slice(0, 500),
      provider,
      domain: domainOf(canonical),
      publishedAt: r.publishedAt || null,
    });
  }
  return out;
}

export interface ProviderInit {
  key: string;
  endpoint?: string;
  cx?: string;
}

class TavilySearch implements SearchProvider {
  readonly name = 'tavily';
  private endpoint: string;
  constructor(private init: ProviderInit) {
    this.endpoint = init.endpoint || config.searchEndpoints.tavily;
  }
  async search(query: string, opts?: SearchOptions): Promise<SearchResult[]> {
    const max = opts?.maxResults ?? config.search.resultsPerProvider;
    const data = (await fetchJsonWithRetry(
      this.name,
      this.endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.init.key}` },
        body: JSON.stringify({ query, max_results: max, search_depth: 'basic' }),
      },
      opts,
    )) as { results?: Array<{ title?: string; url?: string; content?: string; published_date?: string }> };
    return normalizeResults(
      this.name,
      (data.results || []).map((r) => ({ title: r.title, url: r.url, snippet: r.content, publishedAt: r.published_date || null })),
    ).slice(0, max);
  }
}

class BraveSearch implements SearchProvider {
  readonly name = 'brave';
  private endpoint: string;
  constructor(private init: ProviderInit) {
    this.endpoint = init.endpoint || config.searchEndpoints.brave;
  }
  async search(query: string, opts?: SearchOptions): Promise<SearchResult[]> {
    const max = opts?.maxResults ?? config.search.resultsPerProvider;
    const u = new URL(this.endpoint);
    u.searchParams.set('q', query);
    u.searchParams.set('count', String(Math.min(max, 20)));
    const data = (await fetchJsonWithRetry(
      this.name,
      u.toString(),
      {
        method: 'GET',
        headers: { Accept: 'application/json', 'X-Subscription-Token': this.init.key },
      },
      opts,
    )) as { web?: { results?: Array<{ title?: string; url?: string; description?: string; age?: string; page_age?: string }> } };
    return normalizeResults(
      this.name,
      (data.web?.results || []).map((r) => ({ title: r.title, url: r.url, snippet: r.description, publishedAt: r.page_age || null })),
    ).slice(0, max);
  }
}

class SerperSearch implements SearchProvider {
  readonly name = 'serper';
  private endpoint: string;
  constructor(private init: ProviderInit) {
    this.endpoint = init.endpoint || config.searchEndpoints.serper;
  }
  async search(query: string, opts?: SearchOptions): Promise<SearchResult[]> {
    const max = opts?.maxResults ?? config.search.resultsPerProvider;
    const data = (await fetchJsonWithRetry(
      this.name,
      this.endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-KEY': this.init.key },
        body: JSON.stringify({ q: query, num: max }),
      },
      opts,
    )) as { organic?: Array<{ title?: string; link?: string; snippet?: string; date?: string }> };
    return normalizeResults(
      this.name,
      (data.organic || []).map((r) => ({ title: r.title, url: r.link, snippet: r.snippet, publishedAt: r.date || null })),
    ).slice(0, max);
  }
}

class BingSearch implements SearchProvider {
  readonly name = 'bing';
  private endpoint: string;
  constructor(private init: ProviderInit) {
    this.endpoint = init.endpoint || config.searchEndpoints.bing;
  }
  async search(query: string, opts?: SearchOptions): Promise<SearchResult[]> {
    const max = opts?.maxResults ?? config.search.resultsPerProvider;
    const u = new URL(this.endpoint);
    u.searchParams.set('q', query);
    u.searchParams.set('count', String(Math.min(max, 10)));
    const data = (await fetchJsonWithRetry(
      this.name,
      u.toString(),
      {
        method: 'GET',
        headers: { Accept: 'application/json', 'Ocp-Apim-Subscription-Key': this.init.key },
      },
      opts,
    )) as { webPages?: { value?: Array<{ name?: string; url?: string; snippet?: string; datePublished?: string; dateLastCrawled?: string }> } };
    return normalizeResults(
      this.name,
      (data.webPages?.value || []).map((r) => ({ title: r.name, url: r.url, snippet: r.snippet, publishedAt: r.datePublished || r.dateLastCrawled || null })),
    ).slice(0, max);
  }
}

class GoogleCseSearch implements SearchProvider {
  readonly name = 'google_cse';
  private endpoint: string;
  constructor(private init: ProviderInit) {
    this.endpoint = init.endpoint || config.searchEndpoints.google_cse;
  }
  async search(query: string, opts?: SearchOptions): Promise<SearchResult[]> {
    const max = opts?.maxResults ?? config.search.resultsPerProvider;
    const u = new URL(this.endpoint);
    u.searchParams.set('key', this.init.key);
    u.searchParams.set('cx', this.init.cx || config.googleCseCx);
    u.searchParams.set('q', query);
    u.searchParams.set('num', String(Math.min(max, 10)));
    const data = (await fetchJsonWithRetry(
      this.name,
      u.toString(),
      { method: 'GET', headers: { Accept: 'application/json' } },
      opts,
    )) as { items?: Array<{ title?: string; link?: string; snippet?: string }> };
    return normalizeResults(
      this.name,
      (data.items || []).map((r) => ({ title: r.title, url: r.link, snippet: r.snippet })),
    ).slice(0, max);
  }
}

export function createSearchProviders(): SearchProvider[] {
  const list: SearchProvider[] = [];
  for (const name of config.searchProviders) {
    const key = config.searchKeys[name as SearchProviderName];
    if (!key) continue;
    if (name === 'tavily') list.push(new TavilySearch({ key, endpoint: config.searchEndpoints.tavily }));
    else if (name === 'brave') list.push(new BraveSearch({ key, endpoint: config.searchEndpoints.brave }));
    else if (name === 'serper') list.push(new SerperSearch({ key, endpoint: config.searchEndpoints.serper }));
    else if (name === 'bing') list.push(new BingSearch({ key, endpoint: config.searchEndpoints.bing }));
    else if (name === 'google_cse' && config.googleCseCx) list.push(new GoogleCseSearch({ key, endpoint: config.searchEndpoints.google_cse, cx: config.googleCseCx }));
  }
  return list;
}

// توافق خلفي مع الكود القديم: أول مزود نشط
export function getSearchProvider(): SearchProvider | null {
  return createSearchProviders()[0] ?? null;
}

export function getSearchProviders(): SearchProvider[] {
  return createSearchProviders();
}

export { TavilySearch, BraveSearch, SerperSearch, BingSearch, GoogleCseSearch };
