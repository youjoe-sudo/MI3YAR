// مزودو البحث على الويب — يعملون على الخادم فقط
import { config } from '../config/env.js';

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchProvider {
  name: string;
  search(query: string): Promise<SearchResult[]>;
}

export type SearchErrorKind = 'timeout' | 'rate_limited' | 'http_error' | 'network' | 'invalid_response';

export class SearchProviderError extends Error {
  constructor(public kind: SearchErrorKind, message: string, public status?: number) {
    super(message);
  }
}

async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    if ((e as { name?: string })?.name === 'AbortError') throw new SearchProviderError('timeout', 'انتهت مهلة مزود البحث.');
    throw new SearchProviderError('network', 'تعذر الاتصال بمزود البحث.');
  } finally {
    clearTimeout(timer);
  }
}

async function readResults(res: Response, provider: string): Promise<unknown> {
  if (res.status === 429) {
    console.warn(`[search] ${provider} أعاد HTTP 429.`);
    throw new SearchProviderError('rate_limited', 'مزود البحث حدّ من الطلبات مؤقتًا (429).', 429);
  }
  if (!res.ok) {
    console.warn(`[search] ${provider} أعاد HTTP ${res.status}.`);
    throw new SearchProviderError('http_error', `مزود البحث غير متاح حاليًا (HTTP ${res.status}).`, res.status);
  }
  try {
    return await res.json();
  } catch {
    throw new SearchProviderError('invalid_response', 'أعاد مزود البحث استجابة غير صالحة.');
  }
}

class TavilySearch implements SearchProvider {
  name = 'tavily';
  constructor(private key: string) {}
  async search(query: string): Promise<SearchResult[]> {
    const res = await fetchWithTimeout(
      'https://api.tavily.com/search',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.key}` },
        body: JSON.stringify({ query, max_results: 5, search_depth: 'basic' }),
      },
      15_000,
    );
    const data = (await readResults(res, this.name)) as { results?: Array<{ title?: string; url?: string; content?: string }> };
    return (data.results || [])
      .filter((r) => r.url)
      .map((r) => ({ title: r.title || '', url: r.url as string, snippet: (r.content || '').slice(0, 300) }));
  }
}

class SerperSearch implements SearchProvider {
  name = 'serper';
  constructor(private key: string) {}
  async search(query: string): Promise<SearchResult[]> {
    const res = await fetchWithTimeout(
      'https://google.serper.dev/search',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-KEY': this.key },
        body: JSON.stringify({ q: query, num: 5 }),
      },
      15_000,
    );
    const data = (await readResults(res, this.name)) as { organic?: Array<{ title?: string; link?: string; snippet?: string }> };
    return (data.organic || [])
      .filter((r) => r.link)
      .map((r) => ({ title: r.title || '', url: r.link as string, snippet: (r.snippet || '').slice(0, 300) }));
  }
}

export function getSearchProvider(): SearchProvider | null {
  if (!config.searchApiKey || !config.searchProvider) return null;
  if (config.searchProvider === 'tavily') return new TavilySearch(config.searchApiKey);
  if (config.searchProvider === 'serper') return new SerperSearch(config.searchApiKey);
  return null;
}
