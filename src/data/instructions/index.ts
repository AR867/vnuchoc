import type { Instruction, ServiceCategory, ServiceItem } from '../../types/instructions.ts';
import { INSTRUCTION_CATEGORIES } from './categories.ts';
import { SERVICES_CATALOG } from './services.ts';
import { SOCIAL_INSTRUCTIONS } from './social.ts';
import { MEDIA_INSTRUCTIONS } from './media.ts';
import { GOV_INSTRUCTIONS } from './gov.ts';
import { FINANCE_INSTRUCTIONS } from './finance.ts';
import { ECOMMERCE_INSTRUCTIONS } from './ecommerce.ts';
import { TRANSPORT_INSTRUCTIONS } from './transport.ts';
import { YANDEX_INSTRUCTIONS } from './yandex.ts';
import { CLASSIFIEDS_INSTRUCTIONS } from './classifieds.ts';
import { TELECOM_INSTRUCTIONS } from './telecom.ts';
import { SECURITY_INSTRUCTIONS } from './security.ts';
import { EMAIL_AND_CLOUD_INSTRUCTIONS } from './emailAndCloud.ts';
import { RUSSIAN_APPS_EXTRA_INSTRUCTIONS } from './russianAppsExtra.ts';
import { SEARCH_AND_DEVICES_INSTRUCTIONS } from './searchAndDevices.ts';
import { SECURITY_HEALTH_PENSIONS_INSTRUCTIONS } from './securityHealthPensions.ts';
import { DECEMBER_2026_INSTRUCTIONS } from './december2026Update.ts';

