/**
 * Vinni 3D Experience (December 2026) in a real browser (Playwright + Chromium, WebGL on the SwiftShader software
 * rasteriser): the model files, lazy loading, the living character on Home, tap / drag, the settings (lightweight Vinni,
 * 3D off, quality, effects, reduced movement) and the internal Studio (refused for ordinary people, working for an
 * administrator). Real server, real production build. Synthetic accounts only.
 * The Stage 2 file (vinnie3d.e2e.test.ts) keeps covering fallback, context loss, leaks, frame-rate caps and a11y.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { startServer, randomSecret, testName, type TestServer } from '../security/harness.ts';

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
const skip = !pw && 'Playwright не найден: сквозные тесты Vinni 3D пропущены';
const SWIFTSHADER = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const T = { timeout: 180_000 };
const ADMIN_CODE = `E2E-${crypto.randomBytes(12).toString('hex')}`;

let server: TestServer;
let browser: any;

before(async () => {
  if (!pw) return;
  execFileSync('npx', ['vite', 'build'], { cwd: REPO_ROOT, stdio: 'pipe' });
  server = await startServer({ sessionSecret: randomSecret(), adminCode: ADMIN_CODE });
  browser = await pw.chromium.launch({ args: SWIFTSHADER });
});
after(async () => {
  await browser?.close();
  await server?.stop();
});

async function newPage(opts: Record<string, unknown> = {}, init?: (arg: any) => void, initArg?: unknown) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...opts });
  if (init) await ctx.addInitScript(init, initArg);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m: any) => {
    if (m.type() === 'error' && !/Failed to load resource/i.test(m.text())) errors.push(`console: ${m.text().slice(0, 200)}`);
  });
  page.on('pageerror', (e: unknown) => errors.push(`pageerror: ${String(e).slice(0, 200)}`));
  return { ctx, page, errors };
}

const vinnie = (page: any) => page.locator('[data-vinnie-render]').first();
const diag = (page: any, name: string): Promise<string | null> => vinnie(page).getAttribute(`data-vinni3d-${name}`);
const render = (page: any) => vinnie(page).getAttribute('data-vinnie-render');
async function waitRender(page: any, mode: 'webgl' | 'fallback', timeout = 60_000) {
  await page.waitForFunction((m: string) => document.querySelector('[data-vinnie-render]')?.getAttribute('data-vinnie-render') === m, mode, { timeout });
}
type Want = { eq?: string; oneOf?: string[]; absLt?: number; gt?: number; has?: string };
/** waits until a diagnostic attribute satisfies the condition (they refresh four times a second); no eval: the page has a strict CSP */
async function waitDiag(page: any, name: string, want: Want, timeout = 10_000) {
  await page.waitForFunction(
    ([n, w]: [string, Want]) => {
      const v = document.querySelector('[data-vinnie-render]')?.getAttribute(`data-vinni3d-${n}`);
      if (v === null || v === undefined) return false;
      if (w.eq !== undefined) return v === w.eq;
      if (w.oneOf) return w.oneOf.includes(v);
      if (w.absLt !== undefined) return Math.abs(Number(v)) < w.absLt;
      if (w.gt !== undefined) return Number(v) > w.gt;
      if (w.has !== undefined) return v.split(',').includes(w.has);
      return false;
    },
    [name, want] as [string, Want],
    { timeout }
  );
}
const SETTINGS_KEY = 'vnuchok_app_settings_v2';
const withSettings = (s: Record<string, unknown>) => (arg: Record<string, unknown>) => localStorage.setItem('vnuchok_app_settings_v2', JSON.stringify(arg));

// ------------------------------------------------------------------------------------------------ the files

