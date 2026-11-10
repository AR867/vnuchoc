/**
 * Family circle: what a helper may send to the person they look after (release 1.1, audit B-07).
 *
 * Rights belong to the PRIMARY person and are enforced on the server — a button hidden in the interface does not stop
 * a direct request. New links start with NOTHING allowed; the primary person turns each right on. Links made by earlier
 * versions keep exactly the behaviour they had (a missing flag for reminders / tips / links meant «allowed»), so nobody
 * loses or gains access silently.
 *
 * There is deliberately NO right to read private chats, the health diary or to act inside the person's account: the
 * family link carries no medical data and no account access at all, and no flag can add it.
 */
export type ShareType = 'instruction' | 'tip' | 'link' | 'lesson' | 'reminder';

export interface FamilyRights {
  allowShareInstructions?: boolean;
  allowSharedReminders?: boolean;
  allowSendTips?: boolean;
  /** Legacy field of earlier versions: stored, never used, never granted. */
  allowAccessibilitySettings?: boolean;
}

/** The rights of a link created now: everything off. */
export const NEW_LINK_RIGHTS = {
  allowShareInstructions: false,
  allowSharedReminders: false,
  allowSendTips: false,
} as const;

export const SHARE_TYPES: readonly ShareType[] = ['instruction', 'tip', 'link', 'lesson', 'reminder'];

/** A human-readable reason when the helper may NOT send this kind of item, otherwise null. */
export function shareDenied(rights: FamilyRights | undefined, type: ShareType): string | null {
  const r = rights ?? {};
  if (type === 'instruction' && r.allowShareInstructions !== true) {
    return 'Основной пользователь не разрешил отправку инструкций.';
  }
  if (type === 'reminder' && r.allowSharedReminders === false) {
    return 'Основной пользователь не разрешил общие напоминания.';
  }
  if ((type === 'tip' || type === 'link' || type === 'lesson') && r.allowSendTips === false) {
    return 'Основной пользователь не разрешил отправку подсказок и ссылок.';
  }
  return null;
}
