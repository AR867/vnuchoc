/**
 * Stage 2 · 3D Vinnie and the new Home / Assistant screens, in a real browser (Playwright + Chromium).
 * Real server, real production build of the client (built here, so the current sources are checked).
 * WebGL runs on the software rasteriser (SwiftShader), so no GPU is needed.
 * Skipped — with the reason printed — only when Playwright cannot be found. Synthetic accounts only.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { startServer, randomSecret, testName, type TestServer } from '../security/harness.ts';
import { startFakeGemini, type FakeGemini } from '../fixtures/fakeGemini.ts';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require_ = createRequire(import.meta.url);

function loadPlaywright(): any | null {
  try {
    return require_('playwright');
  } catch {
    /* fall through */
  }
  try {
    const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf-8' }).trim();
    return require_(path.join(root, 'playwright'));
  } catch {
    return null;
  }
}

const pw = loadPlaywright();
const skip = !pw && 'Playwright не найден (установите playwright или задайте глобальный путь): сквозные тесты 3D Винни пропущены';
const SWIFTSHADER = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const T = { timeout: 120_000 };

let server: TestServer;
let noAiServer: TestServer;
let fakeModel: FakeGemini;
let browser: any;

before(async () => {
  if (!pw) return;
  execFileSync('npx', ['vite', 'build'], { cwd: REPO_ROOT, stdio: 'pipe' });
  fakeModel = await startFakeGemini();
  server = await startServer({
    sessionSecret: randomSecret(),
    extraEnv: { GEMINI_API_KEY: 'test-key-not-real', GEMINI_API_BASE_URL: fakeModel.baseUrl, VNUCHOK_ALLOW_GEMINI_BASE_URL: '1', AI_RATE_LIMIT_PER_MINUTE: '1000', AI_RETRIES: '0' },
  });
  noAiServer = await startServer({ sessionSecret: randomSecret() });
  browser = await pw.chromium.launch({ args: SWIFTSHADER });
});
after(async () => {
  await browser?.close();
  await server?.stop();
  await noAiServer?.stop();
  await fakeModel?.stop();
});

/**
 * A page that records JavaScript errors. `Failed to load resource` lines are Chrome's own report of HTTP error
 * statuses (e.g. 401 for «not signed in», news/weather unreachable in a sandbox) — they are not script errors
 * and the app handles them; every other console error and every uncaught exception is collected.
 */
async function newPage(opts: Record<string, unknown> = {}, init?: () => void) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...opts });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m: any) => {
    if (m.type() === 'error' && !/Failed to load resource/i.test(m.text())) errors.push(`console: ${m.text().slice(0, 200)}`);
  });
  page.on('pageerror', (e: unknown) => errors.push(`pageerror: ${String(e).slice(0, 200)}`));
  return { ctx, page, errors };
}

const hero = (page: any) => page.locator('section[aria-labelledby="home-hero-title"]');
const vinnie = (page: any) => page.locator('[data-vinnie-render]').first();
const attr = (page: any, name: string) => vinnie(page).getAttribute(`data-vinnie-${name}`);

async function waitRender(page: any, mode: 'webgl' | 'fallback', timeout = 60_000) {
  await page.waitForFunction((m: string) => document.querySelector('[data-vinnie-render]')?.getAttribute('data-vinnie-render') === m, mode, { timeout });
}
async function waitState(page: any, state: string, timeout = 6_000) {
  await page.waitForFunction((s: string) => document.querySelector('[data-vinnie-render]')?.getAttribute('data-vinnie-state') === s, state, { timeout });
}

async function observeGreeting(page: any) {
  // The greeting can finish while the test is still waiting for the page to load.
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const greeting = document.querySelector(
        'section[aria-labelledby="home-hero-title"] [data-vinnie-render="webgl"][data-vinnie-state="greeting"]',
      );
      if (greeting) {
        document.documentElement.dataset.testVinnieGreetingSeen = 'true';
        observer.disconnect();
      }
    });
    observer.observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-vinnie-render', 'data-vinnie-state'],
    });
  });
}

async function waitForGreeting(page: any) {
  await page.waitForFunction(
    () => document.documentElement.dataset.testVinnieGreetingSeen === 'true',
    null,
    { timeout: 60_000 },
  );
}

// ------------------------------------------------------------------------------------------------ 3D itself

