/**
 * VNUCHOK_DATA_DIR validation (JSON storage). Always runs on the JSON backend.
 */
process.env.VNUCHOK_TEST_BACKEND = 'json';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveAndValidateDataDir, DATA_DIR_MARKER, DataDirError } from '../../server/storage/dataDir.ts';
import { expectStartupFailure, startServer, api, register, testName, randomSecret } from '../security/harness.ts';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vnuchok-dd-'));

test('явно заданный несуществующий каталог не создаётся, сервер не запускается', async () => {
  const missing = path.join(tmp(), 'not-mounted-volume');
  const out = await expectStartupFailure({ dataDir: missing });
  assert.match(out, /несуществующий каталог/);
  assert.equal(fs.existsSync(missing), false, 'the directory must not be created');
});

test('пустой неинициализированный каталог (например, не подключился том) отклоняется', async () => {
  const empty = tmp();
  const out = await expectStartupFailure({ dataDir: empty, env: { VNUCHOK_DATA_DIR_INIT: '' } });
  assert.match(out, /не инициализирован/);
  assert.deepEqual(fs.readdirSync(empty), []);
});

test('инициализация нового каталога — только явно, с маркером', () => {
  const dir = tmp();
  const env = { VNUCHOK_DATA_DIR: dir, VNUCHOK_DATA_DIR_INIT: '1' } as NodeJS.ProcessEnv;
  const r = resolveAndValidateDataDir({ env, defaultDir: '/nonexistent', isProduction: true });
  assert.equal(r.initialisedNow, true);
  assert.ok(fs.existsSync(path.join(dir, DATA_DIR_MARKER)));
  const again = resolveAndValidateDataDir({ env: { VNUCHOK_DATA_DIR: dir } as NodeJS.ProcessEnv, defaultDir: '/x', isProduction: true });
  assert.equal(again.initialisedNow, false);
});

test('существующие данные без маркера (развёртывания до 1.1) принимаются автоматически', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'users.json'), '{}');
  const r = resolveAndValidateDataDir({ env: { VNUCHOK_DATA_DIR: dir } as NodeJS.ProcessEnv, defaultDir: '/x', isProduction: true });
  assert.equal(r.adopted, true);
  assert.ok(fs.existsSync(path.join(dir, DATA_DIR_MARKER)));
});

test('путь к файлу вместо каталога и повреждённый маркер отклоняются', () => {
  const dir = tmp();
  const file = path.join(dir, 'file.txt');
  fs.writeFileSync(file, 'x');
  assert.throws(
    () => resolveAndValidateDataDir({ env: { VNUCHOK_DATA_DIR: file } as NodeJS.ProcessEnv, defaultDir: '/x', isProduction: false }),
    (e: any) => e instanceof DataDirError && e.code === 'not_directory'
  );
  fs.writeFileSync(path.join(dir, DATA_DIR_MARKER), 'garbage');
  assert.throws(
    () => resolveAndValidateDataDir({ env: { VNUCHOK_DATA_DIR: dir } as NodeJS.ProcessEnv, defaultDir: '/x', isProduction: false }),
    (e: any) => e.code === 'bad_marker'
  );
});

test('каталог по умолчанию в production даёт предупреждение о непостоянном хранении', () => {
  const def = path.join(tmp(), 'data');
  const r = resolveAndValidateDataDir({ env: {} as NodeJS.ProcessEnv, defaultDir: def, isProduction: true });
  assert.equal(r.explicit, false);
  assert.ok(r.warnings.some((w) => w.includes('теряются при перезапуске')));
});

test('сервер стартует на инициализированном каталоге, данные пишутся с правами 0600', async () => {
  const dir = tmp();
  const s = await startServer({ dataDir: dir, sessionSecret: randomSecret() });
  try {
    await register(s, testName('Тест Права'), 'perm-pass-1');
    const mode = fs.statSync(path.join(dir, 'users.json')).mode & 0o777;
    assert.equal(mode, 0o600);
    assert.equal((await api(s, 'GET', '/api/health')).status, 200);
  } finally {
    await s.stop();
  }
});
