/**
 * JSON → PostgreSQL migration.
 *
 * Guarantees:
 *  - Source files are opened read-only and never modified or deleted.
 *  - Everything is written in ONE transaction (all-or-nothing) under an advisory lock.
 *  - Existing rows are NEVER overwritten. Identical records are skipped (safe re-runs);
 *    different records with the same id/name are reported as conflicts and quarantined.
 *  - Duplicates inside the source keep the FIRST record in file order — the same record the
 *    server has always used for sign-in — the others are quarantined.
 *  - Records that are corrupt or point to missing accounts are quarantined, not dropped:
 *    the raw record is kept in migration_quarantine for manual review.
 *  - After inserting, every migrated account is read back and compared with the source.
 *  - The report contains counts and short record fingerprints only — no personal data.
 *  - Deleted accounts stay deleted (audit H2): accounts whose tombstone exists in the target database or in
 *    the export are NOT migrated, nor is anything that belonged to them. Their content is never written to
 *    the quarantine (it would keep a deleted person's data).
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type pg from 'pg';
import { getSchemaStatus, quoteIdent } from './migrator.ts';
import {
  FAMILY_COLUMNS,
  FEEDBACK_COLUMNS,
  ROOM_COLUMNS,
  SUGGESTION_COLUMNS,
  USER_COLUMNS,
  canonicalJson,
  canonicalFamily,
  canonicalSuggestion,
  canonicalUser,
  familyToParams,
  feedbackToParams,
  normalizeUsername,
  placeholders,
  recordHash,
  roomToParams,
  rowToFamily,
  rowToFeedback,
  rowToRoom,
  rowToSuggestion,
  rowToUser,
  suggestionToParams,
  userToParams,
} from './rowMapping.ts';
import type { StoredFamilyLink, StoredFeedback, StoredSuggestion, StoredUser, StoredVideoRoom } from './types.ts';

export class MigrationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

interface CollectionReport {
  source: number;
  inserted: number;
  alreadyPresent: number;
  conflicts: number;
  quarantined: number;
  skipped: number;
  reasons: Record<string, number>;
}

export interface MigrationReport {
  runId: number | null;
  dryRun: boolean;
  committed: boolean;
  sourceFingerprint: string;
  sourceFiles: Record<string, 'missing' | 'ok'>;
  collections: Record<string, CollectionReport>;
  warnings: Record<string, number>;
  /** Short fingerprints of quarantined records (look them up in migration_quarantine). */
  quarantine: Array<{ file: string; reason: string; record: string }>;
  verification: { accountsCompared: number; mismatches: number };
}

const FILES = [
  'users.json',
  'sessions.json',
  'conversations.json',
  'family.json',
  'video_rooms.json',
  'suggestions.json',
  'feedback.json',
  'account_tombstones.json',
  'health_diaries.json',
  'ai_profiles.json',
] as const;

const emptyCollection = (): CollectionReport => ({
  source: 0,
  inserted: 0,
  alreadyPresent: 0,
  conflicts: 0,
  quarantined: 0,
  skipped: 0,
  reasons: {},
});

const isObj = (v: unknown): v is Record<string, any> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isStr = (v: unknown, min = 1, max = 200): v is string => typeof v === 'string' && v.length >= min && v.length <= max;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Millisecond timestamps are stored as bigint: drop fractions instead of failing the whole run. */
const ts = (v: unknown, fallback = 0): number => (isNum(v) ? Math.trunc(v) : fallback);

