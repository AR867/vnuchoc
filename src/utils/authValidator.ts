/**
 * Validation and normalization logic for user registration and authentication
 */

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Normalizes a username/login/email for case-insensitive, whitespace-tolerant,
 * and ё/е-tolerant account lookup so existing users can always log in reliably.
 */
export function normalizeUsernameLookup(username: string): string {
  if (!username || typeof username !== 'string') return '';
  return username
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/ё/g, 'е');
}

export function validateUsername(username: string): ValidationResult {
  if (!username || typeof username !== 'string') {
    return { valid: false, error: 'invalid_username' };
  }
  const trimmed = username.trim().replace(/\s+/g, ' ');
  // Allow Russian and Latin letters, numbers, spaces, @, ., +, hyphens and underscores, 2-32 chars
  if (trimmed.length < 2 || trimmed.length > 32) {
    return { valid: false, error: 'invalid_username' };
  }
  const validPattern = /^[a-zA-Zа-яА-ЯёЁ0-9_ .@+-]+$/;
  if (!validPattern.test(trimmed)) {
    return { valid: false, error: 'invalid_username' };
  }
  return { valid: true };
}

export function validatePassword(password: string): ValidationResult {
  if (!password || typeof password !== 'string') {
    return { valid: false, error: 'missing_fields' };
  }
  if (password.length < 6) {
    return { valid: false, error: 'weak_password' };
  }
  if (password.length > 200) {
    return { valid: false, error: 'password_too_long' };
  }
  return { valid: true };
}
