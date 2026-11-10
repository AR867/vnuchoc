/**
 * Release 1.1 · P0 №7: liveness, readiness and a public health endpoint that says nothing about the installation.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, api, randomSecret, type TestServer } from './harness.ts';
import { livezBody, readyzResult, publicHealthResult } from '../../server/health.ts';

let s: TestServer;
before(async () => {
  s = await startServer({ sessionSecret: randomSecret(), extraEnv: { GEMINI_API_KEY: 'test-key-not-real', PRIMARY_DOMAIN: 'secret-domain.example.test' } });
});
after(async () => {
  await s.stop();
});

test('health (модульно): livez всегда жив; readyz и health зависят только от хранилища', () => {
  assert.equal(livezBody(5).status, 'alive');
  assert.deepEqual(readyzResult(true, 5), { code: 200, body: { status: 'ready', timestamp: 5 } });
  assert.deepEqual(readyzResult(false, 5), { code: 503, body: { status: 'not_ready', timestamp: 5 } });
  assert.deepEqual(publicHealthResult(true, 5), { code: 200, body: { status: 'ok', service: 'vnuchok-web', timestamp: 5, storageWritable: true } });
  assert.equal(publicHealthResult(false, 5).code, 503);
});

test('health: /livez, /readyz, /api/health, /healthz отвечают, не кэшируются и не раскрывают устройство установки', async () => {
  for (const [path, keys] of [
    ['/livez', ['status', 'timestamp']],
    ['/readyz', ['status', 'timestamp']],
    ['/api/health', ['service', 'status', 'storageWritable', 'timestamp']],
    ['/healthz', ['service', 'status', 'storageWritable', 'timestamp']],
  ] as Array<[string, string[]]>) {
    const r = await fetch(`${s.baseUrl}${path}`);
    assert.equal(r.status, 200, path);
    assert.equal(r.headers.get('cache-control'), 'no-store', path);
    const body = (await r.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(body).sort(), keys, path);
    const text = JSON.stringify(body);
    for (const leak of ['secret-domain', 'memory', 'aiBudget', 'geminiConfigured', 'httpsEnabled', 'primaryDomain', 'storageBackend', 'uptime', 'postgres', 'json']) {
      assert.ok(!text.toLowerCase().includes(leak.toLowerCase()), `${path} не должен содержать «${leak}»`);
    }
  }
  assert.equal((await api(s, 'GET', '/readyz')).body.status, 'ready');
  assert.equal((await api(s, 'GET', '/livez')).body.status, 'alive');
});

test('health: подробности установки доступны только администратору, не публично', async () => {
  const anon = await api(s, 'GET', '/api/admin/status');
  assert.ok([401, 403].includes(anon.status), `публичный запрос получил ${anon.status}`);
  assert.ok(!JSON.stringify(anon.body).includes('memoryUsageMb'));
});

// ---------------------------- smoke script ----------------------------
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const smoke = (args: string[]) => {
  const r = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/smoke.ts', ...args], { cwd: ROOT, encoding: 'utf-8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
// A server living INSIDE this test process cannot answer while spawnSync blocks the event loop: use the async form.
const smokeAsync = (args: string[]) =>
  new Promise<{ code: number | null; out: string }>((resolve) => {
    const child = spawn(process.execPath, ['--experimental-strip-types', 'scripts/smoke.ts', ...args], { cwd: ROOT });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code, out }));
  });

test('smoke: на живом сервере все шаги проходят, тестовый аккаунт создаётся и удаляется', async () => {
  const r = smoke([`--base=${s.baseUrl}`]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Смоук-проверка пройдена \(11 шагов\)/);
  assert.match(r.out, /✓ удаление тестового аккаунта/);
});

test('smoke: не-локальный адрес без --staging отвергается, ничего не отправляется', () => {
  const r = smoke(['--base=https://example-production.invalid']);
  assert.equal(r.code, 2);
  assert.match(r.out, /--staging/);
});

test('smoke: недоступный сервер — ошибка, а не «успех»', () => {
  const r = smoke(['--base=http://127.0.0.1:1']);
  assert.equal(r.code, 1);
  assert.match(r.out, /✗ livez отвечает/);
});

test('smoke: если тестовый аккаунт не удалился, проверка падает и говорит, что остался мусор', async () => {
  const http = await import('node:http');
  const fake = http.createServer((req, res) => {
    const send = (code: number, body: unknown) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
    const url = req.url || '';
    if (url === '/livez' || url === '/readyz') return send(200, { status: 'ok' });
    if (url === '/api/health') return send(200, { status: 'ok' });
    if (url === '/') return res.end('<div id="root"></div>');
    if (url.startsWith('/.well-known/assetlinks.json')) return send(200, []);
    if (url === '/api/news') return send(200, { items: [], status: 'unavailable', message: 'Не удалось загрузить новости. Попробуйте позже.' });
    if (url === '/api/chat') return send(200, { source: 'safety', answer: '112 103' });
    if (url === '/api/auth/register') return send(200, { token: 'tok', user: { username: 'x' } });
    if (url === '/api/auth/me') {
      // echo the name the script registered
      return send(200, { user: { username: lastName } });
    }
    if (req.method === 'DELETE') return send(500, { error: 'boom' });
    return send(404, {});
  });
  let lastName = '';
  fake.on('request', (req) => {
    if (req.url === '/api/auth/register') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => { try { lastName = JSON.parse(raw).username; } catch { /* ignore */ } });
    }
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  try {
    const port = (fake.address() as import('node:net').AddressInfo).port;
    const r = await smokeAsync([`--base=http://127.0.0.1:${port}`]);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /✗ удаление тестового аккаунта/);
    assert.match(r.out, /удалите вручную/);
  } finally {
    fake.closeAllConnections?.();
    await new Promise<void>((r) => fake.close(() => r()));
  }
});
