/**
 * Encrypted backups.
 *
 *   npm run backup                          create a backup, read it back, verify, apply retention
 *                                           exit code 4 = the data collapsed compared with the last good
 *                                           backup: the copy is marked SUSPECT and no good copy is rotated out
 *   npm run backup -- --accept-drop         the same, after a deliberate mass deletion (copy counts as good)
 *   npm run backup -- list                  list backups in the configured destination
 *   npm run backup -- verify <name>         checksum + decryption + structural/relational checks
 *   npm run backup -- test-restore <name>   restore into a TEMPORARY schema/directory, compare, clean up
 *   npm run backup -- restore <name> --confirm-restore-into-empty-store
 *                                           restore into the configured store (must be EMPTY)
 *
 * test-restore and restore apply the DELETION LEDGER kept next to the backups AND the application's own deletion
 * journal (DELETION_LEDGER_*, a separate key and location): accounts that were deleted and consents that were
 * withdrawn after the backup was taken are cut out (together with their data) and stay refused.
 *   - a damaged / foreign journal object STOPS the restore (it is never skipped);
 *   - `restore` without a configured journal is refused unless --no-deletion-journal says so deliberately;
 *   - --skip-deletion-ledger bypasses everything (only if the ledger belongs to a different service).
 *
 * Configuration: see server/backup/config.ts (BACKUP_ENCRYPTION_KEY, BACKUP_TARGET, …) and the
 * storage variables (STORAGE_BACKEND, DATABASE_URL / VNUCHOK_DATA_DIR).
 * Output contains counts only — no personal data.
 */
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { openStoreFromEnv } from '../server/storage/index.ts';
import { PostgresStore } from '../server/storage/postgresStore.ts';
import { loadBackupConfig } from '../server/backup/config.ts';
import { createBackup, loadSnapshotForRestore, restoreBackup, testRestore, verifyBackup } from '../server/backup/runner.ts';
import { backupTimestampOf } from '../server/backup/format.ts';
import { loadDeletionJournal } from '../server/deletion/journal.ts';

dotenv.config({ quiet: true });
const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function main() {
  const cmd = process.argv[2] || 'create';
  const name = process.argv[3];
  const opened = await openStoreFromEnv({ appDir, log: () => {} });
  const store = opened.store;
  try {
    const cfg = loadBackupConfig(process.env, opened.dataDir ? [opened.dataDir] : []);
    if (cmd === 'create') {
      const r = await createBackup(store, cfg.destination, cfg.key, {
        retention: cfg.retention,
        suspectRetention: cfg.suspectRetention,
        acceptDrop: cfg.acceptDrop || process.argv.includes('--accept-drop'),
      });
      console.info(JSON.stringify({ created: r.name, size: r.size, sha256: r.sha256, counts: r.counts, suspect: r.suspect, suspectReason: r.suspectReason, warnings: r.warnings, removedGood: r.removedGood, removedSuspect: r.removedSuspect, destination: cfg.destination.describe() }, null, 2));
      if (r.suspect) {
        console.error(`ТРЕВОГА: данные резко сократились (${r.suspectReason}). Копия помечена как подозрительная, хорошие копии сохранены.`);
        process.exitCode = 4;
      }
    } else if (cmd === 'list') {
      const list = (await cfg.destination.list())
        .filter((o) => o.name.endsWith('.vnbk'))
        .sort((a, b) => (backupTimestampOf(b.name) ?? 0) - (backupTimestampOf(a.name) ?? 0));
      console.info(JSON.stringify(list, null, 2));
    } else if (cmd === 'verify' || cmd === 'test-restore' || cmd === 'restore') {
      if (!name) throw new Error('Укажите имя копии (см. list).');
      const skipLedger = cmd === 'verify' || process.argv.includes('--skip-deletion-ledger');
      const setup = skipLedger ? null : loadDeletionJournal(process.env, { protectedDirs: opened.dataDir ? [opened.dataDir] : [] });
      if (cmd === 'restore' && !skipLedger && setup?.mode !== 'enabled' && !process.argv.includes('--no-deletion-journal')) {
        throw new Error(
          'Журнал удалений не настроен (DELETION_LEDGER_*). Без него восстановление может вернуть удалённые аккаунты и отозванные согласия. ' +
            'Настройте журнал или, осознанно, добавьте --no-deletion-journal.'
        );
      }
      const prepared = await loadSnapshotForRestore(cfg.destination, cfg.key, name, {
        skipLedger,
        journal: setup?.mode === 'enabled' ? setup.journal : null,
      });
      const v = prepared.verify;
      const base = { name, createdAt: v.manifest.createdAt, source: v.manifest.source, counts: v.validation.counts, checksumFile: v.checksumFileMatches, problems: v.validation.problems };
      const ledger = {
        entries: prepared.ledgerEntries,
        removedFromSnapshot: prepared.removedByLedger,
        journal: { entries: prepared.journalEntries, removedFromSnapshot: prepared.removedByJournal },
      };
      if (cmd === 'verify') {
        console.info(JSON.stringify({ ...base, ok: v.validation.ok }, null, 2));
        process.exitCode = v.validation.ok ? 0 : 1;
      } else if (cmd === 'test-restore') {
        const r = await testRestore(prepared.snapshot, { pgStore: store instanceof PostgresStore ? store : undefined });
        console.info(JSON.stringify({ ...base, deletionLedger: ledger, testRestore: r }, null, 2));
        process.exitCode = r.ok ? 0 : 1;
      } else {
        if (!process.argv.includes('--confirm-restore-into-empty-store')) {
          throw new Error('Для восстановления добавьте флаг --confirm-restore-into-empty-store (хранилище должно быть пустым).');
        }
        const r = await restoreBackup(store, prepared.snapshot);
        console.info(JSON.stringify({ ...base, deletionLedger: ledger, restored: r.report.imported, skipped: r.report.skipped, comparison: r.comparison }, null, 2));
        process.exitCode = r.comparison.ok ? 0 : 1;
      }
    } else {
      throw new Error(`Неизвестная команда: ${cmd}`);
    }
  } finally {
    await store.close();
  }
}

main().catch((err) => {
  console.error(`Ошибка: ${err?.message || err}`);
  process.exit(1);
});
