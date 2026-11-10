/**
 * Deletion journal: operator commands (audit H3).
 *
 *   npm run deletion-journal -- status                    does the journal open, how many objects, who is waiting
 *   npm run deletion-journal -- reconcile                 finish interrupted deletions / consent withdrawals (the same
 *                                                         safety limit as the automatic run)
 *   npm run deletion-journal -- reconcile --max=N --confirm
 *                                                         the same with a higher limit, after you checked WHY many accounts
 *                                                         are waiting (a restore without the ledger?)
 *   npm run deletion-journal -- rotate                    key rotation: write the whole state again under the CURRENT key
 *                                                         (set the new key as DELETION_LEDGER_KEY and the old one as
 *                                                         DELETION_LEDGER_KEY_PREVIOUS first); verified by reading it back
 *   npm run deletion-journal -- rotate --remove-old --confirm
 *                                                         the same, then delete the old objects (only after verification);
 *                                                         afterwards DELETION_LEDGER_KEY_PREVIOUS can be dropped
 *   npm run deletion-journal -- copy --to-dir=/mnt/second-disk
 *                                                         disaster-recovery copy: add the objects the target lacks and prove
 *                                                         it reads back to the same state (schedule it; for S3 use bucket
 *                                                         replication and Object Lock instead)
 *
 * Output has counts only — no names, no ids. Needs the storage variables and DELETION_LEDGER_*.
 */
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { openStoreFromEnv } from '../server/storage/index.ts';
import { loadDeletionJournal } from '../server/deletion/journal.ts';
import { reconcileJournal } from '../server/deletion/lifecycle.ts';
import { rotateJournal, mirrorJournal } from '../server/deletion/maintenance.ts';
import { LocalDirectoryDestination } from '../server/backup/destinations.ts';

dotenv.config({ quiet: true });
const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function main() {
  const cmd = process.argv[2] || 'status';
  const opened = await openStoreFromEnv({ appDir, log: () => {} });
  try {
    const setup = loadDeletionJournal(process.env, { protectedDirs: opened.dataDir ? [opened.dataDir] : [] });
    if (setup.mode !== 'enabled') throw new Error('Журнал удалений не настроен (DELETION_LEDGER_KEY, DELETION_LEDGER_TARGET, DELETION_LEDGER_DIR / DELETION_LEDGER_S3_*).');
    const journal = setup.journal;
    if (cmd === 'status') {
      const probe = await journal.selfTest();
      const state = await journal.read();
      const waiting = state.deleted.size ? (await opened.store.findUserIdsByIdHashes(new Set(state.deleted.keys()))).length : 0;
      console.info(JSON.stringify({ journal: journal.describe(), keys: journal.keyFingerprints(), objects: probe.objects, deletedAccounts: state.deleted.size, withdrawnConsents: state.revoked.size, accountsWaitingForDeletion: waiting }, null, 2));
    } else if (cmd === 'reconcile') {
      const maxArg = process.argv.find((a) => a.startsWith('--max='));
      const confirmed = process.argv.includes('--confirm');
      const max = maxArg ? parseInt(maxArg.slice(6), 10) : parseInt(process.env.DELETION_RECONCILE_MAX || '20', 10) || 20;
      if (maxArg && !confirmed) throw new Error('Повышенный предел требует --confirm: сначала выясните, почему ожидает много аккаунтов.');
      const report = await reconcileJournal(opened.store, journal, { maxAccounts: max });
      console.info(JSON.stringify(report, null, 2));
      process.exitCode = report.ok ? 0 : 3;
    } else if (cmd === 'rotate') {
      const removeOld = process.argv.includes('--remove-old');
      if (removeOld && !process.argv.includes('--confirm')) throw new Error('Удаление старых объектов требует --confirm (убедитесь, что есть копия журнала: команда copy).');
      const report = await rotateJournal(journal, { removeOld });
      console.info(JSON.stringify({ ...report, oldObjects: report.oldObjects.length }, null, 2));
      process.exitCode = report.verified ? 0 : 3;
    } else if (cmd === 'copy') {
      const to = process.argv.find((a) => a.startsWith('--to-dir='))?.slice(9);
      if (!to) throw new Error('Укажите --to-dir=<существующий каталог на другом диске>.');
      const report = await mirrorJournal(journal, new LocalDirectoryDestination(to, {
        protectedDirs: [process.env.DELETION_LEDGER_DIR || ''].filter(Boolean),
        // A second copy on the SAME disk protects against nothing: allowed only for tests, like for backups.
        allowSameDisk: process.env.DELETION_LEDGER_ALLOW_SAME_DISK === '1' || process.env.BACKUP_ALLOW_SAME_DISK === '1',
      }));
      console.info(JSON.stringify(report, null, 2));
    } else {
      throw new Error(`Неизвестная команда: ${cmd}`);
    }
  } finally {
    await opened.store.close();
  }
}

main().catch((err) => {
  console.error(`Ошибка: ${err?.message || err}`);
  process.exit(1);
});
