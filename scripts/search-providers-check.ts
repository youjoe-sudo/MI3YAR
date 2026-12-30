// اختبار واجهات مزودات البحث الخمسة عبر خادم HTTP وهمي محلي (لا يتصل بأي مزود حقيقي ولا يحتاج مفاتيح).
// يتحقق من: شكل الطلب والمصادقة، تطبيع النتائج، إزالة التكرار، ومعالجة 429 و5xx والمهلة وJSON غير الصالح.
// التشغيل: npx tsx scripts/search-providers-check.ts
import http from 'node:http';

process.env.SEARCH_PROVIDERS = 'none';
process.env.SEARCH_PROVIDER = '';
process.env.TAVILY_API_KEY = '';
process.env.BRAVE_API_KEY = '';
process.env.SERPER_API_KEY = '';
process.env.BING_API_KEY = '';
process.env.GOOGLE_CSE_API_KEY = '';
process.env.GOOGLE_CSE_CX = '';
process.env.AI_API_KEY = '';
process.env.AI_PROVIDER = '';
process.env.SEARCH_MAX_RETRIES = '1';
process.env.SEARCH_TIMEOUT_MS = '350';

const { TavilySearch, BraveSearch, SerperSearch, BingSearch, GoogleCseSearch, SearchProviderError } = await import('../server/src/providers/search.js');

let pass = 0;
let fail = 0;
const failures: string[] = [];
function check(name: string, cond: boolean, extra = '') {
  if (cond) {
    pass++;
    console.log(`PASS ${name}`);
  } else {
    fail++;
    failures.push(name);
    console.log(`FAIL ${name}${extra ? ` | ${extra}` : ''}`);
  }
}

const hits: Record<string, number> = {};
const server = http.createServer((req, res) => {
  const u = new URL(req.url || '/', 'http://127.0.0.1');
  const parts = u.pathname.split('/').filter(Boolean);
  const provider = parts[0] || 'unknown';
  const scenario = parts[1] || 'ok';
  const key = `${provider}:${scenario}`;
  hits[key] = (hits[key] || 0) + 1;

  if (scenario === 'timeout') return; // لا نرد أبدًا
  if (scenario === 'rate') {
    res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '0' });
    return res.end(JSON.stringify({ error: 'rate limited' }));
  }
  if (scenario === 'server') {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'unavailable' }));
  }
  if (scenario === 'badjson') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end('not-json');
  }

  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    let body: Record<string, unknown> = {};
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { /* GET */ }
    const authOk =
      provider === 'tavily'
        ? req.headers.authorization === 'Bearer test-key' && typeof body.query === 'string'
        : provider === 'brave'
          ? req.headers['x-subscription-token'] === 'test-key' && typeof u.searchParams.get('q') === 'string'
          : provider === 'serper'
            ? req.headers['x-api-key'] === 'test-key' && typeof body.q === 'string'
            : provider === 'bing'
              ? req.headers['ocp-apim-subscription-key'] === 'test-key' && typeof u.searchParams.get('q') === 'string'
              : u.searchParams.get('key') === 'test-key' && u.searchParams.get('cx') === 'test-cx' && typeof u.searchParams.get('q') === 'string';
    if (!authOk) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'bad auth/request' }));
    }
    const url = `https://example.org/${provider}/result?utm_source=test`;
    const urlDup = `https://www.example.org/${provider}/result/?utm_medium=test`;
    let payload: unknown;
    if (provider === 'tavily') {
      payload = { results: [{ title: 'نتيجة تجريبية', url, content: 'مقتطف تجريبي' }, { title: 'مكرر', url: urlDup, content: 'مكرر' }] };
    } else if (provider === 'brave') {
      payload = { web: { results: [{ title: 'نتيجة تجريبية', url, description: 'مقتطف تجريبي' }, { title: 'مكرر', url: urlDup, description: 'مكرر' }] } };
    } else if (provider === 'serper') {
      payload = { organic: [{ title: 'نتيجة تجريبية', link: url, snippet: 'مقتطف تجريبي' }] };
    } else if (provider === 'bing') {
      payload = { webPages: { value: [{ name: 'نتيجة تجريبية', url, snippet: 'مقتطف تجريبي', datePublished: '2026-11-01T00:00:00Z' }] } };
    } else {
      payload = { items: [{ title: 'نتيجة تجريبية', link: url, snippet: 'مقتطف تجريبي' }] };
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  });
});

