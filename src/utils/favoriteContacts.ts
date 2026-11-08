export type FavoriteContactCategory = 'emergency' | 'social' | 'relatives';

export interface FavoriteContact {
  id: string;
  name: string;
  role: string;
  phone: string;
  category: FavoriteContactCategory;
  icon: string;
  badge?: string;
  isPinned?: boolean;
  isDefault?: boolean;
}

export const FAVORITE_CONTACTS_STORAGE_KEY = 'vnuchok_favorite_contacts_v1';

export const DEFAULT_FAVORITE_CONTACTS: FavoriteContact[] = [
  {
    id: 'fav-ambulance-103',
    name: 'Скорая помощь',
    role: 'Неотложная медицинская помощь круглосуточно',
    phone: '103',
    category: 'emergency',
    icon: '🚑',
    badge: 'Экстренно 24/7',
    isPinned: true,
    isDefault: true,
  },
  {
    id: 'fav-sos-112',
    name: 'Служба спасения 112',
    role: 'Единый экстренный номер (работает даже без сим-карты)',
    phone: '112',
    category: 'emergency',
    icon: '🆘',
    badge: 'Главный номер',
    isPinned: true,
    isDefault: true,
  },
  {
    id: 'fav-social-sfr',
    name: 'Соцзащита и СФР',
    role: 'Единый контакт-центр: пенсии, льготы, соцработник и уход',
    phone: '8 800 100 00 01',
    category: 'social',
    icon: '🏛️',
    badge: 'Бесплатно по РФ',
    isPinned: true,
    isDefault: true,
  },
  {
    id: 'fav-doctor-122',
    name: 'Вызов врача на дом и запись',
    role: 'Единая медицинская справочная поликлиник',
    phone: '122',
    category: 'social',
    icon: '🩺',
    badge: 'Бесплатно по РФ',
    isPinned: true,
    isDefault: true,
  },
  {
    id: 'fav-police-102',
    name: 'Полиция (дежурная часть)',
    role: 'При опасности, угрозах и телефонном мошенничестве',
    phone: '102',
    category: 'emergency',
    icon: '🚓',
    badge: 'С мобильного: 102',
    isPinned: false,
    isDefault: true,
  },
  {
    id: 'fav-relative-child',
    name: 'Дочь / Сын (близкий человек)',
    role: 'Родственник — нажмите «Изменить», чтобы вписать личный номер',
    phone: '+7 (900) 000-00-01',
    category: 'relatives',
    icon: '❤️',
    badge: 'Семья и близкие',
    isPinned: true,
    isDefault: true,
  },
  {
    id: 'fav-relative-grandchild',
    name: 'Внук / Внучка',
    role: 'Помощь с телефоном и делами — можно изменить номер в любой момент',
    phone: '+7 (900) 000-00-02',
    category: 'relatives',
    icon: '💛',
    badge: 'Семья и близкие',
    isPinned: true,
    isDefault: true,
  },
];

/**
 * Formats a raw phone string into a clean `tel:` URI for instant one-tap dialing.
 */
export function buildTelHref(phone: string): string {
  const raw = String(phone || '').trim();
  const hasPlus = raw.startsWith('+');
  const digits = raw.replace(/\D/g, '');
  if (!digits) return 'tel:112';
  return `tel:${hasPlus ? '+' : ''}${digits}`;
}

/**
 * Validates user-supplied contact fields for adding or editing a favorite contact.
 */
