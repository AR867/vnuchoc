/**
 * P1.2 · audit C3 / M1 / M2 — the health diary kept on the device is owned by one person:
 * it is stored per account, demo records are never treated as personal data, moving guest records
 * into an account is explicit, and restoring from the account merges instead of overwriting.
 * Synthetic data only.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BP_STORAGE_KEY,
  MED_STORAGE_KEY,
  type BloodPressureEntry,
  type MedicationReminder,
} from './healthDiary.ts';
import {
  clearDiary,
  countRealRecords,
  diaryKeys,
  dismissGuestImport,
  isDemoRecordId,
  isGuestImportDismissed,
  loadDiary,
  mergeDiaries,
  moveGuestDiaryToAccount,
  readGuestRealDiary,
  saveDiary,
  withoutDemoRecords,
  type StorageLike,
} from './healthDiaryStorage.ts';

function fakeStorage(): StorageLike & { dump(): Record<string, string> } {
  const m = new Map<string, string>();
  return {
    getItem: (k) => (m.has(k) ? (m.get(k) as string) : null),
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    dump: () => Object.fromEntries(m),
  };
}

const bp = (id: string, sys: number, ts = 1000): BloodPressureEntry => ({
  id,
  systolic: sys,
  diastolic: 90,
  pulse: 70,
  dateLabel: 'тест',
  timestamp: ts,
});
const med = (id: string, taken: string[] = [], createdAt = 1): MedicationReminder => ({
  id,
  name: `Лекарство ${id}`,
  dosage: '1 таблетка',
  time: '09:00',
  scheduleNote: '',
  takenDates: taken,
  createdAt,
});

test('C3: у гостя прежние ключи (данные существующих пользователей остаются на месте), у вошедших — свои', () => {
  assert.deepEqual(diaryKeys(null), { bp: BP_STORAGE_KEY, med: MED_STORAGE_KEY });
  assert.deepEqual(diaryKeys(undefined), { bp: BP_STORAGE_KEY, med: MED_STORAGE_KEY });
  const a = diaryKeys('usr_1790000000000_aaaaaaaa');
  const b = diaryKeys('usr_1790000000001_bbbbbbbb');
  assert.notEqual(a.bp, BP_STORAGE_KEY);
  assert.notEqual(a.bp, b.bp);
  assert.notEqual(a.med, b.med);
  assert.ok(a.bp.startsWith(BP_STORAGE_KEY) && a.med.startsWith(MED_STORAGE_KEY));
});

test('C3: показания одного человека не видны другому на том же устройстве', () => {
  const st = fakeStorage();
  const A = 'usr_1790000000000_aaaaaaaa';
  const B = 'usr_1790000000001_bbbbbbbb';
  saveDiary(st, A, [bp('a1', 177)], [med('mA')]);
  const forB = loadDiary(st, B);
  assert.ok(!forB.entries.some((e) => e.systolic === 177), "A's reading must not be visible to B");
  assert.ok(!forB.medications.some((m) => m.id === 'mA'));
  const asGuest = loadDiary(st, null);
  assert.ok(!asGuest.entries.some((e) => e.systolic === 177), "an account's diary is not the guest diary");
  // A still sees their own data.
  assert.ok(loadDiary(st, A).entries.some((e) => e.systolic === 177));
});

test('M1: демонстрационные записи не считаются данными человека и не переносятся', () => {
  assert.equal(isDemoRecordId('bp-seed-1'), true);
  assert.equal(isDemoRecordId('med-seed-2'), true);
  assert.equal(isDemoRecordId('bp-1790000000000-x'), false);
  const st = fakeStorage();
  // A fresh diary shows the demo records (existing screen behaviour) …
  const fresh = loadDiary(st, 'usr_1790000000000_aaaaaaaa');
  assert.ok(fresh.entries.some((e) => isDemoRecordId(e.id)));
  // … but they count as nothing and never travel anywhere.
  assert.equal(countRealRecords(fresh.entries, fresh.medications), 0);
  assert.deepEqual(withoutDemoRecords(fresh.entries), []);
  assert.deepEqual(withoutDemoRecords(fresh.medications), []);
  assert.equal(countRealRecords([bp('r1', 120), ...fresh.entries], [med('m1')]), 2);
});

test('C3: перенос гостевых записей в аккаунт — только явно, без демо-записей, один раз и «из» гостевой области', () => {
  const st = fakeStorage();
  const A = 'usr_1790000000000_aaaaaaaa';
  const B = 'usr_1790000000001_bbbbbbbb';
  saveDiary(st, null, [bp('g1', 150), bp('bp-seed-1', 132)], [med('mg', ['2026-11-01'])]);
  assert.equal(readGuestRealDiary(st).entries.length, 1, 'only the real guest record is offered');

  // Nothing moves by itself: A's diary is untouched until the explicit action.
  assert.ok(!loadDiary(st, A).entries.some((e) => e.id === 'g1'));

  const moved = moveGuestDiaryToAccount(st, A);
  assert.deepEqual(moved, { entries: 1, medications: 1 });
  assert.ok(loadDiary(st, A).entries.some((e) => e.id === 'g1'));
  assert.deepEqual(
    loadDiary(st, A).entries.map((e) => e.id),
    ['g1'],
    'exactly the moved real record — the guest demo record did not come along'
  );
  // Moved, not copied: the next person who signs in is not offered the same records again.
  assert.equal(readGuestRealDiary(st).entries.length, 0);
  assert.equal(readGuestRealDiary(st).medications.length, 0);
  assert.ok(!loadDiary(st, B).entries.some((e) => e.id === 'g1'));
  assert.deepEqual(moveGuestDiaryToAccount(st, B), { entries: 0, medications: 0 });
});

test('C3: отказ от переноса запоминается для этого аккаунта, но не для других', () => {
  const st = fakeStorage();
  const A = 'usr_1790000000000_aaaaaaaa';
  const B = 'usr_1790000000001_bbbbbbbb';
  assert.equal(isGuestImportDismissed(st, A), false);
  dismissGuestImport(st, A);
  assert.equal(isGuestImportDismissed(st, A), true);
  assert.equal(isGuestImportDismissed(st, B), false);
});

test('C3: удаление аккаунта очищает дневник только этого человека на устройстве', () => {
  const st = fakeStorage();
  const A = 'usr_1790000000000_aaaaaaaa';
  const B = 'usr_1790000000001_bbbbbbbb';
  saveDiary(st, A, [bp('a1', 111)], []);
  saveDiary(st, B, [bp('b1', 122)], []);
  saveDiary(st, null, [bp('g1', 133)], []);
  dismissGuestImport(st, A);
  clearDiary(st, A);
  assert.ok(!loadDiary(st, A).entries.some((e) => e.id === 'a1'));
  assert.equal(isGuestImportDismissed(st, A), false);
  assert.ok(loadDiary(st, B).entries.some((e) => e.id === 'b1'));
  assert.ok(loadDiary(st, null).entries.some((e) => e.id === 'g1'));
});

test('M2: восстановление из аккаунта сливает записи по id — ничего локального не теряется', () => {
  const local = {
    entries: [bp('l1', 166, 3000), bp('both', 140, 2000)],
    medications: [med('m1', ['2026-11-08']), med('mLocal')],
  };
  const remote = {
    entries: [bp('r1', 120, 1000), bp('both', 999, 2000)],
    medications: [med('m1', ['2026-11-07']), med('mRemote')],
  };
  const merged = mergeDiaries(local, remote);
  assert.deepEqual(merged.entries.map((e) => e.id), ['r1', 'both', 'l1'], 'ordered by time');
  assert.equal(merged.entries.find((e) => e.id === 'both')!.systolic, 140, 'the local record wins for the same id');
  assert.ok(merged.entries.some((e) => e.id === 'l1'), 'the unsynced local reading survives the restore');
  assert.deepEqual(merged.medications.find((m) => m.id === 'm1')!.takenDates, ['2026-11-07', '2026-11-08']);
  assert.deepEqual(merged.medications.map((m) => m.id).sort(), ['m1', 'mLocal', 'mRemote']);
  assert.equal(merged.addedEntries, 1);
  assert.equal(merged.addedMedications, 1);
  // Merging is idempotent.
  const again = mergeDiaries({ entries: merged.entries, medications: merged.medications }, remote);
  assert.equal(again.addedEntries, 0);
  assert.equal(again.addedMedications, 0);
  assert.equal(again.entries.length, merged.entries.length);
});

test('M2: слияние не переносит демо-записи из аккаунта', () => {
  const merged = mergeDiaries(
    { entries: [bp('l1', 120)], medications: [] },
    { entries: [bp('bp-seed-1', 132), bp('r1', 125)], medications: [med('med-seed-1')] }
  );
  assert.deepEqual(merged.entries.map((e) => e.id).sort(), ['l1', 'r1']);
  assert.equal(merged.medications.length, 0);
});

test('повреждённое хранилище не ломает дневник', () => {
  const st = fakeStorage();
  const A = 'usr_1790000000000_aaaaaaaa';
  st.setItem(diaryKeys(A).bp, '{not json');
  st.setItem(diaryKeys(A).med, '42');
  const d = loadDiary(st, A);
  assert.ok(Array.isArray(d.entries) && Array.isArray(d.medications));
});
