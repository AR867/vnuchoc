/**
 * Release 1.1 · audit B-03 in a real browser: the news screen shows only what a real feed delivered and says
 * so honestly when it could not load anything. A local RSS server stands in for the outlets (no internet).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { startServer, randomSecret, type TestServer } from '../security/harness.ts';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require_ = createRequire(import.meta.url);
function loadPlaywright(): any | null {
  try {
    return require_('playwright');
  } catch {
    /* fall through */
  }
  try {
    return require_(path.join(execFileSync('npm', ['root', '-g'], { encoding: 'utf-8' }).trim(), 'playwright'));
  } catch {
    return null;
  }
}
const pw = loadPlaywright();
const skip = !pw && 'Playwright не найден: сквозные тесты новостей пропущены';

let feedServer: http.Server;
let feedBase = '';
let live: TestServer;
let dead: TestServer;
let browser: any;
const pub = new Date(Date.now() - 2 * 3600_000).toUTCString();

before(async () => {
  if (!pw) return;
  execFileSync('npx', ['vite', 'build'], { cwd: REPO_ROOT, stdio: 'pipe' });
  feedServer = http.createServer((req, res) => {
    if (req.url === '/ok.xml') {
      res.setHeader('Content-Type', 'application/rss+xml');
      res.end(
        `<?xml version="1.0"?><rss><channel><item><title>Тестовая новость о выплатах</title><link>https://news.test/real/1</link><pubDate>${pub}</pubDate><description>Описание из ленты</description></item></channel></rss>`
      );
    } else {
      res.statusCode = 503;
      res.end('down');
    }
  });
  await new Promise<void>((r) => feedServer.listen(0, '127.0.0.1', r));
  feedBase = `http://127.0.0.1:${(feedServer.address() as AddressInfo).port}`;
  const feeds = (file: string) => JSON.stringify([{ name: 'Тестовое СМИ', urls: [`${feedBase}/${file}`], hosts: ['news.test'] }]);
  live = await startServer({ sessionSecret: randomSecret(), extraEnv: { NEWS_FEEDS_JSON: feeds('ok.xml') } });
  dead = await startServer({ sessionSecret: randomSecret(), extraEnv: { NEWS_FEEDS_JSON: feeds('down.xml') } });
  browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(async () => {
  await browser?.close();
  await live?.stop();
  await dead?.stop();
  await new Promise<void>((r) => (feedServer ? feedServer.close(() => r()) : r()));
});

async function open(server: TestServer, view: string) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m: any) => {
    if (m.type() === 'error' && !/Failed to load resource/i.test(m.text())) errors.push(m.text().slice(0, 160));
  });
  page.on('pageerror', (e: unknown) => errors.push(String(e).slice(0, 160)));
  await page.goto(`${server.baseUrl}/?view=${view}`, { waitUntil: 'networkidle' });
  return { ctx, page, errors };
}

test('новости: источник недоступен — честное сообщение, ни одной новости, ни ложных подписей и дат', { timeout: 120_000, skip }, async () => {
  const { ctx, page, errors } = await open(dead, 'news');
  try {
    const box = page.locator('[data-testid="news-unavailable"]');
    await box.waitFor({ timeout: 15_000 });
    assert.match(await box.innerText(), /Не удалось загрузить новости\. Попробуйте позже\./);
    assert.equal(await page.locator('article').count(), 0, 'на экране нет ни одной статьи');
    const body = await page.locator('body').innerText();
    for (const fake of ['Сегодня', 'Вчера', 'Недавно', 'Социальный фонд', 'Центробанк предупредил', 'Главная новость']) {
      assert.ok(!body.includes(fake), `на экране вымышленный текст: ${fake}`);
    }
    // «Попробовать снова» is reachable and does not crash
    await box.getByRole('button', { name: 'Попробовать снова' }).click();
    await box.waitFor({ timeout: 15_000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('новости: главная при недоступных источниках не показывает вымышленную новость', { timeout: 120_000, skip }, async () => {
  const { ctx, page } = await open(dead, 'home');
  try {
    await page.getByText('Свежие новости пока не загрузились').waitFor({ timeout: 15_000 });
    const body = await page.locator('body').innerText();
    assert.ok(!/24 апреля 2025|Социальный фонд сообщил|Центробанк предупредил/.test(body));
  } finally {
    await ctx.close();
  }
});

test('новости: настоящая лента — статья с источником, датой из ленты и безопасной ссылкой', { timeout: 120_000, skip }, async () => {
  const { ctx, page, errors } = await open(live, 'news');
  try {
    const article = page.locator('article').first();
    await article.waitFor({ timeout: 15_000 });
    const text = await article.innerText();
    assert.match(text, /Тестовая новость о выплатах/);
    assert.match(text, /Источник: Тестовое СМИ/);
    assert.match(text, /Описание из ленты/);
    const expectedDate = new Date(pub).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Moscow' });
    assert.ok(text.includes(expectedDate), `дата из ленты: ${expectedDate}`);
    const link = article.locator('a[href^="https://news.test/real/1"]');
    assert.equal(await link.count(), 1);
    assert.equal(await link.getAttribute('target'), '_blank');
    assert.match((await link.getAttribute('rel')) ?? '', /noopener/);
    assert.equal(await page.locator('[data-testid="news-unavailable"]').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});
