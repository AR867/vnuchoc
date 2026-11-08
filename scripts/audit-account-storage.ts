/**
 * Read-only account storage audit for «Внучок».
 *
 * Usage:  node scripts/audit-account-storage.ts [path/to/data]
 *
 * Prints ONLY aggregate counters — never usernames, ids, hashes, TOTP secrets,
 * backup codes or message texts. Safe to run against a copy of production data.
 * The script never writes anything.
 */
import fs from 'fs';
import path from 'path';

const dataDir = path.resolve(process.argv[2] || path.join(process.cwd(), 'data'));

function readJson(file: string): { ok: boolean; exists: boolean; value: any } {
  const full = path.join(dataDir, file);
  if (!fs.existsSync(full)) return { ok: true, exists: false, value: null };
  try {
    return { ok: true, exists: true, value: JSON.parse(fs.readFileSync(full, 'utf-8')) };
  } catch {
    return { ok: false, exists: true, value: null };
  }
}

const CANONICAL_ID = /^usr_(\d{10,})_[0-9a-f]{8}$/;
const normalize = (s: unknown) =>
  String(s || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/ё/g, 'е');

const report: Record<string, number | string | boolean> = { dataDir: path.basename(dataDir) };

const usersFile = readJson('users.json');
report.usersFileExists = usersFile.exists;
report.usersFileParseOk = usersFile.ok;
const users: Record<string, any> =
  usersFile.value && typeof usersFile.value === 'object' && !Array.isArray(usersFile.value)
    ? usersFile.value
    : {};
const list = Object.entries(users);
report.usersTotal = list.length;

let keyIdMismatch = 0;
let nonCanonicalId = 0;
let idTimestampFarFromCreatedAt = 0;
let missingHashOrSalt = 0;
let twoFaEnabled = 0;
let twoFaPlainSecret = 0;
let backupCodesPlain = 0;
let backupCodesHashed = 0;
let admins = 0;
let recoveredSealed = 0;
let recoveredLegacy = 0;
let recoveredUnknownMarker = 0;
const normalizedNames = new Map<string, number>();

for (const [key, u] of list) {
  if (!u || typeof u !== 'object') continue;
  if (u.id !== key) keyIdMismatch++;
  const m = CANONICAL_ID.exec(String(u.id || ''));
  if (!m) {
    nonCanonicalId++;
  } else if (typeof u.createdAt === 'number') {
    // Accounts restored from the old client vault kept the client-supplied id/createdAt.
    // Forged entries frequently have a createdAt unrelated to the timestamp in the id.
    if (Math.abs(Number(m[1]) - u.createdAt) > 60_000) idTimestampFarFromCreatedAt++;
  }
  if (!u.passwordHash || !u.salt) missingHashOrSalt++;
  if (u.twoFactorEnabled) twoFaEnabled++;
  if (typeof u.twoFactorSecret === 'string' && u.twoFactorSecret.length > 0) twoFaPlainSecret++;
  for (const code of Array.isArray(u.twoFactorBackupCodes) ? u.twoFactorBackupCodes : []) {
    if (typeof code === 'string' && code.startsWith('h1$')) backupCodesHashed++;
    else backupCodesPlain++;
  }
  if (u.isAdmin) admins++;
  if (u.recoveryMethod === 'sealed_token') recoveredSealed++;
  else if (u.recoveryMethod === 'legacy_reregistration') recoveredLegacy++;
  else if (u.recoveredAt) recoveredUnknownMarker++;
  const n = normalize(u.username);
  normalizedNames.set(n, (normalizedNames.get(n) || 0) + 1);
}

report.usersKeyIdMismatch = keyIdMismatch;
report.usersNonCanonicalId = nonCanonicalId;
report.usersIdTimestampFarFromCreatedAt = idTimestampFarFromCreatedAt;
report.usersMissingHashOrSalt = missingHashOrSalt;
report.usersDuplicateNormalizedNames = [...normalizedNames.values()].filter((c) => c > 1).length;
report.users2faEnabled = twoFaEnabled;
report.users2faSecretStoredPlain = twoFaPlainSecret;
report.backupCodesStoredPlain = backupCodesPlain;
report.backupCodesStoredHashed = backupCodesHashed;
report.usersWithIsAdminFlag = admins;
report.usersRecoveredViaSealedToken = recoveredSealed;
report.usersRecoveredViaLegacyReregistration = recoveredLegacy;
report.usersRecoveredUnknown = recoveredUnknownMarker;

const userIds = new Set(list.map(([k]) => k));

const sessions = readJson('sessions.json');
const sessionEntries = Object.values(sessions.value || {}) as any[];
report.sessionsTotal = sessionEntries.length;
report.sessionsPointingToMissingUser = sessionEntries.filter((s) => !userIds.has(s?.userId)).length;

const convos = readJson('conversations.json');
const convoList: any[] = Array.isArray(convos.value) ? convos.value : [];
report.conversationsTotal = convoList.length;
report.conversationsOrphaned = convoList.filter((c) => !userIds.has(c?.userId)).length;

const family = readJson('family.json');
const familyList: any[] = Array.isArray(family.value) ? family.value : [];
report.familyLinksTotal = familyList.length;
report.familyLinksOrphaned = familyList.filter(
  (l) => !userIds.has(l?.primaryUserId) || (l?.helperUserId && !userIds.has(l.helperUserId))
).length;

const rooms = readJson('video_rooms.json');
report.videoRoomsTotal = Array.isArray(rooms.value) ? rooms.value.length : 0;

const suggestions = readJson('suggestions.json');
const sugList: any[] = Array.isArray(suggestions.value) ? suggestions.value : [];
report.suggestionsTotal = sugList.length;
report.suggestionsPrivate = sugList.filter((s) => s?.isPrivateTicket).length;
report.suggestionsWithScreenshot = sugList.filter((s) => typeof s?.screenshotDataUrl === 'string').length;

for (const f of ['users.json', 'sessions.json', 'conversations.json', 'family.json', 'video_rooms.json', 'suggestions.json', 'feedback.json']) {
  const r = readJson(f);
  if (r.exists && !r.ok) report[`parseError_${f}`] = true;
}

console.log(JSON.stringify(report, null, 2));
