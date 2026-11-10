/**
 * P1.2 · audit H2 and H3: an account that the person deleted must not come back — neither through a
 * repeated JSON → PostgreSQL migration (H2) nor through restoring an older backup (H3).
 * Synthetic data only. Migration tests need TEST_DATABASE_URL; backup/restore tests run on JSON and PostgreSQL.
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
import { LocalDirectoryDestination, type BackupDestination } from '../../server/backup/destinations.ts';
import { createBackup, loadSnapshotForRestore, restoreBackup } from '../../server/backup/runner.ts';
import { appendToDeletionLedger, readDeletionLedger } from '../../server/backup/ledger.ts';
import { BackupError } from '../../server/backup/format.ts';
import { writeSyntheticDataSet } from '../fixtures/syntheticData.ts';
import type { Store, StoredUser } from '../../server/storage/types.ts';

const URL_ = process.env.TEST_DATABASE_URL;
const pgSkip = !URL_ && 'нужен TEST_DATABASE_URL (одноразовая тестовая база PostgreSQL)';
const pool = URL_ ? new pg.Pool({ connectionString: URL_, max: 4 }) : null;
const schemas: string[] = [];
after(async () => {
  if (!pool) return;
  for (const s of schemas) await pool.query(`DROP SCHEMA IF EXISTS "${s}" CASCADE`).catch(() => {});
  await pool.end();
});

const DAY = 86_400_000;
const BASE = Date.UTC(2026, 10, 1);
const sha = (v: string) => crypto.createHash('sha256').update(v, 'utf8').digest('hex');
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const newDest = () => new LocalDirectoryDestination(tmp('vnuchok-del-'), {});

async function freshSchema() {
  const s = `vnuchok_d_${crypto.randomBytes(5).toString('hex')}`;
  schemas.push(s);
  await migrate(pool!, s);
  return s;
}

const user = (n: number): StoredUser => ({
  id: `usr_${1790000000000 + n}_${crypto.randomBytes(4).toString('hex')}`,
  username: `Тест Удаление ${n}`,
  passwordHash: 'ab'.repeat(64),
  salt: 'cd'.repeat(16),
  createdAt: n,
  favorites: [],
});

/** Two accounts with a conversation, a family link, a room and a (consented) health diary each. */
async function populate(store: Store) {
  const a = user(1);
  const b = user(2);
  const c = user(3);
  for (const u of [a, b, c]) assert.equal(await store.createUser(u), 'ok');
  for (const u of [a, b]) {
    await store.upsertConversation({ id: `conv-${u.id}`, userId: u.id, title: 'Разговор', messages: [{ role: 'user', text: 'Тест', timestamp: 1 }], updatedAt: 1 });
    await store.createVideoRoom({ id: `room-${u.id}`, roomCode: 'FAM-VIDEO-111111', title: 'Созвон', hostUsername: u.username, hostUserId: u.id, jitsiRoomName: `VnuchokFamilyCare_${crypto.randomBytes(8).toString('hex')}`, jitsiUrl: 'https://meet.jit.si/x', createdAt: 1 });
    await store.grantHealthDiaryConsent(u.id, { at: 1, version: 'health-diary-v1' });
    await store.putHealthDiaryWithConsent(u.id, { data: { bloodPressure: [{ id: 'bp1', systolic: 120, diastolic: 80, pulse: 70, timestamp: 1 }], medications: [] }, updatedAt: 1 });
  }
  await store.createFamilyLink({
    id: `fam-${a.id}`, inviteCode: 'FAM-AAAAAAAAAAAA', primaryUserId: a.id, primaryUsername: a.username,
    helperUserId: c.id, helperUsername: c.username, status: 'active',
    permissions: { allowAccessibilitySettings: true, allowShareInstructions: true }, sharedInstructions: [], createdAt: 1, updatedAt: 1,
  });
  return { a, b, c };
}

// ======================= H2: migration =======================

test('H2: повторная миграция не возвращает удалённый аккаунт и его данные', { skip: pgSkip }, async () => {
  const schema = await freshSchema();
  const src = tmp('vnuchok-stand-');
  const expected = writeSyntheticDataSet(src, { users: 8 });
  await migrateJsonToPostgres({ sourceDir: src, pool: pool!, schema });
  const store = new PostgresStore(pool!, schema, false);
  const victim = (await store.getUserByUsername('тест пользователь 3'))!;
  assert.ok((await store.listConversations(victim.id)).length >= 1);

  // The person deletes the account (the same call the DELETE /api/auth/account handler makes).
  await store.deleteUserCascade(victim.id, sha(victim.id));

  // The operator re-runs the migration from the same old export (e.g. to merge another copy).
  const again = await migrateJsonToPostgres({ sourceDir: src, pool: pool!, schema });
  assert.equal(await store.getUserById(victim.id), null, 'the deleted account must not come back');
  assert.equal((await store.listConversations(victim.id)).length, 0, 'nor its conversations');
  assert.equal(again.collections.users.reasons.deleted_account, 1);
  assert.ok((again.collections.conversations.reasons.owner_deleted ?? 0) >= 1);
  assert.equal(again.collections.users.inserted, 0);
  assert.equal(expected.validUsers - 1, (await store.userStats()).total);
});

