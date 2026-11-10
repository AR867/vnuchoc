/**
 * Deletion journal: operator commands (audit H3).
 *
 *   npm run deletion-journal -- status                    does the journal open, how many objects, who is waiting
 *   npm run deletion-journal -- reconcile                 finish interrupted deletions / consent withdrawals (the same
 *                                                         safety limit as the automatic run)
 *   npm run deletion-journal -- reconcile --max=N --confirm
 *                                                         the same with a higher limit, after you checked WHY many accounts
 *                                                         are waiting (a restore without the ledger?)
 *
 * Output has counts only — no names, no ids. Needs the storage variables and DELETION_LEDGER_*.
 */
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { openStoreFromEnv } from '../server/storage/index.ts';
import { loadDeletionJournal } from '../server/deletion/journal.ts';
import { reconcileJournal } from '../server/deletion/lifecycle.ts';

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
      console.info(JSON.stringify({ journal: journal.describe(), objects: probe.objects, deletedAccounts: state.deleted.size, withdrawnConsents: state.revoked.size, accountsWaitingForDeletion: waiting }, null, 2));
    } else if (cmd === 'reconcile') {
      const maxArg = process.argv.find((a) => a.startsWith('--max='));
      const confirmed = process.argv.includes('--confirm');
      const max = maxArg ? parseInt(maxArg.slice(6), 10) : parseInt(process.env.DELETION_RECONCILE_MAX || '20', 10) || 20;
      if (maxArg && !confirmed) throw new Error('Повышенный предел требует --confirm: сначала выясните, почему ожидает много аккаунтов.');
      const report = await reconcileJournal(opened.store, journal, { maxAccounts: max });
      console.info(JSON.stringify(report, null, 2));
      process.exitCode = report.ok ? 0 : 3;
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
