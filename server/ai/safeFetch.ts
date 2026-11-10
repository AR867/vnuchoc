import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { checkUrl, safeLookup, systemResolver, BlockedAddressError, type Resolver } from './ssrf.ts';

/**
 * Fetches a public web page for the assistant — and nothing else.
 *  - every URL (the first one and every redirect target) is validated: http/https only, no credentials, ports 80/443,
 *    no local/internal names, no IP literal outside the public internet;
 *  - the connection goes to the address that was just validated (see ssrf.safeLookup), so DNS rebinding cannot swap it;
 *  - at most `maxRedirects` redirects, never https → http;
 *  - total time, response size and content type are limited; compressed bodies are inflated with an output cap;
 *  - only text-like content is accepted (HTML, plain text, XML, JSON).
 * Errors carry a code and a message that is safe to show.
 */
export class FetchError extends Error {
  code: string;
  userMessage: string;
  constructor(code: string, userMessage: string) {
    super(code);
    this.code = code;
    this.userMessage = userMessage;
  }
}

export interface FetchOptions {
  resolver?: Resolver;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  signal?: AbortSignal;
  /** tests only ("host:port" of a local test server, first hop only). Never set by server code. */
  _testAllowHostPort?: string[];
}
export interface FetchedPage {
  finalUrl: string;
  status: number;
  contentType: string;
  text: string;
  truncated: boolean;
}

const TEXT_TYPES = /^(text\/(html|plain|xml)|application\/(xhtml\+xml|xml|json|rss\+xml|atom\+xml)|application\/[a-z.+-]*\+(xml|json))\b/i;
const REDIRECT = new Set([301, 302, 303, 307, 308]);
const MESSAGES: Record<string, string> = {
  blocked_url: 'Эту ссылку открыть нельзя: она ведёт не на обычный сайт в интернете.',
  too_many_redirects: 'Ссылка слишком много раз перенаправляет — открывать не буду.',
  bad_content_type: 'По этой ссылке не страница, а файл другого типа — прочитать его я не могу.',
  timeout: 'Сайт слишком долго отвечает.',
  http_error: 'Сайт не отдал страницу.',
  fetch_failed: 'Не удалось открыть сайт.',
  aborted: 'Чтение остановлено.',
};
const fail = (code: string, extra = '') => new FetchError(code, MESSAGES[code] + extra);

function decodeBody(buf: Buffer, contentType: string): string {
  const m = /charset=["']?([\w-]+)/i.exec(contentType) ?? /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(buf.subarray(0, 4096).toString('latin1'));
  const label = (m?.[1] || 'utf-8').toLowerCase();
  try {
    return new TextDecoder(label, { fatal: false }).decode(buf);
  } catch {
    return buf.toString('utf8');
  }
}

function requestOnce(url: URL, o: Required<Pick<FetchOptions, 'timeoutMs' | 'maxBytes'>> & { resolver: Resolver; signal?: AbortSignal; trusted?: boolean }): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer; truncated: boolean }> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(
      url,
      {
        method: 'GET',
        ...(o.trusted ? {} : { lookup: safeLookup(o.resolver) as any }),
        headers: { 'User-Agent': 'VnuchokAssistant/1.1 (+reader)', Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1', 'Accept-Language': 'ru,en;q=0.8', 'Accept-Encoding': 'gzip, deflate, br' },
        timeout: o.timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (REDIRECT.has(status)) {
          res.resume();
          return resolve({ status, headers: res.headers, body: Buffer.alloc(0), truncated: false });
        }
        const type = String(res.headers['content-type'] || '');
        if (status >= 200 && status < 300 && type && !TEXT_TYPES.test(type)) {
          res.destroy();
          return reject(fail('bad_content_type'));
        }
        const enc = String(res.headers['content-encoding'] || '').toLowerCase();
        let stream: NodeJS.ReadableStream = res;
        if (enc === 'gzip' || enc === 'x-gzip') stream = res.pipe(zlib.createGunzip());
        else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
        else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
        else if (enc && enc !== 'identity') {
          res.destroy();
          return reject(fail('bad_content_type'));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        stream.on('data', (c: Buffer) => {
          size += c.length;
          if (size > o.maxBytes) {
            truncated = true;
            chunks.push(c.subarray(0, c.length - (size - o.maxBytes)));
            res.destroy();
            stream.removeAllListeners('data');
            resolve({ status, headers: res.headers, body: Buffer.concat(chunks), truncated });
            return;
          }
          chunks.push(c);
        });
        stream.on('end', () => resolve({ status, headers: res.headers, body: Buffer.concat(chunks), truncated }));
        stream.on('error', () => reject(truncated ? undefined : fail('fetch_failed')));
        res.on('error', () => reject(fail('fetch_failed')));
      },
    );
    req.on('timeout', () => {
      req.destroy();
      reject(fail('timeout'));
    });
    req.on('error', (e: any) => reject(e instanceof FetchError ? e : e instanceof BlockedAddressError || e?.code === 'private_address' ? fail('blocked_url') : fail('fetch_failed')));
    const abort = () => {
      req.destroy();
      reject(fail('aborted'));
    };
    if (o.signal) {
      if (o.signal.aborted) return abort();
      o.signal.addEventListener('abort', abort, { once: true });
    }
    req.end();
  });
}

export async function safeFetch(rawUrl: string, opts: FetchOptions = {}): Promise<FetchedPage> {
  const timeoutMs = opts.timeoutMs ?? 8000;
  const maxBytes = opts.maxBytes ?? 1_500_000;
  const maxRedirects = opts.maxRedirects ?? 4;
  const resolver = opts.resolver ?? systemResolver;
  const deadline = Date.now() + timeoutMs * 2;
  let current = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    let trusted = false;
    let chk = checkUrl(current);
    if (hop === 0 && opts._testAllowHostPort) {
      try {
        const u = new URL(current);
        if (opts._testAllowHostPort.includes(u.host)) {
          trusted = true;
          chk = { ok: true, url: u };
        }
      } catch {
        /* falls through to the normal rejection */
      }
    }
    if (!chk.ok) throw fail('blocked_url');
    if (hop > 0 && Date.now() > deadline) throw fail('timeout');
    const r = await requestOnce(chk.url, { timeoutMs, maxBytes, resolver, signal: opts.signal, trusted });
    if (REDIRECT.has(r.status)) {
      const loc = r.headers.location;
      if (!loc) throw fail('http_error');
      let next: URL;
      try {
        next = new URL(loc, chk.url);
      } catch {
        throw fail('blocked_url');
      }
      if (chk.url.protocol === 'https:' && next.protocol !== 'https:') throw fail('blocked_url'); // no downgrade
      current = next.href;
      continue;
    }
    if (r.status < 200 || r.status >= 300) throw fail('http_error', ` (код ${r.status})`);
    const contentType = String(r.headers['content-type'] || 'text/html');
    if (!TEXT_TYPES.test(contentType)) throw fail('bad_content_type');
    return { finalUrl: chk.url.href, status: r.status, contentType, text: decodeBody(r.body, contentType), truncated: r.truncated };
  }
  throw fail('too_many_redirects');
}
