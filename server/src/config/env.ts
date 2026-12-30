// تحميل متغيرات البيئة من ملف .env (إن وُجد) دون طباعة أي قيم سرية
try {
  process.loadEnvFile();
} catch {
  /* لا يوجد ملف .env — نعتمد على متغيرات البيئة الممررة */
}

function bool(v: string | undefined, fallback: boolean) {
  if (v === undefined || v === '') return fallback;
  return v === '1' || v.toLowerCase() === 'true';
}

function int(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function nonNegInt(v: string | undefined, fallback: number): number {
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

// رابط اتصال PostgreSQL صالح فقط إذا بدأ بـ postgres:// أو postgresql://
export function isPostgresUrl(v: string | undefined): boolean {
  return /^postgres(ql)?:\/\//i.test((v || '').trim());
}

const rawDatabaseUrl = (process.env.DATABASE_URL || '').trim();
const rawDatabasePoolUrl = (process.env.DATABASE_POOL_URL || '').trim();

// الأولوية: DATABASE_POOL_URL ثم DATABASE_URL. أي قيمة ليست رابط PostgreSQL تُتجاهل.
export const databaseSelection: { url: string; source: 'pool' | 'direct' | 'none'; ignoredInvalid: boolean } = (() => {
  const ignoredInvalid =
    (Boolean(rawDatabasePoolUrl) && !isPostgresUrl(rawDatabasePoolUrl)) ||
    (Boolean(rawDatabaseUrl) && !isPostgresUrl(rawDatabaseUrl));
  if (isPostgresUrl(rawDatabasePoolUrl)) return { url: rawDatabasePoolUrl, source: 'pool' as const, ignoredInvalid };
  if (isPostgresUrl(rawDatabaseUrl)) return { url: rawDatabaseUrl, source: 'direct' as const, ignoredInvalid };
  return { url: '', source: 'none' as const, ignoredInvalid };
})();

const aiProviderRaw = (process.env.AI_PROVIDER || process.env.LLM_PROVIDER || '').trim().toLowerCase();
const aiApiKey = (process.env.AI_API_KEY || process.env.LLM_API_KEY || '').trim();
// المزود الافتراضي عند وجود مفتاح دون تحديد: openrouter إذا كان الرابط هو رابط OpenRouter
const rawAiBaseUrl = (process.env.AI_BASE_URL || process.env.LLM_BASE_URL || '').trim();
const aiProvider = aiProviderRaw || (Boolean(aiApiKey) ? (rawAiBaseUrl.includes('openrouter.ai') ? 'openrouter' : 'openai') : '');

function defaultBaseUrl(provider: string): string {
  if (provider === 'openrouter') return 'https://openrouter.ai/api/v1';
  return 'https://api.openai.com/v1';
}

// ---------- مزودات البحث المتعددة (كلها اختيارية) ----------
export type SearchProviderName = 'tavily' | 'brave' | 'serper' | 'bing' | 'google_cse';

const SEARCH_PROVIDER_NAMES: SearchProviderName[] = ['tavily', 'brave', 'serper', 'bing', 'google_cse'];
const legacyProvider = (process.env.SEARCH_PROVIDER || '').trim().toLowerCase();
const legacyKey = (process.env.SEARCH_API_KEY || '').trim();

function envKey(...names: string[]): string {
  for (const n of names) {
    const v = (process.env[n] || '').trim();
    if (v) return v;
  }
  return '';
}

const searchKeys: Record<SearchProviderName, string> = {
  tavily: envKey('TAVILY_API_KEY') || (legacyProvider === 'tavily' ? legacyKey : ''),
  brave: envKey('BRAVE_API_KEY'),
  serper: envKey('SERPER_API_KEY') || (legacyProvider === 'serper' ? legacyKey : ''),
  bing: envKey('BING_API_KEY', 'BING_SEARCH_API_KEY'),
  google_cse: envKey('GOOGLE_CSE_API_KEY', 'GOOGLE_API_KEY'),
};
const googleCx = (process.env.GOOGLE_CSE_CX || process.env.GOOGLE_CSE_ID || '').trim();

function hasSearchCredentials(name: SearchProviderName): boolean {
  if (name === 'google_cse') return Boolean(searchKeys.google_cse && googleCx);
  return Boolean(searchKeys[name]);
}

const requestedRaw = (process.env.SEARCH_PROVIDERS || '').trim().toLowerCase();
const requestedList: string[] = requestedRaw
  ? requestedRaw.split(',').map((x) => x.trim()).filter(Boolean)
  : legacyProvider && legacyProvider !== 'none'
    ? [legacyProvider]
    : [];

let activeSearchProviders: SearchProviderName[];
if (requestedRaw === 'none' || legacyProvider === 'none') {
  activeSearchProviders = [];
} else if (requestedList.length) {
  activeSearchProviders = SEARCH_PROVIDER_NAMES.filter((n) => requestedList.includes(n) && hasSearchCredentials(n));
} else {
  // دون تحديد صريح: يُفعَّل تلقائيًا كل مزود وُضع له مفتاح
  activeSearchProviders = SEARCH_PROVIDER_NAMES.filter((n) => hasSearchCredentials(n));
}

const searchMaxQueries = Math.min(int(process.env.SEARCH_MAX_QUERIES, 10), 20);
const searchProvidersPerQueryDefault = activeSearchProviders.length > 1 ? 2 : 1;
const searchProvidersPerQuery = Math.min(
  int(process.env.SEARCH_PROVIDERS_PER_QUERY, searchProvidersPerQueryDefault),
  Math.max(1, activeSearchProviders.length || 1),
);

export const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: int(process.env.API_PORT || process.env.PORT, 8787),
  appUrl: (process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, ''),
  trustProxy: (() => {
    const v = (process.env.TRUST_PROXY ?? '1').trim();
    if (v === '' || v === '0' || v.toLowerCase() === 'false') return 0;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : 1;
  })(),

  // قاعدة البيانات: Supabase PostgreSQL عبر DATABASE_POOL_URL أو DATABASE_URL، أو PGlite محلية للتطوير عند غيابها
  databaseUrl: databaseSelection.url,
  databaseSource: databaseSelection.source,
  databaseIgnoredInvalid: databaseSelection.ignoredInvalid,
  databasePoolMax: int(process.env.DATABASE_POOL_MAX, 10),
  localDbPath: process.env.LOCAL_DB_PATH || './data/pglite',

  sessionSecret: process.env.SESSION_SECRET || '',
  cookieSecure: bool(process.env.COOKIE_SECURE, process.env.NODE_ENV === 'production'),

  adminEmail: process.env.ADMIN_EMAIL || '',
  adminPassword: process.env.ADMIN_PASSWORD || '',

  // مزودات الذكاء الاصطناعي والبحث (اختيارية) — الاختيار كله من متغيرات البيئة دون تعديل الكود
  aiProvider,
  aiApiKey,
  aiBaseUrl: (rawAiBaseUrl || defaultBaseUrl(aiProvider)).replace(/\/+$/, ''),
  aiModel: (process.env.AI_MODEL || process.env.LLM_MODEL || 'gpt-4o-mini').trim(),
  aiTimeoutMs: int(process.env.AI_TIMEOUT_MS, 25_000),
  aiMaxRetries: Math.min(nonNegInt(process.env.AI_MAX_RETRIES, 1), 3),

  // توافق خلفي: أول مزود نشط
  searchProvider: activeSearchProviders[0] || '',
  searchApiKey: activeSearchProviders[0] ? searchKeys[activeSearchProviders[0]] : '',

  // مزودات البحث المتعددة
  searchProviders: activeSearchProviders,
  searchKeys,
  googleCseCx: googleCx,
  searchEndpoints: {
    tavily: (process.env.TAVILY_SEARCH_ENDPOINT || 'https://api.tavily.com/search').trim(),
    brave: (process.env.BRAVE_SEARCH_ENDPOINT || 'https://api.search.brave.com/res/v1/web/search').trim(),
    serper: (process.env.SERPER_SEARCH_ENDPOINT || 'https://google.serper.dev/search').trim(),
    bing: (process.env.BING_SEARCH_ENDPOINT || 'https://api.bing.microsoft.com/v7.0/search').trim(),
    google_cse: (process.env.GOOGLE_CSE_ENDPOINT || 'https://www.googleapis.com/customsearch/v1').trim(),
  },

  // حدود البحث والأداء (قابلة للتعديل من البيئة)
  search: {
    maxQueries: searchMaxQueries,
    resultsPerProvider: Math.min(int(process.env.SEARCH_RESULTS_PER_PROVIDER, 5), 10),
    providersPerQuery: searchProvidersPerQuery,
    maxCallsPerProvider: Math.min(int(process.env.SEARCH_MAX_CALLS_PER_PROVIDER, Math.max(2, searchMaxQueries)), 20),
    maxCandidates: Math.min(int(process.env.SEARCH_MAX_CANDIDATES, 24), 60),
    maxFetchPages: Math.min(int(process.env.SEARCH_MAX_FETCH_PAGES, 16), 40),
    maxSources: Math.min(int(process.env.SEARCH_MAX_SOURCES, 15), 25),
    maxDirectUrls: Math.min(int(process.env.SEARCH_MAX_DIRECT_URLS, 8), 20),
    candidateTarget: Math.min(int(process.env.SEARCH_CANDIDATE_TARGET, 12), 30),
    maxExpansionRounds: Math.min(nonNegInt(process.env.SEARCH_MAX_EXPANSION_ROUNDS, 2), 3),
    timeoutMs: Math.min(int(process.env.SEARCH_TIMEOUT_MS, 12_000), 30_000),
    maxRetries: Math.min(nonNegInt(process.env.SEARCH_MAX_RETRIES, 1), 2),
    searchCacheTtlMs: Math.max(int(process.env.SEARCH_CACHE_TTL_MS, 10 * 60_000), 0),
    pageCacheTtlMs: Math.max(int(process.env.PAGE_CACHE_TTL_MS, 15 * 60_000), 0),
    queryConcurrency: Math.min(int(process.env.SEARCH_QUERY_CONCURRENCY, 3), 5),
    fetchConcurrency: Math.min(int(process.env.SEARCH_FETCH_CONCURRENCY, 4), 8),
    totalTimeoutMs: Math.min(int(process.env.VERIFY_TOTAL_TIMEOUT_MS, 65_000), 180_000),
    pageTimeoutMs: Math.min(int(process.env.PAGE_FETCH_TIMEOUT_MS, 5_000), 20_000),
  },
} as const;

export type AppConfig = typeof config;
export { SEARCH_PROVIDER_NAMES };
