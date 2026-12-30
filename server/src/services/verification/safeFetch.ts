// جلب آمن للروابط العامة مع حماية SSRF
import dns from 'node:dns/promises';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';

export { isPrivateIp };

const MAX_REDIRECTS = 4;
const TIMEOUT_MS = 9000;
const MAX_BYTES = 1_500_000;

export interface SafeFetchResult {
  ok: boolean;
  blocked: boolean;
  status: number | null;
  finalUrl: string;
  contentType: string | null;
  body: string;
  redirects: number;
  error: string | null;
}

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

function isPrivateIPv4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  const inRange = (cidr: string, bits: number) => {
    const base = ipv4ToInt(cidr) >>> 0;
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (n & mask) === (base & mask);
  };
  const ranges: Array<[string, number]> = [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
    ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
    ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
    ['224.0.0.0', 4], ['240.0.0.0', 4],
  ];
  return ranges.some(([cidr, bits]) => inRange(cidr, bits));
}

// تحويل عنوان IPv6 بأي صيغة قانونية (مضغوطة أو كاملة أو IPv4-embedded) إلى 8 مجموعات 16-بت
function ipv6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase();
  // إزالة zone id مثل fe80::1%eth0
  s = s.split('%')[0];
  // IPv4 مدمج في آخر العنوان: ::ffff:127.0.0.1 أو ::127.0.0.1
  const v4 = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const parts = v4[2].split('.').map(Number);
    if (parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
    const hi = ((parts[0] << 8) | parts[1]).toString(16);
    const lo = ((parts[2] << 8) | parts[3]).toString(16);
    s = `${v4[1]}${hi}:${lo}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  let groups: string[];
  if (halves.length === 2) {
    const missing = 8 - (head.length + tail.length);
    if (missing < 0) return null;
    groups = [...head, ...new Array(missing).fill('0'), ...tail];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;
  const out: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    out.push(parseInt(g, 16));
  }
  return out;
}

function isPrivateIPv6(ip: string): boolean {
  const g = ipv6Groups(ip);
  if (!g) return true; // صيغة غير مفهومة: نرفضها احتياطيًا
  const allZeroHead = g.slice(0, 5).every((x) => x === 0);
  const isMapped = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff;
  const isCompat = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0;
  // IPv4-mapped (::ffff:a.b.c.d) و IPv4-compatible (::a.b.c.d) و :: و ::1
  if (isMapped || isCompat) {
    const v4 = `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
    if (isCompat) {
      if (g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true; // :: و ::1
      if (g[6] === 0 && g[7] === 0xffff) return true; // ::ffff:0:0
    }
    return isPrivateIPv4(v4);
  }
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 (ULA)
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 (link-local)
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 (multicast)
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) return true; // 64:ff9b::/96 (NAT64)
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // 2001:db8::/32 (documentation)
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true; // 100::/64 (discard)
  if (allZeroHead) return true;
  return false;
}

function isPrivateIp(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) return isPrivateIPv4(ip);
  if (kind === 6) return isPrivateIPv6(ip);
  return true;
}

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa', '.lan', '.intranet'];

export class UrlBlockedError extends Error {}

export function validatePublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new UrlBlockedError('الرابط غير صالح.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UrlBlockedError('يُسمح بروابط http وhttps فقط.');
  }
  if (url.username || url.password) {
    throw new UrlBlockedError('الروابط التي تحتوي على بيانات دخول مرفوضة.');
  }
  // WHATWG URL يُبقي قوسي عنوان IPv6 في hostname (مثل [::1])؛ نزيلهما لفحص العنوان فعليًا
  const rawHost = url.hostname.toLowerCase().replace(/\.$/, '');
  const host = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
  if (!host) throw new UrlBlockedError('الرابط لا يحتوي على اسم نطاق.');
  if (host === 'localhost' || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new UrlBlockedError('لا يمكن فحص عناوين محلية أو داخلية.');
  }
  if (host === 'metadata' || host === 'metadata.google.internal') {
    throw new UrlBlockedError('لا يمكن فحص عناوين داخلية.');
  }
  if (net.isIP(host) && isPrivateIp(host)) {
    throw new UrlBlockedError('لا يمكن فحص عناوين IP خاصة أو محلية.');
  }
  return url;
}