// Additional legacy & everyday device guides preserved for full compatibility
const PRESERVED_DEVICE_INSTRUCTIONS: Instruction[] = [
  {
    id: 'android-fontsize',
    serviceId: 'font-display-size',
    serviceName: 'Смартфон Android',
    category: 'Смартфоны и цифровая грамотность',
    categoryId: 'smartphones',
    title: 'Как быстро увеличить шрифт на телефоне Android',
    description: 'Как сделать все буквы на экране крупными и четкими, чтобы читать без очков.',
    targetAudience: 'Для людей с ослабленным зрением.',
    prerequisites: 'Любой смартфон на базе Android (Samsung, Xiaomi, Realme, Honor, Tecno).',
    shortSummary: [
      'Откройте «Настройки» телефона.',
      'Выберите раздел «Экран» (или «Дисплей»).',
      'Передвиньте ползунок «Размер шрифта» вправо до комфортного размера.',
    ],
    steps: [
      {
        title: 'Откройте «Настройки» телефона',
        description: 'Найдите на рабочем столе значок серой шестеренки с надписью «Настройки».',
        screenVisual: 'Иконка зубчатого колеса.',
        detailTips: ['Также открыть настройки можно, опустив верхнюю шторку экрана и нажав на маленькую шестерёнку в углу.'],
      },
      {
        title: 'Найдите раздел «Экран» (или «Дисплей»)',
        description: 'Пролистайте список пальцем вниз и коснитесь пункта «Экран».',
        screenVisual: 'Пункт меню с иконкой солнца или дисплея.',
        detailTips: ['На телефонах Samsung раздел называется «Дисплей», на Xiaomi и Realme — «Экран и яркость».'],
      },
      {
        title: 'Выберите «Размер текста» (или «Размер шрифта»)',
        description: 'Передвиньте круглый ползунок вправо до комфортного для глаз размера.',
        screenVisual: 'Образец текста, который увеличивается прямо на глазах.',
        detailTips: ['В этом же меню можно включить переключатель «Жирный шрифт» для повышенной контрастности букв.'],
      },
    ],
    commonMistakes: 'Слишком сильное увеличение масштаба экрана, из-за которого некоторые кнопки не помещаются.',
    troubleshooting: 'Если текст увеличился, но в браузере все еще мелкий, увеличьте шрифт отдельно в настройках браузера.',
    securityTips: 'Изменение размера шрифта безопасно и не затрагивает личные данные и фотографии.',
    relatedInstructionIds: ['font-display-size-guide', 'yandex-browser-reading', 'a11y-talkback'],
    verifiedDate: '19.10.2026',
    sourceLabel: 'Справка Android',
    sourceUrl: 'https://support.google.com/android',
    icon: '📱',
    difficulty: 'easy',
    readTimeMinutes: 3,
    tags: ['шрифт', 'крупный текст', 'смартфон', 'экран', 'зрение'],
  },
  {
    id: 'settings-wifi',
    serviceId: 'wifi-mobile-internet',
    serviceName: 'Домашний Wi-Fi',
    category: 'Смартфоны и цифровая грамотность',
    categoryId: 'smartphones',
    title: 'Как подключиться к домашнему Wi-Fi',
    description: 'Как пользоваться быстрым домашним интернетом и экономить мобильный трафик.',
    targetAudience: 'Для всех владельцев смартфонов дома.',
    prerequisites: 'Имя домашней сети и пароль с наклейки на роутере.',
    shortSummary: [
      'Опустите верхнюю шторку уведомлений.',
      'Зажмите значок Wi-Fi на 2 секунды.',
      'Выберите имя вашей домашней сети и введите пароль с роутера.',
    ],
    steps: [
      {
        title: 'Опустите «шторку» уведомлений',
        description: 'Проведите пальцем от самого верхнего края экрана вниз.',
        screenVisual: 'Панель быстрых значков: Wi-Fi, Фонарик, Звук, Bluetooth.',
        detailTips: ['На iPhone проведите пальцем из правого верхнего угла экрана вниз.'],
      },
      {
        title: 'Зажмите пальцем значок Wi-Fi',
        description: 'Удерживайте значок с дугообразными полосками 2 секунды — откроется список сетей.',
        screenVisual: 'Список названий сетей вокруг вашей квартиры.',
        detailTips: ['Либо откройте приложение «Настройки» → «Сеть и интернет» (или «Wi-Fi»).'],
      },
      {
        title: 'Выберите имя вашей домашней сети',
        description: 'Коснитесь вашей сети и введите пароль с роутера (соблюдая большие и маленькие буквы).',
        screenVisual: 'Поле «Пароль» со значком глаза, чтобы видеть введенные символы.',
        detailTips: ['Нажмите на значок перечёркнутого глаза справа в поле пароля, чтобы видеть буквы при наборе и не ошибиться.'],
      },
      {
        title: 'Нажмите «Подключиться»',
        description: 'Под именем сети появится надпись «Подключено». Значок Wi-Fi появится вверху экрана.',
        screenVisual: 'Синий значок антенны в верхней строке состояния.',
        detailTips: ['В следующий раз при возвращении домой телефон подключится к вашей сети сам без ввода пароля.'],
      },
    ],
    commonMistakes: 'Путаница между латинской буквой O и цифрой 0 в пароле роутера.',
    troubleshooting: 'Перезагрузите роутер, выдернув его из розетки на 20 секунд, и попробуйте снова.',
    securityTips: 'Не подключайтесь к открытым уличным сетям Wi-Fi без пароля в кафе и метро для входа в банковские приложения.',
    relatedInstructionIds: ['wifi-mobile-internet-guide', 'security-password-guide'],
    verifiedDate: '19.10.2026',
    sourceLabel: 'Справка Android: Подключение к Wi-Fi',
    sourceUrl: 'https://support.google.com/android/answer/9075847',
    icon: '📶',
    difficulty: 'easy',
    readTimeMinutes: 4,
    tags: ['wifi', 'интернет', 'роутер', 'подключение', 'пароль'],
  },
  {
    id: 'a11y-talkback',
    serviceId: 'accessibility-vision-hearing',
    serviceName: 'Доступность (TalkBack)',
    category: 'Смартфоны и цифровая грамотность',
    categoryId: 'smartphones',
    title: 'Как настроить озвучивание экрана (TalkBack)',
    description: 'Специальная функция для слабовидящих, которая вслух читает все элементы экрана телефона.',
    targetAudience: 'Для пользователей с серьезными нарушениями зрения.',
    prerequisites: 'Смартфон Android.',
    shortSummary: [
      'Откройте Настройки → Спец. возможности.',
      'Включите службу TalkBack.',
      'Касание выбирает элемент, двойное быстрое касание открывает его.',
    ],
    steps: [
      {
        title: 'Откройте Настройки → Спец. возможности',
        description: 'Пролистайте настройки вниз до раздела «Специальные возможности».',
        screenVisual: 'Значок с силуэтом человека с расставленными руками.',
        detailTips: ['На iPhone аналогичная функция называется «VoiceOver» и находится в разделе «Настройки → Универсальный доступ».'],
      },
      {
        title: 'Выберите «TalkBack»',
        description: 'Ознакомьтесь с кратким обучением жестам управления (касание для выбора, двойное касание для нажатия).',
        screenVisual: 'Переключатель включения службы TalkBack.',
        detailTips: ['Для прокрутки списка вверх или вниз в режиме TalkBack проводите по экрану двумя пальцами одновременно.'],
      },
      {
        title: 'Включите озвучивание',
        description: 'Теперь телефон будет голосом проговаривать каждую кнопку и текст, к которому вы прикасаетесь.',
        screenVisual: 'Зеленая рамка вокруг выбранного элемента экрана.',
        detailTips: ['Если вам нужно лишь иногда слушать статьи вслух без смены управления, используйте функцию «Озвучивание при нажатии».'],
      },
    ],
    commonMistakes: 'Случайное включение без знания жестов.',
    troubleshooting: 'Быстро выключить TalkBack можно одновременным удержанием обеих кнопок громкости 3 секунды.',
    securityTips: 'Функция встроенная и полностью безопасная.',
    relatedInstructionIds: ['accessibility-vision-hearing-guide', 'android-fontsize'],
    verifiedDate: '19.10.2026',
    sourceLabel: 'Справка Google Accessibility',
    sourceUrl: 'https://support.google.com/accessibility/android/answer/6283677',
    icon: '👁️',
    difficulty: 'medium',
    readTimeMinutes: 4,
    tags: ['озвучивание', 'зрение', 'спец возможности', 'talkback', 'доступность'],
  },
];

