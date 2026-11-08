/**
 * P0-2 (administrator rights) and 2FA regression tests. Synthetic accounts only.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, api, register, testName, readJson, randomSecret, type TestServer } from './harness.ts';
import { generateTotpCode } from '../../src/utils/twoFactor.ts';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');

// ---------------- Administrator rights ----------------

test('в исходниках сервера нет значений по умолчанию для SESSION_SECRET и ADMIN_SECRET_CODE', () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'server.ts'), 'utf-8');
  assert.doesNotMatch(src, /process\.env\.ADMIN_SECRET_CODE\s*\|\|/);
  assert.doesNotMatch(src, /process\.env\.SESSION_SECRET\s*\|\|/);
});

test('без ADMIN_SECRET_CODE права администратора по коду получить нельзя', async () => {
  const s = await startServer({ sessionSecret: randomSecret(), adminCode: '' });
  try {
    const u = await register(s, testName('Тест Админ'), 'admin-pass-1');
    for (const code of ['', 'admin', 'CHANGE_ME_IN_PRODUCTION', 'x'.repeat(40)]) {
      const r = await api(s, 'POST', '/api/suggestions/claim-admin', { code }, u.token);
      assert.equal(r.status, 403);
      assert.equal(r.body.error, 'admin_claim_disabled');
    }
    const status = await api(s, 'GET', '/api/admin/status', undefined, u.token);
    assert.equal(status.status, 403);
  } finally {
    await s.stop();
  }
});

test('слабый или известный код в окружении не включает выдачу прав', async () => {
  const s = await startServer({ sessionSecret: randomSecret(), adminCode: 'CHANGE_ME_IN_PRODUCTION' });
  try {
    const u = await register(s, testName('Тест Слабый'), 'admin-pass-1');
    const r = await api(s, 'POST', '/api/suggestions/claim-admin', { code: 'CHANGE_ME_IN_PRODUCTION' }, u.token);
    assert.equal(r.status, 403);
    assert.equal(r.body.error, 'admin_claim_disabled');
  } finally {
    await s.stop();
  }
});

test('подбор кода администратора ограничен, правильный код из чужих рук после блокировки не срабатывает', async () => {
  const adminCode = randomSecret(16);
  const s = await startServer({ sessionSecret: randomSecret(), adminCode });
  try {
    const anon = await api(s, 'POST', '/api/suggestions/claim-admin', { code: adminCode });
    assert.equal(anon.status, 401);

    const u = await register(s, testName('Тест Подбор'), 'brute-pass-1');
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      statuses.push((await api(s, 'POST', '/api/suggestions/claim-admin', { code: `wrong-${i}` }, u.token)).status);
    }
    assert.deepEqual(statuses.slice(0, 5), [403, 403, 403, 403, 403]);
    assert.ok(statuses.slice(5).every((x) => x === 429));
    const blocked = await api(s, 'POST', '/api/suggestions/claim-admin', { code: adminCode }, u.token);
    assert.equal(blocked.status, 429);
    const me = await api(s, 'GET', '/api/auth/me', undefined, u.token);
    assert.equal(me.body.user.isAdmin, false);
  } finally {
    await s.stop();
  }
});

test('пользователь не может назначить себе isAdmin через профиль; админ-API закрыты', async () => {
  const s = await startServer({ sessionSecret: randomSecret() });
  try {
    const u = await register(s, testName('Тест Профиль'), 'profile-pass-1');
    await api(s, 'POST', '/api/auth/sync-profile', { isAdmin: true, settings: { isAdmin: true }, user: { isAdmin: true } }, u.token);
    const me = await api(s, 'GET', '/api/auth/me', undefined, u.token);
    assert.equal(me.body.user.isAdmin, false);
    assert.notEqual(readJson(s.dataDir, 'users.json')[u.user.id].isAdmin, true);

    assert.equal((await api(s, 'GET', '/api/admin/status', undefined, u.token)).status, 403);
    assert.equal((await api(s, 'GET', '/api/admin/status')).status, 403);
    assert.equal((await api(s, 'PATCH', '/api/suggestions/sug_seed_1', { status: 'rejected' }, u.token)).status, 403);
    assert.equal((await api(s, 'DELETE', '/api/suggestions/sug_seed_1', undefined, u.token)).status, 403);

    // A normal user does not see other people's private tickets.
    const other = await register(s, testName('Тест Автор'), 'author-pass-1');
    await api(s, 'POST', '/api/suggestions', { category: 'bug', title: 'Тестовый приватный', description: 'приватное описание' }, other.token);
    const mine = await api(s, 'GET', '/api/feedback-tickets/mine', undefined, u.token);
    assert.equal(mine.body.items.length, 0);
  } finally {
    await s.stop();
  }
});

test('ADMIN_USER_IDS: права только у перечисленных id, сохранённый флаг isAdmin игнорируется', async () => {
  const adminCode = randomSecret(16);
  const s1 = await startServer({ sessionSecret: randomSecret(), adminCode });
  const owner = await register(s1, testName('Тест Владелец'), 'owner-pass-1');
  const stranger = await register(s1, testName('Тест Чужой'), 'stranger-pass-1');
  // The stranger obtained the flag earlier (e.g. via the old public default code).
  const claimed = await api(s1, 'POST', '/api/suggestions/claim-admin', { code: adminCode }, stranger.token);
  assert.equal(claimed.status, 200);
  await s1.stop();

  const s2 = await startServer({ sessionSecret: randomSecret(), adminCode, adminUserIds: owner.user.id, dataDir: s1.dataDir });
  try {
    const login = async (name: string, pw: string) =>
      (await api(s2, 'POST', '/api/auth/login', { username: name, password: pw })).body.token;
    const ownerTok = await login(owner.user.username, 'owner-pass-1');
    const strangerTok = await login(stranger.user.username, 'stranger-pass-1');
    assert.equal((await api(s2, 'GET', '/api/admin/status', undefined, ownerTok)).status, 200);
    assert.equal((await api(s2, 'GET', '/api/admin/status', undefined, strangerTok)).status, 403);
    const again = await api(s2, 'POST', '/api/suggestions/claim-admin', { code: adminCode }, strangerTok);
    assert.equal(again.body.error, 'admin_claim_disabled');
    const status = await api(s2, 'GET', '/api/admin/status', undefined, ownerTok);
    assert.equal(JSON.stringify(status.body).includes(adminCode), false);
  } finally {
    await s2.stop();
  }
});

// ---------------- 2FA ----------------

let server: TestServer;
before(async () => {
  server = await startServer({ sessionSecret: randomSecret() });
});
after(async () => {
  await server.stop();
});

async function userWith2fa(password = 'twofa-pass-1', srv: TestServer = server) {
  const name = testName('Тест 2FA');
  const u = await register(srv, name, password);
  const setup = await api(srv, 'POST', '/api/auth/2fa/setup', undefined, u.token);
  assert.equal(setup.status, 200);
  const enable = await api(srv, 'POST', '/api/auth/2fa/enable', { code: generateTotpCode(setup.body.secret) }, u.token);
  assert.equal(enable.status, 200);
  return { name, password, token: u.token, secret: setup.body.secret as string, backupCodes: enable.body.backupCodes as string[] };
}

async function loginWithCode(name: string, password: string, code: string, srv: TestServer = server) {
  const l = await api(srv, 'POST', '/api/auth/login', { username: name, password });
  assert.equal(l.body.twoFactorRequired, true);
  return api(srv, 'POST', '/api/auth/2fa/verify-login', { tempToken: l.body.tempToken, code });
}

/** Runs a test on its own server so per-address rate limits of other tests do not interfere. */
async function withOwnServer(fn: (srv: TestServer) => Promise<void>) {
  const srv = await startServer({ sessionSecret: randomSecret() });
  try {
    await fn(srv);
  } finally {
    await srv.stop();
  }
}

