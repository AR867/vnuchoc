/**
 * Deletion ledger (audit H3) and deletion journal (release 1.1, P1.2 closure).
 *
 * Why: the record of «this account was deleted» (a tombstone) lives inside the database. A backup taken
 * BEFORE the deletion does not contain it, so restoring that backup would bring the account back. The same is
 * true for a withdrawn health-diary consent: an older backup still holds the consent and the diary.
 *
 * What: an append-only set of events kept OUTSIDE the database. Every event is a NEW small object
 * (vnuchok-deletions-<time>-<id>.vndl); nothing is ever rewritten or deleted, so it works with immutable
 * buckets and needs no read-modify-write. Restoring applies the events to the snapshot (runner.ts):
 * the accounts and everything that belonged to them are cut out, withdrawn consents are cut out with the diary.
 *
 * Two writers use this format:
 *  - the backup run mirrors the database tombstones into the ledger next to the backups (format v1, key derived
 *    from BACKUP_ENCRYPTION_KEY) — a safety net that does not depend on the application behaving correctly;
 *  - the application writes an event BEFORE it deletes or revokes anything (format v2, an INDEPENDENT key
 *    DELETION_LEDGER_KEY and an independent location, see server/deletion/*) — the write-ahead journal.
 *
 * Contents: SHA-256 hashes of account ids, event kinds and times — no names, no data. The objects are encrypted and
 * authenticated (AES-256-GCM), so they cannot be edited to «un-delete» an account, and a damaged or foreign
 * object is reported instead of being silently ignored.
 */
import crypto from 'crypto';
import type { BackupDestination } from './destinations.ts';
import { BackupError } from './format.ts';
import type { TombstoneRecord } from '../storage/types.ts';

const MAGIC = Buffer.from('VNDL', 'ascii');
/** v1: only account deletions (written by the backup run). v2: typed events (written by the journal). */
const WRITE_V1 = 1;
const WRITE_V2 = 2;
export const LEDGER_NAME_RE = /^vnuchok-deletions-(\d{8}T\d{6}Z)-[0-9a-f]{6}\.vndl$/;
const HASH_RE = /^[0-9a-f]{64}$/;

export type LedgerEventKind = 'account_deleted' | 'health_consent_revoked';
const KINDS: ReadonlySet<string> = new Set<LedgerEventKind>(['account_deleted', 'health_consent_revoked']);

export interface LedgerEvent {
  kind: LedgerEventKind;
  /** sha256(userId) */
  idHash: string;
  /** when it happened (ms) */
  at: number;
}

const subKey = (key: Buffer, version: number) =>
  Buffer.from(crypto.hkdfSync('sha256', key, Buffer.from('vnuchok'), Buffer.from(`deletion-ledger/v${version}`), 32));

function ledgerFileName(now: number): string {
  const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  return `vnuchok-deletions-${stamp}-${crypto.randomBytes(3).toString('hex')}.vndl`;
}

function seal(events: LedgerEvent[], key: Buffer, now: number, version: number): Buffer {
  const header = Buffer.concat([MAGIC, Buffer.from([version])]);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', subKey(key, version), iv);
  cipher.setAAD(header);
  const entries =
    version === WRITE_V1
      ? events.map((e) => ({ idHash: e.idHash, deletedAt: e.at }))
      : events.map((e) => ({ kind: e.kind, idHash: e.idHash, at: e.at }));
  const plain = Buffer.from(JSON.stringify({ format: 'vnuchok-deletion-ledger', version, createdAt: now, entries }), 'utf8');
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([header, iv, cipher.getAuthTag(), body]);
}

const damaged = () => new BackupError('ledger_integrity', 'Журнал удалений повреждён, изменён или создан другим ключом.');

/** A key (or the current key followed by older ones kept only for reading, see key rotation in server/deletion). */
export type LedgerKeys = Buffer | Buffer[];
const keyList = (k: LedgerKeys): Buffer[] => (Array.isArray(k) ? k : [k]);

/** Tries each key in turn; an object is accepted when exactly one of them authenticates it. */
function open(file: Buffer, keys: LedgerKeys): LedgerEvent[] {
  const list = keyList(keys);
  let last: unknown = null;
  for (const key of list) {
    try {
      return openWith(file, key);
    } catch (err) {
      // «Not authenticated by this key» is the only reason to try the next key; a structural or content error is final.
      last = err;
      if (!(err instanceof BackupError) || err.code !== 'ledger_integrity') throw err;
    }
  }
  throw last ?? damaged();
}

