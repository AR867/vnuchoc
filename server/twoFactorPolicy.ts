/**
 * Two-factor policy helpers (server only).
 *
 * Backup codes are single-use. To avoid locking out people who sign in only with
 * backup codes (for example, those who enabled 2FA without an authenticator app),
 * the server tops the list up automatically when few codes are left; the new codes
 * are shown to the user once, right after a successful sign-in.
 */
import crypto from 'crypto';
import { generateBackupCodes, verifyTotpCode } from '../src/utils/twoFactor.ts';

export const BACKUP_CODES_PER_SET = 6;
export const BACKUP_CODES_REPLENISH_THRESHOLD = 2;
export const BACKUP_CODES_MAX_STORED = 12;

function equalCodes(a: string, b: string): boolean {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

export function normalizeCode(raw: unknown): string {
  return String(raw ?? '').replace(/\D/g, '');
}

/** Finds and removes a backup code. Never mutates the input array. */
export function consumeBackupCode(
  codes: string[] | undefined,
  rawCode: unknown
): { matched: boolean; remaining: string[] } {
  const list = Array.isArray(codes) ? codes.filter((c) => typeof c === 'string') : [];
  const code = normalizeCode(rawCode);
  if (code.length !== 6) return { matched: false, remaining: list };
  let matchedIndex = -1;
  list.forEach((c, i) => {
    if (matchedIndex === -1 && equalCodes(c, code)) matchedIndex = i;
  });
  if (matchedIndex === -1) return { matched: false, remaining: list };
  return { matched: true, remaining: list.filter((_, i) => i !== matchedIndex) };
}

/** After consumption, tops up the list if it is running low. Returns the newly issued codes (to show once). */
export function replenishIfLow(remaining: string[]): { codes: string[]; issued: string[] } {
  if (remaining.length >= BACKUP_CODES_REPLENISH_THRESHOLD) return { codes: remaining, issued: [] };
  const existing = new Set(remaining);
  const issued = generateBackupCodes(BACKUP_CODES_PER_SET).filter((c) => !existing.has(c));
  return { codes: remaining.concat(issued).slice(0, BACKUP_CODES_MAX_STORED), issued };
}

export type SecondFactorCheck =
  | { ok: true; method: 'totp'; remainingBackupCodes: string[] }
  | { ok: true; method: 'backup'; remainingBackupCodes: string[] }
  | { ok: false };

/** Verifies a TOTP code or a backup code. A matched backup code is removed from the returned list. */
export function checkSecondFactor(
  secret: string | undefined,
  backupCodes: string[] | undefined,
  rawCode: unknown
): SecondFactorCheck {
  const code = normalizeCode(rawCode);
  const list = Array.isArray(backupCodes) ? backupCodes : [];
  if (code.length !== 6) return { ok: false };
  if (secret && verifyTotpCode(secret, code)) {
    return { ok: true, method: 'totp', remainingBackupCodes: list };
  }
  const consumed = consumeBackupCode(list, code);
  if (consumed.matched) return { ok: true, method: 'backup', remainingBackupCodes: consumed.remaining };
  return { ok: false };
}