async function resolvePublicAddresses(rawHostname: string): Promise<Array<{ address: string; family: number }>> {
  const hostname = rawHostname.startsWith('[') && rawHostname.endsWith(']') ? rawHostname.slice(1, -1) : rawHostname;
  if (net.isIP(hostname)) return [{ address: hostname, family: net.isIP(hostname) }];
  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new UrlBlockedError('تعذر ترجمة اسم النطاق إلى عنوان.');
  }
  if (!records.length) throw new UrlBlockedError('تعذر ترجمة اسم النطاق إلى عنوان.');
  for (const r of records) {
    if (isPrivateIp(r.address)) throw new UrlBlockedError('النطاق يشير إلى عنوان داخلي أو خاص.');
  }
  return records;
}

function requestOnce(url: URL, pinned: Array<{ address: string; family: number }>, timeoutMs: number, signal?: AbortSignal) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(
      {
        protocol: url.protocol,
        hostname: url.hostname.startsWith('[') && url.hostname.endsWith(']') ? url.hostname.slice(1, -1) : url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + url.search,
        method: 'GET',
        headers: {
          'User-Agent': 'MiyarVerifier/1.0 (+verification bot)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1',
          'Accept-Language': 'ar,en;q=0.8',
        },
        timeout: timeoutMs,
        lookup: (_host, options, cb) => {
          // تثبيت العنوان الذي فُحص مسبقًا لمنع DNS rebinding
          if (typeof options === 'object' && options && (options as { all?: boolean }).all) {
            (cb as unknown as (err: null, addrs: Array<{ address: string; family: number }>) => void)(null, pinned);
            return;
          }
          cb(null, pinned[0].address, pinned[0].family);
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > MAX_BYTES) {
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => resolve({ status: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error('انتهت مهلة الاتصال.')));
    req.on('error', reject);
    const onAbort = () => req.destroy(new Error('أُلغي الطلب.'));
    if (signal) {
      if (signal.aborted) {
        req.destroy();
        reject(new Error('أُلغي الطلب.'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
      req.on('close', () => signal.removeEventListener('abort', onAbort));
    }
    req.end();
  });
}

export async function safeFetch(rawUrl: string, opts: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<SafeFetchResult> {
  const base: SafeFetchResult = {
    ok: false, blocked: false, status: null, finalUrl: rawUrl, contentType: null, body: '', redirects: 0, error: null,
  };
  let current: URL;
  try {
    current = validatePublicUrl(rawUrl);
  } catch (e) {
    return { ...base, blocked: true, error: e instanceof Error ? e.message : 'رابط مرفوض.' };
  }
  let redirects = 0;
  try {
    while (true) {
      if (opts.signal?.aborted) return { ...base, finalUrl: current.toString(), redirects, error: 'أُلغي الطلب.' };
      const pinned = await resolvePublicAddresses(current.hostname);
      const res = await requestOnce(current, pinned, opts.timeoutMs ?? TIMEOUT_MS, opts.signal);
      if (res.status >= 300 && res.status < 400 && res.headers.location) {
        if (redirects >= MAX_REDIRECTS) throw new UrlBlockedError('عدد التحويلات أكبر من الحد المسموح.');
        current = validatePublicUrl(new URL(res.headers.location, current).toString());
        redirects += 1;
        continue;
      }
      const encoding = String(res.headers['content-encoding'] || '').trim().toLowerCase();
      if (encoding && encoding !== 'identity') {
        return { ...base, status: res.status, finalUrl: current.toString(), redirects, error: 'ترميز المحتوى المضغوط غير مدعوم للقراءة.' };
      }
      const ct = String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (ct && !['text/html', 'application/xhtml+xml', 'text/plain'].includes(ct)) {
        return { ...base, status: res.status, finalUrl: current.toString(), redirects, contentType: ct, error: 'نوع المحتوى غير مدعوم للقراءة.' };
      }
      return {
        ok: res.status >= 200 && res.status < 300,
        blocked: false,
        status: res.status,
        finalUrl: current.toString(),
        contentType: ct || null,
        body: res.body.toString('utf8'),
        redirects,
        error: res.status >= 400 ? `استجاب الخادم بالرمز ${res.status}.` : null,
      };
    }
  } catch (e) {
    if (e instanceof UrlBlockedError) return { ...base, blocked: true, finalUrl: current.toString(), redirects, error: e.message };
    return { ...base, finalUrl: current.toString(), redirects, error: 'تعذر الوصول إلى الرابط.' };
  }
}
