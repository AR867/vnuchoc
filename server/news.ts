/**
 * News aggregator (RSS), honest by construction.
 *
 * Rules (release 1.1, audit B-03):
 *  - an item exists only if it was really read from a source's feed: title, a link on that source's own
 *    domain (https), and a publication date that parses and is not in the future;
 *  - there is NO built-in fallback text: when no feed can be read the answer is an empty list and an honest
 *    message — never invented headlines, authors, sources or dates;
 *  - the state of every source is judged by what that source delivered, not by what other sources delivered;
 *  - when a refresh fails but earlier real items exist they are kept and marked as stale.
 */
import crypto from 'crypto';
import { XMLParser } from 'fast-xml-parser';

export type NewsCategory = 'Все' | 'Россия' | 'Мир' | 'Общество' | 'Экономика' | 'Технологии' | 'Спорт';

export interface NewsItem {
  id: string;
  title: string;
  /** name of the outlet whose feed the item was read from */
  src: string;
  /** publication date as given by the source, formatted for people */
  date: string;
  /** publication time (ms), from the source */
  timestamp: number;
  /** our own keyword-based topic guess, not the source's category */
  cat: NewsCategory;
  /** short excerpt of the source's description (may be empty) */
  desc: string;
  /** link to the original publication on the source's own domain */
  url: string;
}

export interface NewsSource {
  name: string;
  /** feed addresses tried in order */
  urls: string[];
  /** domains the item links must belong to */
  hosts: string[];
}

export interface NewsCache {
  items: NewsItem[];
  /** when real items were last read (ms); 0 = never */
  updatedAt: number;
  sourceStatus: Record<string, 'ok' | 'error'>;
}

export interface NewsApiResponse extends NewsCache {
  status: 'ok' | 'partial' | 'unavailable';
  stale: boolean;
  message?: string;
}

export const NEWS_UNAVAILABLE_MESSAGE = 'Не удалось загрузить новости. Попробуйте позже.';

export const DEFAULT_NEWS_SOURCES: NewsSource[] = [
  { name: 'РИА Новости', urls: ['https://ria.ru/export/rss2/archive/index.xml', 'https://ria.ru/export/rss2/index.xml'], hosts: ['ria.ru'] },
  // Only encrypted feed addresses: a plain-http fallback would let anyone on the path rewrite the news.
  { name: 'ТАСС', urls: ['https://tass.ru/rss/v2.xml'], hosts: ['tass.ru'] },
  { name: 'РБК', urls: ['https://rssexport.rbc.ru/rbcnews/news/30/full.rss'], hosts: ['rbc.ru'] },
];

export const MAX_ITEMS_PER_SOURCE = 10;
export const MAX_DESC_CHARS = 280;
/** items older than this are not «news of the day» */
export const MAX_AGE_MS = 14 * 24 * 3600 * 1000;
/** a source may be a little ahead of our clock, not a day */
export const FUTURE_TOLERANCE_MS = 10 * 60 * 1000;
export const CACHE_TTL_MS = 8 * 60 * 1000;
/** after this long without a successful refresh the answer says its items are old */
export const STALE_AFTER_MS = 45 * 60 * 1000;
export const MAX_FEED_BYTES = 2_000_000;

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });

export function classifyCategory(title: string, desc: string): NewsCategory {
  const text = `${title} ${desc}`.toLowerCase();
  if (text.includes('спорт') || text.includes('матч') || text.includes('турнир') || text.includes('кубок') || text.includes('олимпиад')) return 'Спорт';
  if (text.includes('технолог') || text.includes('ит ') || text.includes('ии') || text.includes('смартфон') || text.includes('нейросет') || text.includes('интернет') || text.includes('цифров')) return 'Технологии';
  if (text.includes('экономик') || text.includes('рубл') || text.includes('инфляци') || text.includes('пенси') || text.includes('банк') || text.includes('ставк') || text.includes('выплат')) return 'Экономика';
  if (text.includes('обществ') || text.includes('школ') || text.includes('врач') || text.includes('поезд') || text.includes('музе') || text.includes('погод') || text.includes('транспорт')) return 'Общество';
  if (text.includes('сша') || text.includes('кита') || text.includes('европ') || text.includes('мир') || text.includes('оон') || text.includes('стран') || text.includes('зарубеж')) return 'Мир';
  return 'Россия';
}

/** All the text inside a parsed node (plain text, or text nested in markup); attributes are ignored. */
const text = (v: unknown): string => {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.map(text).join(' ');
  if (v && typeof v === 'object') {
    return Object.entries(v as Record<string, unknown>)
      .filter(([k]) => !k.startsWith('@_'))
      .map(([, x]) => text(x))
      .join(' ');
  }
  return '';
};

/** RSS gives the link as text; Atom as an object with `href` (or a list of them). */
const linkOf = (l: unknown): string => {
  if (typeof l === 'string') return l;
  if (Array.isArray(l)) return linkOf(l[0]);
  if (l && typeof l === 'object') return String((l as Record<string, unknown>)['@_href'] ?? (l as Record<string, unknown>)['#text'] ?? '');
  return '';
};

const stripMarkup = (s: string): string =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();

export function hostBelongsTo(hostname: string, hosts: string[]): boolean {
  const h = hostname.toLowerCase();
  return hosts.some((d) => h === d || h.endsWith(`.${d}`));
}

function excerpt(s: string): string {
  if (s.length <= MAX_DESC_CHARS) return s;
  return `${s.slice(0, MAX_DESC_CHARS - 1).trimEnd()}…`;
}

export function formatDateRu(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Moscow' });
}

