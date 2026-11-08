/**
 * Backup operations: create (+ immediate read-back verification and retention), verify,
 * test-restore into a throw-away store, and restore into an EMPTY store.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import type { Store, StoreSnapshot, SnapshotCollection } from '../storage/types.ts';
import { SNAPSHOT_COLLECTIONS } from '../storage/types.ts';
import { JsonStore } from '../storage/jsonStore.ts';
import { PostgresStore } from '../storage/postgresStore.ts';
import { migrate, quoteIdent } from '../storage/migrator.ts';
import type { BackupDestination } from './destinations.ts';
import {
  BackupError,
  backupFileName,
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
  removedOld: string[];
}

export async function createBackup(
  store: Store,
  dest: BackupDestination,
  key: Buffer,
  opts: { retention?: number } = {}
): Promise<CreateBackupResult> {
  const snapshot = await store.exportSnapshot();
  // A live store with inconsistencies is still backed up as-is; problems are reported.
  const pre = validateSnapshot(snapshot);
  const file = encryptBackup(snapshot, key);
  const digest = sha256Hex(file);
  const name = backupFileName(new Date(snapshot.createdAt));
  await dest.put(name, file);
  await dest.put(`${name}.sha256`, Buffer.from(`${digest}  ${name}\n`, 'utf8'));

  // Verify what was actually stored: checksum, decryption, manifest and counts.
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

  const removedOld: string[] = [];
  const retention = opts.retention ?? 30;
  if (retention > 0) {
    const all = (await dest.list()).filter((o) => o.name.endsWith('.vnbk')).sort((a, b) => (a.name < b.name ? 1 : -1));
    for (const old of all.slice(retention)) {
      await dest.remove(old.name);
      await dest.remove(`${old.name}.sha256`).catch(() => {});
      removedOld.push(old.name);
    }
  }
  return { name, size: file.length, sha256: digest, counts: countSnapshot(snapshot), warnings: pre.problems, removedOld };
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
