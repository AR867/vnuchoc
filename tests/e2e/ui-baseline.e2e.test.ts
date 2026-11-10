/**
 * Release 1.1 · P0 №8: a baseline every page meets in a real browser — the smallest text is readable, the keyboard
 * can skip the header and always sees where it is, nothing scrolls sideways on a phone, and no page crashes.
 * It looks at what the browser actually renders, not at class names. No internet needed.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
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
const skip = !pw && 'Playwright не найден: проверка интерфейса в браузере пропущена';

/** Pages reachable without an account. Admin-only and detail pages need data and are covered elsewhere. */
const VIEWS = ['home', 'chat', 'instructions', 'videos', 'scam', 'scenarios', 'social', 'health', 'news', 'phones', 'svo', 'favorites', 'history', 'settings', 'auth', 'profile', 'family', 'feedback', 'contacts', 'privacy', 'not_found'];
/** 15.75 px = 0.875 rem at the normal 18 px base: the smallest text the product shows. */
const MIN_PX = 15.7;

let server: TestServer;
let browser: any;
before(async () => {
  if (!pw) return;
  execFileSync('npx', ['vite', 'build'], { cwd: REPO_ROOT, stdio: 'pipe' });
  server = await startServer({ sessionSecret: randomSecret() });
  browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(async () => {
  await browser?.close();
  await server?.stop();
});

async function open(view: string, width: number, height: number) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m: any) => {
    if (m.type() === 'error' && !/Failed to load resource|favicon/i.test(m.text())) errors.push(m.text().slice(0, 160));
  });
  page.on('pageerror', (e: unknown) => errors.push(String(e).slice(0, 160)));
  await page.goto(`${server.baseUrl}/?view=${view}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(250);
  return { ctx, page, errors };
}

test('интерфейс: на каждой странице нет ошибок, нет прокрутки вбок на телефоне, самый мелкий текст не меньше 15,75 px', { timeout: 280_000, skip }, async () => {
  const problems: string[] = [];
  for (const view of VIEWS) {
    const { ctx, page, errors } = await open(view, 390, 844);
    try {
      if (errors.length) problems.push(`${view}: ошибки консоли: ${errors[0]}`);
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (sideways > 1) problems.push(`${view}: прокрутка вбок на ${sideways}px`);
      const tiny: string[] = await page.evaluate((min: number) => {
        const out: string[] = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let node: Node | null;
        while ((node = walker.nextNode())) {
          const text = (node.textContent || '').trim();
          if (!text) continue;
          const el = node.parentElement;
          if (!el || el.closest('svg, script, style, noscript, [aria-hidden="true"], .sr-only, canvas')) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const cs = getComputedStyle(el);
          if (cs.visibility === 'hidden' || cs.display === 'none') continue;
          const px = parseFloat(cs.fontSize);
          if (px < min) out.push(`${el.tagName.toLowerCase()} ${px}px «${text.slice(0, 30)}»`);
        }
        return out;
      }, MIN_PX);
      if (tiny.length) problems.push(`${view}: мелкий текст (${tiny.length}): ${tiny.slice(0, 3).join('; ')}`);
    } finally {
      await ctx.close();
    }
  }
  assert.deepEqual(problems, []);
});

test('интерфейс: клавиатура — первая остановка «Перейти к содержимому», Enter переносит в содержимое; фокус всегда виден', { timeout: 200_000, skip }, async () => {
  const problems: string[] = [];
  for (const view of ['home', 'chat', 'instructions', 'settings', 'news', 'scam', 'health', 'family']) {
    const { ctx, page } = await open(view, 1280, 900);
    try {
      await page.keyboard.press('Tab');
      const first = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        const r = el?.getBoundingClientRect();
        return { text: (el?.textContent || '').trim(), top: r ? r.top : -999, left: r ? r.left : -999, outline: el ? getComputedStyle(el).outlineStyle : '' };
      });
      if (!/Перейти к содержимому/.test(first.text)) problems.push(`${view}: первая остановка «${first.text.slice(0, 30)}»`);
      else {
        if (first.top < 0 || first.left < 0) problems.push(`${view}: ссылка пропуска не видна (${first.top}, ${first.left})`);
        if (first.outline === 'none') problems.push(`${view}: у ссылки пропуска нет рамки фокуса`);
        await page.keyboard.press('Enter');
        const landed = await page.evaluate(() => document.activeElement?.id);
        if (landed !== 'main-content') problems.push(`${view}: Enter не перенёс в содержимое (${landed})`);
      }
      // Walk the next stops: every focused element must show a ring or outline.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      for (let i = 0; i < 14; i++) {
        await page.keyboard.press('Tab');
        const state = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body) return null;
          const cs = getComputedStyle(el);
          return { tag: el.tagName.toLowerCase(), text: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24), outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0, shadow: cs.boxShadow !== 'none' };
        });
        if (state && !state.outline && !state.shadow) problems.push(`${view}: нет видимого фокуса у ${state.tag} «${state.text}»`);
      }
    } finally {
      await ctx.close();
    }
  }
  assert.deepEqual(problems, []);
});

test('настройки: сохранённые значения действительно меняют страницу (размер текста, контраст, тема, движение, простой режим)', { timeout: 120_000, skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 } });
  try {
    const cases: Array<{ preset: Record<string, unknown>; check: (p: any) => Promise<unknown>; expect: unknown; what: string }> = [
      { preset: { fontSize: 'xxl' }, check: (p) => p.evaluate(() => getComputedStyle(document.documentElement).fontSize), expect: '26px', what: 'размер текста «очень крупный»' },
      { preset: { fontSize: 'large' }, check: (p) => p.evaluate(() => getComputedStyle(document.documentElement).fontSize), expect: '21px', what: 'размер текста «крупный»' },
      { preset: { contrast: true }, check: (p) => p.evaluate(() => document.documentElement.getAttribute('data-contrast')), expect: 'high', what: 'высокая контрастность' },
      { preset: { theme: 'dark' }, check: (p) => p.evaluate(() => document.documentElement.classList.contains('dark')), expect: true, what: 'тёмная тема' },
      { preset: { reduceMotion: true }, check: (p) => p.evaluate(() => document.documentElement.getAttribute('data-anim')), expect: 'off', what: 'меньше движения' },
      { preset: { simplifiedMode: true }, check: (p) => p.evaluate(() => document.documentElement.getAttribute('data-simplified')), expect: 'on', what: 'простой интерфейс' },
    ];
    for (const c of cases) {
      const page = await ctx.newPage();
      await page.addInitScript((preset: Record<string, unknown>) => {
        try {
          localStorage.setItem('vnuchok_app_settings_v2', JSON.stringify(preset));
        } catch { /* ignore */ }
      }, c.preset);
      await page.goto(`${server.baseUrl}/?view=settings`, { waitUntil: 'networkidle' });
      assert.equal(await c.check(page), c.expect, c.what);
      // The page still shows the same choice back to the person (nothing is silently reset).
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('vnuchok_app_settings_v2') || '{}'));
      for (const [k, v] of Object.entries(c.preset)) assert.equal(saved[k], v, `${c.what}: «${k}» сохранён`);
      await page.close();
    }
  } finally {
    await ctx.close();
  }
});

test('телефон 390 px: подписи нижней панели не налезают друг на друга, кнопка «Войти» целиком на экране', { timeout: 120_000, skip }, async () => {
  for (const width of [360, 390]) {
    const { ctx, page } = await open('home', width, 800);
    try {
      const geo = await page.evaluate(() => {
        const nav = document.querySelector('nav[aria-label="Быстрая мобильная навигация"]');
        const labels = [...(nav?.querySelectorAll('span') ?? [])].map((s) => {
          const r = s.getBoundingClientRect();
          return { text: (s.textContent || '').trim(), left: r.left, right: r.right, width: r.width };
        });
        const login = [...document.querySelectorAll('button')].find((b) => /Войти/.test(b.getAttribute('aria-label') || '') && b.getBoundingClientRect().width > 0);
        const lr = login?.getBoundingClientRect();
        return { labels, loginRight: lr ? lr.right : null, innerWidth: window.innerWidth };
      });
      assert.ok(geo.labels.length >= 5, `подписей нижней панели: ${geo.labels.length}`);
      const sorted = [...geo.labels].sort((a, b) => a.left - b.left);
      for (let i = 1; i < sorted.length; i++) {
        assert.ok(sorted[i].left >= sorted[i - 1].right - 0.5, `${width}px: «${sorted[i - 1].text}» налезает на «${sorted[i].text}» (${sorted[i - 1].right.toFixed(1)} > ${sorted[i].left.toFixed(1)})`);
      }
      assert.ok(geo.loginRight !== null && geo.loginRight <= geo.innerWidth + 0.5, `${width}px: кнопка «Войти» выходит за экран (${geo.loginRight} > ${geo.innerWidth})`);
    } finally {
      await ctx.close();
    }
  }
});
