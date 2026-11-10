/**
 * Regression tests for audit finding C1 (P1.1): production must not start on an implicit,
 * temporary JSON store. Synthetic configuration only; the default data directory is always
 * redirected to a temporary application directory so the repository's own data/ is never touched.
 */
process.env.VNUCHOK_TEST_BACKEND = 'json';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStoreFromEnv, StorageStartupError } from '../../server/storage/index.ts';
import { expectStartupFailure } from '../security/harness.ts';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vnuchok-policy-'));
const prod = (extra: Record<string, string> = {}) => ({ NODE_ENV: 'production', ...extra }) as NodeJS.ProcessEnv;

async function expectRefused(env: NodeJS.ProcessEnv, pattern: RegExp) {
  const appDir = tmp();
  await assert.rejects(openStoreFromEnv({ env, appDir, log: () => {} }), (e: any) => {
    assert.ok(e instanceof StorageStartupError, `expected StorageStartupError, got ${e?.constructor?.name}`);
    assert.match(e.message, pattern);
    return true;
  });
  // A refusal must not create anything (no data directory, no marker).
  assert.deepEqual(fs.readdirSync(appDir), [], 'refused start must leave the application directory untouched');
}

test('C1: production без STORAGE_BACKEND не стартует', async () => {
  await expectRefused(prod(), /STORAGE_BACKEND/);
});

test('C1: production + json без явного VNUCHOK_DATA_DIR не стартует (каталог по умолчанию временный)', async () => {
  await expectRefused(prod({ STORAGE_BACKEND: 'json' }), /VNUCHOK_DATA_DIR/);
});

test('C1: production + json + DATABASE_URL — противоречивая конфигурация, отказ (а не предупреждение)', async () => {
  await expectRefused(
    prod({ STORAGE_BACKEND: 'json', VNUCHOK_DATA_DIR: tmp(), DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/db' }),
    /DATABASE_URL/
  );
  // Same when STORAGE_BACKEND is simply forgotten.
  await expectRefused(prod({ DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/db' }), /STORAGE_BACKEND/);
});

test('C1: явное разрешение VNUCHOK_ALLOW_EPHEMERAL_STORAGE=1 допускает временное хранилище и громко предупреждает', async () => {
  const appDir = tmp();
  const logs: string[] = [];
  const opened = await openStoreFromEnv({
    env: prod({ STORAGE_BACKEND: 'json', VNUCHOK_ALLOW_EPHEMERAL_STORAGE: '1' }),
    appDir,
    log: (m) => logs.push(m),
  });
  try {
    assert.ok(opened.warnings.some((w) => /ВРЕМЕННО|временн/i.test(w) && /VNUCHOK_ALLOW_EPHEMERAL_STORAGE/.test(w)));
    assert.equal(opened.durable, false);
  } finally {
    await opened.store.close();
  }
});

test('C1: production + json + явный каталог данных стартует и считается постоянным', async () => {
  const dir = tmp();
  const opened = await openStoreFromEnv({
    env: prod({ STORAGE_BACKEND: 'json', VNUCHOK_DATA_DIR: dir, VNUCHOK_DATA_DIR_INIT: '1' }),
    appDir: tmp(),
    log: () => {},
  });
  try {
    assert.equal(opened.durable, true);
    assert.deepEqual(opened.warnings, []);
  } finally {
    await opened.store.close();
  }
});

test('C1: вне production прежнее поведение (разработка и тесты не затронуты)', async () => {
  const appDir = tmp();
  const opened = await openStoreFromEnv({ env: {} as NodeJS.ProcessEnv, appDir, log: () => {} });
  try {
    assert.equal(opened.store.kind, 'json');
    assert.ok(fs.existsSync(path.join(appDir, 'data')));
  } finally {
    await opened.store.close();
  }
});

test('C1 (сквозной): настоящий процесс сервера в production без настроек хранилища завершается с кодом 1', async () => {
  const out = await expectStartupFailure({ env: { STORAGE_BACKEND: '', DATABASE_URL: '', VNUCHOK_DATA_DIR: '', VNUCHOK_DATA_DIR_INIT: '' } });
  assert.match(out, /STORAGE_BACKEND/);
  assert.ok(!/Server running/.test(out), 'the server must not come up');
});

test('C1 (сквозной): production + DATABASE_URL, но STORAGE_BACKEND=json — отказ запуска', async () => {
  const out = await expectStartupFailure({
    env: { STORAGE_BACKEND: 'json', DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db' },
  });
  assert.match(out, /DATABASE_URL/);
  assert.ok(!out.includes(':p@'), 'credentials are never printed');
});