test('H3: миграция из старого экспорта не возвращает аккаунт, удалённый по журналу, даже если «надгробия» нет ни в экспорте, ни в базе', { skip: pgSkip }, async () => {
  const schemaWith = await freshSchema();
  const schemaWithout = await freshSchema();
  const src = tmp('vnuchok-stand-');
  writeSyntheticDataSet(src, { users: 8 });
  const users = JSON.parse(fs.readFileSync(path.join(src, 'users.json'), 'utf-8'));
  const victim = Object.values<any>(users).find((u) => u.username === 'Тест Пользователь 3');
  fs.writeFileSync(path.join(src, 'account_tombstones.json'), '[]'); // the export knows nothing about the deletion
  // Control: without the journal the old export brings the deleted account back — the gap the journal closes.
  await migrateJsonToPostgres({ sourceDir: src, pool: pool!, schema: schemaWithout });
  assert.ok(await new PostgresStore(pool!, schemaWithout, false).getUserById(victim.id), 'precondition: без журнала аккаунт вернулся');

  const report = await migrateJsonToPostgres({ sourceDir: src, pool: pool!, schema: schemaWith, journalDeletedHashes: new Map([[sha(victim.id), 1234]]) });
  const store = new PostgresStore(pool!, schemaWith, false);
  assert.equal(await store.getUserById(victim.id), null, 'удалённый по журналу аккаунт не вернулся');
  assert.equal((await store.listConversations(victim.id)).length, 0, 'и его данные тоже');
  assert.equal(await store.isTombstoned(sha(victim.id)), true, 'в базу перенесено «надгробие»');
  assert.equal(report.collections.users.reasons.deleted_account, 1);
  assert.ok((await store.userStats()).total >= 7, 'остальные аккаунты перенесены');
});

test('H2: данные удалённого человека не сохраняются в карантине миграции', { skip: pgSkip }, async () => {
  // A partial export: the account record is not in it any more, but its conversations, family links, rooms
  // and the tombstone are. Before the fix those leftovers were quarantined WHOLE as «orphans».
  const schema = await freshSchema();
  const src = tmp('vnuchok-stand-');
  writeSyntheticDataSet(src, { users: 8 });
  const users = JSON.parse(fs.readFileSync(path.join(src, 'users.json'), 'utf-8'));
  const victim = Object.values<any>(users).find((u) => u.username === 'Тест Пользователь 0');
  delete users[victim.id];
  fs.writeFileSync(path.join(src, 'users.json'), JSON.stringify(users));
  fs.writeFileSync(path.join(src, 'account_tombstones.json'), JSON.stringify([{ idHash: sha(victim.id), deletedAt: 1 }]));
  fs.writeFileSync(
    path.join(src, 'health_diaries.json'),
    JSON.stringify({ [victim.id]: { data: { bloodPressure: [{ id: 'bp1', systolic: 188, diastolic: 99, pulse: 70, timestamp: 1, note: 'MARK-DELETED-HEALTH-77391' }], medications: [] }, updatedAt: 1 } })
  );
  const r = await migrateJsonToPostgres({ sourceDir: src, pool: pool!, schema });
  const q = await pool!.query(`SELECT raw::text AS t FROM "${schema}".migration_quarantine`);
  assert.ok(q.rows.every((row) => !row.t.includes(victim.id)), 'nothing of the deleted person is kept in quarantine');
  assert.ok(q.rows.every((row) => !row.t.includes('MARK-DELETED-HEALTH-77391')), 'in particular no health data');
  assert.ok((r.collections.conversations.reasons.owner_deleted ?? 0) >= 1);
  assert.equal(r.collections.healthDiaries.reasons.owner_deleted, 1);
});

test('H2: в экспорте, где аккаунт и его надгробие вместе, аккаунт не переносится', { skip: pgSkip }, async () => {
  const schema = await freshSchema();
  const src = tmp('vnuchok-stand-');
  writeSyntheticDataSet(src, { users: 8 });
  const users = JSON.parse(fs.readFileSync(path.join(src, 'users.json'), 'utf-8'));
  const target = Object.values<any>(users).find((u) => u.username === 'Тест Пользователь 5');
  fs.writeFileSync(path.join(src, 'account_tombstones.json'), JSON.stringify([{ idHash: sha(target.id), deletedAt: 1 }]));
  const r = await migrateJsonToPostgres({ sourceDir: src, pool: pool!, schema });
  assert.equal(r.collections.users.reasons.deleted_account, 1);
  assert.equal((await pool!.query(`SELECT count(*)::int AS n FROM "${schema}".users WHERE id = $1`, [target.id])).rows[0].n, 0);
  assert.equal((await pool!.query(`SELECT count(*)::int AS n FROM "${schema}".account_tombstones WHERE id_hash = $1`, [sha(target.id)])).rows[0].n, 1);
});

