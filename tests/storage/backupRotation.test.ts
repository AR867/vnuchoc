/**
 * P1.2 · audit H4: backup rotation must never remove the last verified-good backup.
 * Reproduces the audit PoC (a stream of backups of an empty store pushed the only good backup out)
 * and covers the safeguards around it. JSON stores only — rotation logic is storage independent.
 * Synthetic data only.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JsonStore } from '../../server/storage/jsonStore.ts';
import { LocalDirectoryDestination, type BackupDestination, type BackupObject } from '../../server/backup/destinations.ts';
import { createBackup, restoreBackup, verifyBackup } from '../../server/backup/runner.ts';
import { BackupError, backupFileName, isSuspectBackupName } from '../../server/backup/format.ts';
import { detectDataDrop, planRetention, shouldRunScheduledBackup } from '../../server/backup/retention.ts';
import type { SnapshotCollection } from '../../server/storage/types.ts';

const DAY = 86_400_000;
const BASE = Date.UTC(2026, 10, 1);
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const key = () => crypto.randomBytes(32);
const newDest = () => new LocalDirectoryDestination(tmp('vnuchok-rot-'), {});

async function storeWithUsers(n: number) {
  const store = new JsonStore(tmp('vnuchok-data-'));
  for (let i = 0; i < n; i++) {
    await store.createUser({
      id: `usr_${1790000000000 + i}_${crypto.randomBytes(4).toString('hex')}`,
      username: `Тест Копия ${i}`,
      passwordHash: 'ab'.repeat(64),
      salt: 'cd'.repeat(16),
      createdAt: i,
      favorites: [],
    });
  }
  return store;
}
const emptyStore = () => new JsonStore(tmp('vnuchok-empty-'));

const counts = (o: Partial<Record<SnapshotCollection, number>>): Record<SnapshotCollection, number> => ({
  users: 0,
  sessions: 0,
  conversations: 0,
  familyLinks: 0,
  videoRooms: 0,
  suggestions: 0,
  feedback: 0,
  tombstones: 0,
  healthDiaries: 0,
  aiProfiles: 0,
  ...o,
});

const names = async (dest: BackupDestination) =>
  (await dest.list()).filter((o) => o.name.endsWith('.vnbk')).map((o) => o.name);

test('H4: поток копий пустой базы не вытесняет последнюю хорошую копию (сценарий аудита)', async () => {
  const healthy = await storeWithUsers(12);
  const dest = newDest();
  const k = key();
  const retention = 3;
  const good = await createBackup(healthy, dest, k, { retention, now: BASE });
  assert.equal(good.suspect, false);

  // Data is gone (wrong schema, volume not mounted …): every scheduled run now backs up an empty store.
  const empty = emptyStore();
  const results = [];
  for (let i = 1; i <= 6; i++) results.push(await createBackup(empty, dest, k, { retention, now: BASE + i * DAY }));

  assert.ok((await names(dest)).includes(good.name), 'the only good backup must still be there');
  assert.ok(results.every((r) => r.suspect && r.suspectReason === 'all_accounts_missing'), 'every empty copy is flagged');
  assert.ok(results.every((r) => isSuspectBackupName(r.name)), 'and is visibly named as suspect');

  // The preserved backup is intact and restores the accounts into a fresh store.
  const v = await verifyBackup(dest, good.name, k);
  assert.equal(v.validation.ok, true);
  assert.equal(v.validation.counts.users, 12);
  const target = emptyStore();
  const restored = await restoreBackup(target, v.snapshot);
  assert.equal(restored.comparison.ok, true);
  assert.equal(restored.report.imported.users, 12);
});

test('H4: подозрительные копии хранятся ограниченно и никогда не вытесняют хорошие', async () => {
  const healthy = await storeWithUsers(8);
  const dest = newDest();
  const k = key();
  const g1 = await createBackup(healthy, dest, k, { retention: 2, suspectRetention: 3, now: BASE });
  const g2 = await createBackup(healthy, dest, k, { retention: 2, suspectRetention: 3, now: BASE + DAY });
  const empty = emptyStore();
  for (let i = 2; i < 12; i++) await createBackup(empty, dest, k, { retention: 2, suspectRetention: 3, now: BASE + i * DAY });
  const all = await names(dest);
  assert.ok(all.includes(g1.name) && all.includes(g2.name), 'both good backups kept (retention counts good copies only)');
  assert.equal(all.filter(isSuspectBackupName).length, 3, 'only the newest suspect copies are kept');
  assert.equal(all.length, 5);
  // Their checksum files follow them.
  assert.equal((await dest.list()).filter((o) => o.name.endsWith('.sha256')).length, 5);
});

test('H4: обычные копии ротируются по-прежнему — хранятся N последних хороших', async () => {
  const store = await storeWithUsers(5);
  const dest = newDest();
  const k = key();
  const made: string[] = [];
  for (let i = 0; i < 6; i++) {
    // The data keeps growing, so none of the copies is suspect.
    await store.createUser({ id: `usr_${1790000100000 + i}_${crypto.randomBytes(4).toString('hex')}`, username: `Тест Рост ${i}`, passwordHash: 'ab'.repeat(64), salt: 'cd'.repeat(16), createdAt: i, favorites: [] });
    const r = await createBackup(store, dest, k, { retention: 3, now: BASE + i * DAY });
    assert.equal(r.suspect, false);
    made.push(r.name);
  }
  assert.deepEqual((await names(dest)).sort(), made.slice(-3).sort(), 'the three newest copies remain');
});

test('H4: осознанное массовое удаление (acceptDrop) даёт хорошую копию и обычную ротацию', async () => {
  const dest = newDest();
  const k = key();
  const big = await storeWithUsers(12);
  await createBackup(big, dest, k, { retention: 2, now: BASE });
  const shrunk = await storeWithUsers(2); // an administrator deliberately removed most accounts
  const refused = await createBackup(shrunk, dest, k, { retention: 2, now: BASE + DAY });
  assert.equal(refused.suspect, true);
  assert.equal(refused.suspectReason, 'accounts_dropped_over_half');
  const accepted = await createBackup(shrunk, dest, k, { retention: 2, now: BASE + 2 * DAY, acceptDrop: true });
  assert.equal(accepted.suspect, false);
  assert.equal(isSuspectBackupName(accepted.name), false);
});

test('H4: копия, не прошедшая проверку после записи, удаляется и не запускает ротацию', async () => {
  const store = await storeWithUsers(6);
  const inner = newDest();
  const k = key();
  const first = await createBackup(store, inner, k, { retention: 1, now: BASE });
  // A destination that damages whatever is read back for the NEW file (e.g. a flaky object store).
  const flaky: BackupDestination = {
    describe: () => inner.describe(),
    put: (n, d) => inner.put(n, d),
    list: () => inner.list(),
    remove: (n) => inner.remove(n),
    get: async (n) => {
      const data = await inner.get(n);
      if (n.endsWith('.vnbk') && n !== first.name) {
        const bad = Buffer.from(data);
        bad[bad.length - 5] ^= 0xff;
        return bad;
      }
      return data;
    },
  };
  await assert.rejects(createBackup(store, flaky, k, { retention: 1, now: BASE + DAY }), (e: any) => e instanceof BackupError && e.code === 'verify_failed');
  assert.deepEqual(await names(inner), [first.name], 'the unverified file is gone and the verified one was not rotated out');
});

test('H4: повреждённая последняя хорошая копия не служит эталоном — берётся предыдущая проверенная', async () => {
  const dest = newDest();
  const k = key();
  const big = await storeWithUsers(12);
  const g1 = await createBackup(big, dest, k, { retention: 5, now: BASE });
  const g2 = await createBackup(big, dest, k, { retention: 5, now: BASE + DAY });
  // The newest good copy is damaged in storage.
  const p = path.join((dest as LocalDirectoryDestination).dir, g2.name);
  const buf = fs.readFileSync(p);
  buf[buf.length - 7] ^= 0xff;
  fs.writeFileSync(p, buf);
  // The store is now empty: compared with the last VERIFIED copy this is still a collapse.
  const r = await createBackup(emptyStore(), dest, k, { retention: 5, now: BASE + 2 * DAY });
  assert.equal(r.suspect, true);
  assert.ok((await names(dest)).includes(g1.name));
});

test('H4: если нет ни одной проверяемой копии для сравнения, новая копия считается хорошей (нечего защищать)', async () => {
  const dest = newDest();
  const r = await createBackup(emptyStore(), dest, key(), { retention: 3, now: BASE });
  assert.equal(r.suspect, false);
});

test('H4: обнаружение обвала данных — границы', () => {
  assert.equal(detectDataDrop(counts({ users: 12, conversations: 40 }), counts({ users: 0 })), 'all_accounts_missing');
  assert.equal(detectDataDrop(counts({ users: 1 }), counts({ users: 0 })), 'all_accounts_missing');
  assert.equal(detectDataDrop(counts({ users: 0 }), counts({ users: 0 })), null, 'an empty service stays empty — nothing to protect');
  assert.equal(detectDataDrop(counts({ users: 10 }), counts({ users: 5 })), null, 'exactly half is not a collapse');
  assert.equal(detectDataDrop(counts({ users: 10 }), counts({ users: 4 })), 'accounts_dropped_over_half');
  assert.equal(detectDataDrop(counts({ users: 4 }), counts({ users: 2 })), null, 'tiny services are not alarmed by normal churn');
  assert.equal(
    detectDataDrop(counts({ users: 30, conversations: 100 }), counts({ users: 30, conversations: 20 })),
    'records_dropped_over_half'
  );
  assert.equal(detectDataDrop(counts({ users: 30, conversations: 100 }), counts({ users: 40, conversations: 140 })), null);
});

test('H4: план ротации учитывает только хорошие копии и сортирует по времени, а не по имени', () => {
  const at = (day: number, suspect = false, tag = 'aaaaaa'): BackupObject => ({
    name: backupFileName(new Date(BASE + day * DAY), { suspect, random: tag }),
    size: 1,
    modified: 0,
  });
  const list = [at(0), at(1), at(2, true, 'ffffff'), at(3), at(4, true, '000000'), at(5), at(6, true, '111111'), at(7, true, '222222')];
  const plan = planRetention(list, { retention: 2, suspectRetention: 2 });
  assert.deepEqual(plan.keepGood.sort(), [list[3].name, list[5].name].sort());
  assert.deepEqual(plan.deleteGood.sort(), [list[0].name, list[1].name].sort());
  assert.deepEqual(plan.keepSuspect.sort(), [list[6].name, list[7].name].sort());
  assert.deepEqual(plan.deleteSuspect.sort(), [list[2].name, list[4].name].sort());
  // Never plans to delete every good backup, whatever the settings.
  const zero = planRetention([at(0), at(1)], { retention: 0, suspectRetention: 0 });
  assert.equal(zero.deleteGood.length, 1, 'retention below 1 is treated as 1');
  assert.equal(planRetention([], { retention: 3, suspectRetention: 3 }).deleteGood.length, 0);
});

test('H4: плановая копия не делается, если свежая уже есть (шторм перезапусков экземпляров)', () => {
  const HOUR = 3_600_000;
  const list = (hoursAgo: number[], now: number): BackupObject[] =>
    hoursAgo.map((h) => ({ name: backupFileName(new Date(now - h * HOUR), { random: 'abcdef' }), size: 1, modified: 0 }));
  const now = BASE + 10 * DAY;
  assert.equal(shouldRunScheduledBackup(list([2], now), now, 24 * HOUR), false, 'a 2-hour-old copy is fresh enough for a daily schedule');
  assert.equal(shouldRunScheduledBackup(list([30, 54], now), now, 24 * HOUR), true, 'the newest is older than the interval');
  assert.equal(shouldRunScheduledBackup([], now, 24 * HOUR), true, 'no copies at all');
  assert.equal(shouldRunScheduledBackup(list([21], now), now, 24 * HOUR), false, 'within 90% of the interval counts as fresh');
  // Suspect copies count as copies too: a failing instance must not hammer the storage either.
  assert.equal(
    shouldRunScheduledBackup([{ name: backupFileName(new Date(now - HOUR), { suspect: true, random: 'abcdef' }), size: 1, modified: 0 }], now, 24 * HOUR),
    false
  );
});
