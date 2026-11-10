/**
 * Test harness: starts the real server.ts as a child process on a free port with isolated storage.
 *
 *   VNUCHOK_TEST_BACKEND=json (default)  → a temporary data directory per server
 *   VNUCHOK_TEST_BACKEND=postgres        → a temporary PostgreSQL schema per server
 *                                          (requires TEST_DATABASE_URL; never a production database)
 *
 * Only synthetic accounts are ever used.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { after } from 'node:test';
import pg from 'pg';
import { rowToUser, USER_COLUMNS } from '../../server/storage/rowMapping.ts';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');

export type TestBackend = 'json' | 'postgres';
export function testBackend(): TestBackend {
  return process.env.VNUCHOK_TEST_BACKEND === 'postgres' ? 'postgres' : 'json';
}
export const isPostgres = () => testBackend() === 'postgres';

export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL || '';
  if (!url) throw new Error('TEST_DATABASE_URL is required for VNUCHOK_TEST_BACKEND=postgres');
  return url;
}

let pgPool: pg.Pool | null = null;
export function testPool(): pg.Pool {
  if (!pgPool) pgPool = new pg.Pool({ connectionString: testDatabaseUrl(), max: 3 });
  return pgPool;
}

const createdSchemas = new Set<string>();
after(async () => {
  // The pool is created lazily by testPool(). A test file that only spawns servers never asks for it, yet its
  // servers still created schemas: open the pool here when there is something to drop, otherwise they leak.
  if (!pgPool && createdSchemas.size === 0) return;
  const pool = testPool();
  for (const s of createdSchemas) {
    // A failed drop must not hide a leak: report it (stderr) without failing the run.
    await pool.query(`DROP SCHEMA IF EXISTS "${s}" CASCADE`).catch((err) => {
      console.error(`[harness] не удалось удалить тестовую схему ${s}: ${err?.code || err?.message}`);
    });
  }
  await pool.end().catch(() => {});
  pgPool = null;
});

export interface ServerOptions {
  sessionSecret?: string;
  adminCode?: string;
  adminUserIds?: string;
  /** JSON: data directory. PostgreSQL: schema name. Reuse it to restart on the same data. */
  dataDir?: string;
  extraEnv?: Record<string, string>;
}

export interface TestServer {
  baseUrl: string;
  dataDir: string;
  stop: () => Promise<void>;
}

export function randomSecret(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

/** A fresh, empty storage location for the current backend. */
export function makeDataDir(): string {
  if (isPostgres()) {
    const schema = `vnuchok_t_${crypto.randomBytes(5).toString('hex')}`;
    createdSchemas.add(schema);
    return schema;
  }
  return fs.mkdtempSync(path.join(os.tmpdir(), 'vnuchok-sec-test-'));
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

export function serverEnv(port: number, dataDir: string, opts: ServerOptions): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(port),
    VNUCHOK_DISABLE_NEWS_PRELOAD: '1',
    GEMINI_API_KEY: '',
    PRIMARY_DOMAIN: '',
    SESSION_SECRET: opts.sessionSecret ?? '',
    ADMIN_SECRET_CODE: opts.adminCode ?? '',
    ADMIN_USER_IDS: opts.adminUserIds ?? '',
    BACKUP_INTERVAL_HOURS: '',
    // Production refuses to start without the deletion journal (audit H3). Tests that are not about the journal
    // opt out explicitly; tests about it pass the real DELETION_LEDGER_* settings (and an empty override) in extraEnv.
    VNUCHOK_ALLOW_NO_DELETION_LEDGER: '1',
  };
  for (const k of Object.keys(env)) if (k.startsWith('DELETION_LEDGER_')) delete env[k];
  if (isPostgres()) {
    env.STORAGE_BACKEND = 'postgres';
    env.DATABASE_URL = testDatabaseUrl();
    env.DATABASE_SSL = 'disable';
    env.VNUCHOK_DB_SCHEMA = dataDir;
    env.DB_AUTO_MIGRATE = '1';
    env.VNUCHOK_DATA_DIR = '';
  } else {
    env.STORAGE_BACKEND = 'json';
    env.DATABASE_URL = '';
    env.VNUCHOK_DATA_DIR = dataDir;
    env.VNUCHOK_DATA_DIR_INIT = '1';
  }
  return { ...env, ...(opts.extraEnv || {}) };
}

