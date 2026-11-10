/**
 * Vinni AI 2.0 · storage of the assistant's per-person data (aiProfiles) on JSON and PostgreSQL:
 * compare-and-set, isolation, deletion with the account, snapshots, encrypted backups, old backups without the
 * collection, and the deletion ledger applied to a backup that still contains assistant data. Synthetic data only.
 * PostgreSQL cases need TEST_DATABASE_URL (a disposable database); they are skipped otherwise.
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
import { LocalDirectoryDestination } from '../../server/backup/destinations.ts';
import { createBackup, loadSnapshotForRestore, restoreBackup, applyDeletionLedger } from '../../server/backup/runner.ts';
import { appendToDeletionLedger } from '../../server/backup/ledger.ts';
import { countSnapshot, validateSnapshot, type BackupManifest } from '../../server/backup/format.ts';
import { canonicalJson } from '../../server/storage/rowMapping.ts';
import type { Store, StoredUser, StoreSnapshot } from '../../server/storage/types.ts';

const URL_ = process.env.TEST_DATABASE_URL;
const pool = URL_ ? new pg.Pool({ connectionString: URL_, max: 4 }) : null;
const schemas: string[] = [];
after(async () => {
  if (!pool) return;
  for (const s of schemas) await pool.query(`DROP SCHEMA IF EXISTS "${s}" CASCADE`).catch(() => {});
  await pool.end();
});
const sha = (v: string) => crypto.createHash('sha256').update(v, 'utf8').digest('hex');
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));

async function newStore(kind: 'json' | 'postgres'): Promise<Store> {
  if (kind === 'json') return new JsonStore(tmp('vnuchok-ai-'));
  const s = `vnuchok_ai_${crypto.randomBytes(5).toString('hex')}`;
  schemas.push(s);
  await migrate(pool!, s);
  return new PostgresStore(pool!, s);
}
const user = (n: number): StoredUser => ({
  id: `usr_${1790000000000 + n}_${crypto.randomBytes(4).toString('hex')}`,
  username: `Тест Помощник ${n}`,
  passwordHash: 'ab'.repeat(64),
  salt: 'cd'.repeat(16),
  createdAt: n,
  favorites: [],
});
const rec = (text: string, at = 1000) => ({ data: { plain: { v: 1, notes: [{ id: 'n', title: text }] } }, updatedAt: at });

for (const kind of ['json', 'postgres'] as const) {
  const skip = kind === 'postgres' && !URL_ ? 'нужен TEST_DATABASE_URL' : false;

  test(`[${kind}] данные помощника: сравнение-и-запись не даёт затереть чужую правку, время растёт, нет аккаунта — нет записи`, { skip }, async () => {
    const store = await newStore(kind);
    const u = user(1);
    assert.equal(await store.createUser(u), 'ok');
    assert.equal(await store.getAiProfile(u.id), null);
    assert.equal(await store.putAiProfile(u.id, rec('первая'), null), 'ok');
    assert.equal(await store.putAiProfile(u.id, rec('вторая'), null), 'conflict', 'запись уже есть, а клиент думал, что её нет');
    const first = (await store.getAiProfile(u.id))!;
    assert.equal(await store.putAiProfile(u.id, rec('вторая', first.updatedAt), first.updatedAt), 'ok');
    const second = (await store.getAiProfile(u.id))!;
    assert.ok(second.updatedAt > first.updatedAt, 'время строго растёт даже при совпадающих часах');
    assert.equal(await store.putAiProfile(u.id, rec('третья'), first.updatedAt), 'conflict', 'устаревшее чтение');
    assert.equal((await store.getAiProfile(u.id))!.data && JSON.stringify((await store.getAiProfile(u.id))!.data).includes('вторая'), true);
    assert.equal(await store.putAiProfile('usr_нет_такого', rec('x'), null), 'no_user');
  });

  test(`[${kind}] данные помощника разных людей раздельны, а удаление аккаунта убирает данные помощника вместе с ним`, { skip }, async () => {
    const store = await newStore(kind);
    const a = user(1);
    const b = user(2);
    await store.createUser(a);
    await store.createUser(b);
    await store.putAiProfile(a.id, rec('секрет-А'), null);
    await store.putAiProfile(b.id, rec('секрет-Б'), null);
    assert.ok(JSON.stringify((await store.getAiProfile(a.id))!.data).includes('секрет-А'));
    assert.ok(!JSON.stringify((await store.getAiProfile(a.id))!.data).includes('секрет-Б'));
    await store.deleteUserCascade(a.id, sha(a.id));
    assert.equal(await store.getAiProfile(a.id), null);
    assert.ok(await store.getAiProfile(b.id), 'чужие данные остались');
    const snap = await store.exportSnapshot();
    assert.deepEqual((snap.aiProfiles ?? []).map((x) => x.userId), [b.id]);
    assert.ok(!JSON.stringify(snap).includes('секрет-А'));
  });

  test(`[${kind}] данные помощника: явное удаление, остатки удалённого аккаунта вычищаются`, { skip }, async () => {
    const store = await newStore(kind);
    const a = user(1);
    await store.createUser(a);
    await store.putAiProfile(a.id, rec('x'), null);
    await store.deleteAiProfile(a.id);
    assert.equal(await store.getAiProfile(a.id), null);
    await store.deleteAiProfile(a.id); // twice is fine
    const purged = await store.purgeDeletedLeftovers(new Map([[sha('usr_уже_нет'), 1]]));
    assert.equal(purged.leftovers, 0);
  });

  test(`[${kind}] снимок и зашифрованная копия включают данные помощника и восстанавливают их; сравнение после восстановления это проверяет`, { skip }, async () => {
    const store = await newStore(kind);
    const a = user(1);
    await store.createUser(a);
    await store.putAiProfile(a.id, rec('моя заметка'), null);
    const dest = new LocalDirectoryDestination(tmp('vnuchok-aibk-'), {});
    const key = crypto.randomBytes(32);
    const made = await createBackup(store, dest, key);
    assert.equal(made.counts.aiProfiles, 1);
    const prepared = await loadSnapshotForRestore(dest, key, made.name, {});
    const target = await newStore(kind);
    await restoreBackup(target, prepared.snapshot);
    const back = (await target.getAiProfile(a.id))!;
    assert.ok(JSON.stringify(back.data).includes('моя заметка'));
  });

  test(`[${kind}] старая копия без данных помощника проходит проверку и восстанавливается; старый журнал удалений вычищает данные помощника из новой`, { skip }, async () => {
    const store = await newStore(kind);
    const a = user(1);
    const b = user(2);
    await store.createUser(a);
    await store.createUser(b);
    await store.putAiProfile(a.id, rec('данные-А'), null);
    await store.putAiProfile(b.id, rec('данные-Б'), null);
    const full = await store.exportSnapshot();

    // 1. a backup made before this feature: no collection, no count in the manifest
    const old: StoreSnapshot = JSON.parse(JSON.stringify(full));
    delete old.aiProfiles;
    const counts = countSnapshot(old) as Record<string, number>;
    delete counts.aiProfiles;
    const manifest = { createdAt: new Date(full.createdAt).toISOString(), source: full.source, counts, snapshotSha256: sha(canonicalJson(old)) } as unknown as BackupManifest;
    const check = validateSnapshot(old, manifest);
    assert.deepEqual(check.problems, []);
    assert.equal(check.ok, true);
    const target = await newStore(kind);
    const report = await target.importSnapshot(old);
    assert.equal(report.imported.aiProfiles, 0);
    assert.equal(await target.getAiProfile(a.id), null);

    // a new snapshot that hides its data from an old-style manifest is still caught
    const sneaky = validateSnapshot(full, { ...manifest, snapshotSha256: sha(canonicalJson(full)) } as BackupManifest);
    assert.ok(sneaky.problems.some((p) => /count mismatch in aiProfiles/.test(p)));

    // 2. the deletion ledger is applied to a backup that still holds the deleted person's assistant data
    const { snapshot, removed } = applyDeletionLedger(full, new Map([[sha(a.id), Date.now()]]));
    assert.equal(removed.aiProfiles, 1);
    assert.deepEqual((snapshot.aiProfiles ?? []).map((x) => x.userId), [b.id]);
    assert.ok(!JSON.stringify(snapshot).includes('данные-А'));
    void appendToDeletionLedger; // the on-disk ledger path is covered by the H3 tests; here the pure function is checked
  });
}
