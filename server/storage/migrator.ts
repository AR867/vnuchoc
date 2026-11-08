/**
 * Schema migrations for PostgreSQL.
 *
 * - All pending migrations run in ONE transaction (PostgreSQL DDL is transactional):
 *   either the whole step applies or nothing changes.
 * - A transaction-level advisory lock prevents two instances from migrating at once
 *   (works through Supabase poolers, unlike session-level locks).
 * - Each applied migration's checksum is stored; if a shipped migration file is later
 *   edited, the server refuses to start instead of silently diverging.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type pg from 'pg';
import { SCHEMA_NAME_RE } from './pgConfig.ts';

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

export interface MigrationFile {
  version: number;
  name: string;
  sql: string;
  checksum: string;
}

export interface SchemaStatus {
  schema: string;
  currentVersion: number;
  latestVersion: number;
  pending: number[];
  checksumMismatch: number[];
  unknownApplied: number[];
  ok: boolean;
}

export function quoteIdent(schema: string): string {
  if (!SCHEMA_NAME_RE.test(schema)) throw new Error('invalid schema name');
  return `"${schema}"`;
}

export function loadMigrations(): MigrationFile[] {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map((f) => {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf-8');
      return {
        version: parseInt(f.slice(0, 3), 10),
        name: f.replace(/^\d{3}_/, '').replace(/\.sql$/, ''),
        sql,
        checksum: crypto.createHash('sha256').update(sql, 'utf8').digest('hex'),
      };
    });
}

function render(sql: string, schema: string): string {
  return sql.replaceAll('{{schema_raw}}', schema).replaceAll('{{schema}}', quoteIdent(schema));
}

async function ensureBookkeeping(client: pg.PoolClient, schema: string) {
  const s = quoteIdent(schema);
  await client.query(`CREATE SCHEMA IF NOT EXISTS ${s}`);
  await client.query(
    `CREATE TABLE IF NOT EXISTS ${s}.schema_migrations (
       version integer PRIMARY KEY,
       name text NOT NULL,
       checksum text NOT NULL,
       applied_at timestamptz NOT NULL DEFAULT now()
     )`
  );
  await client.query(`ALTER TABLE ${s}.schema_migrations ENABLE ROW LEVEL SECURITY`);
  await client.query(`REVOKE ALL ON ${s}.schema_migrations FROM PUBLIC`);
}

async function readApplied(client: pg.PoolClient | pg.Pool, schema: string) {
  const s = quoteIdent(schema);
  const exists = await client.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name = 'schema_migrations'`,
    [schema]
  );
  if (exists.rowCount === 0) return [] as Array<{ version: number; checksum: string }>;
  const r = await client.query(`SELECT version, checksum FROM ${s}.schema_migrations ORDER BY version`);
  return r.rows as Array<{ version: number; checksum: string }>;
}

function compare(schema: string, applied: Array<{ version: number; checksum: string }>, files: MigrationFile[]): SchemaStatus {
  const byVersion = new Map(files.map((m) => [m.version, m]));
  const appliedSet = new Set(applied.map((a) => a.version));
  const checksumMismatch = applied.filter((a) => byVersion.get(a.version) && byVersion.get(a.version)!.checksum !== a.checksum).map((a) => a.version);
  const unknownApplied = applied.filter((a) => !byVersion.has(a.version)).map((a) => a.version);
  const pending = files.filter((m) => !appliedSet.has(m.version)).map((m) => m.version);
  const latestVersion = files.length ? files[files.length - 1].version : 0;
  const currentVersion = applied.length ? Math.max(...applied.map((a) => a.version)) : 0;
  return {
    schema,
    currentVersion,
    latestVersion,
    pending,
    checksumMismatch,
    unknownApplied,
    ok: pending.length === 0 && checksumMismatch.length === 0 && unknownApplied.length === 0,
  };
}

export async function getSchemaStatus(pool: pg.Pool, schema: string): Promise<SchemaStatus> {
  return compare(schema, await readApplied(pool, schema), loadMigrations());
}

export async function migrate(pool: pg.Pool, schema: string, log: (m: string) => void = () => {}): Promise<SchemaStatus> {
  const files = loadMigrations();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`vnuchok-schema-migrate:${schema}`]);
    await ensureBookkeeping(client, schema);
    const applied = await readApplied(client, schema);
    const before = compare(schema, applied, files);
    if (before.checksumMismatch.length || before.unknownApplied.length) {
      throw new Error(
        `Схема ${schema}: применённые миграции не совпадают с файлами (изменены: ${before.checksumMismatch.join(',') || '—'}, неизвестны: ${before.unknownApplied.join(',') || '—'}).`
      );
    }
    for (const m of files.filter((f) => before.pending.includes(f.version))) {
      log(`[storage] Применяю миграцию ${String(m.version).padStart(3, '0')}_${m.name} к схеме ${schema}`);
      await client.query(render(m.sql, schema));
      await client.query(
        `INSERT INTO ${quoteIdent(schema)}.schema_migrations (version, name, checksum) VALUES ($1, $2, $3)`,
        [m.version, m.name, m.checksum]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return getSchemaStatus(pool, schema);
}
