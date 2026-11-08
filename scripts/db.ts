/**
 * Database schema commands.
 *
 *   npm run db:status    — shows the schema version and pending migrations (exit 1 if not up to date)
 *   npm run db:migrate   — applies pending migrations in one transaction
 *
 * Uses DATABASE_URL / DATABASE_SSL / DATABASE_SSL_CA / VNUCHOK_DB_SCHEMA.
 * The connection string is never printed.
 */
import dotenv from 'dotenv';
import { createPool, maskDatabaseUrl, resolveSchemaName } from '../server/storage/pgConfig.ts';
import { getSchemaStatus, migrate } from '../server/storage/migrator.ts';

dotenv.config({ quiet: true });

async function main() {
  const cmd = process.argv[2];
  if (cmd !== 'status' && cmd !== 'migrate') {
    console.error('Использование: node scripts/db.ts status|migrate');
    process.exit(2);
  }
  const schema = resolveSchemaName();
  const pool = createPool();
  try {
    console.info(`База: ${maskDatabaseUrl(process.env.DATABASE_URL || '')}, схема: ${schema}`);
    const status = cmd === 'migrate' ? await migrate(pool, schema, (m) => console.info(m)) : await getSchemaStatus(pool, schema);
    console.info(JSON.stringify(status, null, 2));
    process.exitCode = status.ok ? 0 : 1;
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(`Ошибка: ${err?.message || err}`);
  process.exit(1);
});
