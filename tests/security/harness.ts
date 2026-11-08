/**
 * Test harness: starts the real server.ts as a child process on a free port with an
 * isolated temporary data directory. Only synthetic accounts are ever used.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');

export interface ServerOptions {
  sessionSecret?: string;
  adminCode?: string;
  adminUserIds?: string;
  dataDir?: string;
}

export interface TestServer {
  baseUrl: string;
  dataDir: string;
  stop: () => Promise<void>;
}

export function randomSecret(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function makeDataDir(): string {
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

export async function startServer(opts: ServerOptions = {}): Promise<TestServer> {
  const port = await freePort();
  const dataDir = opts.dataDir || makeDataDir();
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(port),
    VNUCHOK_DATA_DIR: dataDir,
    VNUCHOK_DISABLE_NEWS_PRELOAD: '1',
    GEMINI_API_KEY: '',
    PRIMARY_DOMAIN: '',
    SESSION_SECRET: opts.sessionSecret ?? '',
    ADMIN_SECRET_CODE: opts.adminCode ?? '',
    ADMIN_USER_IDS: opts.adminUserIds ?? '',
  };
  const child: ChildProcess = spawn(process.execPath, ['server.ts'], {
    cwd: REPO_ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout?.on('data', (d) => (output += d.toString()));
  child.stderr?.on('data', (d) => (output += d.toString()));

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20000;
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
        setTimeout(() => child.kill('SIGKILL'), 3000).unref();
      }),
  };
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

export function scryptHex(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}