function readSources(sourceDir: string) {
  const dir = path.resolve(sourceDir);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new MigrationError('source_missing', `Каталог с JSON-данными не найден: ${dir}`);
  }
  const data: Record<string, unknown> = {};
  const status: Record<string, 'missing' | 'ok'> = {};
  const fp = crypto.createHash('sha256');
  for (const f of FILES) {
    const full = path.join(dir, f);
    if (!fs.existsSync(full)) {
      status[f] = 'missing';
      continue;
    }
    const raw = fs.readFileSync(full); // read-only
    fp.update(`${f}:${crypto.createHash('sha256').update(raw).digest('hex')}\n`);
    try {
      data[f] = JSON.parse(raw.toString('utf-8'));
    } catch {
      throw new MigrationError('source_corrupt', `Файл ${f} повреждён (не JSON). Миграция не начата, ничего не записано.`);
    }
    status[f] = 'ok';
  }
  const expectObject = ['users.json', 'sessions.json', 'health_diaries.json', 'ai_profiles.json'];
  for (const f of FILES) {
    if (data[f] === undefined) continue;
    const ok = expectObject.includes(f) ? isObj(data[f]) : Array.isArray(data[f]);
    if (!ok) throw new MigrationError('source_corrupt', `Файл ${f} имеет неожиданную структуру. Миграция не начата.`);
  }
  return { data, status, fingerprint: fp.digest('hex') };
}

