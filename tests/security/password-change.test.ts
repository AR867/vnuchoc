/**
 * Release 1.1 Alpha · audit SEC-16: changing the password and «sign out everywhere». Runs on the backend chosen by
 * VNUCHOK_TEST_BACKEND. Synthetic accounts only.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, api, register, testName, randomSecret, type TestServer } from './harness.ts';
import { generateTotpCode } from '../../src/utils/twoFactor.ts';

let s: TestServer;
before(async () => {
  s = await startServer({ sessionSecret: randomSecret() });
});
after(async () => {
  await s.stop();
});
const login = (username: string, password: string) => api(s, 'POST', '/api/auth/login', { username, password });
const me = async (token: string) => (await api(s, 'GET', '/api/auth/me', undefined, token)).body.user;

test('смена пароля: нужен текущий пароль; новый действует, старый — нет; другие входы завершаются, текущий остаётся', async () => {
  const u = await register(s, testName('Тест Смена Пароля'), 'old-pass-1');
  const other = await login(u.user.username, 'old-pass-1'); // a second device
  assert.equal(other.status, 200);
  assert.ok(await me(other.body.token), 'второе устройство вошло');

  const noAuth = await api(s, 'POST', '/api/auth/change-password', { currentPassword: 'old-pass-1', newPassword: 'new-pass-2' });
  assert.equal(noAuth.status, 401);
  assert.equal((await api(s, 'POST', '/api/auth/change-password', { newPassword: 'new-pass-2' }, u.token)).status, 400, 'без текущего пароля — нет');
  const wrong = await api(s, 'POST', '/api/auth/change-password', { currentPassword: 'not-it', newPassword: 'new-pass-2' }, u.token);
  assert.equal(wrong.status, 403);
  assert.equal(wrong.body.error, 'wrong_password');
  assert.equal((await login(u.user.username, 'old-pass-1')).status, 200, 'пароль не изменился');
  assert.equal((await api(s, 'POST', '/api/auth/change-password', { currentPassword: 'old-pass-1', newPassword: 'abc' }, u.token)).status, 400, 'слабый новый пароль');
  assert.equal((await api(s, 'POST', '/api/auth/change-password', { currentPassword: 'old-pass-1', newPassword: 'old-pass-1' }, u.token)).body.error, 'same_password');
  assert.equal((await api(s, 'POST', '/api/auth/change-password', { currentPassword: { x: 1 }, newPassword: 'new-pass-2' }, u.token)).status, 400, 'не-строка вместо пароля');

  const ok = await api(s, 'POST', '/api/auth/change-password', { currentPassword: 'old-pass-1', newPassword: 'new-pass-2' }, u.token);
  assert.equal(ok.status, 200);
  assert.ok(ok.body.otherSessionsEnded >= 1);
  assert.ok(ok.body.recoveryToken, 'выдан новый токен восстановления');
  assert.ok(await me(u.token), 'текущий вход сохранился');
  assert.equal(await me(other.body.token), null, 'вход на другом устройстве завершён');
  assert.equal((await login(u.user.username, 'old-pass-1')).status, 401, 'старый пароль больше не подходит');
  assert.equal((await login(u.user.username, 'new-pass-2')).status, 200, 'новый подходит');
});

test('смена пароля при включённой 2FA требует код; резервный код расходуется', async () => {
  const u = await register(s, testName('Тест Смена 2FA'), 'old-pass-3');
  const setup = await api(s, 'POST', '/api/auth/2fa/setup', undefined, u.token);
  const enable = await api(s, 'POST', '/api/auth/2fa/enable', { code: generateTotpCode(setup.body.secret) }, u.token);
  assert.equal(enable.status, 200);
  const noCode = await api(s, 'POST', '/api/auth/change-password', { currentPassword: 'old-pass-3', newPassword: 'new-pass-4' }, u.token);
  assert.equal(noCode.status, 400);
  assert.equal(noCode.body.error, 'two_factor_required');
  assert.equal((await api(s, 'POST', '/api/auth/change-password', { currentPassword: 'old-pass-3', newPassword: 'new-pass-4', code: '000000' }, u.token)).status, 403);
  const ok = await api(s, 'POST', '/api/auth/change-password', { currentPassword: 'old-pass-3', newPassword: 'new-pass-4', code: generateTotpCode(setup.body.secret) }, u.token);
  assert.equal(ok.status, 200);
  const l = await login(u.user.username, 'new-pass-4');
  assert.equal(l.body.twoFactorRequired, true, 'вход по-прежнему требует второй фактор');
});

test('смена пароля: подбор текущего пароля ограничен (5 попыток за 15 минут)', async () => {
  const u = await register(s, testName('Тест Подбор Смены'), 'old-pass-5');
  for (let i = 0; i < 5; i++) assert.equal((await api(s, 'POST', '/api/auth/change-password', { currentPassword: `guess-${i}`, newPassword: 'new-pass-6' }, u.token)).status, 403);
  assert.equal((await api(s, 'POST', '/api/auth/change-password', { currentPassword: 'old-pass-5', newPassword: 'new-pass-6' }, u.token)).status, 429);
  assert.equal((await login(u.user.username, 'old-pass-5')).status, 200, 'пароль цел');
});

test('«выйти на всех устройствах» завершает все входы, включая текущий; чужие аккаунты не затронуты', async () => {
  const u = await register(s, testName('Тест Выйти Везде'), 'old-pass-7');
  const second = await login(u.user.username, 'old-pass-7');
  const stranger = await register(s, testName('Тест Посторонний'), 'old-pass-8');
  assert.equal((await api(s, 'POST', '/api/auth/logout-all')).status, 401);
  const r = await api(s, 'POST', '/api/auth/logout-all', {}, u.token);
  assert.equal(r.status, 200);
  assert.ok(r.body.sessionsEnded >= 2);
  assert.equal(await me(u.token), null);
  assert.equal(await me(second.body.token), null);
  assert.ok(await me(stranger.token), 'чужой вход цел');
  assert.equal((await login(u.user.username, 'old-pass-7')).status, 200, 'войти заново по паролю можно');
});
