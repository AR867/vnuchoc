/**
 * Sealed account-recovery tokens («защищённый токен восстановления»).
 *
 * Why: on hosting without persistent storage the server can lose users.json.
 * The old mechanism let the browser send back {id, username, salt, passwordHash}
 * and the server trusted it — which allowed anyone to forge an account or
 * overwrite someone else's record.
 *
 * New mechanism: the server itself seals a snapshot of the account with
 * AES-256-GCM using a key derived from SESSION_SECRET. The browser only stores
 * an opaque string. On restore the server verifies the authentication tag, so it
 * only ever trusts data it issued itself, and then checks the password against
 * that sealed hash. The browser cannot read or modify the contents, so a stolen
 * token does not allow offline password guessing without the server key.
 *
 * The token never contains admin rights.
 */
import crypto from 'crypto';

export const RECOVERY_TOKEN_PREFIX = 'vr1.';
export const RECOVERY_TOKEN_TTL_MS = 180 * 24 * 60 * 60 * 1000;

export interface RecoveryPayload {
  v: 1;
  id: string;
  username: string;
  salt: string;
  passwordHash: string;
  createdAt: number;
  twoFactorEnabled: boolean;
  twoFactorSecret?: string;
  twoFactorBackupCodes?: string[];
  iat: number;
  exp: number;
}

export interface RecoverableAccount {
  id: string;
  username: string;
  salt: string;
  passwordHash: string;
  createdAt: number;
  twoFactorEnabled?: boolean;
  twoFactorSecret?: string;
  twoFactorBackupCodes?: string[];
}

export function deriveRecoveryKey(sessionSecret: string): Buffer {
  return Buffer.from(
    crypto.hkdfSync('sha256', Buffer.from(sessionSecret, 'utf8'), Buffer.from('vnuchok', 'utf8'), Buffer.from('account-recovery/v1', 'utf8'), 32)
  );
}

export function sealRecoveryToken(account: RecoverableAccount, key: Buffer, now = Date.now()): string {
  const payload: RecoveryPayload = {
    v: 1,
    id: account.id,
    username: account.username,
    salt: account.salt,
    passwordHash: account.passwordHash,
    createdAt: account.createdAt,
    twoFactorEnabled: Boolean(account.twoFactorEnabled && account.twoFactorSecret),
    iat: now,
    exp: now + RECOVERY_TOKEN_TTL_MS,
  };
  if (payload.twoFactorEnabled) {
    payload.twoFactorSecret = account.twoFactorSecret;
    payload.twoFactorBackupCodes = Array.isArray(account.twoFactorBackupCodes)
      ? account.twoFactorBackupCodes.slice(0, 20)
      : [];
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(RECOVERY_TOKEN_PREFIX, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return RECOVERY_TOKEN_PREFIX + Buffer.concat([iv, tag, ciphertext]).toString('base64url');
}

const ID_RE = /^usr_\d{10,}_[0-9a-f]{8}$/;

function isValidPayload(p: any): p is RecoveryPayload {
  return (
    p &&
    p.v === 1 &&
    typeof p.id === 'string' &&
    ID_RE.test(p.id) &&
    typeof p.username === 'string' &&
    p.username.length >= 2 &&
    p.username.length <= 64 &&
    typeof p.salt === 'string' &&
    /^[0-9a-f]{16,128}$/.test(p.salt) &&
    typeof p.passwordHash === 'string' &&
    /^[0-9a-f]{128}$/.test(p.passwordHash) &&
    typeof p.createdAt === 'number' &&
    typeof p.iat === 'number' &&
    typeof p.exp === 'number' &&
    typeof p.twoFactorEnabled === 'boolean' &&
    (!p.twoFactorEnabled ||
      (typeof p.twoFactorSecret === 'string' &&
        /^[A-Z2-7]{16,64}$/.test(p.twoFactorSecret) &&
        Array.isArray(p.twoFactorBackupCodes) &&
        p.twoFactorBackupCodes.every((c: unknown) => typeof c === 'string')))
  );
}

/** Returns the verified payload, or null if the token is malformed, forged, tampered with or expired. */
export function openRecoveryToken(token: unknown, key: Buffer, now = Date.now()): RecoveryPayload | null {
  if (typeof token !== 'string' || !token.startsWith(RECOVERY_TOKEN_PREFIX) || token.length > 4096) return null;
  try {
    const raw = Buffer.from(token.slice(RECOVERY_TOKEN_PREFIX.length), 'base64url');
    if (raw.length < 12 + 16 + 2) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(RECOVERY_TOKEN_PREFIX, 'utf8'));
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const payload = JSON.parse(plain);
    if (!isValidPayload(payload)) return null;
    if (payload.exp < now || payload.iat > now + 5 * 60 * 1000) return null;
    return payload;
  } catch {
    return null;
  }
}