test('H2: при удалении аккаунта удаляются и его старые записи в карантине миграции', { skip: pgSkip }, async () => {
  const schema = await freshSchema();
  const src = tmp('vnuchok-stand-');
  writeSyntheticDataSet(src, { users: 8 });
  await migrateJsonToPostgres({ sourceDir: src, pool: pool!, schema });
  const store = new PostgresStore(pool!, schema, false);
  const u = (await store.getUserByUsername('тест пользователь 2'))!;
  // A conflicting second copy of this account was quarantined during a later migration run.
  const dir2 = tmp('vnuchok-stand2-');
  const users = JSON.parse(fs.readFileSync(path.join(src, 'users.json'), 'utf-8'));
  users[u.id] = { ...users[u.id], passwordHash: 'a'.repeat(128) };
  fs.writeFileSync(path.join(dir2, 'users.json'), JSON.stringify({ [u.id]: users[u.id] }));
  await migrateJsonToPostgres({ sourceDir: dir2, pool: pool!, schema });
  const before = await pool!.query(`SELECT count(*)::int AS n FROM "${schema}".migration_quarantine WHERE raw->>'id' = $1`, [u.id]);
  assert.equal(before.rows[0].n, 1, 'the conflicting copy is in quarantine');
  await store.deleteUserCascade(u.id, sha(u.id));
  const after_ = await pool!.query(`SELECT count(*)::int AS n FROM "${schema}".migration_quarantine WHERE raw->>'id' = $1`, [u.id]);
  assert.equal(after_.rows[0].n, 0, 'deleting the account also removes its quarantined copies');
});

// ======================= H3: backups =======================

type Factory = () => Promise<Store>;
const backends: Array<[string, Factory, string | false]> = [
  ['JSON', async () => new JsonStore(tmp('vnuchok-data-')), false],
  [
    'PostgreSQL',
    async () => new PostgresStore(pool!, await freshSchema(), false),
    pgSkip,
  ],
];

for (const [name, make, skip] of backends) {
  test(`H3 [${name}]: восстановление из копии, снятой до удаления, не возвращает удалённый аккаунт`, { skip }, async () => {
    const key = crypto.randomBytes(32);
    const dest = newDest();
    const live = await make();
    const { a, b, c } = await populate(live);

    const before = await createBackup(live, dest, key, { retention: 5, now: BASE }); // contains A
    assert.equal(before.counts.users, 3);

    await live.deleteUserCascade(a.id, sha(a.id)); // A deletes the account
    const afterDelete = await createBackup(live, dest, key, { retention: 5, now: BASE + DAY }); // the ledger learns about it
    assert.equal(afterDelete.counts.users, 2);
    const ledger = await readDeletionLedger(dest, key);
    assert.ok(ledger.has(sha(a.id)));

    // Disaster: the newest copy is unusable, the operator restores the OLDER copy that still contains A.
    const target = await make();
    const prepared = await loadSnapshotForRestore(dest, key, before.name);
    assert.equal(prepared.removedByLedger.users, 1);
    const restored = await restoreBackup(target, prepared.snapshot);
    assert.equal(restored.comparison.ok, true, restored.comparison.problems.join('; '));

    assert.equal(await target.getUserById(a.id), null, 'the deleted account is not restored');
    assert.equal((await target.listConversations(a.id)).length, 0);
    assert.equal(await target.getHealthDiary(a.id), null, "nor the deleted person's health diary");
    assert.equal((await target.listFamilyLinksForUser(c.id)).length, 0, 'nor the family link that belonged to it');
    assert.equal((await target.listVideoRoomsByHosts([a.id], 10)).length, 0);
    // The others are fully there, and the deletion is remembered by the restored database.
    assert.ok(await target.getUserById(b.id));
    assert.equal((await target.listConversations(b.id)).length, 1);
    assert.equal((await target.getHealthDiary(b.id))?.data.bloodPressure.length, 1);
    assert.equal(await target.isTombstoned(sha(a.id)), true, 'recovery tokens of the deleted account stay refused');
  });

  test(`H3 [${name}]: обращения удалённого человека восстанавливаются без привязки к нему (как и в рабочей базе)`, { skip }, async () => {
    const key = crypto.randomBytes(32);
    const dest = newDest();
    const live = await make();
    const { a } = await populate(live);
    await live.ensureSuggestionsSeeded([]);
    await live.createSuggestion(
      { id: `sug_${Date.now()}_x`, category: 'bug', title: 'Тестовая ошибка', description: 'описание', authorName: a.username, userId: a.id, isPrivateTicket: true, status: 'new', createdAt: 5 },
      { maxTotal: 100, maxPerUser: 10, maxAnonymous: 10 }
    );
    const before = await createBackup(live, dest, key, { retention: 5, now: BASE });
    await live.deleteUserCascade(a.id, sha(a.id));
    await createBackup(live, dest, key, { retention: 5, now: BASE + DAY });
    const target = await make();
    const prepared = await loadSnapshotForRestore(dest, key, before.name);
    // Must not fail on a reference to the removed account (PostgreSQL has a foreign key there).
    await restoreBackup(target, prepared.snapshot);
    const tickets = await target.listSuggestions();
    assert.equal(tickets.filter((t) => t.userId === a.id).length, 0);
  });
}

