// مزود نموذج اللغة (OpenRouter / متوافق مع OpenAI) — للاستخراج والصياغة فقط وليس كمصدر أدلة.
// الاختيار كله من متغيرات البيئة: AI_PROVIDER, AI_API_KEY, AI_BASE_URL, AI_MODEL, AI_TIMEOUT_MS, AI_MAX_RETRIES.
import { config } from '../config/env.js';

const SUPPORTED_PROVIDERS = new Set(['openrouter', 'openai', 'openai-compatible']);

export type LlmErrorKind = 'not_configured' | 'timeout' | 'rate_limited' | 'http_error' | 'network' | 'invalid_response';

export interface LlmJsonResult<T> {
  data: T | null;
  error: LlmErrorKind | null;
  /** رسالة عربية قصيرة صالحة للعرض في حدود التقرير (لا تحتوي أي تفاصيل سرية) */
  message: string | null;
}

let warnedUnsupported = false;

export function isLlmConfigured(): boolean {
  return Boolean(config.aiApiKey) && SUPPORTED_PROVIDERS.has(config.aiProvider);
}

export function hasLlm(): boolean {
  if (config.aiApiKey && !SUPPORTED_PROVIDERS.has(config.aiProvider) && !warnedUnsupported) {
    warnedUnsupported = true;
    console.warn('[llm] AI_PROVIDER غير مدعوم. القيم المدعومة: openrouter, openai, openai-compatible. تم تعطيل مزود النموذج.');
  }
  return isLlmConfigured();
}

export function llmInfo(): { provider: string | null; model: string | null } {
  return hasLlm() ? { provider: config.aiProvider, model: config.aiModel } : { provider: null, model: null };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// استخراج JSON من رد النموذج حتى لو غلّفه بأسوار كود أو نص إضافي
function parseJsonLoose<T>(content: string): T | null {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    /* نحاول استخراج أول كائن JSON */
  }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

function retryDelayMs(res: Response | null, attempt: number): number {
  const retryAfter = res?.headers.get('retry-after');
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (Number.isFinite(secs) && secs >= 0) return Math.min(secs * 1000, 5000);
  }
  return Math.min(500 * attempt, 3000);
}

export async function llmJsonDetailed<T>(systemPrompt: string, userPrompt: string, timeoutMs = config.aiTimeoutMs): Promise<LlmJsonResult<T>> {
  if (!hasLlm()) return { data: null, error: 'not_configured', message: null };

  const url = `${config.aiBaseUrl}/chat/completions`;
  const isOpenRouter = config.aiProvider === 'openrouter';
  const maxAttempts = 1 + config.aiMaxRetries;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res: Response | null = null;
    try {
      res = await fetch(url, {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.aiApiKey}`,
          ...(isOpenRouter ? { 'HTTP-Referer': config.appUrl, 'X-Title': 'MIYAR' } : {}),
        },
        body: JSON.stringify({
          model: config.aiModel,
          temperature: 0.1,
          // بعض موديلات OpenRouter لا تدعم response_format؛ نعتمد على تعليمات JSON في الـprompt ونحلل الناتج بأمان
          ...(isOpenRouter ? {} : { response_format: { type: 'json_object' } }),
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });

      if (res.status === 429 || res.status >= 500) {
        console.warn(`[llm] ${config.aiProvider}/${config.aiModel} أعاد HTTP ${res.status} (محاولة ${attempt}/${maxAttempts}).`);
        if (attempt < maxAttempts) {
          await sleep(retryDelayMs(res, attempt));
          continue;
        }
        if (res.status === 429) {
          return { data: null, error: 'rate_limited', message: 'مزود نموذج اللغة حدّ من الطلبات مؤقتًا (429).' };
        }
        return { data: null, error: 'http_error', message: `مزود نموذج اللغة غير متاح حاليًا (HTTP ${res.status}).` };
      }
      if (!res.ok) {
        console.warn(`[llm] ${config.aiProvider}/${config.aiModel} أعاد HTTP ${res.status}.`);
        return { data: null, error: 'http_error', message: `رفض مزود نموذج اللغة الطلب (HTTP ${res.status}).` };
      }

      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = data.choices?.[0]?.message?.content;
      if (!content) return { data: null, error: 'invalid_response', message: 'أعاد مزود نموذج اللغة استجابة فارغة.' };
      const parsed = parseJsonLoose<T>(content);
      if (parsed === null) return { data: null, error: 'invalid_response', message: 'استجابة نموذج اللغة ليست JSON صالحًا.' };
      return { data: parsed, error: null, message: null };
    } catch (e) {
      const aborted = (e as { name?: string })?.name === 'AbortError';
      if (aborted) {
        console.warn(`[llm] انتهت المهلة (${timeoutMs}ms) لمزود ${config.aiProvider}.`);
        return { data: null, error: 'timeout', message: 'انتهت مهلة نموذج اللغة.' };
      }
      console.warn(`[llm] تعذر الاتصال بمزود ${config.aiProvider}: ${e instanceof Error ? e.message : 'خطأ شبكة'}`);
      if (attempt < maxAttempts) {
        await sleep(retryDelayMs(null, attempt));
        continue;
      }
      return { data: null, error: 'network', message: 'تعذر الاتصال بمزود نموذج اللغة.' };
    } finally {
      clearTimeout(timer);
    }
  }
  return { data: null, error: 'network', message: 'تعذر الاتصال بمزود نموذج اللغة.' };
}

export async function llmJson<T>(systemPrompt: string, userPrompt: string, timeoutMs = config.aiTimeoutMs): Promise<T | null> {
  const r = await llmJsonDetailed<T>(systemPrompt, userPrompt, timeoutMs);
  return r.data;
}
