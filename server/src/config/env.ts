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
  aiMaxRetries: Math.min(int(process.env.AI_MAX_RETRIES, 1), 3),

  searchProvider: (process.env.SEARCH_PROVIDER || '').trim().toLowerCase(),
  searchApiKey: (process.env.SEARCH_API_KEY || '').trim(),
} as const;

export type AppConfig = typeof config;
