import type { NewsResponse } from './api';
import type { NewsItem } from '../types';

const feeds = [
  ['РИА Новости', 'ria.ru', 'https://ria.ru/export/rss2/archive/index.xml'],
  ['ТАСС', 'tass.ru', 'https://tass.ru/rss/v2.xml'],
  ['РБК', 'rbc.ru', 'https://rssexport.rbc.ru/rbcnews/news/30/full.rss'],
] as const;

function plain(value: unknown) {
  return typeof value === 'string' ? value.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim() : '';
}

function category(topic: string): NewsItem['cat'] {
  if (/спорт|футбол|хоккей/i.test(topic)) return 'Спорт';
  if (/технолог|наук|цифров/i.test(topic)) return 'Технологии';
  if (/эконом|финанс|банк|бизнес/i.test(topic)) return 'Экономика';
  if (/общество|образован|здоров/i.test(topic)) return 'Общество';
  if (/мир|международ/i.test(topic)) return 'Мир';
  return 'Россия';
}

async function retrieve(feed: typeof feeds[number]) {
  const [src, host, url] = feed;
  const response = await fetch('https://api.rss2json.com/v1/api.json?rss_url=' + encodeURIComponent(url), {
    signal: AbortSignal.timeout(8500), credentials: 'omit', referrerPolicy: 'no-referrer'
  });
  if (!response.ok) throw new Error('RSS unavailable');
  const data = await response.json();
  if (data.status !== 'ok' || !Array.isArray(data.items)) return [];
  const items: NewsItem[] = [];
  for (const entry of data.items) {
    if (!URL.canParse(entry?.link)) continue;
    const link = new URL(entry.link);
    const title = plain(entry.title);
    if (!title || !['https:', 'http:'].includes(link.protocol) || !(link.hostname === host || link.hostname.endsWith('.' + host))) continue;
    link.protocol = 'https:';
    const stamp = Date.parse(String(entry.pubDate).replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)$/, '$1T$2Z'));
    items.push({id: link.href, url: link.href, title, src, desc: plain(entry.description).slice(0, 360),
      cat: category(String(entry.categories) + ' ' + title), timestamp: Number.isFinite(stamp) ? stamp : 0,
      date: Number.isFinite(stamp) ? new Date(stamp).toLocaleDateString('ru-RU') : ''});
  }
  return items;
}

let cached: NewsResponse | undefined;
let pending: Promise<NewsResponse> | undefined;
export async function readPublisherFeeds(): Promise<NewsResponse> {
  if (cached && Date.now() - cached.updatedAt < 60000) return cached;
  if (pending) return pending;
  pending = Promise.all(feeds.map(async feed => {
    try { return await retrieve(feed); } catch { return []; }
  })).then(groups => {
    const sourceStatus: NewsResponse['sourceStatus'] = {};
    feeds.forEach(([name], i) => { sourceStatus[name] = groups[i].length ? 'ok' : 'error'; });
    const items = groups.flat().sort((a,b) => b.timestamp - a.timestamp);
    if (items.length) cached = { items, sourceStatus, updatedAt: Date.now() };
    return {items: cached?.items ?? [], updatedAt: cached?.updatedAt ?? 0, sourceStatus};
  }).finally(() => { pending = undefined; });
  return pending;
}
