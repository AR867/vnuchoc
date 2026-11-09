/**
 * P1.2 · audit C3 / H7 / M1 / M2 in a real browser (Playwright + Chromium, mobile viewport).
 * Reproduces the PoC from the audit: a shared device, two devices of one person, demo records and restoring.
 * The test builds the client itself (vite build) so it always checks the current sources.
 * Skipped — with the reason printed — only when Playwright cannot be found. Synthetic accounts only.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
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
const skip = !pw && 'Playwright не найден (установите playwright или задайте глобальный путь): сквозные проверки дневника пропущены';

let server: TestServer;
let browser: any;

before(async () => {
  if (!pw) return;
  execFileSync('npx', ['vite', 'build'], { cwd: REPO_ROOT, stdio: 'pipe' });
  server = await startServer({ sessionSecret: randomSecret() });
  browser = await pw.chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.stop();
});

async function newPage(ctxOptions: Record<string, unknown> = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, ...ctxOptions });
  const page = await ctx.newPage();
  return { ctx, page };
}

async function apiIn(page: any, method: string, p: string, body?: unknown) {
  return page.evaluate(
    async ([m, u, b]: [string, string, unknown]) => {
      const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    [method, p, body]
  );
}

const open = async (page: any) => {
  await page.goto(`${server.baseUrl}/?view=health`, { waitUntil: 'networkidle' });
};

async function signUp(page: any, prefix: string) {
  const name = testName(prefix);
  const r = await apiIn(page, 'POST', '/api/auth/register', { username: name, password: 'diary-e2e-pass-1' });
  assert.equal(r.status, 200);
  return { name, id: r.body.user.id as string };
}

async function addReading(page: any, sys: number, dia: number) {
  await page.fill('#bp-systolic', String(sys));
  await page.fill('#bp-diastolic', String(dia));
  await page.fill('#bp-pulse', '71');
  await page.locator('form:has(#bp-systolic) button[type="submit"]').click();
  await page.waitForTimeout(300);
}

const bodyText = (page: any): Promise<string> => page.locator('body').innerText();

/** What this browser really holds for the diary: every blood-pressure record under any owner key. */
async function storedReadings(page: any): Promise<Array<{ owner: string; systolic: number; diastolic: number }>> {
  return page.evaluate(() => {
    const out: Array<{ owner: string; systolic: number; diastolic: number }> = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) as string;
      if (!key.startsWith('vnuchok_health_bp_entries_v1')) continue;
      const owner = key.includes(':u:') ? key.split(':u:')[1] : 'guest';
      try {
        for (const e of JSON.parse(localStorage.getItem(key) || '[]')) {
          if (!String(e.id).startsWith('bp-seed-')) out.push({ owner, systolic: e.systolic, diastolic: e.diastolic });
        }
      } catch {
        /* ignore */
      }
    }
    return out;
  });
}

async function enableCopy(page: any) {
  await page.getByRole('button', { name: 'Сохранять копию в аккаунте' }).click();
  await page.getByRole('button', { name: 'Согласен(на), сохранять копию' }).click();
  await page.waitForTimeout(800);
}

test('C3: показания человека А на общем устройстве не видны человеку Б и не попадают в его аккаунт', { skip }, async () => {
  const { ctx, page } = await newPage();
  try {
    await open(page);
    const a = await signUp(page, 'Тест Бабушка');
    await open(page);
    await addReading(page, 177, 99);
    assert.match(await bodyText(page), /\b177\b/, "A sees A's reading");
    await apiIn(page, 'POST', '/api/auth/logout');

    await signUp(page, 'Тест Внук');
    await open(page);
    assert.doesNotMatch(await bodyText(page), /\b177\b/, "B must not see A's reading");
    const held = await storedReadings(page);
    assert.ok(held.some((r) => r.owner === a.id && r.systolic === 177), "A's reading is still A's own (kept under A's key)");
    assert.ok(!held.some((r) => r.owner !== a.id && r.systolic === 177), "no other owner area holds A's reading");
    await enableCopy(page);
    const stored = await apiIn(page, 'GET', '/api/health-diary');
    assert.equal(stored.body.consent, true);
    assert.equal(JSON.stringify(stored.body.data).includes('177'), false, "A's reading must not reach B's account");
  } finally {
    await ctx.close();
  }
});