test('главная: настоящий 3D Винни рисуется на холсте, ошибок в консоли нет', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    // The render tier follows the real device (≤ 4 cores or ≤ 2 GB → light rendering), whatever machine runs the test.
    const expected = await page.evaluate(() => {
      const n = navigator as Navigator & { deviceMemory?: number };
      return (n.hardwareConcurrency !== undefined && n.hardwareConcurrency <= 4) || (n.deviceMemory !== undefined && n.deviceMemory <= 2) ? 'low' : 'high';
    });
    assert.equal(await attr(page, 'quality'), expected);
    const box = await page.locator('canvas[aria-hidden="true"]').first().boundingBox();
    assert.ok(box && box.width > 150 && box.height > 200, 'у холста есть размер');

    // «Холст не пустой»: PNG пустого холста того же размера ≈ 1 КБ, с персонажем ≈ 40 КБ (измерено); порог — в 10 раз.
    const blank = await (async () => {
      const p = await ctx.newPage();
      await p.setContent(`<div id="x" style="width:${Math.round(box!.width)}px;height:${Math.round(box!.height)}px"><canvas style="width:100%;height:100%"></canvas></div>`);
      const n = (await p.locator('#x').screenshot({ omitBackground: true })).length;
      await p.close();
      return n;
    })();
    await page.waitForTimeout(500);
    const drawn = (await vinnie(page).screenshot({ omitBackground: true })).length;
    assert.ok(drawn > blank * 10, `холст пустой? PNG ${drawn} байт, пустой ${blank}`);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('главная: Винни приветствует при первом визите, затем возвращается в покой', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    await observeGreeting(page);
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await waitForGreeting(page);
    await waitState(page, 'idle', 6_000);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('нажатие на Винни открывает подсказку и запускает реакцию «подсказка»; работает с клавиатуры', { ...T, skip }, async () => {
  const { ctx, page } = await newPage();
  try {
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    await waitState(page, 'idle', 8_000);
    const btn = page.getByRole('button', { name: /Винни: нажмите, чтобы получить подсказку/ });
    assert.equal(await page.getByText('Как со мной разговаривать').count(), 0);
    await btn.click();
    await page.getByText('Как со мной разговаривать').waitFor({ timeout: 3_000 });
    await waitState(page, 'help', 3_000);
    // keyboard: focus + Enter toggles the hint again
    await btn.focus();
    await page.keyboard.press('Enter');
    await page.getByText('Как со мной разговаривать').waitFor({ state: 'detached', timeout: 3_000 });
    const size = await btn.boundingBox();
    assert.ok(size && size.width >= 48 && size.height >= 48, 'область нажатия не меньше 48 px');
  } finally {
    await ctx.close();
  }
});

// ------------------------------------------------------------------------------------------------ fallbacks

test('без WebGL показывается прежняя плоская иллюстрация, приложение работает', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage({}, () => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (/webgl/i.test(type)) return null;
      return (orig as any).call(this, type, ...rest);
    } as any;
  });
  try {
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(page, 'fallback', 15_000);
    assert.equal(await attr(page, 'reason'), 'webgl-unavailable');
    assert.equal(await page.locator('[data-vinnie-render] canvas').count(), 0, 'холста нет');
    assert.ok((await vinnie(page).locator('svg').count()) > 0, 'вместо него — прежний Винни (SVG)');
    // the big button still works
    await hero(page).getByRole('button', { name: 'Спросить Винни' }).click();
    await page.waitForFunction(() => location.search.includes('view=chat'), null, { timeout: 5_000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('«меньше анимации» (система и настройка): Винни показывается неподвижной позой, цикла кадров нет', { ...T, skip }, async () => {
  // 1) the operating-system preference
  const a = await newPage({ reducedMotion: 'reduce' });
  try {
    await a.page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(a.page, 'webgl');
    assert.equal(await attr(a.page, 'animated'), 'no');
    await waitState(a.page, 'idle', 8_000);
    const s1 = await vinnie(a.page).screenshot({ omitBackground: true });
    await a.page.waitForTimeout(1300);
    const s2 = await vinnie(a.page).screenshot({ omitBackground: true });
    assert.ok(s1.equals(s2), 'в режиме «меньше анимации» картинка неподвижна');
    assert.deepEqual(a.errors, []);
  } finally {
    await a.ctx.close();
  }
  // 2) the app setting
  const b = await newPage({}, () => {
    localStorage.setItem('vnuchok_app_settings_v2', JSON.stringify({ reduceMotion: true }));
  });
  try {
    await b.page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(b.page, 'webgl');
    assert.equal(await attr(b.page, 'animated'), 'no');
  } finally {
    await b.ctx.close();
  }
  // 3) control: with motion allowed the picture really moves (otherwise the check above would prove nothing)
  const c = await newPage();
  try {
    await c.page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(c.page, 'webgl');
    await waitState(c.page, 'idle', 8_000);
    assert.equal(await attr(c.page, 'animated'), 'yes');
    const frames: Buffer[] = [];
    for (let i = 0; i < 4; i++) {
      frames.push(await vinnie(c.page).screenshot({ omitBackground: true }));
      await c.page.waitForTimeout(700);
    }
    assert.ok(new Set(frames.map((f) => f.toString('base64'))).size > 1, 'контроль: в обычном режиме Винни «дышит»');
  } finally {
    await c.ctx.close();
  }
});

test('потеря WebGL-контекста: запасной вариант, затем восстановление 3D', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    await page.evaluate(() => {
      const c = document.querySelector('[data-vinnie-render] canvas') as HTMLCanvasElement;
      const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGL2RenderingContext;
      (window as any).__lose = gl.getExtension('WEBGL_lose_context');
      (window as any).__lose.loseContext();
    });
    await waitRender(page, 'fallback', 10_000);
    assert.equal(await attr(page, 'reason'), 'context-lost');
    assert.ok((await vinnie(page).locator('svg').count()) > 0, 'пока контекст потерян — плоский Винни');
    await page.evaluate(() => (window as any).__lose.restoreContext());
    await waitRender(page, 'webgl', 30_000);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('освобождение ресурсов: после многих переходов живёт не больше одного WebGL-контекста', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage({}, () => {
    const orig = HTMLCanvasElement.prototype.getContext;
    (window as any).__gls = [] as WebGLRenderingContext[];
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      const r = (orig as any).call(this, type, ...rest);
      if (r && /webgl/i.test(type) && !(window as any).__gls.includes(r)) (window as any).__gls.push(r);
      return r;
    } as any;
  });
  try {
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    const nav = page.locator('nav[aria-label="Основная навигация"]');
    for (let i = 0; i < 5; i++) {
      await nav.getByText('Помощник', { exact: true }).click();
      await waitRender(page, 'webgl');
      await nav.getByText('Главная', { exact: true }).click();
      await waitRender(page, 'webgl');
    }
    await page.waitForTimeout(500);
    const { created, live } = await page.evaluate(() => {
      const all = (window as any).__gls as WebGLRenderingContext[];
      return { created: all.length, live: all.filter((g) => !g.isContextLost()).length };
    });
    assert.ok(created >= 10, `переходы действительно пересоздавали сцену (создано контекстов: ${created})`);
    assert.ok(live <= 1, `утечка контекстов: живых ${live} из ${created}`);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

// ------------------------------------------------------------------------------------------------ assistant

async function ask(page: any, text: string) {
  await page.fill('#vinni-question-input', text);
  await page.getByRole('button', { name: /Отправить вопрос Винни/ }).click();
}

test('помощник: состояние «думает» на время запроса, ответ приходит потоком, ошибок нет', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    fakeModel.reset();
    fakeModel.enqueue({ chunks: ['Откройте «Настройки», ', 'затем «Экран» и ', 'выберите размер шрифта.'], usage: { prompt: 80, output: 18 } });
    await page.route('**/api/ai/chat', async (route: any) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await page.goto(`${server.baseUrl}/?view=chat`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    await ask(page, 'Как увеличить шрифт на телефоне?');
    await waitState(page, 'thinking', 3_000);
    await page.getByText(/Винни внимательно изучает вопрос/).first().waitFor({ timeout: 3_000 });
    await page.waitForFunction(() => !document.body.innerText.includes('Винни внимательно изучает вопрос'), null, { timeout: 30_000 });
    await page.getByText('выберите размер шрифта.').first().waitFor({ timeout: 5_000 });
    assert.equal(await page.getByText('Нет связи с сервером Винни').count(), 0, 'ответ пришёл от сервера: сообщения о сбое нет');
    // under the answer there are real actions
    for (const name of ['Объясни проще', 'Подробнее', 'По шагам', 'Копировать']) await page.getByRole('button', { name }).first().waitFor({ timeout: 3_000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('помощник: нет связи с сервером — Винни реагирует, понятное сообщение и «Повторить вопрос», никакого выдуманного ответа', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    fakeModel.reset();
    fakeModel.enqueue({ text: 'Позвонить внуку по видео можно через «Видеозвонок».' });
    let fail = true;
    await page.route('**/api/ai/chat', (route: any) => (fail ? route.abort('connectionrefused') : route.continue()));
    await page.goto(`${server.baseUrl}/?view=chat`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    await ask(page, 'Как позвонить внуку по видеосвязи?');
    await waitState(page, 'error', 5_000);
    const notice = page.getByRole('alert').filter({ hasText: 'Нет связи с сервером Винни' });
    await notice.waitFor({ timeout: 5_000 });
    assert.equal(await page.getByText('Ответ из встроенной базы знаний').count(), 0, 'подмены ответом из базы знаний нет');
    assert.equal(await page.locator('[data-msg-role="bot"]').count(), 1, 'в разговоре только приветствие: ответа ИИ не выдумано');

    // «Повторить вопрос» works once the server is back, and the notice goes away
    fail = false;
    await notice.getByRole('button', { name: 'Повторить вопрос' }).click();
    await page.getByRole('alert').filter({ hasText: 'Нет связи с сервером Винни' }).waitFor({ state: 'detached', timeout: 15_000 });
    await page.getByText('Позвонить внуку по видео можно через «Видеозвонок».').first().waitFor({ timeout: 10_000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('помощник: ИИ на сервере недоступен — честное сообщение и готовые инструкции, подписанные «это не ответ ИИ»', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    await page.goto(`${noAiServer.baseUrl}/?view=chat`, { waitUntil: 'networkidle' });
    await ask(page, 'Как войти в Госуслуги?');
    const notice = page.getByRole('alert').filter({ hasText: 'Помощник сейчас недоступен' });
    await notice.waitFor({ timeout: 10_000 });
    assert.match(await notice.innerText(), /это не ответ ИИ/);
    assert.equal(await page.locator('[data-msg-role="bot"]').count(), 1, 'ответа ИИ в разговоре нет');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('помощник: «Стоп» оставляет уже написанное и помечает ответ как неполный; «Повторить» просит заново', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    fakeModel.reset();
    fakeModel.onRequest((q) => (q.stream ? { chunks: ['Первая часть ответа. '], delayMs: 1, hang: false, dieAfterChunks: true } : undefined));
    await page.goto(`${server.baseUrl}/?view=chat`, { waitUntil: 'networkidle' });
    await ask(page, 'Расскажи про Wi-Fi');
    await page.getByText('Первая часть ответа.').first().waitFor({ timeout: 10_000 });
    await page.getByText(/Ответ остановлен или оборвался/).first().waitFor({ timeout: 10_000 });
    fakeModel.reset();
    fakeModel.enqueue({ text: 'Полный ответ про Wi-Fi.' });
    await page.getByRole('button', { name: 'Повторить', exact: true }).first().click();
    await page.getByText('Полный ответ про Wi-Fi.').first().waitFor({ timeout: 10_000 });
    assert.equal(await page.getByText('Первая часть ответа.').count(), 0, 'повтор не задвоил текст');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('помощник: вопрос о здоровье — заметное предупреждение с 112 и 103; обычный вопрос — спокойная подсказка', { ...T, skip }, async () => {
  const { ctx, page } = await newPage();
  try {
    await page.goto(`${server.baseUrl}/?view=chat`, { waitUntil: 'networkidle' });
    const notices = page.locator('[data-testid="assistant-notices"]');
    await notices.waitFor();
    assert.match(await notices.innerText(), /Винни не врач/);
    assert.doesNotMatch(await notices.innerText(), /Вопрос о здоровье/);

    await page.fill('#vinni-question-input', 'У меня болит голова и давление, что делать?');
    const text = await notices.innerText();
    assert.match(text, /Вопрос о здоровье: Винни не врач/);
    assert.match(text, /не ставит диагнозы и не назначает лечение/);
    assert.match(text, /112/);
    assert.match(text, /103/);
    assert.equal(await notices.locator('[role="status"]').count() >= 1, true);

    await page.fill('#vinni-question-input', 'Как установить WhatsApp?');
    assert.doesNotMatch(await notices.innerText(), /Вопрос о здоровье/);
  } finally {
    await ctx.close();
  }
});

// ------------------------------------------------------------------------------------------------ layout & the rest of the product

const VIEWPORTS = [
  { name: 'телефон', width: 390, height: 844, mobile: true },
  { name: 'планшет', width: 820, height: 1180, mobile: true },
  { name: 'десктоп', width: 1280, height: 800, mobile: false },
];

for (const vp of VIEWPORTS) {
  test(`адаптивность (${vp.name} ${vp.width}×${vp.height}): нет горизонтальной прокрутки, Винни и главная кнопка на первом экране`, { ...T, skip }, async () => {
    const { ctx, page, errors } = await newPage({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile });
    try {
      await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
      await waitRender(page, 'webgl');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 1, `горизонтальная прокрутка: ${overflow}px`);
      const v = await vinnie(page).boundingBox();
      assert.ok(v && v.y >= 0 && v.y + v.height * 0.6 <= vp.height, 'Винни виден на первом экране');
      const cta = await hero(page).getByRole('button', { name: 'Спросить Винни' }).boundingBox();
      assert.ok(cta && cta.y + cta.height <= vp.height, 'кнопка «Спросить Винни» на первом экране');
      assert.ok(cta!.height >= 56, `кнопка достаточно большая: ${cta!.height}px`);
      // Vinnie must not cover any control: nothing interactive sits under his box
      const covered = await page.evaluate(() => {
        const el = document.querySelector('[data-vinnie-render]') as HTMLElement;
        const r = el.getBoundingClientRect();
        const hit = (x: number, y: number) => document.elementsFromPoint(x, y).some((n) => n !== el && !el.contains(n) && /^(A|BUTTON|INPUT|TEXTAREA|SELECT)$/.test(n.tagName) && !n.contains(el));
        return [[0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9], [0.5, 0.5]].filter(([fx, fy]) => hit(r.left + r.width * fx, r.top + r.height * fy)).length;
      });
      assert.equal(covered, 0, 'Винни не перекрывает кнопки');
      assert.deepEqual(errors, []);
    } finally {
      await ctx.close();
    }
  });
}

test('существующие функции после редизайна: пути с главной, экстренные номера, режим «Мне удобно»', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    for (const [label, view] of [
      ['Инструкции', 'instructions'],
      ['Полезные телефоны', 'phones'],
      ['Семья', 'family'],
    ] as const) {
      await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
      await hero(page).getByRole('button', { name: label }).click();
      await page.waitForFunction((v: string) => location.search.includes(`view=${v}`), view, { timeout: 5_000 });
    }
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    const comfort = page.getByRole('button', { name: /Мне удобно/ }).last();
    assert.equal(await comfort.getAttribute('aria-pressed'), 'false');
    await comfort.click();
    assert.equal(await page.getByRole('button', { name: /Режим «Мне удобно»: включён/ }).getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'Экстренные номера' }).click();
    await page.getByText(/112/).first().waitFor({ timeout: 5_000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('главная честна: нет вымышленного напоминания, показано состояние аккаунта', { ...T, skip }, async () => {
  const { ctx, page } = await newPage();
  try {
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    const body = await page.locator('body').innerText();
    assert.doesNotMatch(body, /Позвонить дочери/, 'вшитая заглушка-напоминание убрана');
    assert.doesNotMatch(body, /24 апреля 2025/, 'вшитая «новость» от 24 апреля 2025 убрана');
    assert.match(body, /Напоминаний пока нет/);
    assert.match(body, /Вы пока не вошли/);
    assert.equal(await page.getByRole('heading', { level: 1 }).count(), 1, 'один заголовок первого уровня');
  } finally {
    await ctx.close();
  }
});

// ------------------------------------------------------------------------------------------------ accessibility (axe-core)

function axeSource(): string {
  return fs.readFileSync(path.join(REPO_ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf-8');
}

test('доступность (axe-core, WCAG 2.x A/AA): в новых блоках главной и помощника нет серьёзных нарушений', { ...T, skip }, async () => {
  // axe-core is injected as inline script by the test tool; the Content-Security-Policy (release 1.1) rightly forbids that for
  // pages, so this one context lets the TEST TOOL in. The policy itself is verified in tests/e2e/csp.e2e.test.ts.
  const { ctx, page } = await newPage({ bypassCSP: true });
  try {
    const run = async (url: string, include: string[]) => {
      await page.goto(`${server.baseUrl}${url}`, { waitUntil: 'networkidle' });
      await waitRender(page, 'webgl');
      await page.addScriptTag({ content: axeSource() });
      return page.evaluate(
        async (inc: string[]) => {
          const r = await (window as any).axe.run({ include: inc.map((s) => [s]) }, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
          return r.violations.map((v: any) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
        },
        include
      );
    };
    const home = await run('/', ['section[aria-labelledby="home-hero-title"]', 'section[aria-labelledby="home-tools-title"]', 'section[aria-labelledby="home-account-title"]']);
    assert.deepEqual(home.filter((v: any) => v.impact === 'serious' || v.impact === 'critical'), [], `главная: ${JSON.stringify(home)}`);
    const chat = await run('/?view=chat', ['[data-testid="assistant-notices"]']);
    assert.deepEqual(chat.filter((v: any) => v.impact === 'serious' || v.impact === 'critical'), [], `помощник: ${JSON.stringify(chat)}`);
  } finally {
    await ctx.close();
  }
});

// ------------------------------------------------------------------------------------------------ performance

test('производительность: частота кадров ограничена; вне экрана и при «меньше анимации» кадры не рисуются', { ...T, skip }, async () => {
  const countClears = () => {
    const proto = WebGL2RenderingContext.prototype;
    const orig = proto.clear;
    (window as any).__clears = 0;
    proto.clear = function (this: WebGL2RenderingContext, ...a: [number]) {
      (window as any).__clears++;
      return orig.apply(this, a);
    };
  };
  const fpsOver = async (page: any, ms: number) => {
    const c0 = await page.evaluate(() => (window as any).__clears as number);
    await page.waitForTimeout(ms);
    const c1 = await page.evaluate(() => (window as any).__clears as number);
    return (c1 - c0) / (ms / 1000);
  };

  const { ctx, page, errors } = await newPage({}, countClears);
  try {
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    await page.waitForTimeout(800);
    const cap = (await attr(page, 'quality')) === 'low' ? 30 : 45;
    const fps = await fpsOver(page, 2000);
    assert.ok(fps > 3, `рендер жив: ${fps.toFixed(1)} кадров/с`);
    assert.ok(fps <= cap * 1.15, `частота ограничена ${cap} кадр/с, измерено ${fps.toFixed(1)}`);

    // Vinnie scrolled out of view → the loop stops
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(700);
    const hidden = await page.evaluate(() => {
      const r = (document.querySelector('[data-vinnie-render]') as HTMLElement).getBoundingClientRect();
      return r.bottom < 0 || r.top > window.innerHeight;
    });
    assert.ok(hidden, 'тест: Винни действительно вне экрана');
    const offscreen = await fpsOver(page, 1500);
    assert.ok(offscreen < 1, `вне экрана кадры не рисуются: ${offscreen.toFixed(1)} кадров/с`);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }

  const still = await newPage({ reducedMotion: 'reduce' }, countClears);
  try {
    await still.page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(still.page, 'webgl');
    await still.page.waitForTimeout(1500);
    const f = await fpsOver(still.page, 1500);
    assert.ok(f < 1, `в режиме «меньше анимации» постоянного цикла нет: ${f.toFixed(1)} кадров/с`);
  } finally {
    await still.ctx.close();
  }
});

// ------------------------------------------------------------------------------------------------ the whole app still works

const ALL_VIEWS = ['home', 'chat', 'instructions', 'videos', 'scam', 'scenarios', 'social', 'health', 'news', 'phones', 'svo', 'favorites', 'history', 'settings', 'auth', 'profile', 'family', 'feedback', 'admin_status', 'contacts', 'privacy'];

test('все разделы приложения открываются без ошибок в консоли', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    const bad: string[] = [];
    for (const v of ALL_VIEWS) {
      const before = errors.length;
      await page.goto(`${server.baseUrl}/?view=${v}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(250);
      const len = (await page.locator('body').innerText()).length;
      if (len < 60) bad.push(`${v}: пустая страница (${len} знаков)`);
      if (errors.length > before) bad.push(`${v}: ${errors.slice(before).join(' | ')}`);
    }
    assert.deepEqual(bad, [], `проблемы в разделах: ${bad.join(' ;; ')}`);
  } finally {
    await ctx.close();
  }
});

test('регистрация и вход через интерфейс работают; Винни приветствует вошедшего по имени', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  const name = testName('Тест Интерфейс');
  try {
    // The first-visit greeting plays out (and is spent) BEFORE signing in, so the greeting seen afterwards
    // can only be the one for the signed-in person.
    await observeGreeting(page);
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await waitForGreeting(page);
    await waitState(page, 'idle', 8_000);

    await page.goto(`${server.baseUrl}/?view=auth`, { waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: /Создать аккаунт/ }).click();
    await page.fill('#auth-username-input', name);
    await page.fill('#auth-password-input', 'ui-e2e-pass-1');
    await page.locator('form button[type="submit"]').first().click();
    await page.waitForFunction(() => !location.search.includes('view=auth'), null, { timeout: 15_000 });

    await page.goto(`${server.baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { level: 1 }).filter({ hasText: name }).waitFor({ timeout: 10_000 });
    await waitForGreeting(page);
    await page.getByText(`Вы вошли как ${name}`).waitFor({ timeout: 5_000 });

    // sign out (the API call the app's button makes) and come back: the person is a guest again
    const out = await page.evaluate(async () => (await fetch('/api/auth/logout', { method: 'POST' })).status);
    assert.equal(out, 200);
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await page.getByText('Вы пока не вошли').waitFor({ timeout: 10_000 });

    // sign in again through the form
    await page.goto(`${server.baseUrl}/?view=auth`, { waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: /^Войти/ }).click();
    await page.fill('#auth-username-input', name);
    await page.fill('#auth-password-input', 'ui-e2e-pass-1');
    await page.locator('form button[type="submit"]').first().click();
    await page.waitForFunction(() => !location.search.includes('view=auth'), null, { timeout: 15_000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

// ------------------------------------------------------------------------------------------------ keyboard and text size

test('клавиатура: фокус виден на кнопках главной и на Винни; «Спросить Винни» открывается клавишей Enter', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    const seen: Record<string, boolean> = {};
    for (let i = 0; i < 60 && !(seen['Спросить Винни'] && seen['Винни: нажмите']); i++) {
      await page.keyboard.press('Tab');
      // «Кольцо» = внешний вид ИЗМЕНИЛСЯ из-за фокуса (у основной кнопки и без фокуса есть тень, поэтому
      // просто «есть box-shadow» ничего не доказывает): сравниваем элемент в фокусе и сразу после blur().
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const look = () => {
          const cs = getComputedStyle(el);
          // an outline only counts when it is really drawn (with `outline-style: none` the browser still reports
          // a differing «width» for focused and unfocused states, which is not a visible ring)
          const outline = cs.outlineStyle !== 'none' ? `${cs.outlineStyle}|${cs.outlineWidth}|${cs.outlineColor}` : 'none';
          return `${cs.boxShadow}|${outline}`;
        };
        const focused = look();
        el.blur();
        const unfocused = look();
        el.focus();
        return { name: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 60), ring: focused !== unfocused, inHero: Boolean(el.closest('section[aria-labelledby="home-hero-title"]')) };
      });
      for (const key of ['Спросить Винни', 'Винни: нажмите']) {
        // the page has several buttons with similar names: only the ones inside the NEW hero count
        if (info.inHero && info.name.includes(key)) {
          assert.ok(info.ring, `у «${key}» при фокусе с клавиатуры нет видимого кольца`);
          seen[key] = true;
        }
      }
    }
    assert.ok(seen['Спросить Винни'] && seen['Винни: нажмите'], 'обе кнопки достижимы клавишей Tab');
    // keyboard-only: reach «Спросить Винни» and press Enter
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await hero(page).getByRole('button', { name: 'Спросить Винни' }).focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.search.includes('view=chat'), null, { timeout: 5_000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('самый крупный текст (XXL) на телефоне: нет горизонтальной прокрутки, главная кнопка и Винни доступны', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, () => {
    localStorage.setItem('vnuchok_app_settings_v2', JSON.stringify({ fontSize: 'xxl' }));
  });
  try {
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-fontsize')), 'xxl');
    assert.equal(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)), 26, 'корневой размер шрифта 26 px');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `горизонтальная прокрутка: ${overflow}px`);
    const cta = hero(page).getByRole('button', { name: 'Спросить Винни' });
    await cta.scrollIntoViewIfNeeded();
    const box = await cta.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 391, 'кнопка целиком в ширине экрана');
    // the heading really grew with the setting (rem-based, not fixed px)
    const h1 = await page.getByRole('heading', { level: 1 }).evaluate((e: HTMLElement) => parseFloat(getComputedStyle(e).fontSize));
    assert.ok(h1 >= 26 * 1.875 - 1, `заголовок следует настройке размера текста: ${h1}px`);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});
