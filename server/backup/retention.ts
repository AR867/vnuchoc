/**
 * Backup retention rules (audit H4).
 *
 * Retention by count alone destroyed the last good backup after a data loss: every scheduled run then
 * backed up an EMPTY store and pushed the good copies out. The rules now are:
 *
 *  1. A new copy is compared with the newest VERIFIED good copy. A collapse of the data marks the new
 *     copy as SUSPECT (visible in its name, alarm in status and CLI exit code).
 *  2. Retention counts only good copies. Suspect copies never push a good copy out; the newest few are
 *     kept separately.
 *  3. Good copies are only rotated after a new GOOD copy has been written, read back and verified, so the
 *     newest verified good copy always remains. Retention below 1 is treated as 1.
 *  4. The in-process schedule does not take a copy when a recent one exists (instance restart storms).
 */
import type { SnapshotCollection } from '../storage/types.ts';
import type { BackupObject } from './destinations.ts';
import { backupTimestampOf, isBackupName, isSuspectBackupName } from './format.ts';

type Counts = Record<SnapshotCollection, number>;

/** Collections that hold people's data (sessions and tombstones fluctuate legitimately). */
const CORE: SnapshotCollection[] = ['users', 'conversations', 'familyLinks', 'suggestions', 'feedback', 'healthDiaries'];
const total = (c: Counts) => CORE.reduce((n, k) => n + (c[k] || 0), 0);

export type DataDropReason = 'all_accounts_missing' | 'accounts_dropped_over_half' | 'records_dropped_over_half';

/**
 * Returns why the new counts look like a loss of data compared with the last good copy, or null.
 * Thresholds are deliberately generous so normal churn of a small service never raises the alarm; a
 * deliberate mass deletion is confirmed with `acceptDrop`.
 */
export function detectDataDrop(prev: Counts, cur: Counts): DataDropReason | null {
  if (prev.users >= 1 && cur.users === 0) return 'all_accounts_missing';
  if (prev.users >= 5 && cur.users < prev.users * 0.5) return 'accounts_dropped_over_half';
  const prevTotal = total(prev);
  if (prevTotal >= 20 && total(cur) < prevTotal * 0.5) return 'records_dropped_over_half';
  return null;
}

export interface RetentionPlan {
  keepGood: string[];
  deleteGood: string[];
  keepSuspect: string[];
  deleteSuspect: string[];
}

function newestFirst(list: BackupObject[]): BackupObject[] {
  // Order by the time in the name (not by the whole name: good and suspect copies have different prefixes).
  return [...list].sort((a, b) => {
    const ta = backupTimestampOf(a.name) ?? 0;
    const tb = backupTimestampOf(b.name) ?? 0;
    return tb - ta || (a.name < b.name ? 1 : -1);
  });
}

export function planRetention(list: BackupObject[], opts: { retention: number; suspectRetention: number }): RetentionPlan {
  const backups = newestFirst(list.filter((o) => isBackupName(o.name)));
  const good = backups.filter((o) => !isSuspectBackupName(o.name)).map((o) => o.name);
  const suspect = backups.filter((o) => isSuspectBackupName(o.name)).map((o) => o.name);
  const keepGoodCount = Math.max(1, Math.floor(opts.retention)); // never plan to delete every good copy
  const keepSuspectCount = Math.max(0, Math.floor(opts.suspectRetention));
  return {
    keepGood: good.slice(0, keepGoodCount),
    deleteGood: good.slice(keepGoodCount),
    keepSuspect: suspect.slice(0, keepSuspectCount),
    deleteSuspect: suspect.slice(keepSuspectCount),
  };
}

/** The in-process schedule skips a run when the newest copy (good or suspect) is younger than 90% of the interval. */
export function shouldRunScheduledBackup(list: BackupObject[], now: number, intervalMs: number): boolean {
  const newest = Math.max(0, ...list.map((o) => backupTimestampOf(o.name) ?? 0));
  if (newest === 0) return true;
  return now - newest >= intervalMs * 0.9;
}
