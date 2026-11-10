/**
 * Release 1.1 · P1.2 closure · audit H3: the write-ahead deletion journal.
 *
 * What must hold (decision D-08, «fail closed»):
 *  - the deletion / consent withdrawal is written to the journal and read back BEFORE the database is touched;
 *    when the journal is down nothing is deleted;
 *  - a crash between the journal and the database is finished by the reconciler, repeatedly and safely;
 *  - restoring an OLDER backup never brings back a deleted account, a withdrawn consent or its diary — even when
 *    no backup run has happened since the deletion;
 *  - a new consent is a new decision and never exposes data written before the withdrawal;
 *  - the journal has its own key: it is not readable with the backup key and a shared key is refused.
 * Synthetic data only. Runs on JSON; the same scenarios run on PostgreSQL when TEST_DATABASE_URL is set.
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
import { LocalDirectoryDestination, type BackupDestination } from '../../server/backup/destinations.ts';
import { createBackup, loadSnapshotForRestore, restoreBackup, applyConsentRevocations } from '../../server/backup/runner.ts';
import { readLedger, recordLedgerEvent, readDeletionLedger, appendToDeletionLedger } from '../../server/backup/ledger.ts';
import { BackupError } from '../../server/backup/format.ts';
import { DeletionJournal, JournalUnavailableError, loadDeletionJournal } from '../../server/deletion/journal.ts';
import { deleteAccount, revokeHealthConsent, reconcileJournal } from '../../server/deletion/lifecycle.ts';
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
const T0 = Date.UTC(2026, 10, 1);
const sha = (v: string) => crypto.createHash('sha256').update(v, 'utf8').digest('hex');
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const newDest = (p = 'vnuchok-jr-') => new LocalDirectoryDestination(tmp(p), {});

const user = (n: number): StoredUser => ({
  id: `usr_${1790000000000 + n}_${crypto.randomBytes(4).toString('hex')}`,
  username: `Тест Журнал ${n}`,
  passwordHash: 'ab'.repeat(64),
  salt: 'cd'.repeat(16),
  createdAt: n,
  favorites: [],
});

const diary = (updatedAt: number) => ({
  data: { bloodPressure: [{ id: `bp-${updatedAt}`, systolic: 120, diastolic: 80, pulse: 70, timestamp: updatedAt }], medications: [] },
  updatedAt,
});

async function freshSchema() {
  const s = `vnuchok_j_${crypto.randomBytes(5).toString('hex')}`;
  schemas.push(s);
  await migrate(pool!, s);
  return s;
}

/** A journal on its own directory with its OWN key, plus a handle to break it. */
function makeJournal() {
  const dir = tmp('vnuchok-journal-');
  const key = crypto.randomBytes(32);
  const inner = new LocalDirectoryDestination(dir, {});
  const state = { failPut: false, failGet: false, failRemove: false };
  const dest: BackupDestination = {
    describe: () => inner.describe(),
    list: () => inner.list(),
    get: async (n) => {
      if (state.failGet && n.endsWith('.vndl')) throw new Error('storage unavailable');
      return inner.get(n);
    },
    put: async (n, d) => {
      if (state.failPut) throw new Error('storage unavailable');
      return inner.put(n, d);
    },
    remove: async (n) => {
      if (state.failRemove) throw new Error('storage unavailable');
      return inner.remove(n);
    },
  };
  return { journal: new DeletionJournal(dest, key), key, dir, dest, inner, state };
}

const backends: Array<{ name: string; skip: string | false; make: () => Promise<Store> }> = [
  { name: 'json', skip: false, make: async () => new JsonStore(tmp('vnuchok-data-')) },
  { name: 'postgres', skip: pgSkip as string | false, make: async () => new PostgresStore(pool!, await freshSchema(), false) },
];

/** Account with a conversation, a room and a consented diary — everything a deletion must take away. */
async function populate(store: Store, n: number) {
  const u = user(n);
  assert.equal(await store.createUser(u), 'ok');
  await store.upsertConversation({ id: `conv-${u.id}`, userId: u.id, title: 'Разговор', messages: [{ role: 'user', text: 'Тест', timestamp: 1 }], updatedAt: 1 });
  await store.createVideoRoom({ id: `room-${u.id}`, roomCode: `FAM-VIDEO-${100000 + n}`, title: 'Созвон', hostUsername: u.username, hostUserId: u.id, jitsiRoomName: `VnuchokFamilyCare_${crypto.randomBytes(8).toString('hex')}`, jitsiUrl: 'https://meet.jit.si/x', createdAt: 1 });
  await store.grantHealthDiaryConsent(u.id, { at: T0, version: 'health-diary-v1' });
  assert.equal(await store.putHealthDiaryWithConsent(u.id, diary(T0 + 1000)), 'ok');
  return u;
}

// ============================ the ledger format and the key ============================