await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
const port = (server.address() as { port: number }).port;
const endpoint = (provider: string, scenario = 'ok') => `http://127.0.0.1:${port}/${provider}/${scenario}`;

const providers = [
  ['tavily', new TavilySearch({ key: 'test-key', endpoint: endpoint('tavily') })],
  ['brave', new BraveSearch({ key: 'test-key', endpoint: endpoint('brave') })],
  ['serper', new SerperSearch({ key: 'test-key', endpoint: endpoint('serper') })],
  ['bing', new BingSearch({ key: 'test-key', endpoint: endpoint('bing') })],
  ['google_cse', new GoogleCseSearch({ key: 'test-key', cx: 'test-cx', endpoint: endpoint('google_cse') })],
] as const;

for (const [name, p] of providers) {
  try {
    const rows = await p.search('اختبار البحث', { maxResults: 5 });
    check(`${name}: returns normalized result`, rows.length === 1, `len=${rows.length}`);
    check(`${name}: strips tracking params and trailing slash`, rows[0]?.url === `https://example.org/${name}/result`, rows[0]?.url);
    check(`${name}: records provider and domain`, rows[0]?.provider === name && rows[0]?.domain === 'example.org', JSON.stringify(rows[0]));
  } catch (e) {
    check(`${name}: returns normalized result`, false, e instanceof Error ? e.message : String(e));
  }
}

const bad = new TavilySearch({ key: 'test-key', endpoint: endpoint('tavily', 'rate') });
try {
  await bad.search('q');
  check('search 429: throws rate_limited', false, 'no error');
} catch (e) {
  check('search 429: throws rate_limited after bounded retry', e instanceof SearchProviderError && e.kind === 'rate_limited' && hits['tavily:rate'] === 2, JSON.stringify({ kind: (e as { kind?: string }).kind, hits: hits['tavily:rate'] }));
}

const server400 = new TavilySearch({ key: 'test-key', endpoint: endpoint('tavily', 'server') });
try {
  await server400.search('q');
  check('search 5xx: throws http_error after bounded retry', false, 'no error');
} catch (e) {
  check('search 5xx: throws http_error after bounded retry', e instanceof SearchProviderError && e.kind === 'http_error' && hits['tavily:server'] === 2, JSON.stringify({ kind: (e as { kind?: string }).kind, hits: hits['tavily:server'] }));
}

const slow = new TavilySearch({ key: 'test-key', endpoint: endpoint('tavily', 'timeout') });
try {
  await slow.search('q');
  check('search timeout: throws timeout', false, 'no error');
} catch (e) {
  check('search timeout: throws timeout', e instanceof SearchProviderError && e.kind === 'timeout', JSON.stringify({ kind: (e as { kind?: string }).kind }));
}

const badJson = new TavilySearch({ key: 'test-key', endpoint: endpoint('tavily', 'badjson') });
try {
  await badJson.search('q');
  check('search invalid JSON: throws invalid_response', false, 'no error');
} catch (e) {
  check('search invalid JSON: throws invalid_response', e instanceof SearchProviderError && e.kind === 'invalid_response', JSON.stringify({ kind: (e as { kind?: string }).kind }));
}

server.close();
console.log(`\nSUMMARY pass=${pass} fail=${fail}`);
if (failures.length) console.log('FAILED:', failures.join(' | '));
process.exit(fail ? 1 : 0);
