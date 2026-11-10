/**
 * Durability, concurrency, failure recovery and isolation.
 * Runs against the backend selected by VNUCHOK_TEST_BACKEND (json by default);
 * PostgreSQL-only checks need TEST_DATABASE_URL (a disposable test database).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import pg from 'pg';
import {
  startServer,
  api,
  register,
  testName,
  randomSecret,
  makeDataDir,
  expectStartupFailure,
  isPostgres,
  testPool,
  type TestServer,
} from '../security/harness.ts';
import { generateTotpCode } from '../../src/utils/twoFactor.ts';
import { HEALTH_DIARY_CONSENT_VERSION } from '../../src/utils/healthDiary.ts';

const pgSkip = !isPostgres() && 'только для VNUCHOK_TEST_BACKEND=postgres';

test('аккаунт, переписка, семья и дневник сохраняются после перезапуска сервера', async () => {
  const dataDir = makeDataDir();
  const secret = randomSecret();
  let s = await startServer({ sessionSecret: secret, dataDir });
  const name = testName('Тест Перезапуск');
  const helperName = testName('Тест Помощник');
  const u = await register(s, name, 'restart-pass-1');
  const h = await register(s, helperName, 'restart-pass-2');
  await api(s, 'POST', '/api/chat/conversations', { id: 'c1', title: 'Разговор', messages: [{ role: 'user', text: 'Привет, Винни', timestamp: 1 }] }, u.token);
  const inv = await api(s, 'POST', '/api/family/invite', undefined, u.token);
  await api(s, 'POST', '/api/family/accept', { inviteCode: inv.body.link.inviteCode }, h.token);
  // The consent is recorded on the server (P1.2): first the explicit consent, then the copy.
  await api(s, 'POST', '/api/health-diary/consent', { version: HEALTH_DIARY_CONSENT_VERSION }, u.token);
  await api(s, 'PUT', '/api/health-diary', { bloodPressure: [{ id: 'bp1', systolic: 125, diastolic: 82, pulse: 70, timestamp: 1 }], medications: [] }, u.token);
  await api(s, 'POST', '/api/auth/favorites/toggle', { instructionId: 'gosuslugi-register' }, u.token);
  await s.stop();

  s = await startServer({ sessionSecret: secret, dataDir });
  try {
    // The old session survives the restart, and a fresh sign-in works too.
    const me = await api(s, 'GET', '/api/auth/me', undefined, u.token);
    assert.equal(me.body.user.username, name);
    assert.deepEqual(me.body.user.favorites, ['gosuslugi-register']);
    const login = await api(s, 'POST', '/api/auth/login', { username: name, password: 'restart-pass-1' });
    assert.equal(login.status, 200);
    const convs = await api(s, 'GET', '/api/chat/conversations', undefined, login.body.token);
    assert.equal(convs.body.conversations[0].messages[0].text, 'Привет, Винни');
    const links = await api(s, 'GET', '/api/family/links', undefined, login.body.token);
    assert.equal(links.body.links[0].status, 'active');
    const diary = await api(s, 'GET', '/api/health-diary', undefined, login.body.token);
    assert.equal(diary.body.data.bloodPressure[0].systolic, 125);
  } finally {
    await s.stop();
  }
});

test('одновременные регистрации одного имени: создаётся ровно один аккаунт', async () => {
  const s = await startServer({ sessionSecret: randomSecret() });
  try {
    const name = testName('Тест Гонка');
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => api(s, 'POST', '/api/auth/register', { username: name, password: `race-pass-${i}` }))
    );
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    assert.equal(results.filter((r) => r.status === 409).length, 9);
  } finally {
    await s.stop();
  }
});

test('одновременное использование одного резервного кода: успешен только один вход', async () => {
  const s = await startServer({ sessionSecret: randomSecret() });
  try {
    const name = testName('Тест 2FA Гонка');
    const u = await register(s, name, 'race-2fa-pass');
    const setup = await api(s, 'POST', '/api/auth/2fa/setup', undefined, u.token);
    const en = await api(s, 'POST', '/api/auth/2fa/enable', { code: generateTotpCode(setup.body.secret) }, u.token);
    const code = en.body.backupCodes[0];
    const challenges = await Promise.all(
      [0, 1, 2, 3].map(() => api(s, 'POST', '/api/auth/login', { username: name, password: 'race-2fa-pass' }))
    );
    const results = await Promise.all(
      challenges.map((c) => api(s, 'POST', '/api/auth/2fa/verify-login', { tempToken: c.body.tempToken, code }))
    );
    assert.equal(results.filter((r) => r.status === 200).length, 1);
  } finally {
    await s.stop();
  }
});

test('одновременные изменения профиля одного пользователя не теряются', async () => {
  const s = await startServer({ sessionSecret: randomSecret() });
  try {
    const u = await register(s, testName('Тест Профиль Гонка'), 'profile-race-1');
    const ids = Array.from({ length: 20 }, (_, i) => `instr-${i}`);
    await Promise.all(ids.map((id) => api(s, 'POST', '/api/auth/favorites/toggle', { instructionId: id }, u.token)));
    await Promise.all(
      ['a', 'b', 'c', 'd', 'e'].map((k) => api(s, 'POST', '/api/auth/sync-profile', { settings: { [`key_${k}`]: true } }, u.token))
    );
    const me = await api(s, 'GET', '/api/auth/me', undefined, u.token);
    assert.deepEqual([...me.body.user.favorites].sort(), [...ids].sort());
    for (const k of ['a', 'b', 'c', 'd', 'e']) assert.equal(me.body.user.settings[`key_${k}`], true);
  } finally {
    await s.stop();
  }
});

test('дневник здоровья: только с согласия, только владельцу, удаляется вместе с аккаунтом', async () => {
  const s = await startServer({ sessionSecret: randomSecret() });
  try {
    const a = await register(s, testName('Тест Дневник А'), 'diary-pass-1');
    const b = await register(s, testName('Тест Дневник Б'), 'diary-pass-2');
    const entry = { bloodPressure: [{ id: 'bp1', systolic: 140, diastolic: 90, pulse: 80, timestamp: 1 }], medications: [] };
    // A flag in the request body is not a consent any more: the server must hold the recorded consent.
    assert.equal((await api(s, 'PUT', '/api/health-diary', entry, a.token)).body.error, 'consent_required');
    assert.equal((await api(s, 'PUT', '/api/health-diary', { ...entry, consent: true }, a.token)).body.error, 'consent_required');
    assert.equal((await api(s, 'PUT', '/api/health-diary', { ...entry, consent: true })).status, 401);
    assert.equal((await api(s, 'POST', '/api/health-diary/consent', { version: HEALTH_DIARY_CONSENT_VERSION }, a.token)).status, 200);
    assert.equal((await api(s, 'PUT', '/api/health-diary', entry, a.token)).status, 200);
    const other = await api(s, 'GET', '/api/health-diary', undefined, b.token);
    assert.equal(other.body.stored, false);
    assert.equal(other.body.data, null);
    assert.equal((await api(s, 'GET', '/api/health-diary')).status, 401);
    const bad = await api(s, 'PUT', '/api/health-diary', { bloodPressure: [{ no: 'id' }], medications: [] }, a.token);
    assert.equal(bad.status, 400);
    await api(s, 'DELETE', '/api/auth/account', { password: 'diary-pass-1' }, a.token);
    const a2 = await register(s, testName('Тест Дневник В'), 'diary-pass-3');
    assert.equal((await api(s, 'GET', '/api/health-diary', undefined, a2.token)).body.stored, false);
  } finally {
    await s.stop();
  }
});

test('health check сообщает о состоянии хранилища', async () => {
  const s = await startServer({ sessionSecret: randomSecret() });
  try {
    const h = await api(s, 'GET', '/api/health');
    assert.equal(h.status, 200);
    assert.equal(h.body.storageWritable, true);
    // Public: nothing about the installation (release 1.1, P0 №7) — the storage kind is for administrators only.
    assert.deepEqual(Object.keys(h.body).sort(), ['service', 'status', 'storageWritable', 'timestamp']);
  } finally {
    await s.stop();
  }
});

// ---------------- PostgreSQL-specific ----------------

function dbTarget() {
  const u = new URL(process.env.TEST_DATABASE_URL || '');
  return { host: u.hostname, port: Number(u.port || 5432), url: u };
}

/** A TCP proxy in front of PostgreSQL that the test can cut and restore. */
async function startCuttableProxy() {
  const { host, port } = dbTarget();
  const sockets = new Set<net.Socket>();
  let server: net.Server | null = null;
  let listenPort = 0;
  const listen = () =>
    new Promise<void>((resolve) => {
      server = net.createServer((client) => {
        const upstream = net.connect(port, host);
        sockets.add(client);
        sockets.add(upstream);
        client.pipe(upstream).pipe(client);
        const done = () => {
          client.destroy();
          upstream.destroy();
          sockets.delete(client);
          sockets.delete(upstream);
        };
        client.on('error', done);
        upstream.on('error', done);
        client.on('close', done);
        upstream.on('close', done);
      });
      server.listen(listenPort, '127.0.0.1', () => {
        listenPort = (server!.address() as net.AddressInfo).port;
        resolve();
      });
    });
  await listen();
  return {
    port: () => listenPort,
    cut: () =>
      new Promise<void>((resolve) => {
        for (const so of sockets) so.destroy();
        sockets.clear();
        server!.close(() => resolve());
      }),
    restore: listen,
    close: () =>
      new Promise<void>((resolve) => {
        for (const so of sockets) so.destroy();
        server?.close(() => resolve());
      }),
  };
}