// Combine all instructions into a unified, structured master database
export const ALL_INSTRUCTIONS: Instruction[] = [
  ...DECEMBER_2026_INSTRUCTIONS,
  ...SOCIAL_INSTRUCTIONS,
  ...MEDIA_INSTRUCTIONS,
  ...GOV_INSTRUCTIONS,
  ...FINANCE_INSTRUCTIONS,
  ...ECOMMERCE_INSTRUCTIONS,
  ...TRANSPORT_INSTRUCTIONS,
  ...YANDEX_INSTRUCTIONS,
  ...SEARCH_AND_DEVICES_INSTRUCTIONS,
  ...SECURITY_HEALTH_PENSIONS_INSTRUCTIONS,
  ...CLASSIFIEDS_INSTRUCTIONS,
  ...TELECOM_INSTRUCTIONS,
  ...SECURITY_INSTRUCTIONS,
  ...EMAIL_AND_CLOUD_INSTRUCTIONS,
  ...RUSSIAN_APPS_EXTRA_INSTRUCTIONS,
  ...PRESERVED_DEVICE_INSTRUCTIONS,
];

// Compatibility export with previous data module
export const INSTRUCTIONS_DATA: Instruction[] = ALL_INSTRUCTIONS;

// List of all category names for quick chips and dropdowns
export const INSTRUCTIONS_CATEGORIES: string[] = [
  'Все',
  ...INSTRUCTION_CATEGORIES.map((c) => c.name),
];

// Re-export constants
export { INSTRUCTION_CATEGORIES, SERVICES_CATALOG };

