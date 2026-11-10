/**
 * Moves data from a JSON data directory into PostgreSQL.
 *
 *   node scripts/migrate-json-to-postgres.ts --source <data dir> [--dry-run] [--report report.json] [--strict]
 *
 *   --dry-run   do everything inside a transaction and roll it back (nothing is written)
 *   --report    also save the report as JSON (counts and fingerprints only, no personal data)
 *   --strict    exit with code 3 if anything was quarantined or conflicted
 *
 * The source directory is only read. Run it as many times as needed: identical records are
 * skipped, different ones are reported as conflicts — existing rows are never overwritten.
 * To merge several copies of the data (e.g. from different server instances), run it once per copy.
 */
import fs from 'fs';
import dotenv from 'dotenv';
import { createPool, maskDatabaseUrl, resolveSchemaName } from '../server/storage/pgConfig.ts';
import { migrateJsonToPostgres } from '../server/storage/jsonMigration.ts';
import { loadDeletionJournal } from '../server/deletion/journal.ts';

dotenv.config({ quiet: true });

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const source = arg('--source');
  if (!source) {
    console.error('Укажите --source <каталог с JSON-данными>');
    process.exit(2);
  }
  const dryRun = process.argv.includes('--dry-run');
  const schema = resolveSchemaName();
  const pool = createPool();
  try {
    console.info(`Источник: ${source}\nБаза: ${maskDatabaseUrl(process.env.DATABASE_URL || '')}, схема: ${schema}\nРежим: ${dryRun ? 'проверка (dry-run), без записи' : 'перенос'}`);
    // Accounts the deletion journal knows about stay deleted even if this export (or the target) still has them (audit H3).
    const setup = loadDeletionJournal(process.env);
    if (setup.mode !== 'enabled' && !process.argv.includes('--no-deletion-journal')) {
      throw new Error('Журнал удалений не настроен (DELETION_LEDGER_*): миграция из старого экспорта может вернуть удалённые аккаунты. Настройте журнал или, осознанно, добавьте --no-deletion-journal.');
    }
    const journalDeletedHashes = setup.mode === 'enabled' ? (await setup.journal.read()).deleted : undefined;
    const report = await migrateJsonToPostgres({ sourceDir: source, pool, schema, dryRun, journalDeletedHashes });
    const summary: Record<string, string> = {};
    for (const [name, c] of Object.entries(report.collections)) {
      summary[name] = `источник ${c.source} · перенесено ${c.inserted} · уже было ${c.alreadyPresent} · конфликтов ${c.conflicts} · в карантине ${c.quarantined} · пропущено ${c.skipped}`;
    }
    console.info(JSON.stringify({ runId: report.runId, committed: report.committed, summary, warnings: report.warnings, verification: report.verification }, null, 2));
    const out = arg('--report');
    if (out) fs.writeFileSync(out, JSON.stringify(report, null, 2), { mode: 0o600 });
    const problems = Object.values(report.collections).reduce((n, c) => n + c.conflicts + c.quarantined, 0);
    if (problems > 0) console.warn(`Внимание: ${problems} записей требуют ручной проверки (таблица migration_quarantine).`);
    process.exitCode = process.argv.includes('--strict') && problems > 0 ? 3 : 0;
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(`Миграция не выполнена: ${err?.message || err}`);
  process.exit(1);
});
