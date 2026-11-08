/**
 * Encrypted backups: create → read-back verification → verify → test-restore → restore.
 * JSON store tests always run; PostgreSQL ones need TEST_DATABASE_URL (a disposable test database).
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { JsonStore } from '../../server/storage/jsonStore.ts';
import { PostgresStore } from '../../server/storage/postgresStore.ts';
import { migrate } from '../../server/storage/migrator.ts';
import { migrateJsonToPostgres } from '../../server/storage/jsonMigration.ts';
import { LocalDirectoryDestination } from '../../server/backup/destinations.ts';
import { createBackup, restoreBackup, testRestore, verifyBackup } from '../../server/backup/runner.ts';
import { decryptBackup, BackupError } from '../../server/backup/format.ts';
import { loadBackupConfig } from '../../server/backup/config.ts';
import { writeSyntheticDataSet } from '../fixtures/syntheticData.ts';
import { startServer, api, randomSecret } from '../security/harness.ts';

const URL_ = process.env.TEST_DATABASE_URL;
const pgSkip = !URL_ && 'нужен TEST_DATABASE_URL (одноразовая тестовая база PostgreSQL)';
const pool = URL_ ? new pg.Pool({ connectionString: URL_, max: 4 }) : null;
const schemas: string[] = [];
after(async () => {
  if (!pool) return;
  for (const s of schemas) await pool.query(`DROP SCHEMA IF EXISTS "${s}" CASCADE`).catch(() => {});
  await pool.end();
});

const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const key = () => crypto.randomBytes(32);
const backupDir = () => new LocalDirectoryDestination(tmp('vnuchok-backups-'), {});

function jsonStoreWithData() {
  const dir = tmp('vnuchok-data-');
  const expected = writeSyntheticDataSet(dir, { users: 8 });
  // Keep only well-formed records so the JSON store looks like a healthy deployment.
  const users = JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf-8'));
  for (const [k, v] of Object.entries<any>(users)) if (typeof v !== 'object' || v.id !== k || !/^[0-9a-f]{128}$/.test(v.passwordHash) || /^\s/.test(v.username)) delete users[k];
  fs.writeFileSync(path.join(dir, 'users.json'), JSON.stringify(users));
  // …and drop the deliberately orphaned records of the migration stand.
  const ok = (id: unknown) => typeof id === 'string' && Boolean(users[id]);
  const rw = (f: string, fn: (v: any) => any) =>
    fs.writeFileSync(path.join(dir, f), JSON.stringify(fn(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8')))));
  rw('sessions.json', (m) => Object.fromEntries(Object.entries<any>(m).filter(([, x]) => ok(x.userId))));
  rw('conversations.json', (a) => a.filter((c: any) => ok(c.userId)));
  rw('family.json', (a) => a.filter((l: any) => ok(l.primaryUserId) && (!l.helperUserId || ok(l.helperUserId))));
  rw('video_rooms.json', (a) => a.filter((r: any) => !r.hostUserId || ok(r.hostUserId)));
  return { dir, store: new JsonStore(dir), expected };
}

test('несогласованное хранилище всё равно копируется, а проблемы попадают в предупреждения', async () => {
  const dir = tmp('vnuchok-data-');
  writeSyntheticDataSet(dir, { users: 6 });
  const users = JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf-8'));
  for (const [k, v] of Object.entries<any>(users)) if (typeof v !== 'object') delete users[k];
  fs.writeFileSync(path.join(dir, 'users.json'), JSON.stringify(users));
  const r = await createBackup(new JsonStore(dir), backupDir(), key());
  assert.ok(r.warnings.some((w) => w.includes('missing user')));
  assert.ok(r.warnings.includes('duplicate username'));
});

test('копия JSON-хранилища: шифруется, проверяется после записи, сопровождается .sha256', async () => {
  const { store, dir } = jsonStoreWithData();
  const dest = backupDir();
  const k = key();
  const r = await createBackup(store, dest, k, { retention: 5 });
  assert.match(r.name, /^vnuchok-backup-\d{8}T\d{6}Z-[0-9a-f]{6}\.vnbk$/);
  const file = fs.readFileSync(path.join(dest.dir, r.name));
  // No readable personal data or hashes inside the archive.
  const asText = file.toString('latin1');
  assert.ok(!asText.includes('Тест') && !file.includes(Buffer.from('Тест Пользователь')));
  const users = JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf-8'));
  const someHash = Object.values<any>(users)[0].passwordHash;
  assert.ok(!asText.includes(someHash));
  assert.equal(fs.statSync(path.join(dest.dir, r.name)).mode & 0o777, 0o600);
  const sidecar = fs.readFileSync(path.join(dest.dir, `${r.name}.sha256`), 'utf-8');
  assert.ok(sidecar.startsWith(r.sha256));
  const v = await verifyBackup(dest, r.name, k);
  assert.equal(v.validation.ok, true, v.validation.problems.join('; '));
  assert.equal(v.checksumFileMatches, true);
});

test('неверный ключ и изменённый файл обнаруживаются', async () => {
  const { store } = jsonStoreWithData();
  const dest = backupDir();
  const k = key();
  const r = await createBackup(store, dest, k);
  await assert.rejects(verifyBackup(dest, r.name, key()), (e: any) => e instanceof BackupError && e.code === 'wrong_key');
  // Flip one byte in the encrypted body → integrity failure (checksum sidecar and GCM tag).
  const full = path.join(dest.dir, r.name);
  const buf = fs.readFileSync(full);
  buf[buf.length - 10] ^= 0xff;
  fs.writeFileSync(full, buf);
  await assert.rejects(verifyBackup(dest, r.name, k), (e: any) => e instanceof BackupError && e.code === 'integrity');
  // Even without the sidecar, decryption detects the change.
  assert.throws(() => decryptBackup(buf, k), (e: any) => e.code === 'integrity');
});

test('хранение N последних копий (ротация)', async () => {
  const { store } = jsonStoreWithData();
  const dest = backupDir();
  const k = key();
  for (let i = 0; i < 4; i++) {
    await createBackup(store, dest, k, { retention: 2 });
    await new Promise((r) => setTimeout(r, 1100)); // names carry a per-second timestamp
  }
  const left = (await dest.list()).filter((o) => o.name.endsWith('.vnbk'));
  assert.equal(left.length, 2);
  assert.equal((await dest.list()).filter((o) => o.name.endsWith('.sha256')).length, 2);
});

test('тестовое восстановление JSON во временный каталог и восстановление только в пустое хранилище', async () => {
  const { store } = jsonStoreWithData();
  const dest = backupDir();
  const k = key();
  const r = await createBackup(store, dest, k);
  const v = await verifyBackup(dest, r.name, k);
  const t = await testRestore(v.snapshot);
  assert.equal(t.ok, true, t.problems.join('; '));
  // Restoring over existing data is refused.
  await assert.rejects(restoreBackup(store, v.snapshot), /не пустое/);
  // Into an empty store it works and the content matches.
  const emptyDir = tmp('vnuchok-empty-');
  const target = new JsonStore(emptyDir);
  const res = await restoreBackup(target, v.snapshot);
  assert.equal(res.comparison.ok, true, res.comparison.problems.join('; '));
  assert.equal(res.report.imported.users, v.snapshot.users.length);
});

test('отдельное хранилище: каталог копий не может быть внутри данных или на том же диске', () => {
  const data = tmp('vnuchok-data-');
  fs.mkdirSync(path.join(data, 'backups'));
  assert.throws(() => new LocalDirectoryDestination(path.join(data, 'backups'), { protectedDirs: [data] }), (e: any) => e.code === 'backup_dir_overlaps_data');
  assert.throws(() => new LocalDirectoryDestination(tmp('vnuchok-other-'), { protectedDirs: [data] }), (e: any) => e.code === 'backup_same_disk');
  assert.throws(() => new LocalDirectoryDestination(path.join(os.tmpdir(), 'нет-такого-каталога-' + Date.now())), (e: any) => e.code === 'backup_dir_missing');
  // Without an encryption key nothing is created.
  assert.throws(() => loadBackupConfig({ BACKUP_TARGET: 'dir', BACKUP_DIR: tmp('x-') } as any), (e: any) => e.code === 'no_key');
  assert.throws(() => loadBackupConfig({ BACKUP_TARGET: 'dir', BACKUP_DIR: tmp('x-'), BACKUP_ENCRYPTION_KEY: 'short' } as any), (e: any) => e.code === 'bad_key');
});

test('PostgreSQL: копия → тестовое восстановление во временную схему → восстановление в пустую схему → вход работает', { skip: pgSkip }, async () => {
  const schema = `vnuchok_b_${crypto.randomBytes(5).toString('hex')}`;
  const target = `vnuchok_b_${crypto.randomBytes(5).toString('hex')}`;
  schemas.push(schema, target);
  await migrate(pool!, schema);
  await migrate(pool!, target);
  const src = tmp('vnuchok-stand-');
  const expected = writeSyntheticDataSet(src, { users: 7 });
  await migrateJsonToPostgres({ sourceDir: src, pool: pool!, schema });
  const store = new PostgresStore(pool!, schema, false);
  await store.putHealthDiary(Object.keys(JSON.parse(fs.readFileSync(path.join(src, 'users.json'), 'utf-8')))[1], {
    data: { bloodPressure: [{ id: 'bp1', systolic: 120, diastolic: 80, pulse: 70, dateLabel: 'сегодня', timestamp: 1 }], medications: [] },
    updatedAt: Date.now(),
  });

  const dest = backupDir();
  const k = key();
  const r = await createBackup(store, dest, k);
  assert.equal(r.counts.users, expected.validUsers);
  assert.equal(r.counts.healthDiaries, 1);
  const v = await verifyBackup(dest, r.name, k);
  assert.equal(v.validation.ok, true, v.validation.problems.join('; '));

  const t = await testRestore(v.snapshot, { pgStore: store });
  assert.equal(t.ok, true, t.problems.join('; '));
  const leftover = await pool!.query(`SELECT count(*)::int AS n FROM information_schema.schemata WHERE schema_name LIKE 'vnuchok_restore_test_%'`);
  assert.equal(leftover.rows[0].n, 0, 'temporary schema is removed');

  const targetStore = new PostgresStore(pool!, target, false);
  const res = await restoreBackup(targetStore, v.snapshot);
  assert.equal(res.comparison.ok, true, res.comparison.problems.join('; '));
  await assert.rejects(restoreBackup(targetStore, v.snapshot), /не пустое/);

  // The restored database serves sign-ins with the original passwords.
  const prev = process.env.VNUCHOK_TEST_BACKEND;
  process.env.VNUCHOK_TEST_BACKEND = 'postgres';
  const server = await startServer({ sessionSecret: randomSecret(), dataDir: target });
  try {
    const name = 'Тест Пользователь 3';
    const login = await api(server, 'POST', '/api/auth/login', { username: name, password: expected.passwords[name] });
    assert.equal(login.status, 200);
  } finally {
    await server.stop();
    process.env.VNUCHOK_TEST_BACKEND = prev;
  }
});