test('резервный код 2FA одноразовый', async () => {
  const u = await userWith2fa();
  const code = u.backupCodes[0];
  const first = await loginWithCode(u.name, u.password, code);
  assert.equal(first.status, 200);
  assert.equal(first.body.usedBackupCode, true);
  const second = await loginWithCode(u.name, u.password, code);
  assert.equal(second.status, 401);
  assert.equal(second.body.error, 'invalid_2fa_code');
});

test('когда резервные коды заканчиваются, выдаются новые (нет блокировки аккаунта)', async () => {
  await withOwnServer(async (srv) => {
    const u = await userWith2fa('twofa-pass-1', srv);
    let issued: string[] | undefined;
    for (const code of u.backupCodes) {
      const r = await loginWithCode(u.name, u.password, code, srv);
      assert.equal(r.status, 200);
      if (r.body.newBackupCodes) {
        issued = r.body.newBackupCodes;
        break;
      }
    }
    assert.ok(issued && issued.length > 0, 'new codes must be issued when running low');
    const withNew = await loginWithCode(u.name, u.password, issued![0], srv);
    assert.equal(withNew.status, 200);
  });
});

test('отключить 2FA нельзя без подтверждения личности', async () => {
  const u = await userWith2fa();
  const noBody = await api(server, 'POST', '/api/auth/2fa/disable', undefined, u.token);
  assert.equal(noBody.status, 400);
  const badPw = await api(server, 'POST', '/api/auth/2fa/disable', { password: 'wrong-pass', code: generateTotpCode(u.secret) }, u.token);
  assert.equal(badPw.status, 403);
  const badCode = await api(server, 'POST', '/api/auth/2fa/disable', { password: u.password, code: '000000' }, u.token);
  assert.ok(badCode.status === 403 || badCode.status === 429);
  const me = await api(server, 'GET', '/api/auth/me', undefined, u.token);
  assert.equal(me.body.user.twoFactorEnabled, true);
  const anon = await api(server, 'POST', '/api/auth/2fa/disable', { password: u.password, code: generateTotpCode(u.secret) });
  assert.equal(anon.status, 401);

  const u2 = await userWith2fa();
  const ok = await api(server, 'POST', '/api/auth/2fa/disable', { password: u2.password, code: generateTotpCode(u2.secret) }, u2.token);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.twoFactorEnabled, false);
});