export function validateFavoriteContactInput(input: {
  name: string;
  phone: string;
  role?: string;
  category?: string;
}): { valid: boolean; error?: string; cleanedPhone?: string } {
  const name = String(input.name || '').trim();
  if (!name || name.length < 2) {
    return {
      valid: false,
      error: 'Пожалуйста, укажите имя или название контакта (например: «Дочь Анна» или «Участковый врач»).',
    };
  }
  if (name.length > 60) {
    return {
      valid: false,
      error: 'Имя контакта слишком длинное (максимум 60 символов).',
    };
  }

  const rawPhone = String(input.phone || '').trim();
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length < 3) {
    return {
      valid: false,
      error: 'Пожалуйста, введите корректный номер телефона (минимум 3 цифры, например 103, 112 или +7 999 123-45-67).',
    };
  }
  if (digits.length > 15) {
    return {
      valid: false,
      error: 'В номере телефона слишком много цифр. Проверьте правильность ввода.',
    };
  }

  return {
    valid: true,
    cleanedPhone: formatDisplayPhone(rawPhone),
  };
}

/**
 * Formats Russian mobile/toll-free or short emergency numbers into an easy-to-read senior-friendly format.
 */
export function formatDisplayPhone(rawPhone: string): string {
  const trimmed = String(rawPhone || '').trim();
  const digits = trimmed.replace(/\D/g, '');

  // Short emergency numbers (101, 102, 103, 104, 112, 122, 900)
  if (digits.length >= 3 && digits.length <= 4) {
    return digits;
  }

  // 11-digit Russian phone numbers (8800..., 89..., +79...)
  if (digits.length === 11) {
    if (digits.startsWith('8800')) {
      return `8 800 ${digits.slice(4, 7)}-${digits.slice(7, 9)}-${digits.slice(9, 11)}`;
    }
    if (digits.startsWith('7') || digits.startsWith('8')) {
      const prefix = trimmed.startsWith('+7') || digits.startsWith('7') ? '+7' : '8';
      return `${prefix} (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7, 9)}-${digits.slice(9, 11)}`;
    }
  }

  return trimmed;
}

/**
 * Filters favorite contacts by category and sorts pinned contacts first.
 */
export function filterFavoriteContacts(
  contacts: FavoriteContact[],
  category: 'all' | FavoriteContactCategory
): FavoriteContact[] {
  const list = Array.isArray(contacts) ? contacts : DEFAULT_FAVORITE_CONTACTS;
  const filtered =
    category === 'all' ? list : list.filter((item) => item.category === category);

  return [...filtered].sort((a, b) => {
    const pinA = a.isPinned ? 1 : 0;
    const pinB = b.isPinned ? 1 : 0;
    return pinB - pinA;
  });
}

/**
 * Loads favorite contacts from storage JSON string, merging gracefully with defaults if empty or corrupted.
 */
export function parseFavoriteContactsStorage(rawJson: string | null): FavoriteContact[] {
  if (!rawJson) return [...DEFAULT_FAVORITE_CONTACTS];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [...DEFAULT_FAVORITE_CONTACTS];
    }
    const validItems = parsed.filter(
      (c) =>
        c &&
        typeof c.id === 'string' &&
        typeof c.name === 'string' &&
        typeof c.phone === 'string' &&
        ['emergency', 'social', 'relatives'].includes(c.category)
    );
    return validItems.length > 0 ? validItems : [...DEFAULT_FAVORITE_CONTACTS];
  } catch {
    return [...DEFAULT_FAVORITE_CONTACTS];
  }
}

export function getCategoryMeta(category: FavoriteContactCategory): {
  label: string;
  badgeBg: string;
  defaultIcon: string;
} {
  switch (category) {
    case 'emergency':
      return {
        label: 'Скорая и экстренные',
        badgeBg: 'bg-red-100 text-red-900 dark:bg-red-950/70 dark:text-red-200 border-red-300 dark:border-red-800',
        defaultIcon: '🚑',
      };
    case 'social':
      return {
        label: 'Соцзащита и врачи',
        badgeBg: 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200 border-amber-300 dark:border-amber-800',
        defaultIcon: '🏛️',
      };
    case 'relatives':
      return {
        label: 'Родственники и близкие',
        badgeBg: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200 border-emerald-300 dark:border-emerald-800',
        defaultIcon: '❤️',
      };
  }
}
