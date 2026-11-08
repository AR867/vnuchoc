/**
 * P0-1 regression tests: account takeover via clientVaultEntry, auto-creation on login,
 * safe recovery through server-sealed tokens. Synthetic accounts only.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, api, register, testName, readJson, scryptHex, randomSecret, makeDataDir, type TestServer } from './harness.ts';

let server: TestServer;
const SECRET = randomSecret();

before(async () => {
  server = await startServer({ sessionSecret: SECRET });
});
after(async () => {
  await server.stop();
});

function forgedVault(id: string, username: string, password: string) {
  const salt = 'ab'.repeat(16);
  return { id, username, salt, passwordHash: scryptHex(password, salt), createdAt: 1 };
}

test('поддельный clientVaultEntry не перезаписывает существующий аккаунт (по id жертвы)', async () => {
  const victimName = testName('Тест Жертва');
  const victim = await register(server, victimName, 'victim-pass-1');
  await api(server, 'POST', '/api/chat/conversations', {
    id: 'c-private', title: 'личное', messages: [{ role: 'user', text: 'ТЕСТ-ПРИВАТНО', timestamp: 1 }],
  }, victim.token);

  const attackerName = testName('Тест Атака');
  const r = await api(server, 'POST', '/api/auth/login', {
    username: attackerName,
    password: 'attacker-pass-1',
    clientVaultEntry: forgedVault(victim.user.id, attackerName, 'attacker-pass-1'),
    allowSeamlessRecovery: true,
  });
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'user_not_found');
  assert.equal(r.body.token, undefined);

  // The victim's record is intact and the victim can still sign in.
  const users = readJson(server.dataDir, 'users.json');
  assert.equal(users[victim.user.id].username, victimName);
  const ok = await api(server, 'POST', '/api/auth/login', { username: victimName, password: 'victim-pass-1' });
  assert.equal(ok.status, 200);
  const convs = await api(server, 'GET', '/api/chat/conversations', undefined, ok.body.token);
  assert.equal(convs.body.conversations.length, 1);
});

test('нельзя войти в существующий аккаунт без правильного пароля, даже с поддельным vault', async () => {
  const name = testName('Тест Владелец');
  const owner = await register(server, name, 'owner-pass-1');

  const wrong = await api(server, 'POST', '/api/auth/login', { username: name, password: 'not-the-password' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error, 'wrong_password');

  // Forged vault with the victim's own name and an attacker-chosen hash: server ignores it.
  const forged = await api(server, 'POST', '/api/auth/login', {
    username: name,
    password: 'attacker-pass-1',
    clientVaultEntry: forgedVault(owner.user.id, name, 'attacker-pass-1'),
  });
  assert.equal(forged.status, 401);
  assert.equal(forged.body.error, 'wrong_password');
  assert.equal(readJson(server.dataDir, 'users.json')[owner.user.id].passwordHash.length, 128);
});

test('вход не создаёт аккаунт с неизвестным именем (allowSeamlessRecovery игнорируется)', async () => {
  const name = testName('Тест Нет');
  const r = await api(server, 'POST', '/api/auth/login', {
    username: name,
    password: 'some-pass-1',
    allowSeamlessRecovery: true,
  });
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'user_not_found');
  const users = readJson(server.dataDir, 'users.json');
  assert.ok(!Object.values<any>(users).some((u) => u.username === name));
});

test('ответы больше не раскрывают хеш пароля и соль', async () => {
  const name = testName('Тест Хеш');
  const reg = await api(server, 'POST', '/api/auth/register', { username: name, password: 'hash-pass-1' });
  const login = await api(server, 'POST', '/api/auth/login', { username: name, password: 'hash-pass-1' });
  const me = await api(server, 'GET', '/api/auth/me', undefined, login.body.token);
  for (const r of [reg, login, me]) {
    const text = JSON.stringify(r.body);
    assert.ok(!text.includes('passwordHash'), 'passwordHash leaked');
    assert.ok(!text.includes('"salt"'), 'salt leaked');
    assert.equal(r.body.vaultSnapshot, undefined);
    assert.match(String(r.body.recoveryToken), /^vr1\./);
  }
});

test('регистрация игнорирует clientVaultEntry и не принимает isAdmin от клиента', async () => {
  const name = testName('Тест Рег');
  const r = await api(server, 'POST', '/api/auth/register', {
    username: name,
    password: 'reg-pass-1',
    isAdmin: true,
    id: 'usr_1_deadbeef',
    clientVaultEntry: { username: name, id: 'x', salt: 'x', passwordHash: 'x' },
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.isAdmin, false);
  assert.notEqual(r.body.user.id, 'usr_1_deadbeef');
});

test('восстановление после потери данных: только по токену сервера и только с верным паролем', async () => {
  const dataDir = makeDataDir();
  let s = await startServer({ sessionSecret: SECRET, dataDir });
  const name = testName('Тест Восст');
  const reg = await register(s, name, 'restore-pass-1');
  const token = reg.recoveryToken!;
  await s.stop();

  // Simulate the hosting losing users.json (as on an ephemeral container).
  fs.rmSync(path.join(dataDir, 'users.json'));
  s = await startServer({ sessionSecret: SECRET, dataDir });
  try {
    // Wrong password with a valid token: nothing is created.
    const wrong = await api(s, 'POST', '/api/auth/login', { username: name, password: 'bad-pass-1', recoveryToken: token });
    assert.equal(wrong.status, 401);
    assert.ok(!fs.existsSync(path.join(dataDir, 'users.json')) || !readJson(dataDir, 'users.json')[reg.user.id]);

    // Tampered token: rejected.
    const tampered = token.slice(0, -4) + (token.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    const t = await api(s, 'POST', '/api/auth/login', { username: name, password: 'restore-pass-1', recoveryToken: tampered });
    assert.equal(t.status, 401);

    // Token for another name: rejected.
    const other = await api(s, 'POST', '/api/auth/login', { username: testName('Тест Чужое'), password: 'restore-pass-1', recoveryToken: token });
    assert.equal(other.status, 401);

    // Correct password + valid token: the SAME account (same id) is restored, without admin rights.
    const ok = await api(s, 'POST', '/api/auth/login', { username: name, password: 'restore-pass-1', recoveryToken: token });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.id, reg.user.id);
    assert.equal(ok.body.user.isAdmin, false);
    const stored = readJson(dataDir, 'users.json')[reg.user.id];
    assert.equal(stored.recoveryMethod, 'sealed_token');
  } finally {
    await s.stop();
  }
});

test('токен, выданный сервером с другим SESSION_SECRET, не принимается', async () => {
  const name = testName('Тест Ключ');
  const reg = await register(server, name, 'key-pass-1');
  const s2 = await startServer({ sessionSecret: randomSecret() });
  try {
    const r = await api(s2, 'POST', '/api/auth/login', { username: name, password: 'key-pass-1', recoveryToken: reg.recoveryToken });
    assert.equal(r.status, 401);
    assert.equal(r.body.error, 'user_not_found');
  } finally {
    await s2.stop();
  }
});

test('токен восстановления не перезаписывает существующую запись с тем же id', async () => {
  const dataDir = makeDataDir();
  let s = await startServer({ sessionSecret: SECRET, dataDir });
  const name = testName('Тест Конфл');
  const reg = await register(s, name, 'conflict-pass-1');
  await s.stop();
  // Same id now belongs to a record with another name (e.g. data restored differently).
  const users = readJson(dataDir, 'users.json');
  users[reg.user.id].username = 'Другое Имя Тест';
  fs.writeFileSync(path.join(dataDir, 'users.json'), JSON.stringify(users));
  s = await startServer({ sessionSecret: SECRET, dataDir });
  try {
    const r = await api(s, 'POST', '/api/auth/login', { username: name, password: 'conflict-pass-1', recoveryToken: reg.recoveryToken });
    assert.equal(r.status, 401);
    assert.equal(readJson(dataDir, 'users.json')[reg.user.id].username, 'Другое Имя Тест');
  } finally {
    await s.stop();
  }
});

test('удалённый аккаунт нельзя «воскресить» токеном восстановления', async () => {
  const name = testName('Тест Удал');
  const reg = await register(server, name, 'delete-pass-1');
  const del = await api(server, 'DELETE', '/api/auth/account', undefined, reg.token);
  assert.equal(del.status, 200);
  const r = await api(server, 'POST', '/api/auth/login', { username: name, password: 'delete-pass-1', recoveryToken: reg.recoveryToken });
  assert.equal(r.status, 401);
});

test('без SESSION_SECRET токены не выдаются, а вход и регистрация работают', async () => {
  const s = await startServer({ sessionSecret: '' });
  try {
    const name = testName('Тест БезКлюча');
    const reg = await api(s, 'POST', '/api/auth/register', { username: name, password: 'nokey-pass-1' });
    assert.equal(reg.status, 200);
    assert.equal(reg.body.recoveryToken, undefined);
    const login = await api(s, 'POST', '/api/auth/login', { username: name, password: 'nokey-pass-1' });
    assert.equal(login.status, 200);
  } finally {
    await s.stop();
  }
});

test('повторная регистрация «запомненного устройством» имени создаёт новый аккаунт с новым id', async () => {
  const name = testName('Тест Легаси');
  const r = await api(server, 'POST', '/api/auth/register', {
    username: name,
    password: 'legacy-pass-1',
    restoreReason: 'legacy_device_record',
    clientVaultEntry: forgedVault('usr_1700000000000_deadbeef', name, 'legacy-pass-1'),
  });
  assert.equal(r.status, 200);
  assert.notEqual(r.body.user.id, 'usr_1700000000000_deadbeef');
  const stored = readJson(server.dataDir, 'users.json')[r.body.user.id];
  assert.equal(stored.recoveryMethod, 'legacy_reregistration');
  // The server computed its own salt/hash.
  assert.notEqual(stored.salt, 'ab'.repeat(16));
});

test('существующие аккаунты из старого формата продолжают входить (данные сохраняются)', async () => {
  const dataDir = makeDataDir();
  // A record in exactly the pre-1.1 shape (as stored in production today), with 2FA disabled.
  const salt = 'cd'.repeat(16);
  const legacyUser = {
    id: 'usr_1790000000000_0a1b2c3d',
    username: 'Тест Старый Формат',
    passwordHash: scryptHex('legacy-format-1', salt),
    salt,
    createdAt: 1790000000000,
    favorites: ['gosuslugi-register'],
  };
  fs.writeFileSync(path.join(dataDir, 'users.json'), JSON.stringify({ [legacyUser.id]: legacyUser }));
  const s = await startServer({ sessionSecret: SECRET, dataDir });
  try {
    const r = await api(s, 'POST', '/api/auth/login', { username: 'тест старый формат', password: 'legacy-format-1' });
    assert.equal(r.status, 200);
    assert.equal(r.body.user.id, legacyUser.id);
    assert.deepEqual(r.body.user.favorites, ['gosuslugi-register']);
  } finally {
    await s.stop();
  }
});

test('повреждённый users.json не перезаписывается (нет потери аккаунтов)', async () => {
  const dataDir = makeDataDir();
  const broken = '{"usr_1": {"username": "Тест", ';
  fs.writeFileSync(path.join(dataDir, 'users.json'), broken);
  const s = await startServer({ sessionSecret: SECRET, dataDir });
  try {
    const r = await api(s, 'POST', '/api/auth/register', { username: testName('Тест Повр'), password: 'broken-pass-1' });
    assert.equal(r.status, 500);
    assert.equal(fs.readFileSync(path.join(dataDir, 'users.json'), 'utf-8'), broken);
  } finally {
    await s.stop();
  }
});