test('сессия не раскрывает текущий код и резервные коды; повторный setup запрещён', async () => {
  const u = await userWith2fa();
  const info = await api(server, 'GET', '/api/auth/2fa/info', undefined, u.token);
  assert.equal(info.status, 200);
  assert.equal(info.body.currentCode, null);
  assert.deepEqual(info.body.backupCodes, []);
  assert.equal(info.body.backupCodesRemaining, u.backupCodes.length);
  const setupAgain = await api(server, 'POST', '/api/auth/2fa/setup', undefined, u.token);
  assert.equal(setupAgain.status, 409);
  assert.equal(JSON.stringify(setupAgain.body).includes(u.backupCodes[0]), false);
});

test('после 5 неверных кодов вход нужно начать заново с паролем', async () => {
  await withOwnServer(async (srv) => {
    const u = await userWith2fa('twofa-pass-1', srv);
    const l = await api(srv, 'POST', '/api/auth/login', { username: u.name, password: u.password });
    let last = 0;
    for (let i = 0; i < 5; i++) {
      last = (await api(srv, 'POST', '/api/auth/2fa/verify-login', { tempToken: l.body.tempToken, code: '000001' })).status;
    }
    assert.equal(last, 401);
    const afterLock = await api(srv, 'POST', '/api/auth/2fa/verify-login', { tempToken: l.body.tempToken, code: generateTotpCode(u.secret) });
    assert.equal(afterLock.status, 401);
    assert.equal(afterLock.body.error, 'challenge_expired');
  });
});

test('новые резервные коды выдаются только после пароля и кода', async () => {
  const u = await userWith2fa();
  const denied = await api(server, 'POST', '/api/auth/2fa/backup-codes', { password: u.password }, u.token);
  assert.equal(denied.status, 400);
  const ok = await api(server, 'POST', '/api/auth/2fa/backup-codes', { password: u.password, code: generateTotpCode(u.secret) }, u.token);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.backupCodes.length, 6);
  // Old codes no longer work.
  const old = await loginWithCode(u.name, u.password, u.backupCodes[0]);
  assert.equal(old.status, 401);
});
