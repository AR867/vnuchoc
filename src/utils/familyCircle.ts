export type FamilyRole = 'primary' | 'helper' | 'coordinator';

export interface FamilyPermissions {
  allowSettingsHelp: boolean;
  allowShareInstructions: boolean;
  allowSharedReminders?: boolean;
  allowSendTips?: boolean;
}

export type SharedFamilyItemType = 'instruction' | 'tip' | 'link' | 'lesson' | 'reminder';

export interface SharedFamilyItem {
  id: string;
  type?: SharedFamilyItemType;
  fromUsername: string;
  instructionId?: string;
  instructionTitle: string;
  note: string;
  externalUrl?: string;
  lessonId?: string;
  reminderDate?: string;
  reminderTime?: string;
  status?: 'pending' | 'accepted' | 'declined';
  createdAt: number;
}

export interface FamilyLinkRecord {
  id: string;
  inviteCode: string;
  primaryUserId: string;
  primaryUsername: string;
  helperUserId?: string;
  helperUsername?: string;
  helperRole?: 'helper' | 'coordinator';
  relationLabel: string;
  status: 'pending' | 'active' | 'revoked';
  permissions: FamilyPermissions;
  sharedItems: SharedFamilyItem[];
  createdAt: number;
  updatedAt: number;
}

export const FAMILY_ROLE_LABELS: Record<FamilyRole, { title: string; subtitle: string }> = {
  primary: {
    title: 'Основной пользователь (старший родственник)',
    subtitle: 'Принимает заботу близких, получает рекомендованные инструкции и сам управляет доступом.',
  },
  helper: {
    title: 'Родственник-помощник (сын, дочь, внук)',
    subtitle: 'Может делиться полезными пошаговыми инструкциями, подсказками и помогать с настройкой крупного шрифта.',
  },
  coordinator: {
    title: 'Координатор семьи',
    subtitle: 'Помогает организовывать общие семейные напоминания, подсказки по урокам и бережную поддержку.',
  },
};

export const FAMILY_PRIVACY_GUARANTEES = [
  'Личные переписки с помощником Винни строго конфиденциальны и НИКОГДА не показываются родственнику.',
  'Пароли, коды двухфакторной защиты (2FA) и доступ к входу в аккаунт никогда не передаются.',
  'Личные фотографии, скриншоты и записи «Дневника здоровья» хранятся только у самого пользователя.',
  'Вы можете в любой момент одной кнопкой отключить семейную связь или отозвать любое разрешение.',
];

export function normalizeInviteCode(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
}

export function isValidInviteCode(raw: string): boolean {
  const code = normalizeInviteCode(raw);
  return /^FAM-[A-Z0-9]{6,12}$/.test(code);
}

export function buildFamilyInviteLink(baseOrigin: string, inviteCode: string): string {
  const cleanOrigin = String(baseOrigin || 'https://vnuchok.ru').replace(/\/+$/, '');
  const code = normalizeInviteCode(inviteCode);
  return `${cleanOrigin}/?view=family&invite=${encodeURIComponent(code)}`;
}

export function canHelperPerformAction(
  link: Pick<FamilyLinkRecord, 'status' | 'permissions'>,
  action:
    | 'settings'
    | 'share_instruction'
    | 'share_reminder'
    | 'send_tip'
    | 'read_private_chats'
    | 'access_account'
): boolean {
  if (!link || link.status !== 'active') return false;
  if (action === 'read_private_chats' || action === 'access_account') {
    // Strictly forbidden by design
    return false;
  }
  if (action === 'settings') {
    return Boolean(link.permissions.allowSettingsHelp);
  }
  if (action === 'share_instruction') {
    return Boolean(link.permissions.allowShareInstructions);
  }
  if (action === 'share_reminder') {
    return Boolean(link.permissions.allowSharedReminders ?? link.permissions.allowShareInstructions);
  }
  if (action === 'send_tip') {
    return Boolean(link.permissions.allowSendTips ?? link.permissions.allowShareInstructions);
  }
  return false;
}

