/**
 * One-time cleanup of things earlier versions invented for the person.
 *
 * Older versions seeded the browser with made-up reminders («Позвонить дочери…», «Передать показания счётчиков…») and
 * notifications (a welcome message and a safety tip) — which also put a fake «5» on the bell. Those items are removed
 * from localStorage, but ONLY if they are still exactly as the app wrote them: a reminder the person edited, completed
 * or created themselves is theirs and stays.
 */
interface Seed {
  id: string;
  title: string;
  createdAt: number;
}

const REMINDER_SEEDS: Seed[] = [
  { id: 'r1', title: 'Позвонить дочери и узнать как дела', createdAt: 1730000000000 },
  { id: 'r2', title: 'Передать показания счётчиков воды и света', createdAt: 1730000000000 },
  { id: 'r3', title: 'Оплатить квитанцию ЖКХ без комиссии', createdAt: 1730000000000 },
  { id: 'rem-meters', title: 'Передать показания счётчиков воды и света', createdAt: 1760000000000 },
  { id: 'rem-bills', title: 'Оплатить коммунальные услуги без комиссии', createdAt: 1760000001000 },
];

const NOTIFICATION_SEEDS: Seed[] = [
  { id: 'notif-welcome-8', title: 'Добро пожаловать в Декабрьское обновление 2026 💙', createdAt: 1730000000000 },
  { id: 'notif-security-tip', title: 'Памятка безопасности', createdAt: 1730000000000 },
];

const isUntouchedSeed = (item: unknown, seeds: Seed[]): boolean => {
  const it = item as { id?: unknown; title?: unknown; createdAt?: unknown; completed?: unknown } | null;
  if (!it || typeof it !== 'object') return false;
  const seed = seeds.find((s) => s.id === it.id);
  return !!seed && it.title === seed.title && it.createdAt === seed.createdAt && it.completed !== true;
};

export const LEGACY_SEEDS_FLAG = 'vnuchok_legacy_seeds_purged_v1';

export interface PurgeResult {
  remindersRemoved: number;
  notificationsRemoved: number;
}

/** Safe to call on every start: it does its work once and never throws (storage can be blocked or full). */
export function purgeLegacySeeds(storage: Pick<Storage, 'getItem' | 'setItem'>): PurgeResult {
  const result: PurgeResult = { remindersRemoved: 0, notificationsRemoved: 0 };
  try {
    if (storage.getItem(LEGACY_SEEDS_FLAG)) return result;
    const clean = (key: string, seeds: Seed[]): number => {
      const raw = storage.getItem(key);
      if (!raw) return 0;
      let list: unknown;
      try {
        list = JSON.parse(raw);
      } catch {
        return 0; // not ours to repair
      }
      if (!Array.isArray(list)) return 0;
      const kept = list.filter((x) => !isUntouchedSeed(x, seeds));
      if (kept.length !== list.length) storage.setItem(key, JSON.stringify(kept));
      return list.length - kept.length;
    };
    result.remindersRemoved = clean('vnuchok_reminders_v1', REMINDER_SEEDS);
    result.notificationsRemoved = clean('vnuchok_notifications_v1', NOTIFICATION_SEEDS);
    storage.setItem(LEGACY_SEEDS_FLAG, '1');
  } catch {
    /* storage unavailable: nothing to clean */
  }
  return result;
}
