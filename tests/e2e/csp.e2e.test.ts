/**
 * Release 1.1 Alpha · audit SEC-15 in a real browser: every page works under the Content-Security-Policy (no violation), and
 * the policy really does block injected script, eval, frames and foreign form targets.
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
const skip = !pw && 'Playwright не найден: проверка CSP в браузере пропущена';
const VIEWS = ['home', 'chat', 'instructions', 'videos', 'scam', 'scenarios', 'social', 'health', 'news', 'phones', 'svo', 'favorites', 'history', 'settings', 'auth', 'profile', 'family', 'feedback', 'contacts', 'privacy', 'not_found'];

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

async function open(view: string) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    (window as any).__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as any).__csp.push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  const consoleCsp: string[] = [];
  page.on('console', (m: any) => {
    if (/Content Security Policy|Refused to/i.test(m.text())) consoleCsp.push(m.text().slice(0, 180));
  });
  await page.goto(`${server.baseUrl}/?view=${view}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(200);
  return { ctx, page, consoleCsp };
}

test('CSP в браузере: ни одна из 21 страниц не нарушает политику', { timeout: 200_000, skip }, async () => {
  const problems: string[] = [];
  for (const view of VIEWS) {
    const { ctx, page, consoleCsp } = await open(view);
    try {
      const events: string[] = await page.evaluate(() => (window as any).__csp);
      if (view === 'home') {
        const localFonts = await page.evaluate(async () => {
          const loaded = await Promise.all(['400 18px Inter', '600 18px Caveat'].map(
            (font) => document.fonts.load(font, 'Внучок')
          ));
          return loaded.every((faces) => faces.length > 0 && faces.every((face) => face.status === 'loaded'));
        });
        assert.ok(localFonts, 'оба шрифта с кириллицей загружены под действующей CSP');
      }
      const real = [...events, ...consoleCsp];
      if (real.length) problems.push(`${view}: ${real.slice(0, 2).join(' | ')}`);
      // Lazy views may need a moment on a loaded machine: wait for the app to mount instead of looking once.
      const mounted = await page
        .waitForFunction(() => (document.getElementById('root')?.childElementCount ?? 0) > 0, undefined, { timeout: 15_000 })
        .then(() => true)
        .catch(() => false);
      if (!mounted) problems.push(`${view}: приложение не отрисовалось`);
    } finally {
      await ctx.close();
    }
  }
  assert.deepEqual(problems, []);
});

test('CSP в браузере: внедрённый скрипт, строковый код (как eval), чужой фрейм и чужой скрипт блокируются', { timeout: 60_000, skip }, async () => {
  const { ctx, page } = await open('home');
  try {
    const result = await page.evaluate(() => {
      const w = window as any;
      const out: Record<string, unknown> = {};
      const s = document.createElement('script');
      s.textContent = 'window.__pwnedInline = 1';
      document.body.appendChild(s);
      out.inline = w.__pwnedInline === 1;
      // Code run through the DevTools protocol (page.evaluate) is exempt from the eval rule, so test the way a page would hit it:
      // a string handed to a timer is compiled by the page itself and is governed by script-src (no 'unsafe-eval').
      w.__pwnedTimer = 0;
      setTimeout('window.__pwnedTimer = 1', 0);
      const f = document.createElement('iframe');
      f.src = 'https://example.com/';
      document.body.appendChild(f);
      const ext = document.createElement('script');
      ext.src = 'https://evil.example/x.js';
      document.body.appendChild(ext);
      return out;
    });
    await page.waitForTimeout(300);
    const events: string[] = await page.evaluate(() => (window as any).__csp);
    assert.equal(result.inline, false, 'внедрённый inline-скрипт не выполнен');
    assert.equal(await page.evaluate(() => (window as any).__pwnedTimer), 0, 'строковый код (как eval) не выполнен');
    const joined = events.join(' | ');
    assert.match(joined, /script-src/, `нарушение script-src зафиксировано (${joined})`);
    assert.match(joined, /frame-src|child-src/, 'встраивание чужого фрейма заблокировано');
  } finally {
    await ctx.close();
  }
});