test('H3: журнал удалений дописывается и не теряет записи; подмена и чужой ключ обнаруживаются', async () => {
  const dest = newDest();
  const key = crypto.randomBytes(32);
  assert.equal((await readDeletionLedger(dest, key)).size, 0);
  assert.equal(await appendToDeletionLedger(dest, key, [{ idHash: sha('a'), deletedAt: 1 }, { idHash: sha('b'), deletedAt: 2 }], BASE), 2);
  assert.equal(await appendToDeletionLedger(dest, key, [{ idHash: sha('b'), deletedAt: 2 }], BASE + 1000), 0, 'nothing new → nothing written');
  assert.equal(await appendToDeletionLedger(dest, key, [{ idHash: sha('c'), deletedAt: 3 }], BASE + 2000), 1);
  assert.deepEqual([...(await readDeletionLedger(dest, key)).keys()].sort(), [sha('a'), sha('b'), sha('c')].sort());
  // Objects are only ever added: the earlier ones are untouched.
  assert.equal((await dest.list()).filter((o) => o.name.endsWith('.vndl')).length, 2);

  await assert.rejects(readDeletionLedger(dest, crypto.randomBytes(32)), (e: any) => e instanceof BackupError && e.code === 'ledger_integrity');
  const f = (await dest.list()).find((o) => o.name.endsWith('.vndl'))!;
  const p = path.join((dest as LocalDirectoryDestination).dir, f.name);
  const buf = fs.readFileSync(p);
  buf[buf.length - 3] ^= 0xff;
  fs.writeFileSync(p, buf);
  await assert.rejects(readDeletionLedger(dest, key), (e: any) => e instanceof BackupError && e.code === 'ledger_integrity');
});

test('H3: в журнале и в журнальных объектах нет идентификаторов и персональных данных в открытом виде', async () => {
  const dest = newDest();
  const key = crypto.randomBytes(32);
  const id = 'usr_1790000000000_deadbeef';
  await appendToDeletionLedger(dest, key, [{ idHash: sha(id), deletedAt: 1 }], BASE);
  const f = (await dest.list()).find((o) => o.name.endsWith('.vndl'))!;
  const raw = fs.readFileSync(path.join((dest as LocalDirectoryDestination).dir, f.name));
  assert.ok(!raw.includes(Buffer.from(id)) && !raw.includes(Buffer.from(sha(id))));
});

test('H3: создание копии обновляет журнал; сбой журнала не ломает копию, но попадает в предупреждения', async () => {
  const key = crypto.randomBytes(32);
  const inner = newDest();
  const live = new JsonStore(tmp('vnuchok-data-'));
  const u = user(9);
  await live.createUser(u);
  await live.deleteUserCascade(u.id, sha(u.id));
  const ok = await createBackup(live, inner, key, { retention: 3, now: BASE });
  assert.ok(!ok.warnings.includes('deletion_ledger_sync_failed'));
  assert.ok((await readDeletionLedger(inner, key)).has(sha(u.id)));

  const failing: BackupDestination = {
    describe: () => inner.describe(),
    get: (n) => inner.get(n),
    list: () => inner.list(),
    remove: (n) => inner.remove(n),
    put: async (n, d) => {
      if (n.endsWith('.vndl')) throw new Error('ledger storage unavailable');
      return inner.put(n, d);
    },
  };
  const live2 = new JsonStore(tmp('vnuchok-data-'));
  const u2 = user(10);
  await live2.createUser(u2);
  await live2.deleteUserCascade(u2.id, sha(u2.id));
  const warned = await createBackup(live2, failing, key, { retention: 3, now: BASE + DAY });
  assert.ok(warned.warnings.includes('deletion_ledger_sync_failed'));
  assert.ok(warned.name.endsWith('.vnbk'), 'the backup itself was still made');
});