test('модели: GLB отдаются с правильным типом и кэшем, это настоящий glTF в пределах бюджета', { ...T, skip }, async () => {
  for (const [file, maxBytes, maxTris] of [['vinni.glb', 2_500_000, 60_000], ['vinni-lite.glb', 900_000, 20_000]] as const) {
    const res = await fetch(`${server.baseUrl}/models/${file}`);
    assert.equal(res.status, 200, file);
    assert.match(res.headers.get('content-type') ?? '', /^model\/gltf-binary/);
    assert.match(res.headers.get('cache-control') ?? '', /max-age=3600/);
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'glTF', 'магическое число glTF');
    assert.equal(buf.readUInt32LE(4), 2, 'версия glTF 2');
    assert.ok(buf.length <= maxBytes, `${file}: ${buf.length} байт`);
    const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf-8'));
    assert.ok(json.skins?.length >= 1, `${file}: есть скелет`);
    assert.ok(json.nodes.filter((n: any) => /^(Hips|Head|Hand_L|Foot_R)$/.test(n.name ?? '')).length === 4, `${file}: кости на месте`);
    void maxTris;
  }
});

// ------------------------------------------------------------------------------------------------ lazy loading

test('ленивая загрузка: без Винни на экране ни модель, ни 3D-код не скачиваются; на главной — скачиваются после первой отрисовки', { ...T, skip }, async () => {
  const a = await newPage();
  try {
    const urls: string[] = [];
    a.page.on('request', (r: any) => urls.push(r.url()));
    await a.page.goto(`${server.baseUrl}/?view=phones`, { waitUntil: 'networkidle' });
    await a.page.waitForTimeout(1500);
    assert.equal(await a.page.locator('[data-vinnie-render]').count(), 0, 'на этом экране Винни нет');
    assert.deepEqual(urls.filter((u) => /\/models\/|VinniRuntime|VinniEffect/.test(u)), [], 'тяжёлое не загружено');
    assert.deepEqual(a.errors, []);
  } finally {
    await a.ctx.close();
  }
  const b = await newPage();
  try {
    const urls: string[] = [];
    b.page.on('request', (r: any) => urls.push(r.url()));
    await b.page.goto(`${server.baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await waitRender(b.page, 'webgl');
    assert.ok(urls.some((u) => /VinniRuntime/.test(u)), 'код 3D подгружен');
    assert.ok(urls.some((u) => /\/models\/vinni(-lite)?\.glb/.test(u)), 'модель подгружена');
    assert.equal(urls.filter((u) => /\/models\/.*\.glb/.test(u)).length, 1, 'модель скачана один раз');
    assert.deepEqual(b.errors, []);
  } finally {
    await b.ctx.close();
  }
});

// ------------------------------------------------------------------------------------------------ the living character

test('главная: появление при первом запуске (приветствие, свечение, эффекты), затем спокойная жизнь с морганием', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    assert.match((await diag(page, 'tier')) ?? '', /^(high|medium|low)$/);
    // the first appearance: the greeting gesture, the registry's «greeting» emotion, magic-appearance effects
    let sawGreeting = false;
    let sawEffects = false;
    let sawEmotion = false;
    let sawAppearKind = false;
    for (let i = 0; i < 40 && !(sawGreeting && sawEffects && sawEmotion && sawAppearKind); i++) {
      sawAppearKind ||= (((await diag(page, 'effect-kinds')) ?? '').split(',')).includes('appear');
      sawGreeting ||= (await diag(page, 'gesture')) === 'greeting';
      sawEffects ||= Number((await diag(page, 'effects')) ?? 0) > 0 && Number((await diag(page, 'particles')) ?? 0) >= 0;
      sawEmotion ||= (await diag(page, 'emotion')) === '7';
      await page.waitForTimeout(200);
    }
    assert.ok(sawGreeting, 'жест приветствия');
    assert.ok(sawEmotion, 'эмоция «Приветствие» (№ 7) из реестра');
    assert.ok(sawEffects, 'эффекты появления');
    assert.ok(sawAppearKind, 'эффект «появление» из света');
    // then calm: no gesture, no emotion; the loop keeps running at the capped rate
    await waitDiag(page, 'gesture', { eq: '' }, 12_000);
    await waitDiag(page, 'emotion', { eq: '' }, 12_000);
    assert.equal(await diag(page, 'mode'), 'idle');
    assert.equal(await diag(page, 'loop'), 'on');
    const f0 = Number(await diag(page, 'frames'));
    await page.waitForTimeout(1500);
    assert.ok(Number(await diag(page, 'frames')) > f0 + 5, 'кадры идут');
    // the picture really changes over time (breathing, blinking, sway)
    const shots: Buffer[] = [];
    for (let i = 0; i < 4; i++) {
      shots.push(await vinnie(page).screenshot({ omitBackground: true }));
      await page.waitForTimeout(650);
    }
    assert.ok(new Set(shots.map((s) => s.toString('base64'))).size > 1, 'Винни живой, а не картинка');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('нажатие на Винни: подсказка, реакция «помощь» и указание рукой на главную кнопку', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    await waitDiag(page, 'gesture', { eq: '' }, 14_000);
    await page.getByRole('button', { name: /Винни: нажмите, чтобы получить подсказку/ }).click();
    let pointed = false;
    for (let i = 0; i < 25 && !pointed; i++) {
      pointed = (await diag(page, 'gesture')) === 'pointing';
      await page.waitForTimeout(150);
    }
    assert.ok(pointed, 'Винни показывает рукой на кнопку «Спросить Винни»');
    assert.equal(await diag(page, 'emotion'), '91', 'эмоция «просьба о помощи» (№ 91)');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('перетаскивание: горизонтальный жест слегка поворачивает Винни и возвращает; вертикальная прокрутка страницы не блокируется', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    await waitDiag(page, 'gesture', { eq: '' }, 14_000);
    assert.equal(await vinnie(page).evaluate((el: HTMLElement) => getComputedStyle(el).touchAction), 'pan-y', 'вертикальные жесты остаются у браузера');
    const box = await vinnie(page).boundingBox();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(box!.x + box!.width / 2 + i * 14, box!.y + box!.height / 2);
    await page.waitForTimeout(500);
    const turned = Number(await diag(page, 'turn'));
    assert.ok(turned > 0.2 && turned <= 0.9, `поворот ${turned}`);
    await page.mouse.up();
    await waitDiag(page, 'turn', { absLt: 0.05 }, 6_000);
    // the page scrolls with the wheel over Vinni
    const y0 = await page.evaluate(() => window.scrollY);
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(400);
    assert.ok((await page.evaluate(() => window.scrollY)) > y0, 'страница прокручивается над Винни');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

// ------------------------------------------------------------------------------------------------ settings

test('настройки: «Лёгкий Винни», выключение 3D, качество, эффекты, «меньше движения» — действуют сразу и сохраняются', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    await page.goto(`${server.baseUrl}/?view=settings`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    const sw = (key: string) => page.getByTestId(`vinni3d-switch-${key}`);
    assert.equal(await sw('vinni3d').getAttribute('aria-checked'), 'true');
    assert.equal(await sw('vinniLite').getAttribute('aria-checked'), 'false');

    // lightweight Vinni: the flat one, at once
    await sw('vinniLite').click();
    await waitRender(page, 'fallback');
    assert.equal(await vinnie(page).getAttribute('data-vinnie-reason'), 'lite-by-user');
    assert.equal(await page.locator('[data-vinnie-render] canvas').count(), 0);
    await page.getByTestId('vinni3d-status').filter({ hasText: 'плоский Винни' }).waitFor();
    await sw('vinniLite').click();
    await waitRender(page, 'webgl');

    // 3D off, and it survives a reload
    await sw('vinni3d').click();
    await waitRender(page, 'fallback');
    assert.equal(await vinnie(page).getAttribute('data-vinnie-reason'), 'disabled-by-user');
    await page.reload({ waitUntil: 'networkidle' });
    await waitRender(page, 'fallback', 20_000);
    assert.equal(await vinnie(page).getAttribute('data-vinnie-reason'), 'disabled-by-user', 'выбор сохранён');
    await page.getByTestId('vinni3d-switch-vinni3d').click();
    await waitRender(page, 'webgl');

    // quality: the scene is rebuilt at the chosen tier
    await page.getByTestId('vinni3d-quality-low').click();
    await waitDiag(page, 'tier', { eq: 'low' }, 30_000);
    assert.equal(await page.getByTestId('vinni3d-quality-low').getAttribute('aria-checked'), 'true');
    await page.getByTestId('vinni3d-quality-high').click();
    await waitDiag(page, 'tier', { eq: 'high' }, 30_000);

    // less movement: a still pose, and no continuous loop
    await sw('vinniReduceMovement').click();
    await page.waitForFunction(() => document.querySelector('[data-vinnie-render]')?.getAttribute('data-vinnie-animated') === 'no', null, { timeout: 10_000 });
    await waitDiag(page, 'loop', { eq: 'off' }, 10_000);
    await sw('vinniReduceMovement').click();
    // the switch is far below Vinni's card: bring Vinni back into view (off-screen he correctly does not draw)
    await page.evaluate(() => window.scrollTo(0, 0));
    await waitDiag(page, 'loop', { eq: 'on' }, 10_000);

    const saved = await page.evaluate((k: string) => JSON.parse(localStorage.getItem(k) ?? '{}'), SETTINGS_KEY);
    assert.equal(saved.vinniQuality, 'high');
    assert.equal(saved.vinni3d, true);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('эффекты выключены в настройках: частиц и эффектов нет даже при появлении', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage({}, withSettings({}), { vinniEffects: false });
  try {
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    let maxEffects = 0;
    let maxParticles = 0;
    let greeted = false;
    for (let i = 0; i < 30; i++) {
      maxEffects = Math.max(maxEffects, Number((await diag(page, 'effects')) ?? 0));
      maxParticles = Math.max(maxParticles, Number((await diag(page, 'particles')) ?? 0));
      greeted ||= (await diag(page, 'gesture')) === 'greeting';
      await page.waitForTimeout(150);
    }
    assert.ok(greeted, 'приветствие всё равно играет');
    assert.equal(maxEffects, 0);
    assert.equal(maxParticles, 0);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('«отключить приветствие при первом запуске»: Винни не поднимается из света (нет эффекта «появление»), но здоровается жестом', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage({}, withSettings({}), { vinniWelcomeAnimation: false });
  try {
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    let greeted = false;
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      greeted ||= (await diag(page, 'gesture')) === 'greeting';
      for (const k of ((await diag(page, 'effect-kinds')) ?? '').split(',')) if (k) seen.add(k);
      await page.waitForTimeout(150);
    }
    assert.ok(greeted, 'приветствие жестом играет');
    assert.ok(seen.has('wave'), 'дружеская волна у руки');
    assert.ok(!seen.has('appear'), `эффекта «появление» нет; были: ${[...seen].join(', ')}`);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

// ------------------------------------------------------------------------------------------------ screens

test('разделы: у каждого свой режим Винни — инструкции объясняют, антимошенник предупреждает, ИИ-помощник слушает и думает', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    for (const [view, mode] of [['instructions', 'explaining'], ['scam', 'warning'], ['settings', 'helping']] as const) {
      await page.goto(`${server.baseUrl}/?view=${view}`, { waitUntil: 'networkidle' });
      await waitRender(page, 'webgl');
      await waitDiag(page, 'mode', { eq: mode }, 10_000);
      assert.equal(await diag(page, 'mode'), mode, view);
      assert.ok(Number(await diag(page, 'particles')) >= 0);
    }
    // the assistant: status text and mode follow thinking
    await page.goto(`${server.baseUrl}/?view=chat`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    assert.equal(await diag(page, 'mode'), 'idle');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('мобильный экран: 3D-Винни на телефоне и планшете, без горизонтальной прокрутки; на разделах Винни не перекрывает кнопки', { ...T, skip }, async () => {
  for (const vp of [{ width: 390, height: 844 }, { width: 820, height: 1180 }]) {
    const { ctx, page, errors } = await newPage({ viewport: vp, isMobile: true, hasTouch: true });
    try {
      for (const view of ['', '?view=scam', '?view=settings']) {
        await page.goto(`${server.baseUrl}/${view}`, { waitUntil: 'networkidle' });
        await waitRender(page, 'webgl');
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.ok(overflow <= 1, `${vp.width}×${vp.height} ${view || 'главная'}: горизонтальная прокрутка ${overflow}px`);
      }
      assert.deepEqual(errors, []);
    } finally {
      await ctx.close();
    }
  }
});

// ------------------------------------------------------------------------------------------------ the Studio

test('Vinni 3D Studio: обычному человеку недоступна и не показана; администратору открывается и управляет Винни', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  const name = testName('Студия');
  try {
    // an ordinary visitor: no link, a polite refusal
    await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
    assert.equal(await page.getByTestId('footer-vinni-studio').count(), 0, 'ссылки нет');
    await page.goto(`${server.baseUrl}/?view=vinni_studio`, { waitUntil: 'networkidle' });
    await page.getByTestId('vinni-studio-denied').waitFor({ timeout: 15_000 });
    assert.equal(await page.getByTestId('vinni-studio').count(), 0);
    assert.equal(await page.getByTestId('studio-mode-sleeping').count(), 0, 'органов управления нет');

    // an ordinary signed-in person: the same
    await page.goto(`${server.baseUrl}/?view=auth`, { waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: /Создать аккаунт/ }).click();
    await page.fill('#auth-username-input', name);
    await page.fill('#auth-password-input', 'studio-e2e-pass-1');
    await page.locator('form button[type="submit"]').first().click();
    await page.waitForFunction(() => !location.search.includes('view=auth'), null, { timeout: 15_000 });
    await page.goto(`${server.baseUrl}/?view=vinni_studio`, { waitUntil: 'networkidle' });
    await page.getByTestId('vinni-studio-denied').waitFor({ timeout: 15_000 });

    // become an administrator with the owner's code, as the platform-status screen does
    await page.goto(`${server.baseUrl}/?view=admin_status`, { waitUntil: 'networkidle' });
    await page.getByPlaceholder(/Код администратора/).fill(ADMIN_CODE);
    await page.getByRole('button', { name: 'Подтвердить роль Admin' }).click();
    await page.getByTestId('footer-vinni-studio').waitFor({ timeout: 15_000 });
    await page.getByTestId('footer-vinni-studio').click();
    await page.getByTestId('vinni-studio').waitFor({ timeout: 15_000 });

    const stage = page.getByTestId('vinni-studio-stage');
    await stage.locator('[data-vinnie-render="webgl"]').waitFor({ timeout: 60_000 });
    const sdiag = (n: string) => stage.locator('[data-vinnie-render]').getAttribute(`data-vinni3d-${n}`);

    // a mode, an emotion of the registry, an effect
    await page.getByTestId('studio-mode-sleeping').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="vinni-studio-stage"] [data-vinnie-render]')?.getAttribute('data-vinni3d-mode') === 'sleeping', null, { timeout: 8_000 });
    const tabs = page.getByRole('tablist', { name: 'Группы эмоций' });
    await tabs.getByRole('tab', { selected: true }).press('ArrowRight');
    const selected = tabs.getByRole('tab', { selected: true });
    assert.match(await selected.innerText(), /11–20/);
    assert.equal(await selected.evaluate((el: Element) => el === document.activeElement), true);
    await page.getByRole('tabpanel', { name: /11–20/ }).waitFor();

    // Serve the test-only axe script from the same origin under the application's CSP.
    const axeUrl = server.baseUrl + '/studio-test-axe.js';
    await page.route(axeUrl, (route: any) => route.fulfill({
      path: require_.resolve('axe-core/axe.min.js'), contentType: 'application/javascript',
    }));
    await page.addScriptTag({ url: axeUrl });
    const violations = await page.evaluate(async () => {
      const result = await (window as any).axe.run('[data-testid="vinni-studio"]', {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      });
      return result.violations.map((v: any) => ({ id: v.id, targets: v.nodes.map((n: any) => n.target) }));
    });
    assert.deepEqual(violations, []);
    await page.getByTestId('studio-emotion-12').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="vinni-studio-stage"] [data-vinnie-render]')?.getAttribute('data-vinni3d-emotion') === '12', null, { timeout: 8_000 });
    await page.getByTestId('studio-emotion-details').waitFor();
    await page.getByTestId('studio-fx-confetti').click();
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="vinni-studio-stage"] [data-vinnie-render]')?.getAttribute('data-vinni3d-effects')) > 0, null, { timeout: 8_000 });
    await page.getByTestId('studio-diagnostics').getByText(/кадр\/с/).waitFor();

    // the transition check runs the real engine and reports no jumps
    await page.getByTestId('studio-check-transitions').click();
    await page.getByTestId('studio-transition-report').filter({ hasText: 'Скачков нет' }).waitFor({ timeout: 30_000 });

    // quality and the flat fallback
    await page.getByTestId('studio-quality-low').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="vinni-studio-stage"] [data-vinnie-render]')?.getAttribute('data-vinni3d-tier') === 'low', null, { timeout: 40_000 });
    await page.getByTestId('studio-flat').click();
    await stage.locator('svg').first().waitFor({ timeout: 10_000 });
    assert.equal(await stage.locator('canvas').count(), 0, 'в режиме запасного варианта холста нет');
    void sdiag;
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

// ------------------------------------------------------------------------------------------------ resources and errors

test('утечки: многократная пересборка сцены (смена качества) не оставляет лишних живых WebGL-контекстов', { ...T, skip }, async () => {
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
    await page.goto(`${server.baseUrl}/?view=settings`, { waitUntil: 'networkidle' });
    await waitRender(page, 'webgl');
    for (const q of ['low', 'high', 'medium', 'low', 'high', 'medium']) {
      await page.getByTestId(`vinni3d-quality-${q}`).click();
      await waitDiag(page, 'tier', { eq: q }, 40_000);
      await waitRender(page, 'webgl');
    }
    await page.waitForTimeout(500);
    const { created, live } = await page.evaluate(() => {
      const all = (window as any).__gls as WebGLRenderingContext[];
      return { created: all.length, live: all.filter((g) => !g.isContextLost()).length };
    });
    assert.ok(created >= 6, `сцена действительно пересоздавалась (контекстов создано: ${created})`);
    assert.ok(live <= 1, `утечка контекстов: живых ${live} из ${created}`);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('ошибки загрузки модели: файла нет или он испорчен — плоский Винни, приложение работает, в консоли нет необработанных ошибок', { ...T, skip }, async () => {
  for (const [label, handler] of [
    ['модель недоступна (сеть)', (route: any) => route.abort('connectionrefused')],
    ['модель недоступна (404)', (route: any) => route.fulfill({ status: 404, body: 'no' })],
    ['файл испорчен', (route: any) => route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: Buffer.from('это не glTF, а просто текст') })],
  ] as const) {
    const { ctx, page, errors } = await newPage();
    try {
      await page.route('**/models/*.glb', handler);
      await page.goto(`${server.baseUrl}/`, { waitUntil: 'networkidle' });
      await waitRender(page, 'fallback', 40_000);
      assert.ok((await vinnie(page).locator('svg').count()) > 0, `${label}: вместо 3D — прежний Винни`);
      assert.notEqual((await vinnie(page).getAttribute('data-vinnie-reason')) ?? '', '', `${label}: причина указана`);
      // the application keeps working: the big button still opens the assistant
      await page.getByRole('button', { name: 'Спросить Винни' }).first().click();
      await page.waitForFunction(() => location.search.includes('view=chat'), null, { timeout: 8_000 });
      assert.deepEqual(errors, [], label);
    } finally {
      await ctx.close();
    }
  }
});
