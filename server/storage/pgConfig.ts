/**
 * PostgreSQL connection settings (Supabase-compatible).
 *
 * Environment:
 *   DATABASE_URL            postgres://user:password@host:port/db  (required for STORAGE_BACKEND=postgres)
 *   DATABASE_SSL            verify-full | disable
 *                           default: disable for localhost, verify-full for any other host.
 *                           There is deliberately no "encrypt without verifying" mode.
 *   DATABASE_SSL_CA         CA certificate (PEM text or path to a .crt/.pem file), e.g. the Supabase CA
 *   VNUCHOK_DB_SCHEMA       schema name (default: vnuchok)
 *   DB_POOL_MAX             max connections per instance (default: 5)
 *   DB_CONNECT_TIMEOUT_MS   default: 5000
 *   DB_STATEMENT_TIMEOUT_MS server-side statement timeout, 0 disables (default: 15000)
 *   DB_AUTO_MIGRATE         1 = apply pending schema migrations at start-up (default: off)
 *
 * The connection string is never logged; use maskDatabaseUrl() for diagnostics.
 */
import fs from 'fs';
import pg from 'pg';

// bigint columns hold millisecond timestamps — safe to read as JS numbers.
pg.types.setTypeParser(20, (v: string) => Number(v));

export const SCHEMA_NAME_RE = /^[a-z_][a-z0-9_]{0,40}$/;

export class DbConfigError extends Error {}

export function maskDatabaseUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.password) u.password = '***';
    return `${u.protocol}//${u.username ? `${u.username}:***@` : ''}${u.host}${u.pathname}`;
  } catch {
    return '<invalid DATABASE_URL>';
  }
}

export function resolveSchemaName(env: NodeJS.ProcessEnv = process.env): string {
  const schema = (env.VNUCHOK_DB_SCHEMA || 'vnuchok').trim();
  if (!SCHEMA_NAME_RE.test(schema)) {
    throw new DbConfigError('VNUCHOK_DB_SCHEMA: допустимы строчные латинские буквы, цифры и «_» (до 41 символа).');
  }
  return schema;
}

function readCa(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (value.includes('-----BEGIN')) return value;
  if (!fs.existsSync(value)) throw new DbConfigError(`DATABASE_SSL_CA: файл не найден (${value}).`);
  return fs.readFileSync(value, 'utf-8');
}

export function buildPoolConfig(env: NodeJS.ProcessEnv = process.env): pg.PoolConfig {
  const url = (env.DATABASE_URL || '').trim();
  if (!url) throw new DbConfigError('DATABASE_URL не задан.');
  let host = '';
  try {
    const parsed = new URL(url);
    if (!/^postgres(ql)?:$/.test(parsed.protocol)) throw new Error('protocol');
    host = parsed.hostname;
  } catch {
    throw new DbConfigError('DATABASE_URL имеет неверный формат (ожидается postgres://…).');
  }
  const local = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '';
  const sslMode = (env.DATABASE_SSL || (local ? 'disable' : 'verify-full')).trim();
  let ssl: pg.PoolConfig['ssl'];
  if (sslMode === 'disable') {
    if (!local) {
      console.warn('[storage] DATABASE_SSL=disable для внешнего хоста: соединение с базой не шифруется. Допустимо только во внутренней сети.');
    }
    ssl = false;
  } else if (sslMode === 'verify-full') {
    // Certificate and host name are verified. For Supabase pass its CA via DATABASE_SSL_CA.
    ssl = { ca: readCa(env.DATABASE_SSL_CA) };
  } else {
    throw new DbConfigError('DATABASE_SSL: допустимые значения verify-full | disable.');
  }

  const int = (v: string | undefined, d: number) => {
    const n = parseInt(String(v ?? ''), 10);
    return Number.isFinite(n) && n >= 0 ? n : d;
  };
  const statementTimeout = int(env.DB_STATEMENT_TIMEOUT_MS, 15000);

  // The URL may carry sslmode=… which would override our settings in pg; strip it.
  const cleanUrl = (() => {
    const u = new URL(url);
    u.searchParams.delete('sslmode');
    u.searchParams.delete('sslrootcert');
    return u.toString();
  })();

  return {
    connectionString: cleanUrl,
    ssl,
    max: Math.max(1, int(env.DB_POOL_MAX, 5)),
    connectionTimeoutMillis: int(env.DB_CONNECT_TIMEOUT_MS, 5000),
    idleTimeoutMillis: 30000,
    application_name: 'vnuchok-server',
    ...(statementTimeout > 0 ? { statement_timeout: statementTimeout, query_timeout: statementTimeout + 5000 } : {}),
  };
}

export function createPool(env: NodeJS.ProcessEnv = process.env): pg.Pool {
  const pool = new pg.Pool(buildPoolConfig(env));
  pool.on('error', (err) => {
    // Idle client errors (e.g. the database restarted). No query data is logged.
    console.error('[storage] PostgreSQL pool error:', err?.message || 'unknown');
  });
  return pool;
}