export async function startServer(opts: ServerOptions = {}): Promise<TestServer> {
  const port = await freePort();
  const dataDir = opts.dataDir || makeDataDir();
  const child: ChildProcess = spawn(process.execPath, ['server.ts'], {
    cwd: REPO_ROOT,
    env: serverEnv(port, dataDir, opts),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout?.on('data', (d) => (output += d.toString()));
  child.stderr?.on('data', (d) => (output += d.toString()));

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 30000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`server exited early:\n${output.slice(-2000)}`);
    try {
      const r = await fetch(`${baseUrl}/api/health`);
      if (r.ok) break;
    } catch {}
    if (Date.now() > deadline) {
      child.kill('SIGKILL');
      throw new Error(`server did not start:\n${output.slice(-2000)}`);
    }
    await new Promise((r) => setTimeout(r, 100));
  }

  return {
    baseUrl,
    dataDir,
    stop: () =>
      new Promise<void>((resolve) => {
        if (child.exitCode !== null) return resolve();
        child.once('exit', () => resolve());
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 5000).unref();
      }),
  };
}

/** Starts the server and expects it to REFUSE to start; returns its output. */
export async function expectStartupFailure(opts: ServerOptions & { env?: Record<string, string> } = {}): Promise<string> {
  const port = await freePort();
  const dataDir = opts.dataDir || makeDataDir();
  const env = { ...serverEnv(port, dataDir, opts), ...(opts.env || {}) };
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.ts'], { cwd: REPO_ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout?.on('data', (d) => (output += d.toString()));
    child.stderr?.on('data', (d) => (output += d.toString()));
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`server unexpectedly kept running:\n${output.slice(-1000)}`));
    }, 20000);
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) reject(new Error('server exited with code 0'));
      else resolve(output);
    });
  });
}

export interface ApiResult {
  status: number;
  body: any;
}

export async function api(
  server: TestServer,
  method: string,
  urlPath: string,
  body?: unknown,
  token?: string
): Promise<ApiResult> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(server.baseUrl + urlPath, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let parsed: any = null;
  const text = await res.text();
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { raw: text };
  }
  return { status: res.status, body: parsed };
}

let counter = 0;
/** Unique synthetic test username (never a real person). */
export function testName(prefix = 'Тест'): string {
  counter += 1;
  return `${prefix} ${process.pid % 1000}x${counter}${crypto.randomBytes(2).toString('hex')}`;
}

export async function register(server: TestServer, username: string, password: string) {
  const r = await api(server, 'POST', '/api/auth/register', { username, password });
  if (r.status !== 200) throw new Error(`register failed: ${r.status} ${JSON.stringify(r.body)}`);
  return { token: r.body.token as string, user: r.body.user, recoveryToken: r.body.recoveryToken as string | undefined };
}

export function readJson(dataDir: string, file: string): any {
  return JSON.parse(fs.readFileSync(path.join(dataDir, file), 'utf-8'));
}

/** All stored accounts keyed by id, for either backend. */
export async function readUsers(dataDir: string): Promise<Record<string, any>> {
  if (!isPostgres()) {
    const f = path.join(dataDir, 'users.json');
    return fs.existsSync(f) ? readJson(dataDir, 'users.json') : {};
  }
  const r = await testPool().query(`SELECT ${USER_COLUMNS} FROM "${dataDir}".users`).catch(() => ({ rows: [] as any[] }));
  const out: Record<string, any> = {};
  for (const row of r.rows) out[row.id] = rowToUser(row);
  return out;
}

/** Simulates the hosting losing ONE account record (as happened on ephemeral containers). */
export async function simulateAccountLoss(dataDir: string, userId: string) {
  if (!isPostgres()) {
    const users = readJson(dataDir, 'users.json');
    delete users[userId];
    fs.writeFileSync(path.join(dataDir, 'users.json'), JSON.stringify(users));
    return;
  }
  await testPool().query(`DELETE FROM "${dataDir}".users WHERE id = $1`, [userId]);
}

/** Simulates a database that lost its deletion tombstones (a reset, a restore without them): test setup only. */
export async function wipeTombstones(dataDir: string) {
  if (!isPostgres()) {
    fs.writeFileSync(path.join(dataDir, 'account_tombstones.json'), '[]');
    return;
  }
  await testPool().query(`DELETE FROM "${dataDir}".account_tombstones`);
}

/** Changes the stored username of a record directly in storage (test setup only). */
export async function renameStoredUser(dataDir: string, userId: string, newName: string) {
  if (!isPostgres()) {
    const users = readJson(dataDir, 'users.json');
    users[userId].username = newName;
    fs.writeFileSync(path.join(dataDir, 'users.json'), JSON.stringify(users));
    return;
  }
  await testPool().query(`UPDATE "${dataDir}".users SET username = $2, username_normalized = lower($2) WHERE id = $1`, [userId, newName]);
}

export function scryptHex(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}