/** Reads one feed. Every rejected item is simply skipped: nothing is repaired or invented. */
export function parseFeed(xml: string, source: NewsSource, now: number): NewsItem[] {
  let parsed: any;
  try {
    parsed = parser.parse(xml);
  } catch {
    return [];
  }
  const channel = parsed?.rss?.channel || parsed?.feed;
  const raw = channel?.item || channel?.entry || [];
  const list: any[] = Array.isArray(raw) ? raw : [raw];
  const out: NewsItem[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const title = stripMarkup(text(item.title));
    let url: URL | null = null;
    try {
      url = new URL(linkOf(item.link).trim());
    } catch {
      url = null;
    }
    if (!title || !url) continue;
    // Only the source's own pages, only encrypted: no foreign, tracking or script links.
    if (url.protocol !== 'https:' || !hostBelongsTo(url.hostname, source.hosts)) continue;

    const pub = text(item.pubDate) || text(item.published) || text(item.updated);
    const timestamp = pub ? new Date(pub).getTime() : NaN;
    // No date from the source → no item. We never substitute «now» for an unknown date.
    if (!Number.isFinite(timestamp)) continue;
    if (timestamp > now + FUTURE_TOLERANCE_MS) continue;
    if (now - timestamp > MAX_AGE_MS) continue;

    const desc = excerpt(stripMarkup(text(item.description) || text(item.summary)));
    out.push({
      id: crypto.createHash('sha1').update(url.href).digest('hex').slice(0, 16),
      title,
      src: source.name,
      date: formatDateRu(timestamp),
      timestamp,
      cat: classifyCategory(title, desc),
      desc,
      url: url.href,
    });
    if (out.length >= MAX_ITEMS_PER_SOURCE) break;
  }
  return out;
}

export type FetchText = (url: string) => Promise<string>;

const normTitle = (t: string) => t.toLowerCase().replace(/[^a-zа-я0-9]/gi, '');

export async function refreshNews(prev: NewsCache, sources: NewsSource[], fetchText: FetchText, now: number): Promise<NewsCache> {
  const status: Record<string, 'ok' | 'error'> = {};
  const all: NewsItem[] = [];
  for (const source of sources) {
    status[source.name] = 'error';
    for (const url of source.urls) {
      try {
        const items = parseFeed(await fetchText(url), source, now);
        if (items.length > 0) {
          all.push(...items);
          status[source.name] = 'ok'; // judged by THIS source's own items
          break;
        }
      } catch {
        /* try the next address */
      }
    }
  }
  const seenTitle = new Set<string>();
  const seenUrl = new Set<string>();
  const items: NewsItem[] = [];
  for (const it of [...all].sort((a, b) => b.timestamp - a.timestamp)) {
    const k = normTitle(it.title);
    if (seenTitle.has(k) || seenUrl.has(it.url)) continue;
    seenTitle.add(k);
    seenUrl.add(it.url);
    items.push(it);
  }
  if (items.length > 0) return { items, updatedAt: now, sourceStatus: status };
  // Nothing readable now: keep what was really read earlier (marked old by `toApiResponse`), never invent.
  return { items: prev.items, updatedAt: prev.updatedAt, sourceStatus: status };
}

export function toApiResponse(cache: NewsCache, now: number): NewsApiResponse {
  const down = Object.keys(cache.sourceStatus).filter((k) => cache.sourceStatus[k] === 'error');
  if (cache.items.length === 0) {
    return { ...cache, status: 'unavailable', stale: false, message: NEWS_UNAVAILABLE_MESSAGE };
  }
  const stale = cache.updatedAt > 0 && now - cache.updatedAt > STALE_AFTER_MS;
  if (stale) {
    return { ...cache, status: 'partial', stale: true, message: 'Новые материалы сейчас получить не удалось. Показаны ранее загруженные новости.' };
  }
  if (down.length > 0) {
    return { ...cache, status: 'partial', stale: false, message: `Часть источников сейчас недоступна: ${down.join(', ')}.` };
  }
  return { ...cache, status: 'ok', stale: false };
}

/** Real network fetch with a timeout and a size limit. */
export function makeFetchText(timeoutMs = 4000): FetchText {
  return async (url: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept: 'application/rss+xml, application/xml, text/xml, */*',
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.text();
      if (body.length > MAX_FEED_BYTES) throw new Error('feed too large');
      return body;
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * Optional override of the feed list (staging, tests): NEWS_FEEDS_JSON='[{"name":"…","urls":["http://…"],"hosts":["…"]}]'.
 * Invalid configuration falls back to the default sources; it can never add built-in items.
 */
export function newsSourcesFromEnv(raw: string | undefined): NewsSource[] {
  if (!raw) return DEFAULT_NEWS_SOURCES;
  try {
    const parsedJson = JSON.parse(raw);
    if (!Array.isArray(parsedJson) || parsedJson.length === 0) return DEFAULT_NEWS_SOURCES;
    const out: NewsSource[] = [];
    for (const s of parsedJson) {
      const urls = Array.isArray(s?.urls) ? s.urls.filter((u: unknown) => typeof u === 'string' && /^https?:\/\//.test(u)) : [];
      const hosts = Array.isArray(s?.hosts) ? s.hosts.filter((h: unknown) => typeof h === 'string' && h.length > 0) : [];
      if (typeof s?.name === 'string' && s.name.trim() && urls.length > 0 && hosts.length > 0) out.push({ name: s.name.trim().slice(0, 60), urls, hosts });
    }
    return out.length > 0 ? out : DEFAULT_NEWS_SOURCES;
  } catch {
    return DEFAULT_NEWS_SOURCES;
  }
}
