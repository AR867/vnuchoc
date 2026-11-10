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
  wipeTombstones,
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
    const r = await api(s, 'DELETE', '/api/auth/account', { password: 'journal-pass-1' }, u.token);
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
    const del = await api(s, 'DELETE', '/api/auth/account', { password: 'journal-pass-3' }, u.token);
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
    assert.equal((await api(s, 'DELETE', '/api/auth/account', { password: 'journal-pass-3' }, u.token)).status, 200);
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

// ---------------------------- alternative paths: no way around the journal ----------------------------

/** Registers an account (keeping the sealed recovery token a browser would keep), deletes it, and forgets the tombstone. */
async function deletedAccountWithLostTombstone(s: TestServer, password: string) {
  const u = await register(s, testName('Тест Токен'), password);
  assert.ok(u.recoveryToken, 'сервер выдал защищённый токен восстановления');
  assert.equal((await api(s, 'DELETE', '/api/auth/account', { password }, u.token)).status, 200);
  assert.equal((await readUsers(s.dataDir))[u.user.id], undefined);
  await wipeTombstones(s.dataDir); // the database lost its tombstones — exactly the situation the token path exists for
  return u;
}

test('H3: удалённый аккаунт не воскресает по старому токену восстановления, даже если база потеряла «надгробия»', async () => {
  const j = newJournal();
  const s = await startServer({ sessionSecret: randomSecret(), extraEnv: j.env });
  try {
    const u = await deletedAccountWithLostTombstone(s, 'journal-pass-t1');
    const r = await api(s, 'POST', '/api/auth/login', { username: u.user.username, password: 'journal-pass-t1', recoveryToken: u.recoveryToken });
    assert.equal(r.status, 401, 'вход по токену отклонён');
    assert.equal((await readUsers(s.dataDir))[u.user.id], undefined, 'аккаунт не создан заново');
  } finally {
    await s.stop();
  }
});

test('H3 (контроль): без журнала тот же сценарий воскрешает аккаунт — именно эту дыру закрывает журнал', async () => {
  const s = await startServer({ sessionSecret: randomSecret() }); // journal deliberately off
  try {
    const u = await deletedAccountWithLostTombstone(s, 'journal-pass-t2');
    const r = await api(s, 'POST', '/api/auth/login', { username: u.user.username, password: 'journal-pass-t2', recoveryToken: u.recoveryToken });
    assert.equal(r.status, 200, 'без журнала удалённый аккаунт вернулся (поэтому production без журнала не запускается)');
  } finally {
    await s.stop();
  }
});

test('H3: если журнал нельзя прочитать, восстановление по токену отклоняется (закрытым способом)', async () => {
  const j = newJournal();
  const s = await startServer({ sessionSecret: randomSecret(), extraEnv: j.env });
  try {
    // A live account that vanished from storage (not deleted by the person), with its sealed token.
    const u = await register(s, testName('Тест Потеря'), 'journal-pass-t3');
    const { simulateAccountLoss } = await import('./harness.ts');
    await simulateAccountLoss(s.dataDir, u.user.id);
    const hidden = `${j.dir}.away`;
    fs.renameSync(j.dir, hidden);
    const refused = await api(s, 'POST', '/api/auth/login', { username: u.user.username, password: 'journal-pass-t3', recoveryToken: u.recoveryToken });
    assert.equal(refused.status, 401, 'журнал недоступен — не гадаем, не восстанавливаем');
    assert.equal((await readUsers(s.dataDir))[u.user.id], undefined);
    fs.renameSync(hidden, j.dir);
    const ok = await api(s, 'POST', '/api/auth/login', { username: u.user.username, password: 'journal-pass-t3', recoveryToken: u.recoveryToken });
    assert.equal(ok.status, 200, 'журнал вернулся — обычная потеря данных по-прежнему восстанавливается');
  } finally {
    await s.stop();
  }
});

// ---------------------------- disaster recovery: the server keeps a second copy itself ----------------------------

test('H3: сервер сам ведёт вторую копию журнала (после удаления и отзыва согласия), копия читается тем же ключом', async () => {
  const j = newJournal();
  const mirrorDir = tmp('vnuchok-e2e-mirror-');
  const s = await startServer({ sessionSecret: randomSecret(), extraEnv: { ...j.env, DELETION_LEDGER_MIRROR_DIR: mirrorDir } });
  try {
    const u = await register(s, testName('Тест Копия Журнала'), 'journal-pass-mir');
    await api(s, 'POST', '/api/health-diary/consent', { version: HEALTH_DIARY_CONSENT_VERSION }, u.token);
    assert.equal((await api(s, 'DELETE', '/api/health-diary', undefined, u.token)).status, 200);
    const count = (d: string) => fs.readdirSync(d).filter((n) => n.endsWith('.vndl')).length;
    for (let i = 0; i < 40 && count(mirrorDir) < 1; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(count(mirrorDir), 1, 'отзыв согласия сразу попал в копию (до удаления аккаунта)');
    assert.equal((await api(s, 'DELETE', '/api/auth/account', { password: 'journal-pass-mir' }, u.token)).status, 200);
    for (let i = 0; i < 40 && count(mirrorDir) < 2; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(count(j.dir), 2, 'в журнале два события');
    assert.equal(count(mirrorDir), 2, 'копия догнала журнал');
    const fromCopy = await readLedger(new LocalDirectoryDestination(mirrorDir, {}), Buffer.from(j.key, 'hex'));
    assert.ok(fromCopy.deleted.has(sha(u.user.id)) && fromCopy.revoked.has(sha(u.user.id)), 'копия содержит оба события');
  } finally {
    await s.stop();
  }
});

test('H3: копия журнала в том же каталоге, что и сам журнал, или в недоступном месте — отказ запуска', async () => {
  const j = newJournal();
  const same = await expectStartupFailure({ sessionSecret: randomSecret(), env: { ...j.env, DELETION_LEDGER_MIRROR_DIR: j.dir } });
  assert.match(same, /DELETION_LEDGER_MIRROR_DIR/);
  const missing = await expectStartupFailure({ sessionSecret: randomSecret(), env: { ...j.env, DELETION_LEDGER_MIRROR_DIR: path.join(os.tmpdir(), 'no-such-dir-' + crypto.randomBytes(4).toString('hex')) } });
  assert.match(missing, /DELETION_LEDGER_MIRROR_DIR/);
});
