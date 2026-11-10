/**
 * Operator maintenance of the deletion journal (audit H3): key rotation and a second copy for disaster recovery.
 * Both are verified by READING BACK what they wrote; neither ever removes anything unless asked AND verified.
 */
import { LEDGER_NAME_RE, readLedger, recordLedgerEvent, type LedgerCache, type LedgerState } from '../backup/ledger.ts';
import type { BackupDestination } from '../backup/destinations.ts';
import { BackupError } from '../backup/format.ts';
import type { DeletionJournal } from './journal.ts';

const sameMap = (a: Map<string, number>, b: Map<string, number>) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
export const sameState = (a: LedgerState, b: LedgerState) => sameMap(a.deleted, b.deleted) && sameMap(a.revoked, b.revoked);

export interface RotationReport {
  /** events written again under the current key */
  eventsRewritten: number;
  /** objects that existed before and can be dropped once nobody needs the old key */
  oldObjects: string[];
  /** true when the new objects, read with the CURRENT key alone, give exactly the same state as before */
  verified: boolean;
  removed: number;
}

/**
 * Writes the whole state again under the current key. Afterwards the older key(s) are only needed for the old objects;
 * with `removeOld` they are deleted (after verification) and DELETION_LEDGER_KEY_PREVIOUS can be dropped. On storage that
 * forbids deletion the old objects simply stay and the older key must be kept.
 */
export async function rotateJournal(journal: DeletionJournal, opts: { removeOld?: boolean; now?: number } = {}): Promise<RotationReport> {
  const dest = journal.dest;
  const before = await journal.read();
  const oldObjects = (await dest.list()).filter((o) => LEDGER_NAME_RE.test(o.name)).map((o) => o.name);
  const key = journal.currentKey();
  const fresh = new Set<string>();
  let events = 0;
  const now = opts.now ?? Date.now();
  for (const [idHash, at] of before.deleted) {
    fresh.add(await recordLedgerEvent(dest, key, { kind: 'account_deleted', idHash, at }, now));
    events++;
  }
  for (const [idHash, at] of before.revoked) {
    fresh.add(await recordLedgerEvent(dest, key, { kind: 'health_consent_revoked', idHash, at }, now));
    events++;
  }
  const after = await readLedger(dest, [key], undefined, (n) => fresh.has(n));
  const verified = sameState(before, after);
  let removed = 0;
  if (opts.removeOld && verified) {
    for (const name of oldObjects) {
      await dest.remove(name);
      removed++;
    }
  }
  return { eventsRewritten: events, oldObjects, verified, removed };
}

export interface MirrorReport {
  objects: number;
  copied: number;
  alreadyThere: number;
  verified: boolean;
}

/**
 * Copies every journal object that the target does not have yet (byte for byte — objects are immutable) and proves the
 * copy reads back to the same state with the same keys. Run it on a schedule against a second disk / bucket / region.
 */
export async function mirrorJournal(journal: DeletionJournal, target: BackupDestination, targetCache?: LedgerCache): Promise<MirrorReport> {
  const src = journal.dest;
  const names = (await src.list()).filter((o) => LEDGER_NAME_RE.test(o.name)).map((o) => o.name);
  const have = new Set((await target.list()).map((o) => o.name));
  let copied = 0;
  for (const name of names) {
    if (have.has(name)) continue;
    await target.put(name, await src.get(name));
    copied++;
  }
  const original = await journal.read();
  const nameSet = new Set(names);
  const mirrored = await readLedger(target, journal.readKeys(), targetCache, (n) => nameSet.has(n));
  const verified = sameState(original, mirrored);
  if (!verified) throw new BackupError('mirror_mismatch', 'Копия журнала не совпала с оригиналом после копирования.');
  return { objects: names.length, copied, alreadyThere: names.length - copied, verified };
}
