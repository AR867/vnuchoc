/**
 * Deletion ledger (audit H3).
 *
 * Why: the record of «this account was deleted» (a tombstone) lives inside the database. A backup taken
 * BEFORE the deletion does not contain it, so restoring that backup would bring the account back.
 *
 * What: an append-only set of tombstones kept OUTSIDE the database, next to the backups. Every backup run
 * appends the tombstones that are not in the ledger yet as a NEW small object
 * (vnuchok-deletions-<time>-<id>.vndl); nothing is ever rewritten or deleted, so it works with immutable
 * buckets and needs no read-modify-write. Restoring applies the ledger to the snapshot (restoreFromLedger
 * in runner.ts): the accounts and everything that belonged to them are cut out.
 *
 * Contents: SHA-256 hashes of account ids and deletion times — no names, no data. The objects are encrypted
 * and authenticated (AES-256-GCM, key derived from BACKUP_ENCRYPTION_KEY), so they cannot be edited to
 * «un-delete» an account, and a damaged or foreign ledger is reported instead of being silently ignored.
 *
 * Limit: a deletion made after the LAST backup run reaches the ledger with the next run.
 */
import crypto from 'crypto';
import type { BackupDestination } from './destinations.ts';
import { BackupError } from './format.ts';
import type { TombstoneRecord } from '../storage/types.ts';

const MAGIC = Buffer.from('VNDL', 'ascii');
const VERSION = 1;
export const LEDGER_NAME_RE = /^vnuchok-deletions-(\d{8}T\d{6}Z)-[0-9a-f]{6}\.vndl$/;
const HASH_RE = /^[0-9a-f]{64}$/;

const subKey = (key: Buffer) =>
  Buffer.from(crypto.hkdfSync('sha256', key, Buffer.from('vnuchok'), Buffer.from('deletion-ledger/v1'), 32));

function ledgerFileName(now: number): string {
  const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  return `vnuchok-deletions-${stamp}-${crypto.randomBytes(3).toString('hex')}.vndl`;
}

function seal(entries: TombstoneRecord[], key: Buffer, now: number): Buffer {
  const header = Buffer.concat([MAGIC, Buffer.from([VERSION])]);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', subKey(key), iv);
  cipher.setAAD(header);
  const plain = Buffer.from(JSON.stringify({ format: 'vnuchok-deletion-ledger', version: VERSION, createdAt: now, entries }), 'utf8');
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([header, iv, cipher.getAuthTag(), body]);
}

function open(file: Buffer, key: Buffer): TombstoneRecord[] {
  const bad = () => new BackupError('ledger_integrity', 'Журнал удалений повреждён, изменён или создан другим ключом.');
  if (file.length < 5 + 12 + 16 || !file.subarray(0, 4).equals(MAGIC) || file[4] !== VERSION) throw bad();
  try {
    const header = file.subarray(0, 5);
    const decipher = crypto.createDecipheriv('aes-256-gcm', subKey(key), file.subarray(5, 17));
    decipher.setAAD(header);
    decipher.setAuthTag(file.subarray(17, 33));
    const plain = Buffer.concat([decipher.update(file.subarray(33)), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plain);
    if (parsed?.format !== 'vnuchok-deletion-ledger' || !Array.isArray(parsed.entries)) throw bad();
    return parsed.entries.filter(
      (e: any) => e && typeof e.idHash === 'string' && HASH_RE.test(e.idHash) && typeof e.deletedAt === 'number'
    );
  } catch (err) {
    if (err instanceof BackupError) throw err;
    throw bad();
  }
}

/** All deleted-account hashes recorded so far (hash → time of the earliest deletion). Throws on a damaged object. */
export async function readDeletionLedger(dest: BackupDestination, key: Buffer): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const objects = (await dest.list()).filter((o) => LEDGER_NAME_RE.test(o.name));
  for (const o of objects) {
    for (const e of open(await dest.get(o.name), key)) {
      const prev = out.get(e.idHash);
      if (prev === undefined || e.deletedAt < prev) out.set(e.idHash, e.deletedAt);
    }
  }
  return out;
}

/** Appends the entries that are not in the ledger yet as one new object. Returns how many were added. */
export async function appendToDeletionLedger(
  dest: BackupDestination,
  key: Buffer,
  entries: TombstoneRecord[],
  now: number = Date.now()
): Promise<number> {
  const known = await readDeletionLedger(dest, key);
  const fresh = new Map<string, TombstoneRecord>();
  for (const e of entries) {
    if (e && typeof e.idHash === 'string' && HASH_RE.test(e.idHash) && !known.has(e.idHash) && !fresh.has(e.idHash)) {
      fresh.set(e.idHash, { idHash: e.idHash, deletedAt: Number(e.deletedAt) || 0 });
    }
  }
  if (fresh.size === 0) return 0;
  await dest.put(ledgerFileName(now), seal([...fresh.values()], key, now));
  return fresh.size;
}
