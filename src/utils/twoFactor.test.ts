import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateBase32Secret,
  decodeBase32,
  generateTotpCode,
  verifyTotpCode,
  generateBackupCodes,
  normalizeOtpInput,
  buildOtpAuthUri,
} from './twoFactor.ts';

test('generateBase32Secret generates valid Base32 secret', () => {
  const secret = generateBase32Secret(10);
  assert.equal(secret.length, 16);
  assert.match(secret, /^[A-Z2-7]+$/);
  const decoded = decodeBase32(secret);
  assert.equal(decoded.length, 10);
});

test('generateTotpCode and verifyTotpCode validate current and adjacent 30s windows', () => {
  const secret = 'JBSWY3DPEHPK3PXP';
  const fixedTime = 1700000000000;
  const code = generateTotpCode(secret, fixedTime);
  assert.equal(code.length, 6);
  assert.match(code, /^\d{6}$/);

  // Exact match
  assert.equal(verifyTotpCode(secret, code, fixedTime), true);
  // Adjacent window (+25s)
  assert.equal(verifyTotpCode(secret, code, fixedTime + 25000), true);
  // Wrong code
  const wrongCode = code === '123456' ? '654321' : '123456';
  assert.equal(verifyTotpCode(secret, wrongCode, fixedTime), false);
});

test('generateBackupCodes generates 6-digit numeric recovery codes', () => {
  const codes = generateBackupCodes(4);
  assert.equal(codes.length, 4);
  for (const c of codes) {
    assert.match(c, /^\d{6}$/);
  }
});

test('normalizeOtpInput strips spaces and hyphens and caps at 6 digits', () => {
  assert.equal(normalizeOtpInput('123 - 456'), '123456');
  assert.equal(normalizeOtpInput('987654321'), '987654');
});

test('buildOtpAuthUri creates standard otpauth://totp URI', () => {
  const uri = buildOtpAuthUri('Бабушка Лена', 'JBSWY3DPEHPK3PXP');
  assert.ok(uri.startsWith('otpauth://totp/'));
  assert.ok(uri.includes('secret=JBSWY3DPEHPK3PXP'));
  assert.ok(uri.includes('digits=6'));
});

test('новый секрет 2FA по умолчанию — 160 бит (рекомендация RFC 4226), а не 80', () => {
  const secret = generateBase32Secret();
  assert.equal(secret.length, 32);
  assert.equal(decodeBase32(secret).length, 20);
  assert.notEqual(generateBase32Secret(), generateBase32Secret());
  // Old 80-bit secrets keep working.
  assert.equal(generateTotpCode(generateBase32Secret(10)).length, 6);
});
