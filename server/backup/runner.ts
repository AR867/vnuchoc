/**
 * Backup operations: create (+ immediate read-back verification and retention), verify,
 * test-restore into a throw-away store, and restore into an EMPTY store.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import type { Store, StoreSnapshot, SnapshotCollection } from '../storage/types.ts';
import { SNAPSHOT_COLLECTIONS, DELETED_AUTHOR_NAME } from '../storage/types.ts';
import { JsonStore } from '../storage/jsonStore.ts';
import { PostgresStore } from '../storage/postgresStore.ts';
import { migrate, quoteIdent } from '../storage/migrator.ts';
import type { BackupDestination } from './destinations.ts';
import { detectDataDrop, planRetention, type DataDropReason } from './retention.ts';
import { appendToDeletionLedger, readDeletionLedger } from './ledger.ts';
import type { DeletionJournal } from '../deletion/journal.ts';
import type { BackupObject } from './destinations.ts';
import {
  BackupError,
  backupFileName,
  backupTimestampOf,
  isSuspectBackupName,
  countSnapshot,
  decryptBackup,
  encryptBackup,
  sha256Hex,
  validateSnapshot,
  type BackupHeader,
  type BackupManifest,
} from './format.ts';

export interface CreateBackupResult {
  name: string;
  size: number;
  sha256: string;
  counts: Record<SnapshotCollection, number>;
  warnings: string[];
  /** Everything that was rotated out (good + suspect copies). */
  removedOld: string[];
  removedGood: string[];
  removedSuspect: string[];
  /** True when the data collapsed compared with the last verified good copy (audit H4). */
  suspect: boolean;
  suspectReason: DataDropReason | null;
}

export interface CreateBackupOptions {
  /** How many GOOD copies to keep (minimum 1). */
  retention?: number;
  /** How many suspect copies to keep, separately from the good ones (default 7). */
  suspectRetention?: number;
  /** Confirms a deliberate mass deletion: the copy is treated as good. */
  acceptDrop?: boolean;
  /** Time used for the file name (tests); defaults to the time of the snapshot. */
  now?: number;
}

/** Counts of the newest backup that can be fully verified right now, or null if there is none. */
async function verifiedGoodBaseline(dest: BackupDestination, key: Buffer): Promise<Record<SnapshotCollection, number> | null> {
  const candidates = newestBackups(await dest.list()).filter((o) => !isSuspectBackupName(o.name)).slice(0, 5);
  for (const c of candidates) {
    try {
      const file = await dest.get(c.name);
      const { manifest, snapshot } = decryptBackup(file, key);
      const check = validateSnapshot(snapshot, manifest);
      if (check.problems.some((p) => p.startsWith('count mismatch') || p.includes('checksum'))) continue;
      return countSnapshot(snapshot);
    } catch {
      continue; // damaged, missing or encrypted with another key: try the previous one
    }
  }
  return null;
}

function newestBackups(list: BackupObject[]): BackupObject[] {
  const plan = planRetention(list, { retention: Number.MAX_SAFE_INTEGER, suspectRetention: Number.MAX_SAFE_INTEGER });
  const byName = new Map(list.map((o) => [o.name, o]));
  return [...plan.keepGood, ...plan.keepSuspect]
    .map((n) => byName.get(n) as BackupObject)
    .sort((a, b) => (backupTimestampOf(b.name) ?? 0) - (backupTimestampOf(a.name) ?? 0));
}