test('PostgreSQL: обрыв связи с базой → 503/500 без потери данных → автоматическое восстановление', { skip: pgSkip }, async () => {
  const proxy = await startCuttableProxy();
  const { url } = dbTarget();
  const viaProxy = new URL(url.toString());
  viaProxy.hostname = '127.0.0.1';
  viaProxy.port = String(proxy.port());
  const s = await startServer({ sessionSecret: randomSecret(), extraEnv: { DATABASE_URL: viaProxy.toString(), DB_CONNECT_TIMEOUT_MS: '1500' } });
  try {
    const name = testName('Тест Обрыв');
    const u = await register(s, name, 'outage-pass-1');
    await proxy.cut();
    const health = await api(s, 'GET', '/api/health');
    assert.equal(health.status, 503);
    // The database is gone: not ready for traffic, but alive (a restart would not help, so the container is not killed).
    assert.equal((await api(s, 'GET', '/readyz')).status, 503);
    assert.equal((await api(s, 'GET', '/livez')).status, 200);
    const during = await api(s, 'POST', '/api/auth/login', { username: name, password: 'outage-pass-1' });
    assert.equal(during.status, 500);
    assert.equal(during.body.error, 'internal_server_error');
    await proxy.restore();
    let ok = false;
    for (let i = 0; i < 30 && !ok; i++) {
      ok = (await api(s, 'GET', '/api/health')).status === 200;
      if (!ok) await new Promise((r) => setTimeout(r, 200));
    }
    assert.ok(ok, 'server recovers when the database is back');
    assert.equal((await api(s, 'GET', '/readyz')).status, 200);
    const after_ = await api(s, 'POST', '/api/auth/login', { username: name, password: 'outage-pass-1' });
    assert.equal(after_.status, 200);
    assert.equal(after_.body.user.id, u.user.id);
  } finally {
    await s.stop();
    await proxy.close();
  }
});

