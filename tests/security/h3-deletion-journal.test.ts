/**
 * Release 1.1 · audit H3 on a REAL server process (NODE_ENV=production): the startup policy, the fail-closed
 * routes and the recovery of an interrupted deletion at start. Runs on the backend chosen by VNUCHOK_TEST_BACKEND.
 * Synthetic accounts only; the journal lives in a throw-away directory with a throw-away key.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  startServer,
  expectStartupFailure,
  api,
  register,
  testName,
  randomSecret,
  makeDataDir,
  readUsers,
  type TestServer,
} from './harness.ts';
import { LocalDirectoryDestination } from '../../server/backup/destinations.ts';
import { readLedger, recordLedgerEvent } from '../../server/backup/ledger.ts';
import { HEALTH_DIARY_CONSENT_VERSION } from '../../src/utils/healthDiary.ts';

const sha = (v: string) => crypto.createHash('sha256').update(v, 'utf8').digest('hex');
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));

interface Journal {
  dir: string;
  key: string;
  env: Record<string, string>;
  dest: LocalDirectoryDestination;
}
function newJournal(): Journal {
  const dir = tmp('vnuchok-e2e-journal-');
  const key = crypto.randomBytes(32).toString('hex');
  return {
    dir,
    key,
    env: {
      DELETION_LEDGER_KEY: key,
      DELETION_LEDGER_TARGET: 'dir',
      DELETION_LEDGER_DIR: dir,
      DELETION_LEDGER_ALLOW_SAME_DISK: '1',
      VNUCHOK_ALLOW_NO_DELETION_LEDGER: '',
    },
    dest: new LocalDirectoryDestination(dir, {}),
  };
}
const ledger = (j: Journal) => readLedger(j.dest, Buffer.from(j.key, 'hex'));

// ---------------------------- startup policy ----------------------------

test('H3: production без журнала удалений не запускается и объясняет, что делать', async () => {
  const out = await expectStartupFailure({ sessionSecret: randomSecret(), env: { VNUCHOK_ALLOW_NO_DELETION_LEDGER: '' } });
  assert.match(out, /журнал/i);
  assert.match(out, /DELETION_LEDGER_KEY/);
  assert.match(out, /VNUCHOK_ALLOW_NO_DELETION_LEDGER=1/, 'the explicit, temporary way out is named');
});

test('H3: половинчатая настройка журнала — отказ запуска, а не тихий запуск без журнала', async () => {
  const j = newJournal();
  const keyOnly = await expectStartupFailure({ sessionSecret: randomSecret(), env: { DELETION_LEDGER_KEY: j.key, VNUCHOK_ALLOW_NO_DELETION_LEDGER: '1' } });
  assert.match(keyOnly, /DELETION_LEDGER_TARGET/, 'even with the override: a partly configured journal is an error');
  const noKey = await expectStartupFailure({ sessionSecret: randomSecret(), env: { ...j.env, DELETION_LEDGER_KEY: '' } });
  assert.match(noKey, /DELETION_LEDGER_KEY/);
});

test('H3: ключ журнала не может совпадать с ключом резервных копий', async () => {
  const j = newJournal();
  const out = await expectStartupFailure({ sessionSecret: randomSecret(), env: { ...j.env, BACKUP_ENCRYPTION_KEY: j.key } });
  assert.match(out, /независим/i);
});

test('H3: журнал с повреждённым или чужим объектом — запуск остановлен', async () => {
  const j = newJournal();
  await recordLedgerEvent(j.dest, Buffer.from(j.key, 'hex'), { kind: 'account_deleted', idHash: sha('x'), at: 1 }, 1);
  const f = fs.readdirSync(j.dir).find((n) => n.endsWith('.vndl'))!;
  const buf = fs.readFileSync(path.join(j.dir, f));
  buf[buf.length - 1] ^= 0xff;
  fs.writeFileSync(path.join(j.dir, f), buf);
  const out = await expectStartupFailure({ sessionSecret: randomSecret(), env: j.env });
  assert.match(out, /повреждён|недоступен/);
});

test('H3: явный временный выход (VNUCHOK_ALLOW_NO_DELETION_LEDGER=1) запускает сервер с громким предупреждением', async () => {
  const s = await startServer({ sessionSecret: randomSecret() }); // the harness sets the override
  try {
    const r = await fetch(`${s.baseUrl}/api/health`);
    assert.equal(r.status, 200);
  } finally {
    await s.stop();
  }
});

// ---------------------------- routes: write-ahead and fail-closed ----------------------------

test('H3: удаление аккаунта записывается в журнал до удаления; журнал не содержит ни имени, ни идентификатора', async () => {
  const j = newJournal();
  const s = await startServer({ sessionSecret: randomSecret(), extraEnv: j.env });
  try {
    const u = await register(s, testName('Тест Журнал Маршрут'), 'journal-pass-1');
    const bystander = await register(s, testName('Тест Рядом'), 'journal-pass-2');
    const r = await api(s, 'DELETE', '/api/auth/account', undefined, u.token);
    assert.equal(r.status, 200);
    const state = await ledger(j);
    assert.ok(state.deleted.has(sha(u.user.id)), 'the journal knows the deletion');
    assert.equal(state.deleted.size, 1);
    assert.equal((await api(s, 'GET', '/api/auth/me', undefined, u.token)).body.user, null, 'the session ended with the account');
    assert.ok((await readUsers(s.dataDir))[bystander.user.id], 'other accounts are untouched');
    for (const f of fs.readdirSync(j.dir)) {
      const raw = fs.readFileSync(path.join(j.dir, f));
      assert.ok(!raw.includes(Buffer.from(u.user.id)) && !raw.includes(Buffer.from(u.user.username)));
    }
    // Repeating the request is harmless (the session is gone, so it is simply refused).
    assert.equal((await api(s, 'DELETE', '/api/auth/account', undefined, u.token)).status, 401);
  } finally {
    await s.stop();
  }
});

test('H3: журнал недоступен — 503, аккаунт и дневник целы, а когда журнал вернулся, удаление проходит', async () => {
  const j = newJournal();
  const s = await startServer({ sessionSecret: randomSecret(), extraEnv: j.env });
  try {
    const u = await register(s, testName('Тест Журнал Отказ'), 'journal-pass-3');
    assert.equal((await api(s, 'POST', '/api/health-diary/consent', { version: HEALTH_DIARY_CONSENT_VERSION }, u.token)).status, 200);
    // The journal storage disappears (disk unmounted, bucket unreachable …).
    const hidden = `${j.dir}.away`;
    fs.renameSync(j.dir, hidden);
    const del = await api(s, 'DELETE', '/api/auth/account', undefined, u.token);
    assert.equal(del.status, 503);
    assert.equal(del.body.error, 'deletion_journal_unavailable');
    assert.match(del.body.message, /Ничего не удалено/);
    const rev = await api(s, 'DELETE', '/api/health-diary', undefined, u.token);
    assert.equal(rev.status, 503);
    assert.equal(rev.body.error, 'deletion_journal_unavailable');
    // Nothing changed: the person is still signed in, the consent is still in force.
    assert.equal((await api(s, 'GET', '/api/auth/me', undefined, u.token)).body.user?.id, u.user.id);
    assert.equal((await api(s, 'GET', '/api/health-diary', undefined, u.token)).body.consent, true);
    assert.ok((await readUsers(s.dataDir))[u.user.id]);

    fs.renameSync(hidden, j.dir);
    assert.equal((await api(s, 'DELETE', '/api/health-diary', undefined, u.token)).status, 200);
    assert.equal((await api(s, 'DELETE', '/api/auth/account', undefined, u.token)).status, 200);
    const state = await ledger(j);
    assert.ok(state.deleted.has(sha(u.user.id)) && state.revoked.has(sha(u.user.id)));
  } finally {
    await s.stop();
  }
});

test('H3: отзыв согласия записывается в журнал до изменения базы', async () => {
  const j = newJournal();
  const s = await startServer({ sessionSecret: randomSecret(), extraEnv: j.env });
  try {
    const u = await register(s, testName('Тест Отзыв'), 'journal-pass-4');
    await api(s, 'POST', '/api/health-diary/consent', { version: HEALTH_DIARY_CONSENT_VERSION }, u.token);
    const before = Date.now();
    assert.equal((await api(s, 'DELETE', '/api/health-diary', undefined, u.token)).status, 200);
    const at = (await ledger(j)).revoked.get(sha(u.user.id));
    assert.ok(at !== undefined && at >= before - 1000, 'the withdrawal is journaled with its time');
    assert.equal((await api(s, 'GET', '/api/health-diary', undefined, u.token)).body.consent, false);
  } finally {
    await s.stop();
  }
});

// ---------------------------- recovery at start ----------------------------

test('H3: прерванное удаление (журнал знает, база нет) завершается при следующем запуске', async () => {
  const j = newJournal();
  const dataDir = makeDataDir();
  const secret = randomSecret();
  const first = await startServer({ sessionSecret: secret, dataDir, extraEnv: j.env });
  const u = await register(first, testName('Тест Прерванное'), 'journal-pass-5');
  const keep = await register(first, testName('Тест Остаётся'), 'journal-pass-6');
  await first.stop();
  // The previous process died right after the journal write.
  await recordLedgerEvent(j.dest, Buffer.from(j.key, 'hex'), { kind: 'account_deleted', idHash: sha(u.user.id), at: Date.now() });
  assert.ok((await readUsers(dataDir))[u.user.id], 'precondition: the database still has the account');

  const second = await startServer({ sessionSecret: secret, dataDir, extraEnv: j.env });
  try {
    assert.equal((await api(second, 'GET', '/api/auth/me', undefined, u.token)).body.user, null, 'the session is gone with the account');
    const users = await readUsers(dataDir);
    assert.equal(users[u.user.id], undefined, 'the account was removed at start');
    assert.ok(users[keep.user.id], 'the other account stays');
    const login = await api(second, 'POST', '/api/auth/login', { username: u.user.username, password: 'journal-pass-5' });
    assert.notEqual(login.status, 200, 'the deleted account cannot sign in');
  } finally {
    await second.stop();
  }
});

test('H3: по журналу «ожидает» больше аккаунтов, чем разрешено, — запуск остановлен и ничего не удалено', async () => {
  const j = newJournal();
  const dataDir = makeDataDir();
  const secret = randomSecret();
  const first = await startServer({ sessionSecret: secret, dataDir, extraEnv: j.env });
  const people = [];
  for (let i = 0; i < 3; i++) people.push(await register(first, testName('Тест Много'), `journal-pass-m${i}`));
  await first.stop();
  for (const p of people) await recordLedgerEvent(j.dest, Buffer.from(j.key, 'hex'), { kind: 'account_deleted', idHash: sha(p.user.id), at: Date.now() });

  const out = await expectStartupFailure({ sessionSecret: secret, dataDir, env: { ...j.env, DELETION_RECONCILE_MAX: '2' } });
  assert.match(out, /ожидает удаления 3/);
  const users = await readUsers(dataDir);
  for (const p of people) assert.ok(users[p.user.id], 'nobody was deleted by the refused start');
});