function openWith(file: Buffer, key: Buffer): LedgerEvent[] {
  if (file.length < 5 + 12 + 16 || !file.subarray(0, 4).equals(MAGIC)) throw damaged();
  const version = file[4];
  if (version !== WRITE_V1 && version !== WRITE_V2) throw damaged();
  try {
    const header = file.subarray(0, 5);
    const decipher = crypto.createDecipheriv('aes-256-gcm', subKey(key, version), file.subarray(5, 17));
    decipher.setAAD(header);
    decipher.setAuthTag(file.subarray(17, 33));
    const plain = Buffer.concat([decipher.update(file.subarray(33)), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plain);
    if (parsed?.format !== 'vnuchok-deletion-ledger' || parsed.version !== version || !Array.isArray(parsed.entries)) throw damaged();
    const out: LedgerEvent[] = [];
    for (const e of parsed.entries) {
      if (!e || typeof e.idHash !== 'string' || !HASH_RE.test(e.idHash)) continue;
      if (version === WRITE_V1) {
        if (typeof e.deletedAt === 'number') out.push({ kind: 'account_deleted', idHash: e.idHash, at: e.deletedAt });
      } else if (KINDS.has(e.kind) && typeof e.at === 'number') {
        out.push({ kind: e.kind, idHash: e.idHash, at: e.at });
      }
      // An authenticated entry of an unknown kind can only come from a newer program version. It is NOT silently
      // skipped: restoring without knowing what it forbids could resurrect data.
      else throw new BackupError('ledger_unknown_event', 'В журнале есть запись неизвестного типа (создана более новой версией программы).');
    }
    return out;
  } catch (err) {
    if (err instanceof BackupError) throw err;
    throw damaged();
  }
}

export interface LedgerState {
  /** account hash → time of the EARLIEST deletion */
  deleted: Map<string, number>;
  /** account hash → time of the LATEST consent withdrawal */
  revoked: Map<string, number>;
  objects: number;
}

/** Decrypted objects are immutable, so a reader can keep them and only fetch names it has not seen. */
export type LedgerCache = Map<string, LedgerEvent[]>;

/** Everything recorded so far. Throws on a damaged or foreign object (never skips it). */
export async function readLedger(dest: BackupDestination, key: LedgerKeys, cache?: LedgerCache, only?: (name: string) => boolean): Promise<LedgerState> {
  const deleted = new Map<string, number>();
  const revoked = new Map<string, number>();
  const objects = (await dest.list()).filter((o) => LEDGER_NAME_RE.test(o.name) && (!only || only(o.name)));
  for (const o of objects) {
    let events = cache?.get(o.name);
    if (!events) {
      events = open(await dest.get(o.name), key);
      cache?.set(o.name, events);
    }
    for (const e of events) {
      if (e.kind === 'account_deleted') {
        const prev = deleted.get(e.idHash);
        if (prev === undefined || e.at < prev) deleted.set(e.idHash, e.at);
      } else {
        const prev = revoked.get(e.idHash);
        if (prev === undefined || e.at > prev) revoked.set(e.idHash, e.at);
      }
    }
  }
  return { deleted, revoked, objects: objects.length };
}

/** All deleted-account hashes recorded so far (hash → time of the earliest deletion). Throws on a damaged object. */
export async function readDeletionLedger(dest: BackupDestination, key: LedgerKeys): Promise<Map<string, number>> {
  return (await readLedger(dest, key)).deleted;
}

/** Appends the entries that are not in the ledger yet as one new object. Returns how many were added. */
export async function appendToDeletionLedger(
  dest: BackupDestination,
  key: Buffer,
  entries: TombstoneRecord[],
  now: number = Date.now()
): Promise<number> {
  const known = await readDeletionLedger(dest, key);
  const fresh = new Map<string, LedgerEvent>();
  for (const e of entries) {
    if (e && typeof e.idHash === 'string' && HASH_RE.test(e.idHash) && !known.has(e.idHash) && !fresh.has(e.idHash)) {
      fresh.set(e.idHash, { kind: 'account_deleted', idHash: e.idHash, at: Number(e.deletedAt) || 0 });
    }
  }
  if (fresh.size === 0) return 0;
  await dest.put(ledgerFileName(now), seal([...fresh.values()], key, now, WRITE_V1));
  return fresh.size;
}

/**
 * Records ONE event as a new object and proves it is durable: the object is read back, decrypted and must contain
 * the event. Throws when it cannot — the caller must then NOT go on with the deletion (write-ahead rule).
 * It never reads the other objects, so recording stays cheap and works with write-only credentials.
 */
export async function recordLedgerEvent(
  dest: BackupDestination,
  key: Buffer, // always the CURRENT key: new objects are never written with an old one
  event: LedgerEvent,
  now: number = Date.now()
): Promise<string> {
  if (!KINDS.has(event.kind) || !HASH_RE.test(event.idHash) || !Number.isFinite(event.at)) {
    throw new BackupError('ledger_bad_event', 'Некорректное событие журнала.');
  }
  const name = ledgerFileName(now);
  try {
    await dest.put(name, seal([event], key, now, WRITE_V2));
    const back = open(await dest.get(name), key);
    if (!back.some((e) => e.kind === event.kind && e.idHash === event.idHash && e.at === event.at)) {
      throw new BackupError('ledger_verify_failed', 'Запись журнала не удалось прочитать обратно.');
    }
  } catch (err) {
    // An object that could not be confirmed must not linger as a half-promise. If even removing it fails (the
    // storage is down), the event may still exist: it then reflects what the person asked for and is completed
    // by the reconcile run, which is the intent of the original request.
    await dest.remove(name).catch(() => {});
    throw err;
  }
  return name;
}
