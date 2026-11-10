/**
 * Release 1.1 Alpha · audit H3: deleting an account cannot be undone, so a signed-in session alone is not enough.
 * The person confirms with the password (and a code when two-factor is on). Nothing is written to the deletion journal and
 * nothing is deleted until that succeeds. Synthetic accounts only.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer, api, register, testName, randomSecret, readUsers, type TestServer } from './harness.ts';
import { generateTotpCode } from '../../src/utils/twoFactor.ts';

const journalDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vnuchok-reauth-journal-'));
let s: TestServer;
before(async () => {
  s = await startServer({
    sessionSecret: randomSecret(),
    extraEnv: {
      DELETION_LEDGER_KEY: crypto.randomBytes(32).toString('hex'),
      DELETION_LEDGER_TARGET: 'dir',
      DELETION_LEDGER_DIR: journalDir,
      DELETION_LEDGER_ALLOW_SAME_DISK: '1',
      VNUCHOK_ALLOW_NO_DELETION_LEDGER: '',
    },
  });
});
after(async () => {
  await s.stop();
});
const journalObjects = () => fs.readdirSync(journalDir).filter((n) => n.endsWith('.vndl')).length;
const del = (token: string, body?: unknown) => api(s, 'DELETE', '/api/auth/account', body, token);
const stillThere = async (id: string) => Boolean((await readUsers(s.dataDir))[id]);

test('удаление аккаунта: без пароля, с чужим паролем и без кода 2FA — отказ; ничего не удалено и в журнал ничего не записано', async () => {
  const u = await register(s, testName('Тест Подтверждение'), 'reauth-pass-1');
  const before_ = journalObjects();
  const none = await del(u.token);
  assert.equal(none.status, 400);
  assert.equal(none.body.error, 'reauth_required');
  const empty = await del(u.token, { password: '' });
  assert.equal(empty.status, 400);
  const wrong = await del(u.token, { password: 'not-my-password' });
  assert.equal(wrong.status, 403);
  assert.equal(wrong.body.error, 'wrong_password');
  assert.match(wrong.body.message, /не удалён/);
  const notString = await del(u.token, { password: { $ne: '' } });
  assert.equal(notString.status, 400, 'не-строка вместо пароля не проходит');
  assert.ok(await stillThere(u.user.id), 'аккаунт цел');
  assert.equal(journalObjects(), before_, 'в журнал ничего не записано');
  assert.equal((await api(s, 'GET', '/api/auth/me', undefined, u.token)).body.user?.id, u.user.id, 'сессия действует');
  // And with the right password it goes through.
  const ok = await del(u.token, { password: 'reauth-pass-1' });
  assert.equal(ok.status, 200);
  assert.equal(await stillThere(u.user.id), false);
  assert.equal(journalObjects(), before_ + 1, 'теперь запись в журнале есть');
});

test('удаление аккаунта с включённой 2FA требует ещё и код; неверный код — отказ', async () => {
  const u = await register(s, testName('Тест Подтверждение 2FA'), 'reauth-pass-2');
  const setup = await api(s, 'POST', '/api/auth/2fa/setup', undefined, u.token);
  assert.equal((await api(s, 'POST', '/api/auth/2fa/enable', { code: generateTotpCode(setup.body.secret) }, u.token)).status, 200);
  const before_ = journalObjects();

  const noCode = await del(u.token, { password: 'reauth-pass-2' });
  assert.equal(noCode.status, 400);
  assert.equal(noCode.body.error, 'two_factor_required');
  const badCode = await del(u.token, { password: 'reauth-pass-2', code: '000000' });
  assert.equal(badCode.status, 403);
  assert.equal(badCode.body.error, 'invalid_2fa_code');
  const badPw = await del(u.token, { password: 'nope', code: generateTotpCode(setup.body.secret) });
  assert.equal(badPw.status, 403, 'верный код не заменяет пароль');
  assert.ok(await stillThere(u.user.id));
  assert.equal(journalObjects(), before_);

  const ok = await del(u.token, { password: 'reauth-pass-2', code: generateTotpCode(setup.body.secret) });
  assert.equal(ok.status, 200);
  assert.equal(await stillThere(u.user.id), false);
});

test('удаление аккаунта: подбор пароля ограничен (5 попыток за 15 минут), даже верный пароль потом не принимается', async () => {
  const u = await register(s, testName('Тест Подбор Удаления'), 'reauth-pass-3');
  for (let i = 0; i < 5; i++) assert.equal((await del(u.token, { password: `guess-${i}` })).status, 403);
  const blocked = await del(u.token, { password: 'reauth-pass-3' });
  assert.equal(blocked.status, 429);
  assert.ok(await stillThere(u.user.id), 'аккаунт цел');
});

test('удаление аккаунта: без входа — 401, чужой токен не удаляет чужой аккаунт', async () => {
  const a = await register(s, testName('Тест Жертва'), 'reauth-pass-4');
  const b = await register(s, testName('Тест Другой'), 'reauth-pass-5');
  assert.equal((await api(s, 'DELETE', '/api/auth/account', { password: 'reauth-pass-4' })).status, 401);
  // b is signed in but knows only b's password: a is untouched, and a's password with b's session is refused.
  assert.equal((await del(b.token, { password: 'reauth-pass-4' })).status, 403);
  assert.ok(await stillThere(a.user.id) && (await stillThere(b.user.id)));
});

test('2FA: новый секрет, выданный сервером при настройке, — 160 бит (32 символа base32)', async () => {
  const u = await register(s, testName('Тест Секрет'), 'reauth-pass-6');
  const setup = await api(s, 'POST', '/api/auth/2fa/setup', undefined, u.token);
  assert.equal(setup.status, 200);
  assert.equal(String(setup.body.secret).length, 32, 'секрет 160 бит');
  assert.match(String(setup.body.secret), /^[A-Z2-7]{32}$/);
});