export async function createBackup(
  store: Store,
  dest: BackupDestination,
  key: Buffer,
  opts: CreateBackupOptions = {}
): Promise<CreateBackupResult> {
  const snapshot = await store.exportSnapshot();
  // A live store with inconsistencies is still backed up as-is; problems are reported.
  const pre = validateSnapshot(snapshot);
  const counts = countSnapshot(snapshot);

  // Compare with the newest VERIFIED good copy: a collapse of the data must never look like a normal copy.
  let suspectReason: DataDropReason | null = null;
  if (!opts.acceptDrop) {
    const baseline = await verifiedGoodBaseline(dest, key);
    if (baseline) suspectReason = detectDataDrop(baseline, counts);
  }
  const suspect = suspectReason !== null;

  const file = encryptBackup(snapshot, key);
  const digest = sha256Hex(file);
  const name = backupFileName(new Date(opts.now ?? snapshot.createdAt), { suspect });
  await dest.put(name, file);
  await dest.put(`${name}.sha256`, Buffer.from(`${digest}  ${name}\n`, 'utf8'));

  // Verify what was actually stored: checksum, decryption, manifest and counts.
  // A copy that fails is removed, so it can never be mistaken for a good one later.
  try {
    const readBack = await dest.get(name);
    if (sha256Hex(readBack) !== digest) {
      throw new BackupError('verify_failed', 'Записанная копия не совпадает с созданной (контрольная сумма).');
    }
    const { manifest, snapshot: back } = decryptBackup(readBack, key);
    const post = validateSnapshot(back, manifest);
    const manifestProblems = post.problems.filter((p) => p.startsWith('count mismatch') || p.includes('checksum'));
    if (manifestProblems.length) {
      throw new BackupError('verify_failed', `Проверка записанной копии не пройдена: ${manifestProblems.join('; ')}`);
    }
  } catch (err) {
    await dest.remove(name).catch(() => {});
    await dest.remove(`${name}.sha256`).catch(() => {});
    throw err;
  }

  // Keep the deletion ledger (outside the database) up to date, so that restoring an older copy can never
  // bring back an account that was deleted later (audit H3). A failure is reported but does not fail the backup.
  const extraWarnings: string[] = [];
  try {
    await appendToDeletionLedger(dest, key, snapshot.tombstones, opts.now ?? Date.now());
  } catch {
    extraWarnings.push('deletion_ledger_sync_failed');
  }

  // Rotation. Good copies are rotated only after a new GOOD copy was verified above; a suspect copy
  // never causes a good copy to be removed. Suspect copies are rotated among themselves.
  const plan = planRetention(await dest.list(), {
    retention: opts.retention ?? 30,
    suspectRetention: opts.suspectRetention ?? 7,
  });
  const removedGood: string[] = [];
  const removedSuspect: string[] = [];
  const drop = async (n: string) => {
    await dest.remove(n);
    await dest.remove(`${n}.sha256`).catch(() => {});
  };
  if (!suspect) {
    for (const n of plan.deleteGood) {
      await drop(n);
      removedGood.push(n);
    }
  }
  for (const n of plan.deleteSuspect) {
    await drop(n);
    removedSuspect.push(n);
  }
  return {
    name,
    size: file.length,
    sha256: digest,
    counts,
    warnings: [...pre.problems, ...extraWarnings],
    removedOld: [...removedGood, ...removedSuspect],
    removedGood,
    removedSuspect,
    suspect,
    suspectReason,
  };
}

export interface VerifyResult {
  name: string;
  header: BackupHeader;
  manifest: BackupManifest;
  checksumFileMatches: boolean | null;
  validation: ReturnType<typeof validateSnapshot>;
  snapshot: StoreSnapshot;
}

export async function verifyBackup(dest: BackupDestination, name: string, key: Buffer): Promise<VerifyResult> {
  const file = await dest.get(name);
  let checksumFileMatches: boolean | null = null;
  try {
    const sidecar = (await dest.get(`${name}.sha256`)).toString('utf8').trim().split(/\s+/)[0];
    checksumFileMatches = sidecar === sha256Hex(file);
  } catch {
    checksumFileMatches = null;
  }
  if (checksumFileMatches === false) {
    throw new BackupError('integrity', 'Контрольная сумма файла не совпадает с сохранённой (.sha256).');
  }
  const { header, manifest, snapshot } = decryptBackup(file, key);
  const validation = validateSnapshot(snapshot, manifest);
  return { name, header, manifest, checksumFileMatches, validation, snapshot };
}

function idsOf(s: StoreSnapshot): Record<SnapshotCollection, string[]> {
  return {
    users: s.users.map((u) => u.id),
    sessions: s.sessions.map((x) => x.tokenHash),
    conversations: s.conversations.map((c) => `${c.userId}/${c.id}`),
    familyLinks: s.familyLinks.map((l) => l.id),
    videoRooms: s.videoRooms.map((r) => r.id),
    suggestions: s.suggestions.map((x) => x.id),
    feedback: s.feedback.map((f) => f.id),
    tombstones: s.tombstones.map((t) => t.idHash),
    healthDiaries: s.healthDiaries.map((d) => d.userId),
    aiProfiles: (s.aiProfiles ?? []).map((a) => a.userId),
  };
}