test('PostgreSQL: сервер не запускается без базы, без миграций или с изменённой схемой', { skip: pgSkip }, async () => {
  const { url } = dbTarget();
  const closed = new URL(url.toString());
  closed.hostname = '127.0.0.1';
  closed.port = '9'; // nothing listens here
  const noDb = await expectStartupFailure({ env: { DATABASE_URL: closed.toString(), DB_CONNECT_TIMEOUT_MS: '1000' } });
  assert.match(noDb, /Не удалось подключиться к PostgreSQL/);
  assert.ok(!noDb.includes(url.password), 'the password is never printed');

  const fresh = makeDataDir();
  const pending = await expectStartupFailure({ dataDir: fresh, env: { DB_AUTO_MIGRATE: '0' } });
  assert.match(pending, /не применены миграции/);

  const migrated = makeDataDir();
  const s = await startServer({ dataDir: migrated });
  await s.stop();
  await testPool().query(`UPDATE "${migrated}".schema_migrations SET checksum = 'tampered' WHERE version = 1`);
  const tampered = await expectStartupFailure({ dataDir: migrated });
  assert.match(tampered, /не совпадает с файлами миграций/);
});

test('PostgreSQL: роли Supabase Data API (anon, authenticated) не видят ни одной таблицы', { skip: pgSkip }, async () => {
  const schema = makeDataDir();
  const s = await startServer({ dataDir: schema });
  await register(s, testName('Тест Изоляция'), 'isolation-pass-1');
  await s.stop();
  const client = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  try {
    const tables = (
      await client.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY table_name`, [schema])
    ).rows.map((r) => r.table_name);
    assert.ok(tables.includes('users') && tables.includes('health_diaries'));
    for (const role of ['anon', 'authenticated']) {
      for (const table of tables) {
        await client.query('BEGIN');
        try {
          await client.query(`SET LOCAL ROLE ${role}`);
          await assert.rejects(client.query(`SELECT * FROM "${schema}"."${table}" LIMIT 1`), /permission denied/);
        } finally {
          await client.query('ROLLBACK');
        }
      }
    }
    // Row Level Security is on for every table (deny-all for any role that is not the owner).
    const rls = await client.query(
      `SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = $1 AND c.relkind = 'r' AND NOT c.relrowsecurity`,
      [schema]
    );
    assert.equal(rls.rows[0].n, 0);
  } finally {
    await client.end();
  }
});

test('PostgreSQL: токены сессий и 2FA-подтверждений хранятся только как хеши', { skip: pgSkip }, async () => {
  const schema = makeDataDir();
  const s: TestServer = await startServer({ dataDir: schema, sessionSecret: randomSecret() });
  try {
    const u = await register(s, testName('Тест Хеш Сессии'), 'session-hash-1');
    const rows = (await testPool().query(`SELECT token_hash FROM "${schema}".sessions`)).rows;
    assert.ok(rows.length >= 1);
    assert.ok(rows.every((r) => r.token_hash !== u.token && /^[0-9a-f]{64}$/.test(r.token_hash)));
  } finally {
    await s.stop();
  }
});
