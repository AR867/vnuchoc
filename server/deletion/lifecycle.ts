/**
 * Deletion lifecycle (audit H3, decision D-08).
 *
 *   deleteAccount        journal first, then the database. If the journal is down — refuse, delete nothing.
 *   revokeHealthConsent  journal first, then the database. Same rule.
 *   reconcileJournal     completes what a crash left half-done, and removes what a careless restore brought back.
 *
 * All three are idempotent: repeating them after a failure or a double click never makes things worse.
 */
import crypto from 'crypto';
import type { Store } from '../storage/types.ts';
import type { DeletionJournal } from './journal.ts';

const sha256Hex = (v: string) => crypto.createHash('sha256').update(v, 'utf8').digest('hex');

export type DeleteAccountResult = 'deleted' | 'not_found';

/**
 * @param journal null only where the journal is deliberately off (development, tests, the explicit production
 *                override). In that case the database tombstone is the only record, exactly as before.
 * Throws JournalUnavailableError (nothing was deleted) or the store's own error (the journal already knows —
 * reconcileJournal will finish the job).
 */
export async function deleteAccount(
  store: Store,
  journal: DeletionJournal | null,
  userId: string,
  now: number = Date.now()
): Promise<DeleteAccountResult> {
  const idHash = sha256Hex(userId);
  if (journal) await journal.record({ kind: 'account_deleted', idHash, at: now });
  if (!(await store.getUserById(userId))) {
    // Already gone (a repeated request or a crash after the database step): make sure nothing is left.
    await store.purgeDeletedLeftovers(new Map([[idHash, now]]));
    return 'not_found';
  }
  await store.deleteUserCascade(userId, idHash);
  return 'deleted';
}

export type RevokeConsentResult = 'revoked' | 'not_found';

export async function revokeHealthConsent(
  store: Store,
  journal: DeletionJournal | null,
  userId: string,
  now: number = Date.now()
): Promise<RevokeConsentResult> {
  const idHash = sha256Hex(userId);
  if (!(await store.getUserById(userId))) return 'not_found';
  if (journal) await journal.record({ kind: 'health_consent_revoked', idHash, at: now });
  return (await store.revokeHealthDiaryConsent(userId)) ? 'revoked' : 'not_found';
}

export interface ReconcileReport {
  ok: boolean;
  /** why the run stopped without finishing */
  aborted?: 'too_many_accounts';
  journalObjects: number;
  accountsDeleted: number;
  leftoversRemoved: number;
  tombstonesAdded: number;
  consentsRevoked: number;
  diariesRemoved: number;
  /** accounts that were waiting but the safety limit refused to delete (only when aborted) */
  pendingAccounts: number;
  at: number;
}

export interface ReconcileOptions {
  /** More pending accounts than this in ONE run means something unusual happened — a human decides. */
  maxAccounts?: number;
  now?: number;
}

/**
 * Applies the journal to the live database. The journal is the authority: it is encrypted with a separate key,
 * so an entry in it was written by this program on purpose.
 *  - accounts the journal says are deleted but that still exist (a crash between «journal» and «database», or a
 *    restore that was done without the ledger) are deleted;
 *  - withdrawn consents that are still in force (granted BEFORE the withdrawal) are withdrawn with their diary;
 *    a consent given AFTER the withdrawal is a new decision and is left alone.
 */
export async function reconcileJournal(store: Store, journal: DeletionJournal, opts: ReconcileOptions = {}): Promise<ReconcileReport> {
  const now = opts.now ?? Date.now();
  const max = Math.max(0, opts.maxAccounts ?? 20);
  const state = await journal.read();
  const report: ReconcileReport = {
    ok: true,
    journalObjects: state.objects,
    accountsDeleted: 0,
    leftoversRemoved: 0,
    tombstonesAdded: 0,
    consentsRevoked: 0,
    diariesRemoved: 0,
    pendingAccounts: 0,
    at: now,
  };

  const alive = state.deleted.size ? await store.findUserIdsByIdHashes(new Set(state.deleted.keys())) : [];
  if (alive.length > max) {
    report.ok = false;
    report.aborted = 'too_many_accounts';
    report.pendingAccounts = alive.length;
    return report;
  }
  for (const id of alive) {
    await store.deleteUserCascade(id, sha256Hex(id));
    report.accountsDeleted++;
  }
  if (state.deleted.size) {
    const purged = await store.purgeDeletedLeftovers(state.deleted);
    report.leftoversRemoved = purged.leftovers;
    report.tombstonesAdded = purged.tombstonesAdded;
  }

  if (state.revoked.size) {
    for (const id of await store.findUserIdsByIdHashes(new Set(state.revoked.keys()))) {
      const revokedAt = state.revoked.get(sha256Hex(id));
      if (revokedAt === undefined) continue;
      const user = await store.getUserById(id);
      if (!user) continue;
      const consent = user.healthDiaryConsent;
      if (consent && consent.at <= revokedAt) {
        if (await store.revokeHealthDiaryConsent(id)) report.consentsRevoked++;
      } else if (!consent) {
        // No consent at all, but a diary written before the withdrawal is still here: it must not stay.
        const diary = await store.getHealthDiary(id);
        if (diary && diary.updatedAt <= revokedAt) {
          await store.deleteHealthDiary(id);
          report.diariesRemoved++;
        }
      }
    }
  }
  return report;
}
