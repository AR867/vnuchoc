/**
 * Server-side secret handling for «Внучок».
 *
 * Rules:
 *  - There are NO default secrets. A missing or weak secret disables the feature
 *    that depends on it (fail closed) instead of silently using a known value.
 *  - Known historical defaults and documentation placeholders are rejected.
 *    They are stored here only as SHA-256 digests so the old values are not
 *    repeated in source code.
 *  - Secret values are never logged or returned to clients.
 */
import crypto from 'crypto';

export type SecretStatus = 'ok' | 'missing' | 'too_short' | 'known_default';

export interface SecretEvaluation {
  status: SecretStatus;
  value: string | null;
}

/** SHA-256 digests of values that were public defaults or copy-paste placeholders. */
const KNOWN_WEAK_SECRET_SHA256 = new Set<string>([
  // Former hard-coded SESSION_SECRET fallback in server.ts (public in Git history).
  'df7cfb66104f071b03f9dd9e2c27bfdf0c421dfe675b1de1cfa1b7053e15415a',
  // Former hard-coded ADMIN_SECRET_CODE fallback in server.ts (public in Git history).
  '2b94111feb67eaa526c50ab8f271dbf8c62f8bbcf7f6195cf8700f04a7decc25',
  // Placeholder from .env.example.
  '538f2014f55bea1a11d9c4a3b571a25e564ed4d4deefdfd8740d6605918e37c6',
  // Placeholder from README-DEPLOY.md.
  '9f6b8444ffdeeddc7a0f42da0673f48d26ab69de2d1a5e586d898dd893e8943c',
]);

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function evaluateSecret(raw: string | undefined | null, minLength: number): SecretEvaluation {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return { status: 'missing', value: null };
  if (KNOWN_WEAK_SECRET_SHA256.has(sha256Hex(value))) return { status: 'known_default', value: null };
  if (value.length < minLength) return { status: 'too_short', value: null };
  return { status: 'ok', value };
}

/** Constant-time comparison of two strings of arbitrary length. */
export function constantTimeEqual(a: string, b: string): boolean {
  const da = crypto.createHash('sha256').update(String(a), 'utf8').digest();
  const db = crypto.createHash('sha256').update(String(b), 'utf8').digest();
  return crypto.timingSafeEqual(da, db);
}

/** Parses ADMIN_USER_IDS ("usr_1,usr_2" or whitespace separated) into a set of ids. */
export function parseAdminAllowlist(raw: string | undefined | null): Set<string> {
  const ids = String(raw || '')
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    // Only canonical server-generated ids (usr_<timestamp>_<8 hex>).
    .filter((s) => /^usr_\d{10,}_[0-9a-f]{8}$/.test(s));
  return new Set(ids);
}

export const SESSION_SECRET_MIN_LENGTH = 32;
export const ADMIN_CODE_MIN_LENGTH = 24;