// Map multi-service guides so every service in SERVICES_CATALOG matches its guides
const MULTI_SERVICE_GUIDE_MAPPING: Record<string, string[]> = {
  premier: ['cinemas-wink-ivi-premier', 'ok-video-premier-ivi-zvuk-guide'],
  'ok-video': ['ok-video-premier-ivi-zvuk-guide'],
  zvuk: ['music-yandex-zvuk', 'ok-video-premier-ivi-zvuk-guide'],
  megamarket: ['yandex-market-megamarket-guide'],
  'yandex-go-delivery': ['samokat-lavka-express-guide', 'food-delivery-guide'],
  tutu: ['rzd-tutu-train-guide', 'aeroflot-tutu-travel-guide'],
  'yandex-translate': ['yandex-tools-alice-guide', 'yandex-search-calendar-weather-guide'],
  'yandex-weather': ['yandex-tools-alice-guide', 'yandex-search-calendar-weather-guide'],
  'yandex-calendar': ['yandex-search-calendar-weather-guide'],
  hh: ['profi-hh-services-guide'],
  megafon: ['mobile-operators-balance-guide', 'beeline-megafon-t2-detailed-guide', 'telecom-tariff-expenses-unsub-guide'],
  t2: ['mobile-operators-balance-guide', 'beeline-megafon-t2-detailed-guide', 'telecom-tariff-expenses-unsub-guide'],
  beeline: ['mobile-operators-balance-guide', 'beeline-megafon-t2-detailed-guide', 'telecom-tariff-expenses-unsub-guide'],
  mts: ['mobile-operators-balance-guide', 'telecom-tariff-expenses-unsub-guide'],
  rostelecom: ['rostelecom-cabinet-guide', 'telecom-tariff-expenses-unsub-guide'],
  cdek: ['pochta-cdek-parcels-guide', '5post-boxberry-cdek-guide'],
  'android-device': ['android-smartphone-master-guide', 'android-fontsize'],
  'wifi-mobile-internet': ['wifi-mobile-internet-guide', 'settings-wifi'],
  'app-install-update': ['app-install-and-update-guide', 'security-rustore-install-guide'],
  'app-permissions': ['app-permissions-detailed-guide', 'security-permissions-guide'],
  'phone-backup': ['phone-backup-guide', 'security-permissions-guide'],
  'font-display-size': ['font-display-size-guide', 'android-fontsize'],
  'accessibility-vision-hearing': ['accessibility-vision-hearing-guide', 'a11y-talkback'],
  'official-doctor-booking': ['health-doctor-appointment-official', 'doctor-booking-guide'],
  'pension-official-info': ['pensions-official-info-guide', 'sfr-pension-guide'],
  mvideo: ['dns-mvideo-electronics-guide'],
  'dns-shop': ['dns-mvideo-electronics-guide'],
  lemanapro: ['lemanapro-vseinstrumenti-home-guide'],
  vseinstrumenti: ['lemanapro-vseinstrumenti-home-guide'],
  detmir: ['detmir-gifts-for-grandkids-guide'],
  ozon: ['ozon-safe-shopping-guide', 'marketplace-returns-and-seller-check-guide'],
  wildberries: ['wildberries-order-return-guide', 'marketplace-returns-and-seller-check-guide'],
  'yandex-market': ['yandex-market-megamarket-guide', 'marketplace-returns-and-seller-check-guide'],
  perekrestok: ['perekrestok-yandex-eda-guide'],
  'yandex-eda': ['perekrestok-yandex-eda-guide'],
  'pobeda-aero': ['pobeda-airlines-tickets-guide'],
  citydrive: ['citydrive-delimobil-carsharing-guide'],
  delimobil: ['citydrive-delimobil-carsharing-guide'],
  'yandex-id': ['yandex-id-account-guide'],
  'vk-music': ['vk-music-vk-messenger-guide'],
  'vk-messenger': ['vk-music-vk-messenger-guide'],
  'gis-zhkh': ['gis-zhkh-uk-meters-appeals-guide'],
  'gosuslugi-dom': ['gosuslugi-dom-jkh', 'gis-zhkh-uk-meters-appeals-guide'],
  'dom-rf': ['sprosi-dom-rf-housing-guide'],
  'bank-operations-guide': ['bank-balance-and-history-guide', 'bank-transfer-jkh-block-card-guide'],
  sberbank: ['sberbank-utilities-qr', 'sberbank-sbp-transfer', 'bank-balance-and-history-guide', 'bank-transfer-jkh-block-card-guide'],
  vtb: ['vtb-online-guide', 'bank-balance-and-history-guide', 'bank-transfer-jkh-block-card-guide'],
  tbank: ['tbank-alfa-cashback-guide', 'bank-balance-and-history-guide', 'bank-transfer-jkh-block-card-guide'],
  alfabank: ['tbank-alfa-cashback-guide', 'bank-balance-and-history-guide', 'bank-transfer-jkh-block-card-guide'],
};

