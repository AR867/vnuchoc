/**
 * Mapping between the JSON record shapes and PostgreSQL rows.
 * Used by the PostgreSQL store, the JSON→PostgreSQL migration and backups,
 * so all three agree on exactly the same representation.
 */
import crypto from 'crypto';
import type { StoredFamilyLink, StoredFeedback, StoredSuggestion, StoredUser, StoredVideoRoom } from './types.ts';

export const normalizeUsername = (s: unknown) =>
  String(s || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/ё/g, 'е');

/** Fields that live in dedicated columns; everything else goes to users.profile (jsonb). */
const USER_COLUMN_FIELDS = new Set([
  'id',
  'username',
  'passwordHash',
  'salt',
  'createdAt',
  'twoFactorEnabled',
  'twoFactorSecret',
  'twoFactorPendingSecret',
  'twoFactorBackupCodes',
  'twoFactorPendingBackupCodes',
  'isAdmin',
  'adminGrantedAt',
  'recoveredAt',
  'recoveryMethod',
]);

const opt = <T>(v: T | undefined | null): T | null => (v === undefined ? null : (v as T | null));
const json = (v: unknown) => (v === undefined || v === null ? null : JSON.stringify(v));

export interface UserRow {
  id: string;
  username: string;
  username_normalized: string;
  password_hash: string;
  salt: string;
  created_at: number;
  two_factor_enabled: boolean | null;
  two_factor_secret: string | null;
  two_factor_pending_secret: string | null;
  two_factor_backup_codes: unknown;
  two_factor_pending_backup_codes: unknown;
  is_admin: boolean | null;
  admin_granted_at: number | null;
  recovered_at: number | null;
  recovery_method: string | null;
  profile: Record<string, unknown>;
}

export function userToParams(u: StoredUser): unknown[] {
  const profile: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(u)) {
    if (!USER_COLUMN_FIELDS.has(k) && v !== undefined) profile[k] = v;
  }
  return [
    u.id,
    u.username,
    normalizeUsername(u.username),
    u.passwordHash,
    u.salt,
    u.createdAt,
    opt(u.twoFactorEnabled),
    opt(u.twoFactorSecret),
    opt(u.twoFactorPendingSecret),
    json(u.twoFactorBackupCodes),
    json(u.twoFactorPendingBackupCodes),
    opt(u.isAdmin),
    opt(u.adminGrantedAt),
    opt(u.recoveredAt),
    opt(u.recoveryMethod),
    JSON.stringify(profile),
  ];
}

export const USER_COLUMNS =
  'id, username, username_normalized, password_hash, salt, created_at, two_factor_enabled, two_factor_secret, ' +
  'two_factor_pending_secret, two_factor_backup_codes, two_factor_pending_backup_codes, is_admin, admin_granted_at, ' +
  'recovered_at, recovery_method, profile';

export function rowToUser(r: UserRow): StoredUser {
  const u: StoredUser = {
    ...(r.profile || {}),
    id: r.id,
    username: r.username,
    passwordHash: r.password_hash,
    salt: r.salt,
    createdAt: Number(r.created_at),
    favorites: Array.isArray((r.profile as any)?.favorites) ? (r.profile as any).favorites : [],
  };
  if (r.two_factor_enabled !== null) u.twoFactorEnabled = r.two_factor_enabled;
  if (r.two_factor_secret !== null) u.twoFactorSecret = r.two_factor_secret;
  if (r.two_factor_pending_secret !== null) u.twoFactorPendingSecret = r.two_factor_pending_secret;
  if (r.two_factor_backup_codes !== null) u.twoFactorBackupCodes = r.two_factor_backup_codes as string[];
  if (r.two_factor_pending_backup_codes !== null) u.twoFactorPendingBackupCodes = r.two_factor_pending_backup_codes as string[];
  if (r.is_admin !== null) u.isAdmin = r.is_admin;
  if (r.admin_granted_at !== null) u.adminGrantedAt = Number(r.admin_granted_at);
  if (r.recovered_at !== null) u.recoveredAt = Number(r.recovered_at);
  if (r.recovery_method !== null) u.recoveryMethod = r.recovery_method as StoredUser['recoveryMethod'];
  return u;
}

