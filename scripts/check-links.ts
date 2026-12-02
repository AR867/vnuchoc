/**
 * Link checker for the catalogue (release blocker B-13: needs INTERNET, which the build sandbox does not have).
 *
 *   npm run check-links                       check every source link of instructions, services and lessons
 *   npm run check-links -- --out=report.json  also write the full report (public URLs and statuses only)
 *   npm run check-links -- --offline           structure only (valid https URL, no placeholders) — no network
 *   npm run check-links -- --limit=20          first N links (smoke)
 *
 * Verdicts: ok (2xx) · moved (redirects to ANOTHER host: the catalogue should point there) · uncertain (403/429/
 * robots: many state sites refuse bots — a human opens the link) · broken (404/410, 5xx, DNS error, timeout, bad TLS).
 * Exit code: 0 all ok/moved/uncertain · 1 at least one broken link · 2 a list is not usable (offline structure errors).
 * Nothing here marks a link «verified» in the product: that wording is not used until a human reviews the report.
 */
import fs from 'fs';
import { ALL_INSTRUCTIONS, SERVICES_CATALOG } from '../src/data/instructions/index.ts';
import { VIDEO_LIBRARY_ITEMS } from '../src/data/videoLibraryData.ts';

export type Verdict = 'ok' | 'moved' | 'uncertain' | 'broken';
export interface LinkResult {
  url: string;
  verdict: Verdict;
  status?: number;
  finalUrl?: string;
  reason?: string;
  ms?: number;
}

export interface LinkSource {
  url: string;
  usedBy: string[];
}

export function collectLinks(): LinkSource[] {
  const map = new Map<string, string[]>();
  const add = (url: string | undefined, by: string) => {
    if (!url) return;
    map.set(url, [...(map.get(url) || []), by]);
  };
  for (const i of ALL_INSTRUCTIONS) add(i.sourceUrl, `instruction:${i.id}`);
  for (const s of SERVICES_CATALOG) add(s.officialUrl, `service:${s.id}`);
  for (const v of VIDEO_LIBRARY_ITEMS) add(v.officialPortalUrl, `lesson:${v.id}`);
  return [...map].map(([url, usedBy]) => ({ url, usedBy }));
}

export function structureProblem(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return 'не https';
    if (/(^|\.)(example|test|localhost|invalid)(\.|$)/.test(u.hostname) || /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)) return 'заглушка или IP-адрес';
    return null;
  } catch {
    return 'не адрес';
  }
}

type FetchLike = (url: string, init: { redirect: 'follow'; signal: AbortSignal; headers: Record<string, string> }) => Promise<{ status: number; url: string }>;

export async function checkUrl(url: string, fetchImpl: FetchLike = fetch as unknown as FetchLike, timeoutMs = 8000): Promise<LinkResult> {
  const started = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { redirect: 'follow', signal: ctl.signal, headers: { 'User-Agent': 'vnuchok-link-check/1.1 (+catalogue review)', Accept: 'text/html,*/*;q=0.5' } });
    const ms = Date.now() - started;
    const finalUrl = res.url || url;
    if (res.status >= 200 && res.status < 300) {
      const destination = new URL(finalUrl);
      if ((hostOf(finalUrl) === 'gosuslugi.ru' && destination.pathname === '/vpn-block') ||
          destination.hostname === 'block.wink.ru') {
        return { url, verdict: 'uncertain', status: res.status, finalUrl, ms, reason: 'сайт показал страницу ограничения доступа' };
      }
      const moved = hostOf(finalUrl) !== hostOf(url);
      return { url, verdict: moved ? 'moved' : 'ok', status: res.status, finalUrl, ms, ...(moved ? { reason: `ведёт на другой сайт: ${hostOf(finalUrl)}` } : {}) };
    }
    if (res.status === 403 || res.status === 429 || res.status === 401) return { url, verdict: 'uncertain', status: res.status, finalUrl, ms, reason: 'сайт не пускает автоматические проверки — откройте вручную' };
    return { url, verdict: 'broken', status: res.status, finalUrl, ms, reason: `ответ ${res.status}` };
  } catch (err: any) {
    const reason = err?.name === 'AbortError' ? `нет ответа за ${timeoutMs} мс` : String(err?.cause?.code || err?.code || err?.message || 'ошибка сети');
    return { url, verdict: 'broken', reason, ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};

export async function checkAll(links: LinkSource[], opts: { concurrency?: number; fetchImpl?: FetchLike; timeoutMs?: number } = {}): Promise<LinkResult[]> {
  const out: LinkResult[] = new Array(links.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= links.length) return;
      out[i] = await checkUrl(links[i].url, opts.fetchImpl, opts.timeoutMs);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency ?? 8) }, worker));
  return out;
}

async function main() {
  const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
  let links = collectLinks();
  const limit = parseInt(arg('limit') || '', 10);
  if (Number.isFinite(limit) && limit > 0) links = links.slice(0, limit);

  const structure = links.map((l) => ({ l, p: structureProblem(l.url) })).filter((x) => x.p);
  if (structure.length) {
    console.error(`Некорректные адреса: ${structure.length}`);
    for (const { l, p } of structure.slice(0, 20)) console.error(`  ${l.url} — ${p} (${l.usedBy[0]})`);
    process.exitCode = 2;
  }
  if (process.argv.includes('--offline')) {
    console.info(JSON.stringify({ mode: 'offline', links: links.length, structureProblems: structure.length }, null, 2));
    return;
  }
  const results = await checkAll(links.filter((l) => !structureProblem(l.url)));
  const count = (v: Verdict) => results.filter((r) => r.verdict === v).length;
  const summary = { mode: 'online', checkedAt: new Date().toISOString(), links: results.length, ok: count('ok'), moved: count('moved'), uncertain: count('uncertain'), broken: count('broken') };
  const report = { summary, results: results.filter((r) => r.verdict !== 'ok') };
  const out = arg('out');
  if (out) fs.writeFileSync(out, JSON.stringify({ ...report, all: results }, null, 2));
  console.info(JSON.stringify(report, null, 2));
  if (summary.broken > 0 && process.exitCode !== 2) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((err) => {
    console.error(`Ошибка: ${err?.message || err}`);
    process.exit(1);
  });
}
