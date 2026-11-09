/**
 * Device storage of the health diary — one diary per person (audit C3, M1, M2).
 *
 * - A signed-in person's diary lives under keys that include their account id, so other people who
 *   use the same browser never see it and it can never be uploaded into someone else's account.
 * - The original (unscoped) keys are the «guest» diary: existing data of people who used the diary
 *   before this change stays exactly where it was. Moving guest records into an account is an
 *   explicit action (moveGuestDiaryToAccount) and MOVES them (they are not offered to the next person).
 * - Demo records shown on an empty diary are never personal data: they are not counted, not uploaded,
 *   not moved and not merged.
 */
import {
  BP_STORAGE_KEY,
  MED_STORAGE_KEY,
  parseStoredBloodPressureEntries,
  parseStoredMedicationReminders,
  type BloodPressureEntry,
  type MedicationReminder,
} from './healthDiary.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Diary {
  entries: BloodPressureEntry[];
  medications: MedicationReminder[];
}

const IMPORT_DISMISSED_KEY = 'vnuchok_health_guest_import_dismissed_v1';

export function diaryKeys(userId?: string | null): { bp: string; med: string } {
  if (!userId) return { bp: BP_STORAGE_KEY, med: MED_STORAGE_KEY };
  return { bp: `${BP_STORAGE_KEY}:u:${userId}`, med: `${MED_STORAGE_KEY}:u:${userId}` };
}

/** Records created by the built-in demo (`bp-seed-*`, `med-seed-*`). */
export function isDemoRecordId(id: unknown): boolean {
  return typeof id === 'string' && (id.startsWith('bp-seed-') || id.startsWith('med-seed-'));
}

export function withoutDemoRecords<T extends { id: string }>(list: T[]): T[] {
  return list.filter((item) => !isDemoRecordId(item.id));
}

export function countRealRecords(entries: BloodPressureEntry[], medications: MedicationReminder[]): number {
  return withoutDemoRecords(entries).length + withoutDemoRecords(medications).length;
}

function safeGet(storage: StorageLike, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: StorageLike, key: string, value: string) {
  try {
    storage.setItem(key, value);
  } catch {
    // storage may be full or blocked; the diary then simply stays in memory
  }
}

/** Reads one person's diary (the demo records appear only when nothing has been stored yet). */
export function loadDiary(storage: StorageLike, userId?: string | null): Diary {
  const keys = diaryKeys(userId);
  return {
    entries: parseStoredBloodPressureEntries(safeGet(storage, keys.bp)),
    medications: parseStoredMedicationReminders(safeGet(storage, keys.med)),
  };
}

export function saveDiary(
  storage: StorageLike,
  userId: string | null | undefined,
  entries: BloodPressureEntry[],
  medications: MedicationReminder[]
) {
  const keys = diaryKeys(userId);
  safeSet(storage, keys.bp, JSON.stringify(entries));
  safeSet(storage, keys.med, JSON.stringify(medications));
}

/** The guest diary without demo records — what could be offered to a person who just signed in. */
export function readGuestRealDiary(storage: StorageLike): Diary {
  const guest = loadDiary(storage, null);
  return { entries: withoutDemoRecords(guest.entries), medications: withoutDemoRecords(guest.medications) };
}

/** Merges two diaries by record id. Nothing from either side is lost; demo records are dropped. */
export function mergeDiaries(
  local: Diary,
  remote: Diary
): Diary & { addedEntries: number; addedMedications: number } {
  const localEntries = withoutDemoRecords(local.entries);
  const localIds = new Set(localEntries.map((e) => e.id));
  const incoming = withoutDemoRecords(remote.entries).filter((e) => !localIds.has(e.id));
  const entries = [...localEntries, ...incoming].sort((a, b) => a.timestamp - b.timestamp);

  const meds = new Map<string, MedicationReminder>();
  for (const m of withoutDemoRecords(local.medications)) meds.set(m.id, { ...m, takenDates: [...(m.takenDates || [])] });
  let addedMedications = 0;
  for (const m of withoutDemoRecords(remote.medications)) {
    const existing = meds.get(m.id);
    if (!existing) {
      meds.set(m.id, { ...m, takenDates: [...(m.takenDates || [])] });
      addedMedications++;
    } else {
      existing.takenDates = Array.from(new Set([...existing.takenDates, ...(m.takenDates || [])])).sort();
    }
  }
  return { entries, medications: [...meds.values()], addedEntries: incoming.length, addedMedications };
}

/** Removes the guest diary of this device (after its records were moved into an account). */
export function removeGuestDiary(storage: StorageLike) {
  const keys = diaryKeys(null);
  try {
    storage.removeItem(keys.bp);
    storage.removeItem(keys.med);
  } catch {
    // ignore
  }
}

/**
 * Explicit action: moves the guest diary of this device into the account's diary.
 * Records are MOVED (removed from the guest area) so they are never offered to the next person.
 */
export function moveGuestDiaryToAccount(
  storage: StorageLike,
  userId: string
): { entries: number; medications: number } {
  const guest = readGuestRealDiary(storage);
  if (guest.entries.length === 0 && guest.medications.length === 0) return { entries: 0, medications: 0 };
  const own = loadDiary(storage, userId);
  const merged = mergeDiaries(
    { entries: withoutDemoRecords(own.entries), medications: withoutDemoRecords(own.medications) },
    guest
  );
  saveDiary(storage, userId, merged.entries, merged.medications);
  removeGuestDiary(storage);
  return { entries: guest.entries.length, medications: guest.medications.length };
}

function readDismissed(storage: StorageLike): string[] {
  try {
    const parsed = JSON.parse(safeGet(storage, IMPORT_DISMISSED_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function isGuestImportDismissed(storage: StorageLike, userId: string): boolean {
  return readDismissed(storage).includes(userId);
}

export function dismissGuestImport(storage: StorageLike, userId: string) {
  const list = readDismissed(storage);
  if (!list.includes(userId)) safeSet(storage, IMPORT_DISMISSED_KEY, JSON.stringify([...list, userId]));
}

/** Removes everything this device holds for the account (used when the account is deleted). */
export function clearDiary(storage: StorageLike, userId: string) {
  const keys = diaryKeys(userId);
  try {
    storage.removeItem(keys.bp);
    storage.removeItem(keys.med);
    const rest = readDismissed(storage).filter((id) => id !== userId);
    if (rest.length > 0) storage.setItem(IMPORT_DISMISSED_KEY, JSON.stringify(rest));
    else storage.removeItem(IMPORT_DISMISSED_KEY);
  } catch {
    // ignore
  }
}