/** Compares what matters after a restore: every record id and every account's credentials. */
export function compareSnapshots(expected: StoreSnapshot, actual: StoreSnapshot, opts: { ignoreSessions?: boolean } = {}) {
  const problems: string[] = [];
  const a = idsOf(expected);
  const b = idsOf(actual);
  for (const c of SNAPSHOT_COLLECTIONS) {
    if (c === 'sessions' && opts.ignoreSessions) continue;
    const x = [...a[c]].sort().join('\n');
    const y = [...b[c]].sort().join('\n');
    if (x !== y) problems.push(`${c}: records differ (${a[c].length} → ${b[c].length})`);
  }
  const byId = new Map(actual.users.map((u) => [u.id, u]));
  for (const u of expected.users) {
    const v = byId.get(u.id);
    if (!v) continue;
    if (
      v.username !== u.username ||
      v.passwordHash !== u.passwordHash ||
      v.salt !== u.salt ||
      (v.twoFactorSecret || null) !== (u.twoFactorSecret || null) ||
      Boolean(v.twoFactorEnabled) !== Boolean(u.twoFactorEnabled)
    ) {
      problems.push('account credentials differ after restore');
      break;
    }
  }
  return { ok: problems.length === 0, problems };
}

/**
 * Restores the snapshot into a temporary, isolated store (a temporary PostgreSQL schema or a
 * temporary directory), reads it back, compares, and removes the temporary store.
 */