test('C3: записи, сделанные до входа, предлагаются к переносу явно и не достаются следующему человеку', { skip }, async () => {
  const { ctx, page } = await newPage();
  try {
    await open(page);
    await addReading(page, 163, 97); // as a guest
    assert.deepEqual(await storedReadings(page), [{ owner: 'guest', systolic: 163, diastolic: 97 }]);
    const me = await signUp(page, 'Тест Был Гостем');
    await open(page);
    const prompt = page.getByRole('region', { name: /до входа/ });
    assert.ok(await prompt.isVisible(), 'the guest records are offered, not moved silently');
    assert.deepEqual(
      (await storedReadings(page)).filter((r) => r.owner === me.id),
      [],
      'nothing was put into the account diary before the person agreed'
    );
    await page.getByRole('button', { name: /Это мои записи/ }).click();
    await page.waitForTimeout(400);
    assert.deepEqual(await storedReadings(page), [{ owner: me.id, systolic: 163, diastolic: 97 }], 'moved, not copied');
    assert.equal(await prompt.count(), 0);

    await apiIn(page, 'POST', '/api/auth/logout');
    const next = await signUp(page, 'Тест Следующий');
    await open(page);
    assert.equal(await page.getByRole('region', { name: /до входа/ }).count(), 0, 'nothing is offered to the next person');
    assert.deepEqual((await storedReadings(page)).filter((r) => r.owner === next.id), []);
  } finally {
    await ctx.close();
  }
});

test('M1: при включении копии демонстрационные записи не уходят на сервер', { skip }, async () => {
  const { ctx, page } = await newPage();
  try {
    await open(page);
    await signUp(page, 'Тест Новый Дневник');
    await open(page);
    await enableCopy(page);
    const stored = await apiIn(page, 'GET', '/api/health-diary');
    assert.equal(stored.body.consent, true);
    assert.deepEqual(stored.body.data.bloodPressure, [], 'no demo readings are stored as personal data');
    assert.deepEqual(stored.body.data.medications, []);
  } finally {
    await ctx.close();
  }
});

test('H7: отзыв согласия на втором устройстве выключает копию на первом и не отменяется его записями', { skip }, async () => {
  const d1 = await newPage();
  const d2 = await newPage();
  try {
    await open(d1.page);
    const me = await signUp(d1.page, 'Тест Два Устройства');
    await open(d1.page);
    await enableCopy(d1.page);

    await open(d2.page);
    const login = await apiIn(d2.page, 'POST', '/api/auth/login', { username: me.name, password: 'diary-e2e-pass-1' });
    assert.equal(login.status, 200);
    await open(d2.page);
    await d2.page.getByRole('button', { name: /Отозвать согласие/ }).click();
    await d2.page.waitForTimeout(600);
    assert.equal((await apiIn(d2.page, 'GET', '/api/health-diary')).body.consent, false);

    // The person keeps working on device 1, which still believes the copy is on.
    await addReading(d1.page, 150, 95);
    await d1.page.waitForTimeout(2300);
    assert.match(await bodyText(d1.page), /Копия дневника в аккаунте выключена/);
    const after_ = await apiIn(d2.page, 'GET', '/api/health-diary');
    assert.equal(after_.body.consent, false);
    assert.equal(after_.body.stored, false, 'the withdrawn copy was not re-created');
  } finally {
    await d1.ctx.close();
    await d2.ctx.close();
  }
});

test('M2: восстановление из аккаунта не стирает записи, сделанные на устройстве без связи', { skip }, async () => {
  const { ctx, page } = await newPage();
  try {
    await open(page);
    await signUp(page, 'Тест Восстановление');
    await open(page);
    await addReading(page, 120, 80);
    await enableCopy(page);
    // A reading made while offline never reaches the server.
    await ctx.setOffline(true);
    await addReading(page, 166, 96);
    await page.waitForTimeout(1900);
    await ctx.setOffline(false);
    await page.getByRole('button', { name: /Восстановить из аккаунта/ }).click();
    await page.waitForTimeout(600);
    const text = await bodyText(page);
    assert.match(text, /Записи на этом устройстве сохранены|уже есть на этом устройстве/);
    assert.ok(
      (await storedReadings(page)).some((r) => r.systolic === 166 && r.diastolic === 96),
      'the unsynced reading is still stored on the device after the restore'
    );
  } finally {
    await ctx.close();
  }
});
