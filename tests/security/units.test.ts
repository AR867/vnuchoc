/**
 * Unit tests for the server security modules.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { evaluateSecret, constantTimeEqual, parseAdminAllowlist } from '../../server/securityConfig.ts';
import { deriveRecoveryKey, sealRecoveryToken, openRecoveryToken, RECOVERY_TOKEN_TTL_MS } from '../../server/accountRecovery.ts';
import { consumeBackupCode, replenishIfLow, checkSecondFactor } from '../../server/twoFactorPolicy.ts';
import { generateBase32Secret, generateTotpCode } from '../../src/utils/twoFactor.ts';

test('evaluateSecret: пустые, короткие и известные значения отвергаются', () => {
  assert.equal(evaluateSecret(undefined, 32).status, 'missing');
  assert.equal(evaluateSecret('   ', 32).status, 'missing');
  assert.equal(evaluateSecret('short', 32).status, 'too_short');
  assert.equal(evaluateSecret('CHANGE_ME_IN_PRODUCTION', 10).status, 'known_default');
  assert.equal(evaluateSecret('замените-на-случайную-строку-длиной-32-символа', 32).status, 'known_default');
  const strong = crypto.randomBytes(32).toString('hex');
  assert.deepEqual(evaluateSecret(strong, 32), { status: 'ok', value: strong });
});

test('constantTimeEqual и список администраторов', () => {
  assert.equal(constantTimeEqual('abc', 'abc'), true);
  assert.equal(constantTimeEqual('abc', 'abd'), false);
  assert.equal(constantTimeEqual('abc', 'abcd'), false);
  const ids = parseAdminAllowlist('usr_1_aa, usr_1790000000000_0a1b2c3d ; bad id, <script>');
  assert.deepEqual([...ids], ['usr_1790000000000_0a1b2c3d']);
  assert.equal(parseAdminAllowlist('').size, 0);
});

const account = {
  id: 'usr_1790000000000_0a1b2c3d',
  username: 'Тест Токен',
  salt: 'ab'.repeat(16),
  passwordHash: 'cd'.repeat(64),
  createdAt: 1790000000000,
};

test('токен восстановления: открывается своим ключом, подделка и чужой ключ отвергаются', () => {
  const key = deriveRecoveryKey(crypto.randomBytes(32).toString('hex'));
  const token = sealRecoveryToken(account, key);
  assert.match(token, /^vr1\./);
  assert.ok(!token.includes(account.passwordHash), 'token must be opaque');
  const opened = openRecoveryToken(token, key);
  assert.equal(opened?.id, account.id);
  assert.equal(opened?.passwordHash, account.passwordHash);
  assert.equal((opened as any)?.isAdmin, undefined);

  const otherKey = deriveRecoveryKey(crypto.randomBytes(32).toString('hex'));
  assert.equal(openRecoveryToken(token, otherKey), null);

  const raw = Buffer.from(token.slice(4), 'base64url');
  raw[raw.length - 1] ^= 1;
  assert.equal(openRecoveryToken('vr1.' + raw.toString('base64url'), key), null);
  assert.equal(openRecoveryToken('vr1.AAAA', key), null);
  assert.equal(openRecoveryToken({ id: account.id }, key), null);
  assert.equal(openRecoveryToken(JSON.stringify(account), key), null);
});

test('токен восстановления истекает', () => {
  const key = deriveRecoveryKey(crypto.randomBytes(32).toString('hex'));
  const issuedAt = Date.now() - RECOVERY_TOKEN_TTL_MS - 1000;
  const token = sealRecoveryToken(account, key, issuedAt);
  assert.equal(openRecoveryToken(token, key), null);
});

test('токен сохраняет состояние 2FA', () => {
  const key = deriveRecoveryKey(crypto.randomBytes(32).toString('hex'));
  const secret = generateBase32Secret(10);
  const token = sealRecoveryToken({ ...account, twoFactorEnabled: true, twoFactorSecret: secret, twoFactorBackupCodes: ['123456'] }, key);
  const opened = openRecoveryToken(token, key);
  assert.equal(opened?.twoFactorEnabled, true);
  assert.equal(opened?.twoFactorSecret, secret);
  assert.deepEqual(opened?.twoFactorBackupCodes, ['123456']);
});

test('резервные коды: одноразовые, пополнение при нехватке', () => {
  const r1 = consumeBackupCode(['111111', '222222'], '111111');
  assert.deepEqual(r1, { matched: true, remaining: ['222222'] });
  const r2 = consumeBackupCode(r1.remaining, '111111');
  assert.equal(r2.matched, false);
  assert.equal(consumeBackupCode(['111111'], '11111').matched, false);

  const topped = replenishIfLow(['222222']);
  assert.ok(topped.issued.length >= 5);
  assert.ok(topped.codes.includes('222222'));
  assert.equal(replenishIfLow(['1', '2', '3']).issued.length, 0);
});

test('checkSecondFactor принимает TOTP без расхода кодов и гасит резервный код', () => {
  const secret = generateBase32Secret(10);
  const totp = checkSecondFactor(secret, ['333333'], generateTotpCode(secret));
  assert.equal(totp.ok, true);
  if (totp.ok) assert.deepEqual(totp.remainingBackupCodes, ['333333']);
  const backup = checkSecondFactor(secret, ['333333'], '333333');
  assert.equal(backup.ok, true);
  if (backup.ok) assert.deepEqual(backup.remainingBackupCodes, []);
  assert.equal(checkSecondFactor(secret, [], 'abc').ok, false);
});