test('H3 журнал: событие записывается отдельным объектом и читается обратно; версия 1 (копии) по-прежнему читается', async () => {
  const { journal, key, dest } = makeJournal();
  await journal.record({ kind: 'account_deleted', idHash: sha('a'), at: T0 });
  await journal.record({ kind: 'health_consent_revoked', idHash: sha('b'), at: T0 + 5 });
  await journal.record({ kind: 'health_consent_revoked', idHash: sha('b'), at: T0 + 9 });
  const state = await journal.read();
  assert.deepEqual([...state.deleted], [[sha('a'), T0]]);
  assert.deepEqual([...state.revoked], [[sha('b'), T0 + 9]], 'the LATEST withdrawal counts');
  assert.equal((await dest.list()).filter((o) => o.name.endsWith('.vndl')).length, 3, 'one new object per event, nothing rewritten');

  // The older format written by the backup run is still understood and merges into the same view.
  await appendToDeletionLedger(dest, key, [{ idHash: sha('c'), deletedAt: T0 + 1 }], T0 + 2);
  const merged = await readLedger(dest, key);
  assert.equal(merged.deleted.get(sha('c')), T0 + 1);
  assert.equal(merged.deleted.size, 2);
});

test('H3 журнал: чужой ключ, подмена, обрезка и неизвестный тип записи — отказ, а не молчаливый пропуск', async () => {
  const { journal, key, dest, inner, dir } = makeJournal();
  await journal.record({ kind: 'account_deleted', idHash: sha('a'), at: T0 });
  await assert.rejects(readLedger(dest, crypto.randomBytes(32)), (e: any) => e instanceof BackupError && e.code === 'ledger_integrity');

  const file = (await inner.list()).find((o) => o.name.endsWith('.vndl'))!;
  const p = path.join(dir, file.name);
  const good = fs.readFileSync(p);

  const flipped = Buffer.from(good);
  flipped[flipped.length - 2] ^= 0x01;
  fs.writeFileSync(p, flipped);
  await assert.rejects(readLedger(dest, key), (e: any) => e.code === 'ledger_integrity', 'a changed byte is detected');

  fs.writeFileSync(p, good.subarray(0, good.length - 10));
  await assert.rejects(readLedger(dest, key), (e: any) => e.code === 'ledger_integrity', 'a truncated object is detected');

  // The version byte is authenticated: turning v2 into v1 breaks decryption instead of changing the meaning.
  const downgraded = Buffer.from(good);
  downgraded[4] = 1;
  fs.writeFileSync(p, downgraded);
  await assert.rejects(readLedger(dest, key), (e: any) => e.code === 'ledger_integrity', 'a downgraded version is detected');

  fs.writeFileSync(p, good);
  assert.equal((await readLedger(dest, key)).deleted.size, 1, 'the untouched object reads fine again');
});

test('H3 журнал: запись неизвестного типа от более новой версии останавливает чтение (иначе можно воскресить данные)', async () => {
  const { key, dest } = makeJournal();
  // Hand-made authenticated v2 object with a kind this program does not know.
  const header = Buffer.concat([Buffer.from('VNDL', 'ascii'), Buffer.from([2])]);
  const iv = crypto.randomBytes(12);
  const sub = Buffer.from(crypto.hkdfSync('sha256', key, Buffer.from('vnuchok'), Buffer.from('deletion-ledger/v2'), 32));
  const c = crypto.createCipheriv('aes-256-gcm', sub, iv);
  c.setAAD(header);
  const body = Buffer.concat([c.update(JSON.stringify({ format: 'vnuchok-deletion-ledger', version: 2, createdAt: 1, entries: [{ kind: 'something_new', idHash: sha('x'), at: 1 }] }), 'utf8'), c.final()]);
  await dest.put('vnuchok-deletions-20261101T000000Z-aaaaaa.vndl', Buffer.concat([header, iv, c.getAuthTag(), body]));
  await assert.rejects(readLedger(dest, key), (e: any) => e instanceof BackupError && e.code === 'ledger_unknown_event');
});

test('H3 журнал: в объектах нет открытых идентификаторов и хэшей', async () => {
  const { journal, dir } = makeJournal();
  const id = 'usr_1790000000000_deadbeef';
  await journal.record({ kind: 'account_deleted', idHash: sha(id), at: T0 });
  for (const f of fs.readdirSync(dir)) {
    const raw = fs.readFileSync(path.join(dir, f));
    assert.ok(!raw.includes(Buffer.from(id)) && !raw.includes(Buffer.from(sha(id))) && !raw.includes(Buffer.from('account_deleted')));
  }
});

