/**
 * Release 1.1 · audit B-03: the news API must never show anything that was not really read from a source.
 * Unit tests of the feed reader, a static guard against built-in «fallback» news, and a test of the real
 * server against a local RSS server (no internet needed). Synthetic data only.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import {
  CACHE_TTL_MS,
  FUTURE_TOLERANCE_MS,
  MAX_AGE_MS,
  MAX_DESC_CHARS,
  NEWS_UNAVAILABLE_MESSAGE,
  STALE_AFTER_MS,
  parseFeed,
  refreshNews,
  toApiResponse,
  newsSourcesFromEnv,
  DEFAULT_NEWS_SOURCES,
  type NewsCache,
  type NewsSource,
} from '../../server/news.ts';
import { startServer, randomSecret, type TestServer } from '../security/harness.ts';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const NOW = Date.UTC(2026, 10, 10, 12, 0, 0);
const SRC: NewsSource = { name: 'Тестовое СМИ', urls: ['https://feed.test/a.xml'], hosts: ['news.test'] };
const EMPTY: NewsCache = { items: [], updatedAt: 0, sourceStatus: {} };

const rfc = (ms: number) => new Date(ms).toUTCString();
const rss = (items: Array<{ title?: string; link?: string; pub?: string; desc?: string }>) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items
    .map(
      (i) =>
        `<item>${i.title !== undefined ? `<title>${i.title}</title>` : ''}${i.link !== undefined ? `<link>${i.link}</link>` : ''}${
          i.pub !== undefined ? `<pubDate>${i.pub}</pubDate>` : ''
        }${i.desc !== undefined ? `<description>${i.desc}</description>` : ''}</item>`
    )
    .join('')}</channel></rss>`;

const good = (n: number, over: Partial<{ title: string; link: string; pub: string; desc: string }> = {}) => ({
  title: `Заголовок ${n}`,
  link: `https://news.test/a/${n}`,
  pub: rfc(NOW - n * 3600_000),
  desc: `Описание ${n}`,
  ...over,
});

// ---------------------------------------------------------------- the reader

test('новости: из ленты читаются только настоящие поля источника', () => {
  const items = parseFeed(rss([good(1), good(2)]), SRC, NOW);
  assert.equal(items.length, 2);
  assert.equal(items[0].title, 'Заголовок 1');
  assert.equal(items[0].src, 'Тестовое СМИ');
  assert.equal(items[0].url, 'https://news.test/a/1');
  assert.equal(items[0].timestamp, NOW - 3600_000, 'время публикации — из источника');
  assert.equal(items[0].desc, 'Описание 1');
  assert.match(items[0].id, /^[0-9a-f]{16}$/);
  assert.notEqual(items[0].id, items[1].id, 'идентификаторы разных материалов различаются');
});

test('новости: материал без даты, с непонятной или будущей датой отбрасывается (текущее время НЕ подставляется)', () => {
  const xml = rss([
    good(1, { pub: undefined as unknown as string }),
    good(2, { pub: 'вчера вечером' }),
    good(3, { pub: rfc(NOW + FUTURE_TOLERANCE_MS + 60_000) }),
    good(4, { pub: rfc(NOW - MAX_AGE_MS - 3600_000) }),
    good(5),
  ]);
  const items = parseFeed(xml, SRC, NOW);
  assert.deepEqual(items.map((i) => i.title), ['Заголовок 5']);
  // a small clock difference with the source is tolerated
  assert.equal(parseFeed(rss([good(6, { pub: rfc(NOW + 60_000) })]), SRC, NOW).length, 1);
});

test('новости: ссылка только https на домене самого источника; подделки, чужие и опасные ссылки отбрасываются', () => {
  const links = [
    'http://news.test/plain',
    'javascript:alert(1)',
    'data:text/html,<b>x</b>',
    'https://evil.example/news/1',
    'https://news.test.evil.example/1',
    'https://evilnews.test/1',
    'не ссылка',
    '',
  ];
  const xml = rss([...links.map((l, i) => good(i, { link: l })), good(50, { link: 'https://m.news.test/ok' })]);
  const items = parseFeed(xml, SRC, NOW);
  assert.deepEqual(items.map((i) => i.url), ['https://m.news.test/ok'], 'остался только поддомен источника');
});

test('новости: материал без заголовка пропускается; разметка и сущности в тексте убираются; описание обрезается', () => {
  const longDesc = `<p>Начало &amp; продолжение</p> ${'слово '.repeat(200)}`;
  const items = parseFeed(rss([good(1, { title: '' }), good(2, { desc: longDesc }), good(3, { title: '<b>Жирный</b> &quot;заголовок&quot;' })]), SRC, NOW);
  assert.equal(items.length, 2);
  const withDesc = items.find((i) => i.title === 'Заголовок 2')!;
  assert.ok(withDesc.desc.length <= MAX_DESC_CHARS, `описание не длиннее ${MAX_DESC_CHARS}`);
  assert.ok(!/[<>]/.test(withDesc.desc) && withDesc.desc.startsWith('Начало & продолжение'));
  assert.ok(withDesc.desc.endsWith('…'));
  assert.equal(items.find((i) => i.url.endsWith('/3'))!.title, 'Жирный "заголовок"');
});

test('новости: описание в CDATA, с экранированной и с вложенной разметкой читается как обычный текст', () => {
  const cdata = `<?xml version="1.0"?><rss><channel><item><title>Т1</title><link>https://news.test/c/1</link><pubDate>${rfc(NOW - 3600_000)}</pubDate><description><![CDATA[<p>Текст <b>в</b> CDATA</p>]]></description></item><item><title>Т2</title><link>https://news.test/c/2</link><pubDate>${rfc(NOW - 3600_000)}</pubDate><description>&lt;p&gt;Экранированный &amp;amp; текст&lt;/p&gt;</description></item></channel></rss>`;
  const items = parseFeed(cdata, SRC, NOW);
  assert.deepEqual(items.map((i) => i.desc), ['Текст в CDATA', 'Экранированный & текст']);
});

test('новости: Atom — ссылка из href', () => {
  const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom-материал</title><link href="https://news.test/atom/1"/><updated>${new Date(NOW - 7200_000).toISOString()}</updated><summary>кратко</summary></entry></feed>`;
  const items = parseFeed(atom, SRC, NOW);
  assert.equal(items.length, 1);
  assert.equal(items[0].url, 'https://news.test/atom/1');
});

test('новости: не XML и пустая лента дают пустой список, а не материалы-заглушки', () => {
  assert.deepEqual(parseFeed('<html>502 Bad Gateway</html>', SRC, NOW), []);
  assert.deepEqual(parseFeed('', SRC, NOW), []);
  assert.deepEqual(parseFeed(rss([]), SRC, NOW), []);
});

// ---------------------------------------------------------------- refreshing and the state of sources

const twoSources: NewsSource[] = [
  { name: 'Источник А', urls: ['https://a.test/feed'], hosts: ['a.test'] },
  { name: 'Источник Б', urls: ['https://b.test/feed'], hosts: ['b.test'] },
];
const feedA = rss([{ title: 'Материал А', link: 'https://a.test/1', pub: rfc(NOW - 3600_000) }]);

test('новости: состояние источника определяется его собственными материалами (упавший источник не считается рабочим)', async () => {
  const cache = await refreshNews(EMPTY, twoSources, async (u) => {
    if (u.startsWith('https://a.test')) return feedA;
    throw new Error('HTTP 503');
  }, NOW);
  assert.deepEqual(cache.sourceStatus, { 'Источник А': 'ok', 'Источник Б': 'error' });
  assert.equal(cache.items.length, 1);

  // the other way round and with garbage instead of a feed: still «error», although items from A exist
  const garbage = await refreshNews(EMPTY, twoSources, async (u) => (u.startsWith('https://a.test') ? feedA : '<html>captcha</html>'), NOW);
  assert.equal(garbage.sourceStatus['Источник Б'], 'error');
  assert.equal(garbage.sourceStatus['Источник А'], 'ok');
});

test('новости: источники недоступны и прежних данных нет → пусто и честное сообщение, никаких заглушек', async () => {
  const cache = await refreshNews(EMPTY, DEFAULT_NEWS_SOURCES, async () => {
    throw new Error('ENOTFOUND');
  }, NOW);
  assert.deepEqual(cache.items, []);
  const api = toApiResponse(cache, NOW);
  assert.equal(api.status, 'unavailable');
  assert.deepEqual(api.items, []);
  assert.equal(api.message, NEWS_UNAVAILABLE_MESSAGE);
  assert.equal(NEWS_UNAVAILABLE_MESSAGE, 'Не удалось загрузить новости. Попробуйте позже.');
  assert.deepEqual(Object.values(api.sourceStatus), ['error', 'error', 'error']);
});

test('новости: сбой обновления не стирает настоящие материалы, но помечает их устаревшими', async () => {
  const ok = await refreshNews(EMPTY, twoSources, async (u) => (u.startsWith('https://a.test') ? feedA : '<x/>'), NOW);
  const later = NOW + STALE_AFTER_MS + 60_000;
  const failed = await refreshNews(ok, twoSources, async () => {
    throw new Error('offline');
  }, later);
  assert.deepEqual(failed.items, ok.items, 'остались только прежние настоящие материалы');
  assert.equal(failed.updatedAt, ok.updatedAt, 'время обновления не подменяется');
  const api = toApiResponse(failed, later);
  assert.equal(api.stale, true);
  assert.equal(api.status, 'partial');
  assert.match(api.message ?? '', /ранее загруженные/);
  assert.deepEqual(Object.values(failed.sourceStatus), ['error', 'error']);
});

test('новости: дубли по заголовку и ссылке убираются, порядок — от новых к старым', async () => {
  const a = rss([
    { title: 'Общая новость', link: 'https://a.test/x', pub: rfc(NOW - 3 * 3600_000) },
    { title: 'Свежая', link: 'https://a.test/new', pub: rfc(NOW - 600_000) },
  ]);
  const b = rss([{ title: 'ОБЩАЯ новость!', link: 'https://b.test/y', pub: rfc(NOW - 2 * 3600_000) }]);
  const cache = await refreshNews(EMPTY, twoSources, async (u) => (u.startsWith('https://a.test') ? a : b), NOW);
  assert.deepEqual(cache.items.map((i) => i.title), ['Свежая', 'ОБЩАЯ новость!'].map((t) => t), 'дубль заголовка убран, порядок по времени');
});

test('новости: ответ при частичной недоступности называет недоступные источники', async () => {
  const cache = await refreshNews(EMPTY, twoSources, async (u) => {
    if (u.startsWith('https://a.test')) return feedA;
    throw new Error('x');
  }, NOW);
  const api = toApiResponse(cache, NOW);
  assert.equal(api.status, 'partial');
  assert.match(api.message ?? '', /Источник Б/);
  assert.equal(toApiResponse({ ...cache, sourceStatus: { 'Источник А': 'ok' } }, NOW).status, 'ok');
  assert.ok(CACHE_TTL_MS > 0);
});

test('новости: список источников из окружения не может добавить материалы и при ошибке возвращается к настоящим источникам', () => {
  assert.equal(newsSourcesFromEnv(undefined), DEFAULT_NEWS_SOURCES);
  assert.equal(newsSourcesFromEnv('не json'), DEFAULT_NEWS_SOURCES);
  assert.equal(newsSourcesFromEnv('[]'), DEFAULT_NEWS_SOURCES);
  assert.equal(newsSourcesFromEnv('[{"name":"x","urls":["ftp://x"],"hosts":["x"]}]'), DEFAULT_NEWS_SOURCES);
  const ok = newsSourcesFromEnv('[{"name":"Тест","urls":["http://127.0.0.1:1/f"],"hosts":["news.test"],"items":[{"title":"подсунутое"}]}]');
  assert.deepEqual(ok, [{ name: 'Тест', urls: ['http://127.0.0.1:1/f'], hosts: ['news.test'] }]);
});

// ---------------------------------------------------------------- static guard

test('охрана от возврата вымысла: в серверном коде нет вшитых новостей, «запасных снимков» и подмены даты', () => {
  const files = ['server.ts', 'server/news.ts'].map((f) => [f, fs.readFileSync(path.join(REPO, f), 'utf-8')] as const);
  for (const [name, src] of files) {
    for (const bad of [
      'Социальный фонд сообщил о графике выплат',
      'Центробанк предупредил о новых схемах',
      'В России расширили список услуг',
      'Verified fallback snapshot',
      "id: 'fb-",
      "date: 'Сегодня'",
      "date: 'Вчера'",
      "date: 'Недавно'",
    ]) assert.ok(!src.includes(bad), `${name}: найдена вымышленная новость или заглушка: ${bad}`);
    assert.ok(!/getTime\(\)\s*\|\|\s*Date\.now\(\)/.test(src), `${name}: неизвестная дата заменяется текущим временем`);
  }
  // the client must not invent «just updated» either
  const api = fs.readFileSync(path.join(REPO, 'src/services/api.ts'), 'utf-8');
  const fn = api.slice(api.indexOf('async fetchNews'), api.indexOf('async fetchNews') + 900);
  assert.ok(!/updatedAt:\s*Date\.now\(\)/.test(fn), 'клиент выдаёт сбой за «только что обновлено»');
});

// ---------------------------------------------------------------- the real server

const closers: Array<() => Promise<void>> = [];
after(async () => {
  for (const c of closers) await c();
});

async function localFeed(handler: http.RequestListener): Promise<string> {
  const srv = http.createServer(handler);
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  closers.push(() => new Promise<void>((r) => srv.close(() => r())));
  return `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
}

async function newsFrom(feeds: unknown): Promise<{ status: number; body: any }> {
  const s: TestServer = await startServer({ sessionSecret: randomSecret(), extraEnv: { NEWS_FEEDS_JSON: JSON.stringify(feeds) } });
  try {
    const res = await fetch(`${s.baseUrl}/api/news`);
    return { status: res.status, body: await res.json() };
  } finally {
    await s.stop();
  }
}

test('сервер: отдаёт только материалы из настоящей ленты; сбой источника — пусто и честное сообщение', async () => {
  const now = Date.now();
  const base = await localFeed((req, res) => {
    if (req.url === '/ok.xml') {
      res.setHeader('Content-Type', 'application/rss+xml');
      res.end(rss([{ title: 'Настоящий материал', link: 'https://news.test/real/1', pub: rfc(now - 3600_000), desc: 'из ленты' }]));
    } else if (req.url === '/foreign.xml') {
      res.end(rss([{ title: 'Чужая ссылка', link: 'https://evil.example/1', pub: rfc(now - 3600_000) }]));
    } else {
      res.statusCode = 500;
      res.end('error');
    }
  });

  const okRes = await newsFrom([{ name: 'Тестовое СМИ', urls: [`${base}/ok.xml`], hosts: ['news.test'] }]);
  assert.equal(okRes.status, 200);
  assert.equal(okRes.body.status, 'ok');
  assert.deepEqual(okRes.body.items.map((i: any) => [i.title, i.src, i.url]), [['Настоящий материал', 'Тестовое СМИ', 'https://news.test/real/1']]);
  assert.deepEqual(okRes.body.sourceStatus, { 'Тестовое СМИ': 'ok' });

  const dead = await newsFrom([{ name: 'Тестовое СМИ', urls: [`${base}/500.xml`], hosts: ['news.test'] }]);
  assert.equal(dead.body.status, 'unavailable');
  assert.deepEqual(dead.body.items, [], 'при сбое источника нет ни одного материала');
  assert.equal(dead.body.message, 'Не удалось загрузить новости. Попробуйте позже.');
  assert.equal(dead.body.sourceStatus['Тестовое СМИ'], 'error');

  const foreign = await newsFrom([{ name: 'Тестовое СМИ', urls: [`${base}/foreign.xml`], hosts: ['news.test'] }]);
  assert.deepEqual(foreign.body.items, [], 'ссылка на чужой домен не принимается');
  assert.equal(foreign.body.status, 'unavailable');

  const unreachable = await newsFrom([{ name: 'Тестовое СМИ', urls: ['http://127.0.0.1:1/x.xml'], hosts: ['news.test'] }]);
  assert.deepEqual(unreachable.body.items, []);
  assert.equal(unreachable.body.message, 'Не удалось загрузить новости. Попробуйте позже.');
});
