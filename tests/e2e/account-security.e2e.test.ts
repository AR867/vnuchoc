/**
 * Release 1.1 Alpha · in a real browser: the profile screen changes the password and ends sessions for real, and asks for the
 * password before deleting the account. Synthetic accounts only.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { startServer, api, register, testName, randomSecret, readUsers, type TestServer } from '../security/harness.ts';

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
const skip = !pw && 'Playwright не найден: проверка экрана профиля в браузере пропущена';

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

async function signedInProfile(password: string) {
  const u = await register(server, testName('Тест Профиль'), password);
  const ctx = await browser.newContext({ viewport: { width: 900, height: 1000 } });
  const page = await ctx.newPage();
  await page.addInitScript((t: string) => localStorage.setItem('vnuchok_auth_token', t), u.token);
  await page.goto(`${server.baseUrl}/?view=profile`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Пароль и входы' }).waitFor({ timeout: 15_000 });
  return { u, ctx, page };
}
const loginStatus = async (name: string, password: string) => (await api(server, 'POST', '/api/auth/login', { username: name, password })).status;

test('профиль: смена пароля через форму — ошибки понятны, успех меняет пароль и завершает другие входы', { timeout: 120_000, skip }, async () => {
  const { u, ctx, page } = await signedInProfile('ui-old-pass-1');
  const other = await api(server, 'POST', '/api/auth/login', { username: u.user.username, password: 'ui-old-pass-1' });
  try {
    await page.getByRole('button', { name: 'Изменить пароль' }).click();
    const fill = async (cur: string, n1: string, n2: string) => {
      await page.getByLabel('Текущий пароль').fill(cur);
      await page.getByLabel('Новый пароль (не менее 6 знаков)').fill(n1);
      await page.getByLabel('Новый пароль ещё раз').fill(n2);
      await page.getByRole('button', { name: 'Сохранить новый пароль' }).click();
    };
    await fill('ui-old-pass-1', 'ui-new-pass-2', 'другой-повтор');
    await page.getByText('Новый пароль и повтор не совпадают.').waitFor();
    await fill('неверный-пароль', 'ui-new-pass-2', 'ui-new-pass-2');
    await page.getByText('Текущий пароль неверен. Пароль не изменён.').waitFor();
    assert.equal(await loginStatus(u.user.username, 'ui-old-pass-1'), 200, 'пароль пока прежний');
    await fill('ui-old-pass-1', 'ui-new-pass-2', 'ui-new-pass-2');
    await page.getByText(/Пароль изменён/).waitFor();
    assert.equal(await loginStatus(u.user.username, 'ui-old-pass-1'), 401);
    assert.equal(await loginStatus(u.user.username, 'ui-new-pass-2'), 200);
    assert.equal((await api(server, 'GET', '/api/auth/me', undefined, other.body.token)).body.user, null, 'другое устройство вышло');
    assert.ok(await page.getByRole('heading', { name: 'Пароль и входы' }).isVisible(), 'этот вход остался');
  } finally {
    await ctx.close();
  }
});

test('профиль: «Выйти на всех устройствах» завершает входы, удаление аккаунта просит пароль и не удаляет при неверном', { timeout: 120_000, skip }, async () => {
  const { u, ctx, page } = await signedInProfile('ui-old-pass-3');
  const second = await api(server, 'POST', '/api/auth/login', { username: u.user.username, password: 'ui-old-pass-3' });
  try {
    // deletion: no password → refused in the dialog, nothing deleted
    await page.getByRole('button', { name: /Удалить аккаунт и стереть все данные/ }).click();
    await page.getByRole('button', { name: 'Да, удалить навсегда' }).click();
    await page.getByText('Введите пароль от аккаунта, чтобы подтвердить удаление.').first().waitFor();
    await page.getByLabel('Пароль от аккаунта').fill('не-тот-пароль');
    await page.getByRole('button', { name: 'Да, удалить навсегда' }).click();
    await page.getByTestId('delete-error').waitFor();
    assert.match(await page.getByTestId('delete-error').innerText(), /Неверный пароль/);
    assert.ok((await readUsers(server.dataDir))[u.user.id], 'аккаунт цел');
    await page.getByRole('button', { name: 'Отменить удаление' }).click();

    await page.getByRole('button', { name: 'Выйти на всех устройствах' }).click();
    await page.waitForFunction(() => !localStorage.getItem('vnuchok_auth_token'));
    assert.equal((await api(server, 'GET', '/api/auth/me', undefined, second.body.token)).body.user, null);
    assert.equal((await api(server, 'GET', '/api/auth/me', undefined, u.token)).body.user, null);
  } finally {
    await ctx.close();
  }
});
