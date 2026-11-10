/**
 * JSON → PostgreSQL migration on the synthetic test stand.
 * Requires TEST_DATABASE_URL (a disposable test database). Never point it at production.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { migrate } from '../../server/storage/migrator.ts';
import { migrateJsonToPostgres } from '../../server/storage/jsonMigration.ts';
import { writeSyntheticDataSet } from '../fixtures/syntheticData.ts';
import { startServer, api, randomSecret } from '../security/harness.ts';

const URL_ = process.env.TEST_DATABASE_URL;
const skip = !URL_ && 'нужен TEST_DATABASE_URL (одноразовая тестовая база PostgreSQL)';
const pool = URL_ ? new pg.Pool({ connectionString: URL_, max: 4 }) : null;
const schemas: string[] = [];

after(async () => {
  if (!pool) return;
  for (const s of schemas) await pool.query(`DROP SCHEMA IF EXISTS "${s}" CASCADE`).catch(() => {});
  await pool.end();
});

async function freshSchema() {
  const s = `vnuchok_m_${crypto.randomBytes(5).toString('hex')}`;
  schemas.push(s);
  await migrate(pool!, s);
  return s;
}

function stand(users = 12) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vnuchok-stand-'));
  const expected = writeSyntheticDataSet(dir, { users });
  return { dir, expected };
}

function dirHash(dir: string) {
  const h = crypto.createHash('sha256');
  for (const f of fs.readdirSync(dir).sort()) h.update(f).update(fs.readFileSync(path.join(dir, f)));
  return h.digest('hex');
}

const count = async (schema: string, table: string) =>
  Number((await pool!.query(`SELECT count(*)::int AS n FROM "${schema}".${table}`)).rows[0].n);

test('миграция переносит корректные данные, а дефектные записи — в карантин', { skip }, async () => {
  const { dir, expected } = stand();
  const before = dirHash(dir);
  const schema = await freshSchema();
  const r = await migrateJsonToPostgres({ sourceDir: dir, pool: pool!, schema });

  assert.equal(r.committed, true);
  assert.equal(r.collections.users.inserted, expected.validUsers);
  assert.equal(r.collections.users.quarantined, expected.quarantinedUsers);
  assert.equal(r.collections.users.reasons.duplicate_username_in_source, 1);
  assert.equal(r.collections.users.reasons.invalid_password_hash, 1);
  assert.equal(r.collections.users.reasons.key_id_mismatch, 1);
  assert.equal(r.collections.users.reasons.invalid_record, 1);
  // Sessions are never migrated (audit M5): everybody signs in once more.
  assert.equal(r.collections.sessions.inserted, 0);
  assert.equal(r.collections.sessions.reasons.not_migrated, r.collections.sessions.source);
  assert.ok(r.collections.sessions.source >= expected.validSessions);
  assert.equal(r.collections.conversations.inserted, expected.validConversations);
  assert.equal(r.collections.conversations.reasons.duplicate_in_source, 1);
  assert.equal(r.collections.conversations.reasons.orphan_user_missing, 1);
  assert.equal(r.collections.familyLinks.inserted, expected.validFamilyLinks);
  assert.equal(r.collections.familyLinks.reasons.duplicate_pending_invite_code, 1);
  assert.equal(r.collections.familyLinks.reasons.orphan_user_missing, 1);
  assert.equal(r.collections.videoRooms.inserted, expected.validRooms);
  assert.equal(r.collections.suggestions.inserted, expected.suggestions);
  assert.equal(r.warnings.suggestion_owner_missing, 1);
  assert.equal(r.collections.feedback.inserted, expected.feedback);
  assert.equal(r.collections.tombstones.inserted, expected.tombstones);
  assert.equal(r.verification.mismatches, 0);
  assert.equal(r.verification.accountsCompared, expected.validUsers);

  assert.equal(await count(schema, 'users'), expected.validUsers);
  assert.equal(await count(schema, 'migration_quarantine'), r.quarantine.length);
  // The report never contains names, passwords or tokens.
  const text = JSON.stringify(r);
  assert.ok(!text.includes('Тест Пользователь'));
  assert.ok(!/[0-9a-f]{128}/.test(text));
  // Source files are untouched.
  assert.equal(dirHash(dir), before);
});

test('повторная миграция ничего не дублирует и не перезаписывает', { skip }, async () => {
  const { dir, expected } = stand();
  const schema = await freshSchema();
  const first = await migrateJsonToPostgres({ sourceDir: dir, pool: pool!, schema });
  const quarantineRows = await count(schema, 'migration_quarantine');
  const second = await migrateJsonToPostgres({ sourceDir: dir, pool: pool!, schema });
  assert.equal(second.collections.users.inserted, 0);
  assert.equal(second.collections.users.alreadyPresent, expected.validUsers);
  assert.equal(second.collections.conversations.inserted, 0);
  assert.equal(second.collections.conversations.alreadyPresent, first.collections.conversations.inserted);
  assert.equal(second.collections.familyLinks.inserted, 0);
  assert.equal(second.collections.sessions.inserted, 0);
  assert.equal(second.collections.suggestions.inserted, 0);
  assert.equal(await count(schema, 'users'), expected.validUsers);
  assert.equal(await count(schema, 'migration_quarantine'), quarantineRows);
  assert.equal(await count(schema, 'migration_runs'), 2);
});

test('конфликт: существующая запись с тем же id не перезаписывается', { skip }, async () => {
  const { dir } = stand(6);
  const schema = await freshSchema();
  await migrateJsonToPostgres({ sourceDir: dir, pool: pool!, schema });
  const users = JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf-8'));
  const firstId = Object.keys(users)[0];
  const original = (await pool!.query(`SELECT password_hash, username FROM "${schema}".users WHERE id = $1`, [firstId])).rows[0];
  // A second copy of the data where the same account has a different password hash.
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'vnuchok-stand2-'));
  users[firstId].passwordHash = 'a'.repeat(128);
  fs.writeFileSync(path.join(dir2, 'users.json'), JSON.stringify({ [firstId]: users[firstId] }));
  const r = await migrateJsonToPostgres({ sourceDir: dir2, pool: pool!, schema });
  assert.equal(r.collections.users.conflicts, 1);
  assert.equal(r.collections.users.reasons.id_exists_with_different_data, 1);
  const after_ = (await pool!.query(`SELECT password_hash, username FROM "${schema}".users WHERE id = $1`, [firstId])).rows[0];
  assert.deepEqual(after_, original);
});

test('конфликт по имени: другой id с тем же именем не создаёт второй аккаунт', { skip }, async () => {
  const schema = await freshSchema();
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'vnuchok-a-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'vnuchok-b-'));
  const salt = 'ab'.repeat(16);
  const mk = (id: string, name: string) => ({ id, username: name, passwordHash: crypto.scryptSync('x-pass-1', salt, 64).toString('hex'), salt, createdAt: 1, favorites: [] });
  fs.writeFileSync(path.join(dirA, 'users.json'), JSON.stringify({ usr_1790000000000_00000001: mk('usr_1790000000000_00000001', 'Тест Общее Имя') }));
  fs.writeFileSync(path.join(dirB, 'users.json'), JSON.stringify({ usr_1790000000001_00000002: mk('usr_1790000000001_00000002', 'тест  общее имя') }));
  await migrateJsonToPostgres({ sourceDir: dirA, pool: pool!, schema });
  const r = await migrateJsonToPostgres({ sourceDir: dirB, pool: pool!, schema });
  assert.equal(r.collections.users.reasons.username_exists_in_target, 1);
  assert.equal(await count(schema, 'users'), 1);
});

test('повреждённый файл источника: миграция не начинается, ничего не записано', { skip }, async () => {
  const { dir } = stand(6);
  fs.writeFileSync(path.join(dir, 'family.json'), '[{"id": "broken"');
  const schema = await freshSchema();
  await assert.rejects(migrateJsonToPostgres({ sourceDir: dir, pool: pool!, schema }), /повреждён/);
  assert.equal(await count(schema, 'users'), 0);
  assert.equal(await count(schema, 'migration_runs'), 0);
});

test('dry-run ничего не записывает, но выдаёт полный отчёт', { skip }, async () => {
  const { dir, expected } = stand(6);
  const schema = await freshSchema();
  const r = await migrateJsonToPostgres({ sourceDir: dir, pool: pool!, schema, dryRun: true });
  assert.equal(r.committed, false);
  assert.equal(r.collections.users.inserted, expected.validUsers);
  assert.equal(await count(schema, 'users'), 0);
  assert.equal(await count(schema, 'migration_quarantine'), 0);
});

test('после миграции аккаунты входят через сервер на PostgreSQL; 2FA и переписки сохранены', { skip }, async () => {
  const { dir, expected } = stand(6);
  const schema = await freshSchema();
  await migrateJsonToPostgres({ sourceDir: dir, pool: pool!, schema });
  const prev = { b: process.env.VNUCHOK_TEST_BACKEND };
  process.env.VNUCHOK_TEST_BACKEND = 'postgres';
  const server = await startServer({ sessionSecret: randomSecret(), dataDir: schema });
  try {
    // Account #1 (no 2FA): password works, conversations are there, favorites kept.
    const name1 = 'Тест Пользователь 1';
    const login = await api(server, 'POST', '/api/auth/login', { username: name1, password: expected.passwords[name1] });
    assert.equal(login.status, 200);
    assert.deepEqual(login.body.user.favorites, ['gosuslugi-register']);
    const convs = await api(server, 'GET', '/api/chat/conversations', undefined, login.body.token);
    assert.ok(convs.body.conversations.length >= 1);
    // Account #0 has 2FA: the second factor is still required after migration.
    const name0 = 'Тест Пользователь 0';
    const l0 = await api(server, 'POST', '/api/auth/login', { username: name0, password: expected.passwords[name0] });
    assert.equal(l0.body.twoFactorRequired, true);
    const v = await api(server, 'POST', '/api/auth/2fa/verify-login', { tempToken: l0.body.tempToken, code: '123456' });
    assert.equal(v.status, 200);
    // An old session token from the export does NOT work after migration (audit M5) — the person signs in again.
    const sessions = JSON.parse(fs.readFileSync(path.join(dir, 'sessions.json'), 'utf-8'));
    const [token] = Object.entries<any>(sessions).find(([, x]) => x.expiresAt > Date.now())!;
    const me = await api(server, 'GET', '/api/auth/me', undefined, token);
    assert.equal(me.body.user, null, 'a session token from the export is not accepted');
    // The admin flag of the export is not honoured either (audit M4): the account exists, but without administrator rights.
    const adminLogin = await api(server, 'POST', '/api/auth/login', { username: 'Тест Пользователь 1', password: expected.passwords['Тест Пользователь 1'] });
    assert.equal(adminLogin.status, 200);
    assert.notEqual((await api(server, 'GET', '/api/admin/status', undefined, adminLogin.body.token)).status, 200, 'нет прав администратора из экспорта');
    // Wrong password still fails.
    const bad = await api(server, 'POST', '/api/auth/login', { username: name1, password: 'wrong-pass' });
    assert.equal(bad.status, 401);
  } finally {
    await server.stop();
    process.env.VNUCHOK_TEST_BACKEND = prev.b;
  }
});

test('аккаунт, известный только устройству (токен выдан JSON-сервером), восстанавливается в PostgreSQL с тем же id и 2FA', { skip }, async () => {
  const secret = randomSecret();
  const prev = process.env.VNUCHOK_TEST_BACKEND;
  // 1) Old JSON deployment issues a sealed recovery token to the device.
  process.env.VNUCHOK_TEST_BACKEND = 'json';
  const jsonServer = await startServer({ sessionSecret: secret });
  const name = 'Тест Только Устройство';
  const reg = await api(jsonServer, 'POST', '/api/auth/register', { username: name, password: 'device-only-1' });
  const { generateTotpCode } = await import('../../src/utils/twoFactor.ts');
  const setup = await api(jsonServer, 'POST', '/api/auth/2fa/setup', undefined, reg.body.token);
  const enabled = await api(jsonServer, 'POST', '/api/auth/2fa/enable', { code: generateTotpCode(setup.body.secret) }, reg.body.token);
  const deviceToken = enabled.body.recoveryToken as string;
  await jsonServer.stop();
  // 2) The account never reached the new database (e.g. it lived on a lost container).
  const schema = await freshSchema();
  process.env.VNUCHOK_TEST_BACKEND = 'postgres';
  const pgServer = await startServer({ sessionSecret: secret, dataDir: schema });
  try {
    const login = await api(pgServer, 'POST', '/api/auth/login', { username: name, password: 'device-only-1', recoveryToken: deviceToken });
    assert.equal(login.body.twoFactorRequired, true, '2FA is restored together with the account');
    const v = await api(pgServer, 'POST', '/api/auth/2fa/verify-login', { tempToken: login.body.tempToken, code: generateTotpCode(setup.body.secret) });
    assert.equal(v.status, 200);
    assert.equal(v.body.user.id, reg.body.user.id);
    const row = (await pool!.query(`SELECT recovery_method FROM "${schema}".users WHERE id = $1`, [reg.body.user.id])).rows[0];
    assert.equal(row.recovery_method, 'sealed_token');
  } finally {
    await pgServer.stop();
    process.env.VNUCHOK_TEST_BACKEND = prev;
  }
});