/** Order-independent canonical JSON — used to compare records and to fingerprint them. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export const recordHash = (value: unknown) => crypto.createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex');

// ----- family links -----
export const FAMILY_COLUMNS =
  'id, invite_code, primary_user_id, primary_username, helper_user_id, helper_username, helper_role, status, permissions, shared_items, created_at, updated_at';

export function familyToParams(l: StoredFamilyLink): unknown[] {
  return [
    l.id,
    l.inviteCode,
    l.primaryUserId,
    l.primaryUsername,
    opt(l.helperUserId),
    opt(l.helperUsername),
    opt(l.helperRole),
    l.status,
    JSON.stringify(l.permissions || {}),
    JSON.stringify(Array.isArray(l.sharedInstructions) ? l.sharedInstructions : []),
    l.createdAt,
    l.updatedAt,
  ];
}

export function rowToFamily(r: any): StoredFamilyLink {
  const l: StoredFamilyLink = {
    id: r.id,
    inviteCode: r.invite_code,
    primaryUserId: r.primary_user_id,
    primaryUsername: r.primary_username,
    status: r.status,
    permissions: r.permissions,
    sharedInstructions: r.shared_items,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
  if (r.helper_user_id !== null) l.helperUserId = r.helper_user_id;
  if (r.helper_username !== null) l.helperUsername = r.helper_username;
  if (r.helper_role !== null) l.helperRole = r.helper_role;
  return l;
}

// ----- video rooms -----
export const ROOM_COLUMNS = 'id, room_code, title, host_username, host_user_id, jitsi_room_name, jitsi_url, created_at';

export function roomToParams(r: StoredVideoRoom): unknown[] {
  return [r.id, r.roomCode, r.title, r.hostUsername, opt(r.hostUserId), r.jitsiRoomName, r.jitsiUrl, r.createdAt];
}

export function rowToRoom(r: any): StoredVideoRoom {
  const room: StoredVideoRoom = {
    id: r.id,
    roomCode: r.room_code,
    title: r.title,
    hostUsername: r.host_username,
    jitsiRoomName: r.jitsi_room_name,
    jitsiUrl: r.jitsi_url,
    createdAt: Number(r.created_at),
  };
  if (r.host_user_id !== null) room.hostUserId = r.host_user_id;
  return room;
}

// ----- suggestions -----
const SUGGESTION_FIELDS = new Set([
  'id',
  'category',
  'title',
  'description',
  'rating',
  'authorName',
  'userId',
  'ownerClientToken',
  'screenshotDataUrl',
  'isPrivateTicket',
  'status',
  'adminNote',
  'createdAt',
  'updatedAt',
]);

export const SUGGESTION_COLUMNS =
  'id, category, title, description, rating, author_name, user_id, owner_client_token, screenshot_data_url, is_private_ticket, status, admin_note, created_at, updated_at, extra';

export function suggestionToParams(s: StoredSuggestion): unknown[] {
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) if (!SUGGESTION_FIELDS.has(k) && v !== undefined) extra[k] = v;
  return [
    s.id,
    s.category,
    s.title,
    s.description,
    opt(s.rating),
    s.authorName,
    opt(s.userId),
    opt(s.ownerClientToken),
    opt(s.screenshotDataUrl),
    opt(s.isPrivateTicket),
    s.status,
    opt(s.adminNote),
    s.createdAt,
    opt(s.updatedAt),
    JSON.stringify(extra),
  ];
}

export function rowToSuggestion(r: any): StoredSuggestion {
  const s: StoredSuggestion = {
    ...(r.extra || {}),
    id: r.id,
    category: r.category,
    title: r.title,
    description: r.description,
    authorName: r.author_name,
    status: r.status,
    createdAt: Number(r.created_at),
  };
  if (r.rating !== null) s.rating = Number(r.rating);
  if (r.user_id !== null) s.userId = r.user_id;
  if (r.owner_client_token !== null) s.ownerClientToken = r.owner_client_token;
  if (r.screenshot_data_url !== null) s.screenshotDataUrl = r.screenshot_data_url;
  if (r.is_private_ticket !== null) s.isPrivateTicket = r.is_private_ticket;
  if (r.admin_note !== null) s.adminNote = r.admin_note;
  if (r.updated_at !== null) s.updatedAt = Number(r.updated_at);
  return s;
}

// ----- feedback -----
export const FEEDBACK_COLUMNS = 'id, target_type, target_id, target_title, helpful, category, comment, created_at';

export function feedbackToParams(f: StoredFeedback): unknown[] {
  return [f.id, f.targetType, f.targetId, opt(f.targetTitle), opt(f.helpful), opt(f.category), opt(f.comment), f.createdAt];
}

export function rowToFeedback(r: any): StoredFeedback {
  const f: StoredFeedback = { id: r.id, targetType: r.target_type, targetId: r.target_id, createdAt: Number(r.created_at) };
  if (r.target_title !== null) f.targetTitle = r.target_title;
  if (r.helpful !== null) f.helpful = r.helpful;
  if (r.category !== null) f.category = r.category;
  if (r.comment !== null) f.comment = r.comment;
  return f;
}

export function placeholders(count: number, offset = 0): string {
  return Array.from({ length: count }, (_, i) => `$${i + 1 + offset}`).join(', ');
}

// ----- canonical comparison (independent of jsonb key order) -----
const parseJson = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v);

/** Canonical form of an account as it will exist in PostgreSQL. */
export function canonicalUser(u: StoredUser): string {
  const p = userToParams(u);
  const row: UserRow = {
    id: p[0] as string,
    username: p[1] as string,
    username_normalized: p[2] as string,
    password_hash: p[3] as string,
    salt: p[4] as string,
    created_at: p[5] as number,
    two_factor_enabled: p[6] as boolean | null,
    two_factor_secret: p[7] as string | null,
    two_factor_pending_secret: p[8] as string | null,
    two_factor_backup_codes: p[9] === null ? null : parseJson(p[9]),
    two_factor_pending_backup_codes: p[10] === null ? null : parseJson(p[10]),
    is_admin: p[11] as boolean | null,
    admin_granted_at: p[12] as number | null,
    recovered_at: p[13] as number | null,
    recovery_method: p[14] as string | null,
    profile: parseJson(p[15]) as Record<string, unknown>,
  };
  return canonicalJson(rowToUser(row));
}

export function canonicalFamily(l: StoredFamilyLink): string {
  const p = familyToParams(l);
  return canonicalJson(
    rowToFamily({
      id: p[0],
      invite_code: p[1],
      primary_user_id: p[2],
      primary_username: p[3],
      helper_user_id: p[4],
      helper_username: p[5],
      helper_role: p[6],
      status: p[7],
      permissions: parseJson(p[8]),
      shared_items: parseJson(p[9]),
      created_at: p[10],
      updated_at: p[11],
    })
  );
}

export function canonicalSuggestion(s: StoredSuggestion): string {
  const p = suggestionToParams(s);
  return canonicalJson(
    rowToSuggestion({
      id: p[0],
      category: p[1],
      title: p[2],
      description: p[3],
      rating: p[4],
      author_name: p[5],
      user_id: p[6],
      owner_client_token: p[7],
      screenshot_data_url: p[8],
      is_private_ticket: p[9],
      status: p[10],
      admin_note: p[11],
      created_at: p[12],
      updated_at: p[13],
      extra: parseJson(p[14]),
    })
  );
}