// Cross-category thematic mapping so Categories G, H, I, J, K also surface related guides from earlier modules
const CROSS_CATEGORY_SERVICE_MAPPING: Record<string, string[]> = {
  yandex: ['mail-ru', 'vk-mail', 'rambler-mail', 'yandex-id'],
  smartphones: ['rustore-security', 'yandex-disk', 'cloud-mail-ru', 'scan-send-document', 'notifications-setup', 'find-lost-phone'],
  health: ['doctor-booking', 'emias', 'sberhealth', 'chestny-znak', 'apteka-ru', 'electronic-medical-records'],
  pensions: ['sfr', 'mfc', 'gosuslugi', 'regional-gosuslugi', 'rabota-rossii', 'electronic-work-book'],
};

export function doesInstructionMatchService(inst: Instruction, serviceId: string): boolean {
  if (inst.serviceId === serviceId) return true;
  const mappedIds = MULTI_SERVICE_GUIDE_MAPPING[serviceId];
  if (mappedIds && mappedIds.includes(inst.id)) return true;
  return false;
}

export function doesInstructionMatchCategory(inst: Instruction, categoryId: string): boolean {
  if (!categoryId || categoryId === 'all') return true;
  const catObj = INSTRUCTION_CATEGORIES.find((c) => c.id === categoryId);
  if (inst.categoryId === categoryId || inst.category === categoryId || (catObj && inst.category === catObj.name)) {
    return true;
  }
  const extraServices = CROSS_CATEGORY_SERVICE_MAPPING[categoryId];
  if (extraServices && inst.serviceId && extraServices.includes(inst.serviceId)) {
    return true;
  }
  return false;
}

// Lookup helpers
export function getInstructionById(id: string): Instruction | undefined {
  return ALL_INSTRUCTIONS.find((inst) => inst.id === id);
}

export function getInstructionsByService(serviceId: string): Instruction[] {
  return ALL_INSTRUCTIONS.filter((inst) => doesInstructionMatchService(inst, serviceId));
}

export function getInstructionsByCategory(categoryId: string): Instruction[] {
  return ALL_INSTRUCTIONS.filter((inst) => doesInstructionMatchCategory(inst, categoryId));
}

export function getServicesByCategory(categoryId: string): ServiceItem[] {
  const extraServices = CROSS_CATEGORY_SERVICE_MAPPING[categoryId] || [];
  return SERVICES_CATALOG.filter(
    (service) => service.categoryId === categoryId || extraServices.includes(service.id)
  );
}

export function getServiceById(serviceId: string): ServiceItem | undefined {
  return SERVICES_CATALOG.find((service) => service.id === serviceId);
}

export function getRelatedInstructions(instruction: Instruction, limit: number = 3): Instruction[] {
  if (instruction.relatedInstructionIds && instruction.relatedInstructionIds.length > 0) {
    const list = instruction.relatedInstructionIds
      .map((id) => getInstructionById(id))
      .filter((i): i is Instruction => Boolean(i));
    if (list.length >= limit) return list.slice(0, limit);
  }

  // Fallback to same service or category
  const sameCategory = ALL_INSTRUCTIONS.filter(
    (item) => item.id !== instruction.id && (item.categoryId === instruction.categoryId || item.serviceId === instruction.serviceId)
  );

  return sameCategory.slice(0, limit);
}

export function searchInstructions(
  query: string,
  options?: { categoryName?: string; serviceId?: string }
): Instruction[] {
  const q = (query || '').toLowerCase().trim();

  return ALL_INSTRUCTIONS.filter((item) => {
    if (options?.categoryName && options.categoryName !== 'Все' && item.category !== options.categoryName) {
      return false;
    }

    if (options?.serviceId && !doesInstructionMatchService(item, options.serviceId)) {
      return false;
    }

    if (!q) return true;

    const inTitle = item.title.toLowerCase().includes(q);
    const inDesc = item.description.toLowerCase().includes(q);
    const inServiceName = (item.serviceName || '').toLowerCase().includes(q);
    const inCategory = item.category.toLowerCase().includes(q);
    const inPrereq = item.prerequisites.toLowerCase().includes(q);
    const inMistakes = (item.commonMistakes || '').toLowerCase().includes(q);
    const inTrouble = (item.troubleshooting || '').toLowerCase().includes(q);
    const inTags = (item.tags || []).some((t) => t.toLowerCase().includes(q));
    const inSteps = item.steps.some(
      (s) => s.title.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)
    );

    return inTitle || inDesc || inServiceName || inCategory || inPrereq || inMistakes || inTrouble || inTags || inSteps;
  });
}