export async function testRestore(snapshot: StoreSnapshot, opts: { pgStore?: PostgresStore } = {}) {
  if (opts.pgStore) {
    const schema = `vnuchok_restore_test_${crypto.randomBytes(4).toString('hex')}`;
    const pool = opts.pgStore.pool;
    try {
      await migrate(pool, schema);
      const temp = new PostgresStore(pool, schema, false);
      await temp.importSnapshot(snapshot);
      const back = await temp.exportSnapshot();
      return { target: `временная схема PostgreSQL`, ...compareSnapshots(snapshot, back) };
    } finally {
      await pool.query(`DROP SCHEMA IF EXISTS ${quoteIdent(schema)} CASCADE`);
    }
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vnuchok-restore-test-'));
  try {
    const temp = new JsonStore(dir);
    await temp.importSnapshot(snapshot);
    const back = await temp.exportSnapshot();
    return { target: 'временный каталог', ...compareSnapshots(snapshot, back, { ignoreSessions: true }) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export interface RestorePreparation {
  verify: VerifyResult;
  /** The snapshot with everything that belonged to deleted accounts removed (audit H3). */
  snapshot: StoreSnapshot;
  ledgerEntries: number;
  removedByLedger: Record<string, number>;
  /** Events of the application's own deletion journal that were applied (0 when no journal is configured). */
  journalEntries: number;
  removedByJournal: Record<string, number>;
}

/**
 * Cuts the accounts listed in the deletion ledger — and everything that belonged to them — out of a snapshot,
 * and carries their tombstones into it, so that the restored database also keeps refusing them.
 */
export function applyDeletionLedger(
  snapshot: StoreSnapshot,
  deleted: Map<string, number>
): { snapshot: StoreSnapshot; removed: Record<string, number> } {
  const isDeleted = (id: unknown) => typeof id === 'string' && deleted.has(sha256Hex(id)) ;
  const goneIds = new Set(snapshot.users.filter((u) => isDeleted(u.id)).map((u) => u.id));
  const removed = { users: 0, sessions: 0, conversations: 0, familyLinks: 0, videoRooms: 0, healthDiaries: 0, aiProfiles: 0, suggestionsUnlinked: 0, suggestionsRemoved: 0 };
  const keep = <T,>(list: T[], gone: (x: T) => boolean, counter: keyof typeof removed) =>
    list.filter((x) => {
      if (gone(x)) {
        removed[counter]++;
        return false;
      }
      return true;
    });
  const out: StoreSnapshot = {
    ...snapshot,
    users: keep(snapshot.users, (u) => goneIds.has(u.id), 'users'),
    sessions: keep(snapshot.sessions, (x) => goneIds.has(x.userId), 'sessions'),
    conversations: keep(snapshot.conversations, (x) => goneIds.has(x.userId), 'conversations'),
    familyLinks: keep(snapshot.familyLinks, (l) => goneIds.has(l.primaryUserId) || (l.helperUserId !== undefined && goneIds.has(l.helperUserId)), 'familyLinks'),
    videoRooms: keep(snapshot.videoRooms, (r) => r.hostUserId !== undefined && goneIds.has(r.hostUserId), 'videoRooms'),
    healthDiaries: keep(snapshot.healthDiaries, (d) => goneIds.has(d.userId), 'healthDiaries'),
    // Assistant data (memory, notes, document texts…) of a deleted person goes with the account — also from old backups.
    ...(snapshot.aiProfiles ? { aiProfiles: keep(snapshot.aiProfiles, (a) => goneIds.has(a.userId), 'aiProfiles') } : {}),
    // As in the live database: private tickets of a deleted person go, public suggestions stay without link, name, screenshot.
    suggestions: snapshot.suggestions
      .filter((t) => {
        if (t.userId !== undefined && goneIds.has(t.userId) && t.isPrivateTicket === true) {
          removed.suggestionsRemoved++;
          return false;
        }
        return true;
      })
      .map((t) => {
      if (t.userId !== undefined && goneIds.has(t.userId)) {
        removed.suggestionsUnlinked++;
        // Same as in the live database: the ticket stays, but without the link, the name and the screenshot.
        const { userId: _gone, screenshotDataUrl: _shot, ...rest } = t;
        return { ...rest, authorName: DELETED_AUTHOR_NAME } as typeof t;
      }
      return t;
    }),
    tombstones: [...snapshot.tombstones],
  };
  const have = new Set(out.tombstones.map((t) => t.idHash));
  for (const [idHash, deletedAt] of deleted) {
    if (!have.has(idHash)) out.tombstones.push({ idHash, deletedAt });
  }
  return { snapshot: out, removed };
}

/**
 * Cuts withdrawn health-diary consents — and the diaries that depended on them — out of a snapshot.
 * A consent is cut only if it was given BEFORE the withdrawal: a consent given afterwards is a new decision of the
 * person. A diary without any consent is cut if it was last written before the withdrawal, so old data never
 * becomes visible again just because a new consent appears later.
 */
export function applyConsentRevocations(
  snapshot: StoreSnapshot,
  revoked: Map<string, number>
): { snapshot: StoreSnapshot; removed: { consents: number; diaries: number } } {
  const removed = { consents: 0, diaries: 0 };
  if (revoked.size === 0) return { snapshot, removed };
  const users = snapshot.users.map((u) => {
    const at = revoked.get(sha256Hex(u.id));
    if (at === undefined || !u.healthDiaryConsent || u.healthDiaryConsent.at > at) return u;
    removed.consents++;
    const { healthDiaryConsent: _gone, ...rest } = u;
    return rest as typeof u;
  });
  const byId = new Map(users.map((u) => [u.id, u]));
  // A diary survives a withdrawal only if the person consented again AFTER it and the diary was written after it.
  const healthDiaries = snapshot.healthDiaries.filter((d) => {
    const at = revoked.get(sha256Hex(d.userId));
    if (at === undefined) return true;
    const consent = byId.get(d.userId)?.healthDiaryConsent;
    const keep = !!consent && consent.at > at && d.updatedAt > at;
    if (!keep) removed.diaries++;
    return keep;
  });
  return { snapshot: { ...snapshot, users, healthDiaries }, removed };
}

/**
 * Verifies a backup and prepares it for restoring: the deletion ledger kept next to the backups AND the
 * application's own deletion journal are applied. Both are read completely first; a damaged or foreign object
 * stops the restore (never silently skipped). `skipLedger` is an explicit, deliberate bypass of BOTH
 * (for example when the ledger belongs to another service).
 */
export async function loadSnapshotForRestore(
  dest: BackupDestination,
  key: Buffer,
  name: string,
  opts: { skipLedger?: boolean; journal?: DeletionJournal | null } = {}
): Promise<RestorePreparation> {
  const verify = await verifyBackup(dest, name, key);
  if (opts.skipLedger) {
    return { verify, snapshot: verify.snapshot, ledgerEntries: 0, removedByLedger: {}, journalEntries: 0, removedByJournal: {} };
  }
  const ledger = await readDeletionLedger(dest, key);
  const journalState = opts.journal ? await opts.journal.read() : null;
  const deleted = new Map(ledger);
  for (const [h, at] of journalState?.deleted ?? []) {
    const prev = deleted.get(h);
    if (prev === undefined || at < prev) deleted.set(h, at);
  }
  const applied = applyDeletionLedger(verify.snapshot, deleted);
  const revoked = journalState ? applyConsentRevocations(applied.snapshot, journalState.revoked) : null;
  return {
    verify,
    snapshot: revoked ? revoked.snapshot : applied.snapshot,
    ledgerEntries: ledger.size,
    removedByLedger: applied.removed,
    journalEntries: journalState ? journalState.deleted.size + journalState.revoked.size : 0,
    removedByJournal: revoked ? { ...revoked.removed } : {},
  };
}

/** Restores into the configured store, which must be EMPTY. Then re-reads and compares. */
export async function restoreBackup(target: Store, snapshot: StoreSnapshot) {
  if (!(await target.isEmpty())) {
    throw new BackupError('target_not_empty', 'Хранилище не пустое: восстановление поверх существующих данных запрещено.');
  }
  const report = await target.importSnapshot(snapshot);
  const back = await target.exportSnapshot();
  const comparison = compareSnapshots(snapshot, back, { ignoreSessions: target.kind === 'json' });
  return { report, comparison };
}