test('H3 журнал: ключ журнала независим от ключа копий — копиями журнал не прочитать, одинаковые ключи запрещены', async () => {
  const { journal, dest } = makeJournal();
  await journal.record({ kind: 'account_deleted', idHash: sha('a'), at: T0 });
  const backupKey = crypto.randomBytes(32);
  await assert.rejects(readLedger(dest, backupKey), (e: any) => e.code === 'ledger_integrity');

  const dir = tmp('vnuchok-journal-cfg-');
  const key = crypto.randomBytes(32).toString('hex');
  const base = { DELETION_LEDGER_TARGET: 'dir', DELETION_LEDGER_DIR: dir, BACKUP_ALLOW_SAME_DISK: '1' };
  assert.throws(() => loadDeletionJournal({ ...base, DELETION_LEDGER_KEY: key, BACKUP_ENCRYPTION_KEY: key }), (e: any) => e.code === 'ledger_key_shared');
  assert.equal(loadDeletionJournal({ ...base, DELETION_LEDGER_KEY: key, BACKUP_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex') }).mode, 'enabled');
  // Half-configured is an error, never a silent downgrade.
  assert.throws(() => loadDeletionJournal({ DELETION_LEDGER_TARGET: 'dir', DELETION_LEDGER_DIR: dir }), (e: any) => e.code === 'no_key');
  assert.throws(() => loadDeletionJournal({ DELETION_LEDGER_KEY: key }), (e: any) => e.code === 'no_target');
  assert.throws(() => loadDeletionJournal({ DELETION_LEDGER_KEY: 'short', DELETION_LEDGER_TARGET: 'dir', DELETION_LEDGER_DIR: dir }), (e: any) => e.code === 'bad_key');
  // Nothing configured at all is «disabled» — and it is the caller's policy that decides if that is acceptable.
  assert.deepEqual(loadDeletionJournal({}), { mode: 'disabled', reason: 'not_configured' });
  assert.deepEqual(loadDeletionJournal({ VNUCHOK_ALLOW_NO_DELETION_LEDGER: '1' }), { mode: 'disabled', reason: 'explicitly_allowed' });
});

test('H3 журнал: в одном S3-бакете префикс журнала не может пересекаться с префиксом копий', () => {
  const base = {
    DELETION_LEDGER_KEY: crypto.randomBytes(32).toString('hex'),
    DELETION_LEDGER_TARGET: 's3',
    DELETION_LEDGER_S3_ENDPOINT: 'https://s3.example.test',
    DELETION_LEDGER_S3_REGION: 'ru-central1',
    DELETION_LEDGER_S3_BUCKET: 'bucket',
    DELETION_LEDGER_S3_ACCESS_KEY_ID: 'id',
    DELETION_LEDGER_S3_SECRET_ACCESS_KEY: 'secret',
    BACKUP_TARGET: 's3',
    BACKUP_S3_ENDPOINT: 'https://s3.example.test',
    BACKUP_S3_BUCKET: 'bucket',
  };
  assert.throws(() => loadDeletionJournal({ ...base, DELETION_LEDGER_S3_PREFIX: 'vnuchok-backups/ledger/' }), (e: any) => e.code === 'ledger_prefix_overlap');
  assert.throws(() => loadDeletionJournal({ ...base, DELETION_LEDGER_S3_PREFIX: 'vnuchok-backups/' }), (e: any) => e.code === 'ledger_prefix_overlap');
  assert.equal(loadDeletionJournal({ ...base, DELETION_LEDGER_S3_PREFIX: 'vnuchok-deletion-ledger/' }).mode, 'enabled');
});

// ============================ write-ahead + crash recovery, on every backend ============================

for (const { name, skip, make } of backends) {
  test(`H3 [${name}]: удаление сначала в журнал, потом в базу; повтор безопасен`, { skip }, async () => {
    const store = await make();
    const { journal } = makeJournal();
    const u = await populate(store, 1);
    assert.equal(await deleteAccount(store, journal, u.id, T0 + 10), 'deleted');
    assert.equal(await store.getUserById(u.id), null);
    assert.equal(await store.isTombstoned(sha(u.id)), true);
    assert.equal((await journal.read()).deleted.get(sha(u.id)), T0 + 10);
    assert.equal(await store.getHealthDiary(u.id), null);
    // A repeated request (double click, retry after a timeout) is harmless and does not throw.
    assert.equal(await deleteAccount(store, journal, u.id, T0 + 20), 'not_found');
    assert.equal((await journal.read()).deleted.get(sha(u.id)), T0 + 10, 'the earliest time wins');
  });

  test(`H3 [${name}]: журнал недоступен — отказ закрытым способом, НИЧЕГО не удалено`, { skip }, async () => {
    const store = await make();
    const j = makeJournal();
    const u = await populate(store, 2);
    j.state.failPut = true;
    await assert.rejects(deleteAccount(store, j.journal, u.id), (e: any) => e instanceof JournalUnavailableError);
    await assert.rejects(revokeHealthConsent(store, j.journal, u.id), (e: any) => e instanceof JournalUnavailableError);
    const still = await store.getUserById(u.id);
    assert.ok(still, 'the account is intact');
    assert.ok(still!.healthDiaryConsent, 'the consent is intact');
    assert.ok(await store.getHealthDiary(u.id), 'the diary is intact');
    assert.equal((await store.listConversations(u.id)).length, 1);
    assert.equal(await store.isTombstoned(sha(u.id)), false, 'no half-made tombstone');
    // Once the journal is back the same request goes through.
    j.state.failPut = false;
    assert.equal(await deleteAccount(store, j.journal, u.id), 'deleted');
  });

  test(`H3 [${name}]: запись попала в журнал, но прочитать её обратно нельзя — это тоже отказ, и непроверенный объект убирается`, { skip }, async () => {
    const store = await make();
    const j = makeJournal();
    const u = await populate(store, 3);
    j.state.failGet = true;
    await assert.rejects(deleteAccount(store, j.journal, u.id), (e: any) => e instanceof JournalUnavailableError);
    assert.ok(await store.getUserById(u.id));
    j.state.failGet = false;
    assert.equal((await j.inner.list()).filter((o) => o.name.endsWith('.vndl')).length, 0, 'no unconfirmed object is left behind');
  });

  test(`H3 [${name}]: сбой между журналом и базой — сверка завершает удаление; повторная сверка ничего не меняет`, { skip }, async () => {
    const store = await make();
    const { journal } = makeJournal();
    const u = await populate(store, 4);
    const bystander = await populate(store, 5);
    // The process dies after the journal write and before the database step.
    const crashing = Object.create(store) as Store;
    crashing.deleteUserCascade = async () => {
      throw new Error('process died');
    };
    await assert.rejects(deleteAccount(crashing, journal, u.id), /process died/);
    assert.ok(await store.getUserById(u.id), 'the account is still there: the database step never ran');

    const report = await reconcileJournal(store, journal);
    assert.equal(report.ok, true);
    assert.equal(report.accountsDeleted, 1);
    assert.equal(await store.getUserById(u.id), null);
    assert.equal(await store.isTombstoned(sha(u.id)), true);
    assert.equal((await store.listConversations(u.id)).length, 0);
    assert.ok(await store.getUserById(bystander.id), 'other people are untouched');
    assert.ok(await store.getHealthDiary(bystander.id));

    const again = await reconcileJournal(store, journal);
    assert.deepEqual([again.accountsDeleted, again.leftoversRemoved, again.tombstonesAdded, again.consentsRevoked], [0, 0, 0, 0], 'idempotent');
  });

  test(`H3 [${name}]: аккаунт, воскрешённый восстановлением без журнала, удаляется сверкой при следующем запуске`, { skip }, async () => {
    const live = await make();
    const { journal } = makeJournal();
    const dest = newDest();
    const key = crypto.randomBytes(32);
    const u = await populate(live, 6);
    const backup = await createBackup(live, dest, key, { retention: 5, now: T0 });
    await deleteAccount(live, journal, u.id, T0 + DAY);
    // An operator restores the old backup into a fresh database but forgets the ledger (skipLedger).
    const fresh = await make();
    const prepared = await loadSnapshotForRestore(dest, key, backup.name, { skipLedger: true });
    await restoreBackup(fresh, prepared.snapshot);
    assert.ok(await fresh.getUserById(u.id), 'precondition: the careless restore did bring the account back');
    const report = await reconcileJournal(fresh, journal);
    assert.equal(report.accountsDeleted, 1);
    assert.equal(await fresh.getUserById(u.id), null, 'the journal removes it again');
    assert.equal(await fresh.getHealthDiary(u.id), null);
  });

  test(`H3 [${name}]: слишком много «ожидающих» удалений — предел безопасности, автоматически ничего не удаляется`, { skip }, async () => {
    const store = await make();
    const { journal } = makeJournal();
    const people = [];
    for (let i = 0; i < 4; i++) people.push(await populate(store, 10 + i));
    for (const p of people) await journal.record({ kind: 'account_deleted', idHash: sha(p.id), at: T0 });
    const report = await reconcileJournal(store, journal, { maxAccounts: 3 });
    assert.equal(report.ok, false);
    assert.equal(report.aborted, 'too_many_accounts');
    assert.equal(report.pendingAccounts, 4);
    assert.equal(report.accountsDeleted, 0);
    for (const p of people) assert.ok(await store.getUserById(p.id), 'nobody was deleted by the automatic run');
    // A human raises the limit on purpose.
    const forced = await reconcileJournal(store, journal, { maxAccounts: 10 });
    assert.equal(forced.accountsDeleted, 4);
  });

  test(`H3 [${name}]: восстановление старой копии не возвращает удалённый аккаунт, даже если копий после удаления не было`, { skip }, async () => {
    const live = await make();
    const { journal } = makeJournal();
    const dest = newDest();
    const key = crypto.randomBytes(32);
    const gone = await populate(live, 20);
    const stays = await populate(live, 21);
    const old = await createBackup(live, dest, key, { retention: 5, now: T0 });
    await deleteAccount(live, journal, gone.id, T0 + DAY);
    // NO backup run after the deletion: the backup-time mirror of the ledger does not know about it.
    assert.equal((await readDeletionLedger(dest, key)).size, 0, 'precondition: the backup ledger is empty');

    const without = await loadSnapshotForRestore(dest, key, old.name);
    assert.ok(without.snapshot.users.some((x) => x.id === gone.id), 'WITHOUT the journal the account would come back (the gap this closes)');

    const withJ = await loadSnapshotForRestore(dest, key, old.name, { journal });
    assert.equal(withJ.snapshot.users.some((x) => x.id === gone.id), false);
    assert.equal(withJ.snapshot.healthDiaries.some((d) => d.userId === gone.id), false);
    assert.equal(withJ.snapshot.conversations.some((c) => c.userId === gone.id), false);
    assert.equal(withJ.snapshot.videoRooms.some((r) => r.hostUserId === gone.id), false);
    assert.ok(withJ.snapshot.users.some((x) => x.id === stays.id));
    assert.equal(withJ.journalEntries, 1);
    assert.ok(withJ.snapshot.tombstones.some((t) => t.idHash === sha(gone.id)), 'the tombstone travels into the restored database');

    const target = await make();
    await restoreBackup(target, withJ.snapshot);
    assert.equal(await target.getUserById(gone.id), null);
    assert.equal(await target.isTombstoned(sha(gone.id)), true);
    assert.ok(await target.getUserById(stays.id));
  });

  test(`H3 [${name}]: восстановление с повреждённым журналом отказывается работать (а не пропускает записи)`, { skip }, async () => {
    const live = await make();
    const j = makeJournal();
    const dest = newDest();
    const key = crypto.randomBytes(32);
    const u = await populate(live, 30);
    const b = await createBackup(live, dest, key, { retention: 5, now: T0 });
    await deleteAccount(live, j.journal, u.id, T0 + 5);
    const f = (await j.inner.list()).find((o) => o.name.endsWith('.vndl'))!;
    const p = path.join(j.dir, f.name);
    const buf = fs.readFileSync(p);
    buf[buf.length - 1] ^= 0xff;
    fs.writeFileSync(p, buf);
    await assert.rejects(loadSnapshotForRestore(dest, key, b.name, { journal: new DeletionJournal(j.dest, j.key) }), (e: any) => e.code === 'ledger_integrity');
  });

  // ---------------------------- consent withdrawal ----------------------------

  test(`H3 [${name}]: отзыв согласия сначала в журнал; восстановление старой копии не возвращает ни согласие, ни дневник`, { skip }, async () => {
    const live = await make();
    const { journal } = makeJournal();
    const dest = newDest();
    const key = crypto.randomBytes(32);
    const u = await populate(live, 40);
    const other = await populate(live, 41);
    const old = await createBackup(live, dest, key, { retention: 5, now: T0 });
    assert.equal(await revokeHealthConsent(live, journal, u.id, T0 + DAY), 'revoked');
    assert.equal((await live.getUserById(u.id))!.healthDiaryConsent, undefined);
    assert.equal(await live.getHealthDiary(u.id), null);
    assert.equal((await journal.read()).revoked.get(sha(u.id)), T0 + DAY);

    const restored = await loadSnapshotForRestore(dest, key, old.name, { journal });
    const back = restored.snapshot.users.find((x) => x.id === u.id)!;
    assert.ok(back, 'the ACCOUNT itself is still restored — only the consent and the diary are cut');
    assert.equal(back.healthDiaryConsent, undefined);
    assert.equal(restored.snapshot.healthDiaries.some((d) => d.userId === u.id), false);
    assert.equal(restored.removedByJournal.consents, 1);
    assert.equal(restored.removedByJournal.diaries, 1);
    // Someone who never withdrew keeps both.
    assert.ok(restored.snapshot.users.find((x) => x.id === other.id)!.healthDiaryConsent);
    assert.ok(restored.snapshot.healthDiaries.some((d) => d.userId === other.id));

    const target = await make();
    await restoreBackup(target, restored.snapshot);
    assert.equal(await target.getHealthDiary(u.id), null);
    assert.equal((await target.getUserById(u.id))!.healthDiaryConsent, undefined);
  });

  test(`H3 [${name}]: новое согласие после отзыва — новое решение; старый дневник им не открывается`, { skip }, async () => {
    const live = await make();
    const { journal } = makeJournal();
    const dest = newDest();
    const key = crypto.randomBytes(32);
    const u = await populate(live, 50);
    const first = await createBackup(live, dest, key, { retention: 5, now: T0 });
    await revokeHealthConsent(live, journal, u.id, T0 + DAY);
    // The person agrees again later and starts a NEW diary.
    await live.grantHealthDiaryConsent(u.id, { at: T0 + 2 * DAY, version: 'health-diary-v1' });
    assert.equal(await live.putHealthDiaryWithConsent(u.id, diary(T0 + 2 * DAY + 1000)), 'ok');
    const second = await createBackup(live, dest, key, { retention: 5, now: T0 + 3 * DAY });

    // The newer copy: the new consent and the new diary survive the journal.
    const newer = await loadSnapshotForRestore(dest, key, second.name, { journal });
    assert.equal(newer.snapshot.users.find((x) => x.id === u.id)!.healthDiaryConsent!.at, T0 + 2 * DAY);
    assert.equal(newer.snapshot.healthDiaries.find((d) => d.userId === u.id)!.updatedAt, T0 + 2 * DAY + 1000);
    assert.deepEqual(newer.removedByJournal, { consents: 0, diaries: 0 });

    // The older copy: nothing comes back.
    const older = await loadSnapshotForRestore(dest, key, first.name, { journal });
    assert.equal(older.snapshot.users.find((x) => x.id === u.id)!.healthDiaryConsent, undefined);
    assert.equal(older.snapshot.healthDiaries.some((d) => d.userId === u.id), false);

    // A copy that holds the NEW consent but still the OLD diary (written before the withdrawal) must not expose it.
    const mixed = structuredClone(newer.snapshot);
    mixed.healthDiaries = [{ userId: u.id, data: diary(T0 + 1000).data, updatedAt: T0 + 1000 }];
    const cut = applyConsentRevocations(mixed, (await journal.read()).revoked);
    assert.equal(cut.snapshot.healthDiaries.length, 0, 'an old diary is not exposed by a later consent');
    assert.ok(cut.snapshot.users.find((x) => x.id === u.id)!.healthDiaryConsent, 'the new consent itself stays');
  });

  test(`H3 [${name}]: сбой между журналом и базой при отзыве согласия — сверка завершает отзыв, новое согласие не трогает`, { skip }, async () => {
    const store = await make();
    const { journal } = makeJournal();
    const u = await populate(store, 60);
    const crashing = Object.create(store) as Store;
    crashing.revokeHealthDiaryConsent = async () => {
      throw new Error('process died');
    };
    await assert.rejects(revokeHealthConsent(crashing, journal, u.id, T0 + DAY), /process died/);
    assert.ok((await store.getUserById(u.id))!.healthDiaryConsent, 'precondition: still in force');
    const report = await reconcileJournal(store, journal);
    assert.equal(report.consentsRevoked, 1);
    assert.equal((await store.getUserById(u.id))!.healthDiaryConsent, undefined);
    assert.equal(await store.getHealthDiary(u.id), null);
    assert.equal((await reconcileJournal(store, journal)).consentsRevoked, 0, 'idempotent');

    // A consent given AFTER the withdrawal is a new decision: the next reconcile leaves it alone.
    await store.grantHealthDiaryConsent(u.id, { at: T0 + 5 * DAY, version: 'health-diary-v1' });
    await store.putHealthDiaryWithConsent(u.id, diary(T0 + 5 * DAY + 1));
    const later = await reconcileJournal(store, journal);
    assert.equal(later.consentsRevoked, 0);
    assert.ok((await store.getUserById(u.id))!.healthDiaryConsent);
    assert.ok(await store.getHealthDiary(u.id));
  });
}

// ============================ leftovers of a half-finished deletion ============================

test('H3 [json]: остатки после прерванного удаления (разговоры, дневник, сессии) и пропавший tombstone добираются сверкой', async () => {
  const store = new JsonStore(tmp('vnuchok-data-'));
  const { journal } = makeJournal();
  const u = await populate(store, 70);
  await store.createSession('tok-leftover', { userId: u.id, expiresAt: Date.now() + 100000 } as any);
  // The JSON store writes several files one after another: a crash can leave the account gone but its records and
  // the tombstone missing. Reproduce exactly that state.
  const dir = (store as any).dir as string;
  const users = JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf-8'));
  delete users[u.id];
  fs.writeFileSync(path.join(dir, 'users.json'), JSON.stringify(users));
  const reopened = new JsonStore(dir);
  assert.equal(await reopened.getUserById(u.id), null);
  assert.ok((await reopened.listConversations(u.id)).length >= 1, 'precondition: leftovers exist');
  assert.equal(await reopened.isTombstoned(sha(u.id)), false, 'precondition: no tombstone');
  await journal.record({ kind: 'account_deleted', idHash: sha(u.id), at: T0 });
  const report = await reconcileJournal(reopened, journal);
  assert.ok(report.leftoversRemoved >= 3, `leftovers removed (${report.leftoversRemoved})`);
  assert.equal(report.tombstonesAdded, 1);
  assert.equal((await reopened.listConversations(u.id)).length, 0);
  assert.equal(await reopened.getHealthDiary(u.id), null);
  assert.equal(await reopened.isTombstoned(sha(u.id)), true);
  const again = await reconcileJournal(reopened, journal);
  assert.deepEqual([again.leftoversRemoved, again.tombstonesAdded], [0, 0]);
});

test('H3 [postgres]: пропавший tombstone добавляется сверкой', { skip: pgSkip }, async () => {
  const schema = await freshSchema();
  const store = new PostgresStore(pool!, schema, false);
  const { journal } = makeJournal();
  const u = await populate(store, 71);
  await pool!.query(`DELETE FROM "${schema}".users WHERE id = $1`, [u.id]); // cascade removes the rest, no tombstone
  assert.equal(await store.isTombstoned(sha(u.id)), false);
  await journal.record({ kind: 'account_deleted', idHash: sha(u.id), at: T0 });
  const report = await reconcileJournal(store, journal);
  assert.equal(report.tombstonesAdded, 1);
  assert.equal(await store.isTombstoned(sha(u.id)), true);
});

test('H3: сверка читает уже расшифрованные объекты из памяти и подгружает только новые', async () => {
  const j = makeJournal();
  await j.journal.record({ kind: 'account_deleted', idHash: sha('a'), at: T0 });
  await j.journal.read();
  let gets = 0;
  const counting = new DeletionJournal({ ...j.dest, get: async (n: string) => (gets++, j.dest.get(n)), list: () => j.dest.list(), put: (n: string, d: Buffer) => j.dest.put(n, d), remove: (n: string) => j.dest.remove(n), describe: () => j.dest.describe() }, j.key);
  await counting.read();
  const first = gets;
  await counting.read();
  assert.equal(gets, first, 'second read fetched nothing');
  await j.journal.record({ kind: 'account_deleted', idHash: sha('b'), at: T0 + 1 });
  await counting.read();
  assert.equal(gets, first + 1, 'only the new object was fetched');
});

// ============================ key management and disaster recovery ============================

import { rotateJournal, mirrorJournal } from '../../server/deletion/maintenance.ts';
import { ledgerKeyFingerprint } from '../../server/deletion/journal.ts';

test('H3 ключи: после смены ключа старые записи читаются старым ключом, новые пишутся только новым', async () => {
  const dir = tmp('vnuchok-rot-');
  const dest = new LocalDirectoryDestination(dir, {});
  const keyA = crypto.randomBytes(32);
  const keyB = crypto.randomBytes(32);
  const jA = new DeletionJournal(dest, keyA);
  await jA.record({ kind: 'account_deleted', idHash: sha('a'), at: T0 });
  await jA.record({ kind: 'health_consent_revoked', idHash: sha('b'), at: T0 + 1 });

  const jB = new DeletionJournal(dest, keyB, [keyA]);
  const both = await jB.read();
  assert.equal(both.deleted.size, 1, 'ключ B с прежним ключом A читает старые записи');
  await jB.record({ kind: 'account_deleted', idHash: sha('c'), at: T0 + 2 });
  await assert.rejects(readLedger(dest, keyA), (e: any) => e.code === 'ledger_integrity', 'новая запись ключом A не читается: она записана ключом B');
  await assert.rejects(readLedger(dest, keyB), (e: any) => e.code === 'ledger_integrity', 'старые записи ключом B одним не читаются');
  assert.equal((await readLedger(dest, [keyB, keyA])).deleted.size, 2);
  // a third, unrelated key reads nothing
  await assert.rejects(readLedger(dest, [crypto.randomBytes(32)]), (e: any) => e.code === 'ledger_integrity');
});

test('H3 ключи: ротация переписывает состояние новым ключом, проверяет чтением и только потом (по просьбе) убирает старые объекты', async () => {
  const dir = tmp('vnuchok-rot-');
  const dest = new LocalDirectoryDestination(dir, {});
  const keyA = crypto.randomBytes(32);
  const keyB = crypto.randomBytes(32);
  const jA = new DeletionJournal(dest, keyA);
  for (let i = 0; i < 4; i++) await jA.record({ kind: 'account_deleted', idHash: sha(`d${i}`), at: T0 + i });
  await jA.record({ kind: 'health_consent_revoked', idHash: sha('r'), at: T0 + 9 });
  const before = await jA.read();

  const jB = new DeletionJournal(dest, keyB, [keyA]);
  const keep = await rotateJournal(jB);
  assert.equal(keep.verified, true);
  assert.equal(keep.eventsRewritten, 5);
  assert.equal(keep.removed, 0, 'без --remove-old ничего не удаляется');
  assert.equal(keep.oldObjects.length, 5);

  const gone = await rotateJournal(jB, { removeOld: true });
  assert.equal(gone.verified, true);
  assert.ok(gone.removed >= 5);
  // Now the NEW key alone reads the same state: the old key is no longer needed.
  const onlyNew = await new DeletionJournal(dest, keyB).read();
  assert.deepEqual([...onlyNew.deleted].sort(), [...before.deleted].sort());
  assert.deepEqual([...onlyNew.revoked], [...before.revoked]);
});

test('H3 ключи: прежний ключ, совпадающий с текущим, с ключом копий или некорректный, — отказ; отпечатки не раскрывают ключ', () => {
  const dir = tmp('vnuchok-rot-cfg-');
  const cur = crypto.randomBytes(32).toString('hex');
  const old = crypto.randomBytes(32).toString('hex');
  const base = { DELETION_LEDGER_KEY: cur, DELETION_LEDGER_TARGET: 'dir', DELETION_LEDGER_DIR: dir, BACKUP_ALLOW_SAME_DISK: '1' };
  const ok = loadDeletionJournal({ ...base, DELETION_LEDGER_KEY_PREVIOUS: old });
  assert.equal(ok.mode, 'enabled');
  const fp = (ok as any).journal.keyFingerprints();
  assert.equal(fp.previous.length, 1);
  assert.ok(![cur, old].some((k) => JSON.stringify(fp).includes(k.slice(0, 12))), 'отпечаток не содержит ключа');
  assert.equal(fp.current, ledgerKeyFingerprint(Buffer.from(cur, 'hex')));
  assert.throws(() => loadDeletionJournal({ ...base, DELETION_LEDGER_KEY_PREVIOUS: cur }), (e: any) => e.code === 'ledger_key_duplicate');
  assert.throws(() => loadDeletionJournal({ ...base, DELETION_LEDGER_KEY_PREVIOUS: old, BACKUP_ENCRYPTION_KEY: old }), (e: any) => e.code === 'ledger_key_shared');
  assert.throws(() => loadDeletionJournal({ ...base, DELETION_LEDGER_KEY_PREVIOUS: 'short' }), (e: any) => e.code === 'bad_key');
});

test('H3 аварийное восстановление: копия журнала на другом диске, проверка чтением, повтор безопасен, порча копии замечается', async () => {
  const j = makeJournal();
  for (let i = 0; i < 3; i++) await j.journal.record({ kind: 'account_deleted', idHash: sha(`m${i}`), at: T0 + i });
  await j.journal.record({ kind: 'health_consent_revoked', idHash: sha('mr'), at: T0 + 7 });
  const mirrorDir = tmp('vnuchok-mirror-');
  const mirror = new LocalDirectoryDestination(mirrorDir, {});
  const first = await mirrorJournal(j.journal, mirror);
  assert.deepEqual([first.objects, first.copied, first.alreadyThere, first.verified], [4, 4, 0, true]);
  // The copy is a complete, independent journal: the same key reads the same state from it alone.
  const fromCopy = await new DeletionJournal(mirror, j.key).read();
  assert.deepEqual([...fromCopy.deleted].sort(), [...(await j.journal.read()).deleted].sort());
  // New events are added incrementally; repeating changes nothing.
  await j.journal.record({ kind: 'account_deleted', idHash: sha('m9'), at: T0 + 20 });
  const second = await mirrorJournal(j.journal, mirror);
  assert.deepEqual([second.copied, second.alreadyThere], [1, 4]);
  assert.equal((await mirrorJournal(j.journal, mirror)).copied, 0);
  // Damage in the copy is detected, not copied over silently.
  const f = fs.readdirSync(mirrorDir).find((n) => n.endsWith('.vndl'))!;
  const buf = fs.readFileSync(path.join(mirrorDir, f));
  buf[buf.length - 1] ^= 0xff;
  fs.writeFileSync(path.join(mirrorDir, f), buf);
  await assert.rejects(mirrorJournal(j.journal, mirror), (e: any) => e.code === 'ledger_integrity');
});

test('H3 аварийное восстановление: потеряли каталог журнала — копия и ключ возвращают его целиком, и удалённые аккаунты снова защищены', async () => {
  const j = makeJournal();
  const ids = ['x1', 'x2', 'x3'].map((n) => `usr_${n}`);
  for (const id of ids) await j.journal.record({ kind: 'account_deleted', idHash: sha(id), at: T0 });
  const mirror = new LocalDirectoryDestination(tmp('vnuchok-mirror-'), {});
  await mirrorJournal(j.journal, mirror);
  // The disk with the journal is lost.
  for (const f of fs.readdirSync(j.dir)) fs.rmSync(path.join(j.dir, f));
  assert.equal((await new DeletionJournal(j.dest, j.key).read()).deleted.size, 0, 'precondition: журнал потерян');
  // Copy back from the second location; nothing but the key is needed.
  const back = await mirrorJournal(new DeletionJournal(mirror, j.key), j.dest);
  assert.deepEqual([back.objects, back.copied, back.verified], [3, 3, true]);
  const restored = await new DeletionJournal(j.dest, j.key).read();
  for (const id of ids) assert.equal(restored.deleted.get(sha(id)), T0);
});

test('H3 ротация: если результат не подтверждается чтением (например, список объектов отстаёт), старые объекты НЕ удаляются', async () => {
  const dir = tmp('vnuchok-rot-');
  const inner = new LocalDirectoryDestination(dir, {});
  const keyA = crypto.randomBytes(32);
  const keyB = crypto.randomBytes(32);
  const jA = new DeletionJournal(inner, keyA);
  for (let i = 0; i < 3; i++) await jA.record({ kind: 'account_deleted', idHash: sha(`z${i}`), at: T0 + i });
  // A storage whose listing does not yet show the 2nd object written during the rotation (eventual consistency).
  let puts = 0;
  const hidden = new Set<string>();
  const lagging: BackupDestination = {
    describe: () => inner.describe(),
    get: (n) => inner.get(n),
    remove: (n) => inner.remove(n),
    put: async (n, d) => {
      puts++;
      if (puts === 2) hidden.add(n);
      return inner.put(n, d);
    },
    list: async () => (await inner.list()).filter((o) => !hidden.has(o.name)),
  };
  const jB = new DeletionJournal(lagging, keyB, [keyA]);
  const report = await rotateJournal(jB, { removeOld: true });
  assert.equal(report.verified, false, 'результат не подтвердился');
  assert.equal(report.removed, 0, 'старые объекты не тронуты');
  assert.equal(fs.readdirSync(dir).filter((n) => n.endsWith('.vndl')).length, 3 + 3, 'старые 3 + новые 3 на месте');
  // The state is still fully readable (old objects are intact).
  assert.equal((await new DeletionJournal(inner, keyB, [keyA]).read()).deleted.size, 3);
});

test('H3 аварийное восстановление: копия, не совпавшая с оригиналом, не выдаётся за верную', async () => {
  const j = makeJournal();
  await j.journal.record({ kind: 'account_deleted', idHash: sha('only-in-original'), at: T0 });
  const srcName = fs.readdirSync(j.dir).find((n) => n.endsWith('.vndl'))!;
  // The target already holds an object with the SAME NAME but other content (valid under the key): it is not overwritten
  // and the copy therefore does not match the original — which must be reported.
  const targetDir = tmp('vnuchok-mirror-bad-');
  const target = new LocalDirectoryDestination(targetDir, {});
  const tmpName = await recordLedgerEvent(target, j.key, { kind: 'account_deleted', idHash: sha('something-else'), at: T0 }, T0);
  fs.renameSync(path.join(targetDir, tmpName), path.join(targetDir, srcName));
  await assert.rejects(mirrorJournal(j.journal, target), (e: any) => e.code === 'mirror_mismatch');
});