export async function migrateJsonToPostgres(opts: {
  sourceDir: string;
  pool: pg.Pool;
  schema: string;
  dryRun?: boolean;
  now?: number;
  /** Account-id hashes the deletion journal knows are deleted (audit H3): treated exactly like tombstones. */
  journalDeletedHashes?: ReadonlyMap<string, number>;
}): Promise<MigrationReport> {
  const { pool, schema } = opts;
  const dryRun = Boolean(opts.dryRun);
  const now = opts.now ?? Date.now();
  const S = quoteIdent(schema);
  const t = (name: string) => `${S}.${name}`;

  const status = await getSchemaStatus(pool, schema);
  if (!status.ok) {
    throw new MigrationError('schema_not_ready', `Схема ${schema} не готова (ожидающие миграции: ${status.pending.join(',') || '—'}). Сначала выполните db:migrate.`);
  }
  const src = readSources(opts.sourceDir);

  const report: MigrationReport = {
    runId: null,
    dryRun,
    committed: false,
    sourceFingerprint: src.fingerprint,
    sourceFiles: src.status,
    collections: {},
    warnings: {},
    quarantine: [],
    verification: { accountsCompared: 0, mismatches: 0 },
  };
  const coll = (name: string) => (report.collections[name] ||= emptyCollection());
  const warn = (w: string) => (report.warnings[w] = (report.warnings[w] || 0) + 1);
  const reason = (c: CollectionReport, r: string) => (c.reasons[r] = (c.reasons[r] || 0) + 1);

  const client = await pool.connect();
  const pendingQuarantine: Array<{ file: string; reason: string; raw: unknown }> = [];
  const quarantine = (file: string, c: CollectionReport, why: string, raw: unknown, isConflict = false) => {
    if (isConflict) c.conflicts++;
    else c.quarantined++;
    reason(c, why);
    pendingQuarantine.push({ file, reason: why, raw });
    report.quarantine.push({ file, reason: why, record: recordHash(raw).slice(0, 12) });
  };

  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`vnuchok-json-migration:${schema}`]);
    const run = await client.query(
      `INSERT INTO ${t('migration_runs')} (source_fingerprint, dry_run) VALUES ($1, $2) RETURNING id`,
      [src.fingerprint, dryRun]
    );
    report.runId = Number(run.rows[0].id);

    // Accounts the person deleted: tombstones already in the target and those carried by the export.
    const deletedHashes = new Set<string>();
    for (const row of (await client.query(`SELECT id_hash FROM ${t('account_tombstones')}`)).rows) deletedHashes.add(row.id_hash);
    for (const tb of (src.data['account_tombstones.json'] as any[]) || []) {
      if (isObj(tb) && typeof tb.idHash === 'string' && /^[0-9a-f]{64}$/.test(tb.idHash)) deletedHashes.add(tb.idHash);
    }
    for (const h of opts.journalDeletedHashes?.keys() ?? []) if (/^[0-9a-f]{64}$/.test(h)) deletedHashes.add(h);
    const isDeleted = (id: unknown) =>
      typeof id === 'string' && deletedHashes.has(crypto.createHash('sha256').update(id, 'utf8').digest('hex'));

    // ---------------- users ----------------
    const usersReport = coll('users');
    const sourceUsers = (src.data['users.json'] as Record<string, any>) || {};
    const seenNames = new Set<string>();
    const migratedUsers: StoredUser[] = [];
    for (const [key, raw] of Object.entries(sourceUsers)) {
      usersReport.source++;
      if (!isObj(raw)) {
        quarantine('users.json', usersReport, 'invalid_record', raw);
        continue;
      }
      if (!isStr(raw.id) || raw.id !== key) {
        quarantine('users.json', usersReport, 'key_id_mismatch', raw);
        continue;
      }
      if (isDeleted(raw.id)) {
        // The person deleted this account after the export was made. It stays deleted; nothing is kept.
        usersReport.skipped++;
        reason(usersReport, 'deleted_account');
        continue;
      }
      if (!isStr(raw.username) || !raw.username.trim()) {
        quarantine('users.json', usersReport, 'invalid_username', raw);
        continue;
      }
      if (typeof raw.passwordHash !== 'string' || !/^[0-9a-f]{128}$/.test(raw.passwordHash)) {
        // Such an account cannot sign in with any password; keep it for review.
        quarantine('users.json', usersReport, 'invalid_password_hash', raw);
        continue;
      }
      if (!isStr(raw.salt, 1, 256)) {
        quarantine('users.json', usersReport, 'invalid_salt', raw);
        continue;
      }
      const u: StoredUser = { ...raw } as StoredUser;
      if (!isNum(u.createdAt)) {
        u.createdAt = 0;
        warn('user_created_at_missing');
      } else {
        u.createdAt = ts(u.createdAt);
      }
      if (!Array.isArray(u.favorites)) {
        if (u.favorites !== undefined) warn('user_favorites_reset');
        u.favorites = [];
      } else if (u.favorites.some((x: unknown) => typeof x !== 'string')) {
        u.favorites = u.favorites.filter((x: unknown) => typeof x === 'string');
        warn('user_favorites_filtered');
      }
      for (const f of ['twoFactorBackupCodes', 'twoFactorPendingBackupCodes'] as const) {
        if (u[f] !== undefined && (!Array.isArray(u[f]) || (u[f] as unknown[]).some((x) => typeof x !== 'string'))) {
          delete u[f];
          warn('user_backup_codes_invalid_removed');
        }
      }
      for (const f of ['twoFactorEnabled'] as const) {
        if (u[f] !== undefined && typeof u[f] !== 'boolean') {
          u[f] = u[f] === true || u[f] === 'true';
          warn(`user_${f}_coerced`);
        }
      }
      // Administrator rights are never taken from an export (audit M4): whoever can edit the file could grant them to themselves.
      // They are given again on purpose (ADMIN_USER_IDS) after the migration.
      if (u.isAdmin !== undefined || u.adminGrantedAt !== undefined) {
        delete u.isAdmin;
        delete u.adminGrantedAt;
        warn('user_admin_flag_not_migrated');
      }
      for (const f of ['twoFactorSecret', 'twoFactorPendingSecret'] as const) {
        if (u[f] !== undefined && !isStr(u[f], 1, 256)) {
          delete u[f];
          warn('user_2fa_secret_invalid_removed');
        }
      }
      if (u.recoveryMethod !== undefined && !['sealed_token', 'legacy_reregistration'].includes(u.recoveryMethod)) {
        delete u.recoveryMethod;
        warn('user_recovery_method_removed');
      }
      for (const f of ['adminGrantedAt', 'recoveredAt'] as const) {
        if (u[f] !== undefined && !isNum(u[f])) {
          delete u[f];
          warn(`user_${f}_removed`);
        } else if (u[f] !== undefined) {
          u[f] = ts(u[f]);
        }
      }
      const norm = normalizeUsername(u.username);
      if (seenNames.has(norm)) {
        // The server always signed in the FIRST record with this name; later ones were unreachable.
        quarantine('users.json', usersReport, 'duplicate_username_in_source', raw);
        continue;
      }
      seenNames.add(norm);

      const byId = await client.query(`SELECT ${USER_COLUMNS} FROM ${t('users')} WHERE id = $1`, [u.id]);
      if (byId.rowCount) {
        const existing = rowToUser(byId.rows[0]);
        if (canonicalUser(existing) === canonicalUser(u)) {
          usersReport.alreadyPresent++;
          migratedUsers.push(u);
        } else {
          quarantine('users.json', usersReport, 'id_exists_with_different_data', raw, true);
        }
        continue;
      }
      const byName = await client.query(`SELECT 1 FROM ${t('users')} WHERE username_normalized = $1`, [norm]);
      if (byName.rowCount) {
        quarantine('users.json', usersReport, 'username_exists_in_target', raw, true);
        continue;
      }
      await client.query(`INSERT INTO ${t('users')} (${USER_COLUMNS}) VALUES (${placeholders(16)})`, userToParams(u));
      usersReport.inserted++;
      migratedUsers.push(u);
    }

    const userExists = async (id: unknown) => {
      if (typeof id !== 'string') return false;
      const r = await client.query(`SELECT 1 FROM ${t('users')} WHERE id = $1`, [id]);
      return (r.rowCount ?? 0) > 0;
    };

    // ---------------- sessions ----------------
    // Sessions are NOT migrated (audit M5). The JSON store keeps session tokens in the clear, so an export that was ever copied or
    // shared would hand out working sign-ins; the people simply sign in once more. Nothing about the accounts is lost.
    const sessionsReport = coll('sessions');
    for (const _token of Object.keys((src.data['sessions.json'] as Record<string, any>) || {})) {
      sessionsReport.source++;
      sessionsReport.skipped++;
      reason(sessionsReport, 'not_migrated');
    }

    // ---------------- conversations ----------------
    const convReport = coll('conversations');
    const seenConv = new Set<string>();
    for (const raw of (src.data['conversations.json'] as any[]) || []) {
      convReport.source++;
      if (!isObj(raw) || !isStr(raw.id) || !isStr(raw.userId) || !Array.isArray(raw.messages)) {
        quarantine('conversations.json', convReport, 'invalid_record', raw);
        continue;
      }
      if (isDeleted(raw.userId)) {
        convReport.skipped++;
        reason(convReport, 'owner_deleted');
        continue;
      }
      if (!(await userExists(raw.userId))) {
        quarantine('conversations.json', convReport, 'orphan_user_missing', raw);
        continue;
      }
      const k = `${raw.userId}\u0000${raw.id}`;
      if (seenConv.has(k)) {
        quarantine('conversations.json', convReport, 'duplicate_in_source', raw);
        continue;
      }
      seenConv.add(k);
      const title = typeof raw.title === 'string' ? raw.title : 'Разговор с Винни';
      if (typeof raw.title !== 'string') warn('conversation_title_defaulted');
      const updatedAt = ts(raw.updatedAt);
      const existing = await client.query(
        `SELECT title, messages, updated_at FROM ${t('conversations')} WHERE user_id = $1 AND id = $2`,
        [raw.userId, raw.id]
      );
      if (existing.rowCount) {
        const e = existing.rows[0];
        if (e.title === title && canonicalJson(e.messages) === canonicalJson(raw.messages) && Number(e.updated_at) === updatedAt) {
          convReport.alreadyPresent++;
        } else {
          quarantine('conversations.json', convReport, 'exists_with_different_data', raw, true);
        }
        continue;
      }
      await client.query(
        `INSERT INTO ${t('conversations')} (user_id, id, title, messages, updated_at) VALUES ($1, $2, $3, $4, $5)`,
        [raw.userId, raw.id, title, JSON.stringify(raw.messages), updatedAt]
      );
      convReport.inserted++;
    }

    // ---------------- family links ----------------
    const famReport = coll('familyLinks');
    for (const raw of (src.data['family.json'] as any[]) || []) {
      famReport.source++;
      const valid =
        isObj(raw) &&
        isStr(raw.id) &&
        isStr(raw.inviteCode, 4, 64) &&
        isStr(raw.primaryUserId) &&
        typeof raw.primaryUsername === 'string' &&
        ['pending', 'active', 'revoked'].includes(raw.status) &&
        (raw.helperUserId === undefined || isStr(raw.helperUserId)) &&
        (raw.status !== 'active' || isStr(raw.helperUserId)) &&
        raw.helperUserId !== raw.primaryUserId &&
        (raw.helperRole === undefined || ['helper', 'coordinator'].includes(raw.helperRole));
      if (!valid) {
        quarantine('family.json', famReport, 'invalid_record', raw);
        continue;
      }
      if (isDeleted(raw.primaryUserId) || isDeleted(raw.helperUserId)) {
        famReport.skipped++;
        reason(famReport, 'owner_deleted');
        continue;
      }
      if (!(await userExists(raw.primaryUserId)) || (raw.helperUserId && !(await userExists(raw.helperUserId)))) {
        quarantine('family.json', famReport, 'orphan_user_missing', raw);
        continue;
      }
      const link = {
        ...(raw as StoredFamilyLink),
        permissions: (isObj(raw.permissions)
          ? raw.permissions
          : { allowAccessibilitySettings: true, allowShareInstructions: true }) as StoredFamilyLink['permissions'],
        sharedInstructions: Array.isArray(raw.sharedInstructions) ? raw.sharedInstructions : [],
        createdAt: ts(raw.createdAt),
        updatedAt: ts(raw.updatedAt, ts(raw.createdAt)),
      } as StoredFamilyLink;
      if (link.helperUsername !== undefined && typeof link.helperUsername !== 'string') delete link.helperUsername;
      if (link.helperUserId === undefined) delete link.helperUserId;
      if (!isObj(raw.permissions)) warn('family_permissions_defaulted');
      if (!Array.isArray(raw.sharedInstructions)) warn('family_shared_items_defaulted');
      const existing = await client.query(`SELECT ${FAMILY_COLUMNS} FROM ${t('family_links')} WHERE id = $1`, [link.id]);
      if (existing.rowCount) {
        if (canonicalFamily(rowToFamily(existing.rows[0])) === canonicalFamily(link)) {
          famReport.alreadyPresent++;
        } else {
          quarantine('family.json', famReport, 'exists_with_different_data', raw, true);
        }
        continue;
      }
      if (link.status === 'pending') {
        const dup = await client.query(
          `SELECT 1 FROM ${t('family_links')} WHERE upper(invite_code) = upper($1) AND status = 'pending'`,
          [link.inviteCode]
        );
        if (dup.rowCount) {
          quarantine('family.json', famReport, 'duplicate_pending_invite_code', raw, true);
          continue;
        }
      }
      await client.query(`INSERT INTO ${t('family_links')} (${FAMILY_COLUMNS}) VALUES (${placeholders(12)})`, familyToParams(link));
      famReport.inserted++;
    }

    // ---------------- video rooms ----------------
    const roomReport = coll('videoRooms');
    for (const raw of (src.data['video_rooms.json'] as any[]) || []) {
      roomReport.source++;
      const valid =
        isObj(raw) &&
        isStr(raw.id) &&
        typeof raw.roomCode === 'string' &&
        typeof raw.title === 'string' &&
        typeof raw.hostUsername === 'string' &&
        typeof raw.jitsiRoomName === 'string' &&
        typeof raw.jitsiUrl === 'string' &&
        raw.jitsiUrl.startsWith('https://') &&
        isNum(raw.createdAt);
      if (!valid) {
        quarantine('video_rooms.json', roomReport, 'invalid_record', raw);
        continue;
      }
      if (isDeleted(raw.hostUserId)) {
        roomReport.skipped++;
        reason(roomReport, 'owner_deleted');
        continue;
      }
      if (raw.hostUserId && !(await userExists(raw.hostUserId))) {
        quarantine('video_rooms.json', roomReport, 'orphan_user_missing', raw);
        continue;
      }
      const room = { ...raw, createdAt: ts(raw.createdAt) } as StoredVideoRoom;
      const existing = await client.query(`SELECT ${ROOM_COLUMNS} FROM ${t('video_rooms')} WHERE id = $1`, [room.id]);
      if (existing.rowCount) {
        if (canonicalJson(roomToParams(rowToRoom(existing.rows[0]))) === canonicalJson(roomToParams(room))) roomReport.alreadyPresent++;
        else quarantine('video_rooms.json', roomReport, 'exists_with_different_data', raw, true);
        continue;
      }
      await client.query(`INSERT INTO ${t('video_rooms')} (${ROOM_COLUMNS}) VALUES (${placeholders(8)})`, roomToParams(room));
      roomReport.inserted++;
    }

    // ---------------- suggestions / tickets ----------------
    const sugReport = coll('suggestions');
    for (const raw of (src.data['suggestions.json'] as any[]) || []) {
      sugReport.source++;
      const valid =
        isObj(raw) &&
        isStr(raw.id) &&
        typeof raw.title === 'string' &&
        typeof raw.description === 'string' &&
        typeof raw.category === 'string' &&
        typeof raw.status === 'string' &&
        isNum(raw.createdAt);
      if (!valid) {
        quarantine('suggestions.json', sugReport, 'invalid_record', raw);
        continue;
      }
      const item = {
        ...raw,
        authorName: typeof raw.authorName === 'string' ? raw.authorName : 'Пользователь «Внучка»',
        createdAt: ts(raw.createdAt),
      } as StoredSuggestion;
      if (item.rating !== undefined && !(isNum(item.rating) && item.rating >= 1 && item.rating <= 5)) {
        delete item.rating;
        warn('suggestion_rating_removed');
      } else if (item.rating !== undefined) {
        item.rating = Math.round(item.rating);
      }
      if (item.updatedAt !== undefined) {
        if (isNum(item.updatedAt)) item.updatedAt = ts(item.updatedAt);
        else delete item.updatedAt;
      }
      if (item.isPrivateTicket !== undefined && typeof item.isPrivateTicket !== 'boolean') {
        item.isPrivateTicket = Boolean(item.isPrivateTicket);
        warn('suggestion_private_flag_coerced');
      }
      for (const f of ['ownerClientToken', 'screenshotDataUrl', 'adminNote'] as const) {
        if (item[f] !== undefined && typeof item[f] !== 'string') {
          delete item[f];
          warn('suggestion_field_removed');
        }
      }
      if (item.userId !== undefined && !(await userExists(item.userId))) {
        // The ticket text is kept; only the link to a no-longer-existing account is removed.
        item.migratedOwnerMissing = true;
        delete item.userId;
        warn('suggestion_owner_missing');
      }
      const existing = await client.query(`SELECT ${SUGGESTION_COLUMNS} FROM ${t('suggestions')} WHERE id = $1`, [item.id]);
      if (existing.rowCount) {
        if (canonicalSuggestion(rowToSuggestion(existing.rows[0])) === canonicalSuggestion(item)) {
          sugReport.alreadyPresent++;
        } else if (String(item.id).startsWith('sug_seed_')) {
          // Built-in examples may already have been seeded by a running server: not a conflict.
          sugReport.alreadyPresent++;
          reason(sugReport, 'seed_already_present');
        } else {
          quarantine('suggestions.json', sugReport, 'exists_with_different_data', raw, true);
        }
        continue;
      }
      await client.query(`INSERT INTO ${t('suggestions')} (${SUGGESTION_COLUMNS}) VALUES (${placeholders(15)})`, suggestionToParams(item));
      sugReport.inserted++;
    }

    // ---------------- feedback ----------------
    const fbReport = coll('feedback');
    for (const raw of (src.data['feedback.json'] as any[]) || []) {
      fbReport.source++;
      if (!isObj(raw) || !isStr(raw.id) || typeof raw.targetId !== 'string' || !isNum(raw.createdAt)) {
        quarantine('feedback.json', fbReport, 'invalid_record', raw);
        continue;
      }
      const f: StoredFeedback = {
        ...raw,
        createdAt: ts(raw.createdAt),
        targetType: ['instruction', 'scenario', 'general'].includes(raw.targetType) ? raw.targetType : 'general',
      } as StoredFeedback;
      if (f.category !== undefined && !['helpful', 'error_report', 'new_topic'].includes(f.category as string)) {
        delete f.category;
        warn('feedback_category_removed');
      }
      if (f.helpful !== undefined && typeof f.helpful !== 'boolean') {
        delete f.helpful;
        warn('feedback_helpful_removed');
      }
      const existing = await client.query(`SELECT ${FEEDBACK_COLUMNS} FROM ${t('feedback')} WHERE id = $1`, [f.id]);
      if (existing.rowCount) {
        if (canonicalJson(feedbackToParams(rowToFeedback(existing.rows[0]))) === canonicalJson(feedbackToParams(f))) fbReport.alreadyPresent++;
        else quarantine('feedback.json', fbReport, 'exists_with_different_data', raw, true);
        continue;
      }
      await client.query(`INSERT INTO ${t('feedback')} (${FEEDBACK_COLUMNS}) VALUES (${placeholders(8)})`, feedbackToParams(f));
      fbReport.inserted++;
    }

    // ---------------- tombstones ----------------
    const tbReport = coll('tombstones');
    for (const raw of (src.data['account_tombstones.json'] as any[]) || []) {
      tbReport.source++;
      if (!isObj(raw) || typeof raw.idHash !== 'string' || !/^[0-9a-f]{64}$/.test(raw.idHash)) {
        quarantine('account_tombstones.json', tbReport, 'invalid_record', raw);
        continue;
      }
      const r = await client.query(
        `INSERT INTO ${t('account_tombstones')} (id_hash, deleted_at) VALUES ($1, $2) ON CONFLICT (id_hash) DO NOTHING`,
        [raw.idHash, ts(raw.deletedAt)]
      );
      if (r.rowCount) tbReport.inserted++;
      else tbReport.alreadyPresent++;
    }

    // The journal's deletions are carried into the target as tombstones too, so the database itself keeps refusing them.
    for (const [idHash, at] of opts.journalDeletedHashes ?? []) {
      if (!/^[0-9a-f]{64}$/.test(idHash)) continue;
      tbReport.source++;
      const r = await client.query(
        `INSERT INTO ${t('account_tombstones')} (id_hash, deleted_at) VALUES ($1, $2) ON CONFLICT (id_hash) DO NOTHING`,
        [idHash, ts(at)]
      );
      if (r.rowCount) tbReport.inserted++;
      else tbReport.alreadyPresent++;
    }

    // ---------------- health diaries (newer JSON deployments only) ----------------
    const hdReport = coll('healthDiaries');
    for (const [userId, raw] of Object.entries((src.data['health_diaries.json'] as Record<string, any>) || {})) {
      hdReport.source++;
      if (!isObj(raw) || !isObj(raw.data) || !isNum(raw.updatedAt)) {
        quarantine('health_diaries.json', hdReport, 'invalid_record', { userId, raw });
        continue;
      }
      if (isDeleted(userId)) {
        hdReport.skipped++;
        reason(hdReport, 'owner_deleted');
        continue;
      }
      if (!(await userExists(userId))) {
        quarantine('health_diaries.json', hdReport, 'orphan_user_missing', { userId, raw });
        continue;
      }
      const existing = await client.query(`SELECT data, updated_at FROM ${t('health_diaries')} WHERE user_id = $1`, [userId]);
      if (existing.rowCount) {
        if (canonicalJson(existing.rows[0].data) === canonicalJson(raw.data)) hdReport.alreadyPresent++;
        else quarantine('health_diaries.json', hdReport, 'exists_with_different_data', { userId, raw }, true);
        continue;
      }
      await client.query(`INSERT INTO ${t('health_diaries')} (user_id, data, updated_at) VALUES ($1, $2, $3)`, [
        userId,
        JSON.stringify(raw.data),
        ts(raw.updatedAt),
      ]);
      hdReport.inserted++;
    }

    // ---------------- assistant data (Vinni AI 2.0; only deployments that already used it) ----------------
    const apReport = coll('aiProfiles');
    for (const [userId, raw] of Object.entries((src.data['ai_profiles.json'] as Record<string, any>) || {})) {
      apReport.source++;
      if (!isObj(raw) || raw.data === undefined || raw.data === null || typeof raw.data !== 'object' || Array.isArray(raw.data) || !isNum(raw.updatedAt)) {
        quarantine('ai_profiles.json', apReport, 'invalid_record', { userId, raw });
        continue;
      }
      if (isDeleted(userId)) {
        apReport.skipped++;
        reason(apReport, 'owner_deleted');
        continue;
      }
      if (!(await userExists(userId))) {
        quarantine('ai_profiles.json', apReport, 'orphan_user_missing', { userId, raw });
        continue;
      }
      const existing = await client.query(`SELECT data FROM ${t('ai_profiles')} WHERE user_id = $1`, [userId]);
      if (existing.rowCount) {
        if (canonicalJson(existing.rows[0].data) === canonicalJson(raw.data)) apReport.alreadyPresent++;
        else quarantine('ai_profiles.json', apReport, 'exists_with_different_data', { userId, raw }, true);
        continue;
      }
      await client.query(`INSERT INTO ${t('ai_profiles')} (user_id, data, updated_at) VALUES ($1, $2, $3)`, [userId, JSON.stringify(raw.data), ts(raw.updatedAt)]);
      apReport.inserted++;
    }

    // ---------------- verification: read every migrated account back ----------------
    for (const u of migratedUsers) {
      const r = await client.query(`SELECT ${USER_COLUMNS} FROM ${t('users')} WHERE id = $1`, [u.id]);
      report.verification.accountsCompared++;
      if (!r.rowCount || canonicalUser(rowToUser(r.rows[0])) !== canonicalUser(u)) {
        report.verification.mismatches++;
      }
    }
    if (report.verification.mismatches > 0) {
      throw new MigrationError('verification_failed', 'Проверка перенесённых аккаунтов не пройдена — транзакция отменена.');
    }

    for (const q of pendingQuarantine) {
      await client.query(
        `INSERT INTO ${t('migration_quarantine')} (run_id, source_file, record_hash, reason, raw) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (source_file, record_hash, reason) DO NOTHING`,
        [report.runId, q.file, recordHash(q.raw), q.reason, JSON.stringify(q.raw ?? null)]
      );
    }
    await client.query(`UPDATE ${t('migration_runs')} SET finished_at = now(), report = $2 WHERE id = $1`, [
      report.runId,
      JSON.stringify({ ...report, committed: !dryRun }),
    ]);

    if (dryRun) {
      await client.query('ROLLBACK');
      report.committed = false;
    } else {
      await client.query('COMMIT');
      report.committed = true;
    }
    return report;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
