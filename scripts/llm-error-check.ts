// اختبار معالجة أخطاء مزود النموذج (429، 5xx، timeout، JSON غير صالح، أسوار كود) عبر خادم وهمي محلي.
// التشغيل: npx tsx scripts/llm-error-check.ts <retry-then-ok|rate-limited|http-500|timeout|invalid-json|fenced-json>
import http from 'node:http';

const scenario = process.argv[2] || 'retry-then-ok';
let hits = 0;
let mode: 'retry' | '429' | '500' | 'hang' | 'badjson' | 'fenced' = 'retry';
if (scenario === 'rate-limited') mode = '429';
if (scenario === 'http-500') mode = '500';
if (scenario === 'timeout') mode = 'hang';
if (scenario === 'invalid-json') mode = 'badjson';
if (scenario === 'fenced-json') mode = 'fenced';

const mock = http.createServer((req, res) => {
  hits += 1;
  if (mode === 'hang') return; // لا نرد أبدًا لاختبار المهلة
  if (mode === '429') {
    res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '0' });
    return res.end(JSON.stringify({ error: 'rate limited' }));
  }
  if (mode === '500') {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'server error' }));
  }
  if (mode === 'retry' && hits === 1) {
    res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '0' });
    return res.end(JSON.stringify({ error: 'rate limited' }));
  }
  const content =
    mode === 'badjson'
      ? 'هذا ليس JSON'
      : mode === 'fenced'
        ? '```json\n{"claims":[{"text":"اختبار","type":"deadline","excerpt":"نص"}]}\n```'
        : '{"claims":[{"text":"اختبار","type":"deadline","excerpt":"نص"}]}';
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ choices: [{ message: { content } }] }));
});

await new Promise<void>((resolve) => mock.listen(0, '127.0.0.1', () => resolve()));
const port = (mock.address() as { port: number }).port;

process.env.AI_PROVIDER = 'openrouter';
process.env.AI_API_KEY = 'test-key-not-real';
process.env.AI_BASE_URL = `http://127.0.0.1:${port}`;
process.env.AI_MODEL = 'mock-model';
process.env.AI_MAX_RETRIES = '2';
process.env.AI_TIMEOUT_MS = scenario === 'timeout' ? '400' : '5000';

const { llmJsonDetailed } = await import('../server/src/providers/llm.js');
const result = await llmJsonDetailed<{ claims?: unknown[] }>('sys', 'user');
mock.close();

let ok = false;
let expect = '';
if (scenario === 'retry-then-ok') {
  expect = 'data != null, hits=2';
  ok = result.data !== null && hits === 2;
} else if (scenario === 'rate-limited') {
  expect = "error='rate_limited', hits=3";
  ok = result.error === 'rate_limited' && hits === 3;
} else if (scenario === 'http-500') {
  expect = "error='http_error', hits=3";
  ok = result.error === 'http_error' && hits === 3;
} else if (scenario === 'timeout') {
  expect = "error='timeout'";
  ok = result.error === 'timeout';
} else if (scenario === 'invalid-json') {
  expect = "error='invalid_response'";
  ok = result.error === 'invalid_response';
} else if (scenario === 'fenced-json') {
  expect = 'fenced JSON parsed, data != null';
  ok = result.data !== null;
}
console.log(`${ok ? 'PASS' : 'FAIL'} ${scenario} | expect: ${expect} | got: error=${result.error} data=${result.data ? 'yes' : 'no'} hits=${hits} msg=${result.message ?? '-'}`);
process.exit(ok ? 0 : 1);
