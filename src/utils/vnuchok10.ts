import type { Instruction, ReminderItem, UserNotificationItem, ViewType } from '../types/index.ts';

// ============================================================================
// ЭТАП 1: ИНТЕРАКТИВНОЕ ЗНАКОМСТВО С ВИННИ (ONBOARDING TOUR)
// ============================================================================

export interface VinniOnboardingStep {
  id: string;
  stepNumber: number;
  title: string;
  vinniSpeech: string;
  description: string;
  targetSection?: ViewType;
  interactiveType?:
    | 'greeting'
    | 'purpose'
    | 'sections'
    | 'assistant'
    | 'font_size'
    | 'notifications'
    | 'reminders'
    | 'family'
    | 'finish';
  actionLabel?: string;
}

export const VINNI_ONBOARDING_STEPS: VinniOnboardingStep[] = [
  {
    id: 'step-greeting',
    stepNumber: 1,
    title: 'Здравствуйте! Давайте познакомимся 💙',
    vinniSpeech: 'Здравствуйте! Меня зовут Винни. Я ваш спокойный и терпеливый цифровой помощник.',
    description:
      'Я создан специально для того, чтобы помогать вам разбираться со смартфоном, Госуслугами, банковскими приложениями и защитой от обмана — без спешки и сложных слов.',
    interactiveType: 'greeting',
  },
  {
    id: 'step-purpose',
    stepNumber: 2,
    title: 'Для чего нужен «Внучок»',
    vinniSpeech: 'Внучок — это ваша надёжная цифровая опора на каждый день.',
    description:
      'Здесь собраны пошаговые инструкции по российским сервисам, Академия цифровой грамотности, защита от телефонных и интернет-мошенников, дневник давления и связь с близкими.',
    interactiveType: 'purpose',
  },
  {
    id: 'step-sections',
    stepNumber: 3,
    title: 'Основные разделы приложения',
    vinniSpeech: 'Все главные разделы всегда под рукой в верхней или нижней панели экрана.',
    description:
      '«Главная» — ваша сводка дня; «Помощник» — живой диалог со мной; «Инструкции» — понятные руководства с крупными шагами; «Безопасность» — проверка СМС, ссылок и писем; «Семейный круг» — помощь родных.',
    interactiveType: 'sections',
    targetSection: 'instructions',
  },
  {
    id: 'step-assistant',
    stepNumber: 4,
    title: 'Как общаться с помощником Винни',
    vinniSpeech: 'Вы можете писать мне текстом, говорить голосом или присылать фотографию экрана!',
    description:
      'Если на экране телефона появилось непонятное окно или сообщение — просто нажмите «Прикрепить скриншот» или «Сделать фото» в чате и спросите: «Куда здесь нажать?» или «Это мошенники?».',
    interactiveType: 'assistant',
    targetSection: 'chat',
  },
  {
    id: 'step-fontsize',
    stepNumber: 5,
    title: 'Настроим удобный размер текста',
    vinniSpeech: 'Давайте прямо сейчас выберем такой размер букв, чтобы глазам было легко читать.',
    description:
      'Выберите комфортный размер текста ниже или нажмите кнопку «Мне удобно» для включения максимально крупного и контрастного режима.',
    interactiveType: 'font_size',
  },
  {
    id: 'step-notifications',
    stepNumber: 6,
    title: 'Полезные и бережные уведомления',
    vinniSpeech: 'Я никогда не присылаю рекламу — только ваши напоминания и важные предупреждения.',
    description:
      'Вы можете включить умные уведомления о приёме лекарств, передаче показаний счётчиков, семейных приглашениях и новых правилах безопасности.',
    interactiveType: 'notifications',
  },
  {
    id: 'step-reminders',
    stepNumber: 7,
    title: 'Как добавлять напоминания',
    vinniSpeech: 'Забываете передать показания воды 20-го числа или позвонить врачу? Запишите дело в Планировщик!',
    description:
      'В разделе «Планировщик» или прямо на этом шаге можно в один клик добавить напоминание на нужное время — оно появится на главной странице и в Утреннем Винни.',
    interactiveType: 'reminders',
    targetSection: 'favorites',
  },
  {
    id: 'step-family',
    stepNumber: 8,
    title: 'Семейный круг и видеовстречи',
    vinniSpeech: 'Ваши дети и внуки могут бережно помогать вам на расстоянии.',
    description:
      'В разделе «Семейный круг» можно привязать родственника по коду приглашения, получать от него полезные инструкции и проводить защищённые семейные видеовстречи.',
    interactiveType: 'family',
    targetSection: 'family',
  },
  {
    id: 'step-finish',
    stepNumber: 9,
    title: 'Мы готовы к работе!',
    vinniSpeech: 'Спасибо за знакомство! Я всегда рядом на главной странице 💙',
    description:
      'Вы в любой момент можете повторить эту экскурсию с главной страницы или из раздела «Настройки».',
    interactiveType: 'finish',
  },
];

export type OnboardingTourStep = VinniOnboardingStep;
export const VINNI_ONBOARDING_TOUR_STEPS = VINNI_ONBOARDING_STEPS;
export const ONBOARDING_COMPLETED_STORAGE_KEY = 'vnuchok_onboarding_completed_v10';

export function isOnboardingTourCompleted(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(ONBOARDING_COMPLETED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function markOnboardingCompleted(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ONBOARDING_COMPLETED_STORAGE_KEY, 'true');
    }
  } catch {
    // ignore
  }
}

// ============================================================================
// ЭТАП 2: РЕЖИМ «МНЕ УДОБНО» (MAXIMUM ACCESSIBILITY MODE)
// ============================================================================

export type FontSizeLevel = 'normal' | 'large' | 'xl' | 'xxl';

export const FONT_SIZE_LEVELS: Array<{
  id: FontSizeLevel;
  label: string;
  pxValue: number;
  description: string;
}> = [
  { id: 'normal', label: 'Стандартный (18 пт)', pxValue: 18, description: 'Удобный базовый шрифт' },
  { id: 'large', label: 'Крупный (21 пт)', pxValue: 21, description: 'Увеличенный текст для чтения' },
  { id: 'xl', label: 'Очень крупный (24 пт)', pxValue: 24, description: 'Высокая читаемость без очков' },
  { id: 'xxl', label: 'Максимальный (27 пт)', pxValue: 27, description: 'Для режима «Мне удобно»' },
];

export function buildComfortableModeSettingsPatch(enable: boolean) {
  if (enable) {
    return {
      comfortableMode: true,
      simplifiedMode: true,
      fontSize: 'xxl' as FontSizeLevel,
      contrast: true,
      reduceMotion: true,
      vinniIntensity: 'calm' as const,
      vinniBehaviorMode: 'calm' as const,
    };
  }
  return {
    comfortableMode: false,
    simplifiedMode: false,
    fontSize: 'normal' as FontSizeLevel,
    contrast: false,
    reduceMotion: false,
  };
}

// ============================================================================
// ЭТАП 3: ВИННИ ВИДИТ ЭКРАН (MULTIMODAL SCREEN ANALYSIS)
// ============================================================================

export const SCREEN_QUESTION_PRESETS: Array<{
  id: string;
  label: string;
  prompt: string;
  icon: string;
}> = [
  {
    id: 'where-to-click',
    label: 'Куда здесь нажать?',
    prompt:
      'Посмотри на этот снимок экрана и объясни простыми словами: какое приложение или окно открыто и куда здесь нужно нажать для безопасного продолжения?',
    icon: '👆',
  },
  {
    id: 'what-means',
    label: 'Что означает это сообщение?',
    prompt:
      'Прочитай текст на этом снимке экрана и объясни простыми словами без сложных терминов, что означает это сообщение и нужно ли что-то делать.',
    icon: '💬',
  },
  {
    id: 'how-to-close',
    label: 'Как закрыть это окно?',
    prompt:
      'Посмотри на снимок экрана и подскажи по шагам, как безопасно закрыть это всплывающее окно или рекламу, ничего не подключив и не оплатив.',
    icon: '✖️',
  },
  {
    id: 'how-to-pay',
    label: 'Как оплатить через это приложение?',
    prompt:
      'Объясни по шагам на основе этого снимка экрана, как правильно и безопасно выполнить оплату и какие поля нужно проверить перед нажатием кнопки.',
    icon: '💳',
  },
  {
    id: 'is-it-scam',
    label: 'Это мошенники?',
    prompt:
      'Внимательно проверь этот снимок экрана на признаки мошенничества, фишинга или обмана. Честно укажи найденные признаки опасности, уровень уверенности и что делать прямо сейчас.',
    icon: '🛡️',
  },
];

export interface ScreenHighlightRegion {
  label: string;
  /** Normalized percentages 0..100 for overlay positioning */
  xPercent: number;
  yPercent: number;
  widthPercent: number;
  heightPercent: number;
  tone: 'action' | 'warning' | 'info';
}

export interface StructuredScreenAnalysis {
  detectedInterface: string;
  simpleExplanation: string;
  steps: string[];
  confidence: 'high' | 'medium' | 'low';
  confidenceNote: string;
  isSuspiciousScam: boolean;
  highlightRegion?: ScreenHighlightRegion;
  highlightRegions: ScreenHighlightRegion[];
}

export function deriveScreenAnalysisMetadata(
  question: string,
  answerText: string = ''
): StructuredScreenAnalysis {
  const effectiveAnswer = answerText || question || '';
  const lowerQ = (question || '').toLowerCase();
  const lowerA = effectiveAnswer.toLowerCase();

  const isSuspiciousScam =
    lowerA.includes('мошенн') ||
    lowerA.includes('обман') ||
    lowerA.includes('опасно') ||
    lowerA.includes('фишинг') ||
    lowerA.includes('ни в коем случае не вводите');

  const isUncertain =
    lowerA.includes('не уверен') ||
    lowerA.includes('плохо видно') ||
    lowerA.includes('размыт') ||
    lowerA.includes('не удаётся точно разглядеть');

  let detectedInterface = 'Экран смартфона или компьютера';
  if (lowerA.includes('госуслуг')) detectedInterface = 'Портал или приложение «Госуслуги»';
  else if (lowerA.includes('сбер')) detectedInterface = 'Приложение «СберБанк Онлайн»';
  else if (lowerA.includes('whatsapp') || lowerA.includes('ватсап') || lowerA.includes('телеграм') || lowerA.includes('max'))
    detectedInterface = 'Экран мессенджера (сообщение или звонок)';
  else if (lowerA.includes('смс') || lowerA.includes('sms'))
    detectedInterface = 'Экран СМС-сообщений';
  else if (lowerA.includes('браузер') || lowerA.includes('сайт'))
    detectedInterface = 'Окно интернет-браузера';

  const lines = effectiveAnswer
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const steps = lines
    .filter((l) => /^(\d+[\.\)]|шаг\s*\d+|•|-)/i.test(l))
    .map((l) => l.replace(/^(\d+[\.\)]\s*|•\s*|-\s*)/, '').trim())
    .slice(0, 6);

  let highlightRegion: ScreenHighlightRegion | undefined;
  if (isSuspiciousScam) {
    highlightRegion = {
      label: 'Внимание: подозрительный элемент — не нажимайте ссылки и не вводите коды!',
      xPercent: 10,
      yPercent: 25,
      widthPercent: 80,
      heightPercent: 45,
      tone: 'warning',
    };
  } else if (lowerQ.includes('закрыть')) {
    highlightRegion = {
      label: 'Крестик закрытия окна обычно расположен в правом верхнем углу или кнопка «Назад» внизу экрана',
      xPercent: 72,
      yPercent: 6,
      widthPercent: 22,
      heightPercent: 14,
      tone: 'action',
    };
  } else if (lowerQ.includes('оплат') || lowerQ.includes('нажать')) {
    highlightRegion = {
      label: 'Основная кнопка действия обычно расположена в нижней части экрана',
      xPercent: 12,
      yPercent: 74,
      widthPercent: 76,
      heightPercent: 18,
      tone: 'action',
    };
  } else {
    highlightRegion = {
      label: 'Центральная область сообщения на экране',
      xPercent: 10,
      yPercent: 20,
      widthPercent: 80,
      heightPercent: 55,
      tone: 'info',
    };
  }

  return {
    detectedInterface,
    simpleExplanation: lines[0] || effectiveAnswer.slice(0, 220),
    steps:
      steps.length > 0
        ? steps
        : [
            'Внимательно прочитайте заголовок открытого окна.',
            'Не торопитесь нажимать яркие мигающие кнопки, если не уверены в их назначении.',
            'При сомнениях нажмите кнопку «Назад» или «Домой» на телефоне.',
          ],
    confidence: isUncertain ? 'low' : 'high',
    confidenceNote: isUncertain
      ? 'На изображении видны не все детали. Если вы сомневаетесь, пожалуйста, не вводите личные данные и покажите экран родственнику.'
      : 'Анализ выполнен по видимым элементам экрана. Всегда проверяйте название приложения и сумму перед подтверждением.',
    isSuspiciousScam,
    highlightRegion,
    highlightRegions: highlightRegion ? [highlightRegion] : [],
  };
}

// ============================================================================
// ЭТАП 4: ОФЛАЙН-РЕЖИМ И ОЧЕРЕДЬ СИНХРОНИЗАЦИИ (OFFLINE MODE & SYNC QUEUE)
// ============================================================================

export type OfflineSyncActionType =
  | 'toggle_favorite'
  | 'save_reminders'
  | 'save_settings'
  | 'mark_instruction_read';

export interface OfflineSyncQueueItem {
  id: string;
  actionType: OfflineSyncActionType;
  payload: Record<string, any>;
  createdAt: number;
}

export const OFFLINE_INSTRUCTIONS_STORAGE_KEY = 'vnuchok_offline_saved_instructions_v10';
export const OFFLINE_SYNC_QUEUE_STORAGE_KEY = 'vnuchok_offline_sync_queue_v10';

export function enqueueOfflineAction(
  existingQueue: OfflineSyncQueueItem[],
  actionType: OfflineSyncActionType,
  payload: Record<string, any>
): OfflineSyncQueueItem[] {
  const safeQueue = Array.isArray(existingQueue) ? [...existingQueue] : [];
  // Deduplicate consecutive identical action types where appropriate
  if (actionType === 'save_settings' || actionType === 'save_reminders') {
    const filtered = safeQueue.filter((item) => item.actionType !== actionType);
    filtered.push({
      id: `sync_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      actionType,
      payload,
      createdAt: Date.now(),
    });
    return filtered;
  }
  safeQueue.push({
    id: `sync_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    actionType,
    payload,
    createdAt: Date.now(),
  });
  return safeQueue.slice(-50);
}

export function buildOfflineSavedInstructionsPack(
  allInstructions: Instruction[],
  favoriteIds: string[],
  readIds: string[]
): Instruction[] {
  const targetIds = new Set([...(favoriteIds || []), ...(readIds || [])]);
  const matched = allInstructions.filter((inst) => targetIds.has(inst.id));
  if (matched.length >= 6) {
    return matched.slice(0, 30);
  }
  // Always ensure essential offline emergency & everyday instructions are available
  const fallbackEssentials = allInstructions.slice(0, 8);
  const combinedMap = new Map<string, Instruction>();
  for (const item of [...matched, ...fallbackEssentials]) {
    combinedMap.set(item.id, item);
  }
  return Array.from(combinedMap.values());
}

export function loadOfflineInstructionsPack(): Instruction[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(OFFLINE_INSTRUCTIONS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function loadOfflineSyncQueue(): OfflineSyncQueueItem[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(OFFLINE_SYNC_QUEUE_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

// ============================================================================
// ЭТАП 5: УТРЕННИЙ ВИННИ (MORNING BRIEFING & REAL WEATHER CITIES)
// ============================================================================

export interface RussianCityWeatherConfig {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export const RUSSIAN_CITIES_COORDS: RussianCityWeatherConfig[] = [
  { id: 'moscow', name: 'Москва', lat: 55.7558, lon: 37.6173 },
  { id: 'spb', name: 'Санкт-Петербург', lat: 59.9343, lon: 30.3351 },
  { id: 'novosibirsk', name: 'Новосибирск', lat: 55.0084, lon: 82.9357 },
  { id: 'ekaterinburg', name: 'Екатеринбург', lat: 56.8389, lon: 60.6057 },
  { id: 'kazan', name: 'Казань', lat: 55.7887, lon: 49.1221 },
  { id: 'nizhny', name: 'Нижний Новгород', lat: 56.2965, lon: 43.9361 },
  { id: 'krasnodar', name: 'Краснодар', lat: 45.0355, lon: 38.9753 },
  { id: 'samara', name: 'Самара', lat: 53.1959, lon: 50.1002 },
  { id: 'vladivostok', name: 'Владивосток', lat: 43.1155, lon: 131.8855 },
];

export const DAILY_VINNI_TIPS: string[] = [
  'Настоящие сотрудники Госуслуг, банков, поликлиник и «Энергосбыта» никогда не просят продиктовать код из СМС по телефону.',
  'Чтобы глаза меньше уставали при чтении с экрана, включите кнопку «Мне удобно» в верхней панели — шрифт и кнопки станут крупнее.',
  'Сохраняйте самые нужные инструкции в «Избранное» (значок закладки) — тогда они будут открываться даже без интернета на даче или в дороге.',
  'Если вам позвонили с незнакомого номера и торопят принять решение о деньгах — спокойно положите трубку и перезвоните близким.',
  'Передавать показания счётчиков воды и электричества удобнее всего с 15 по 25 число каждого месяца — добавьте напоминание в Планировщик.',
  'Если на экране смартфона появилось непонятное окно, сфотографируйте его или сделайте скриншот и отправьте Винни в разделе «Помощник».',
  'Регулярно записывайте показатели давления утром и вечером в разделе «Дневник здоровья», чтобы показать наглядную таблицу врачу на приёме.',
];

export function getTipOfTheDay(dateObj: Date = new Date()): string {
  const dayIndex = (dateObj.getFullYear() * 366 + dateObj.getMonth() * 31 + dateObj.getDate()) % DAILY_VINNI_TIPS.length;
  return DAILY_VINNI_TIPS[dayIndex] || DAILY_VINNI_TIPS[0];
}

export function interpretWmoWeatherCode(code: number): { description: string; icon: string } {
  if (code === 0) return { description: 'Ясно', icon: '☀️' };
  if (code === 1 || code === 2) return { description: 'Переменная облачность', icon: '⛅' };
  if (code === 3) return { description: 'Пасмурно', icon: '☁️' };
  if (code === 45 || code === 48) return { description: 'Туман', icon: '🌫️' };
  if (code >= 51 && code <= 57) return { description: 'Морось', icon: '🌦️' };
  if (code >= 61 && code <= 67) return { description: 'Дождь', icon: '🌧️' };
  if (code >= 71 && code <= 77) return { description: 'Снег', icon: '❄️' };
  if (code >= 80 && code <= 82) return { description: 'Ливневый дождь', icon: '🌧️' };
  if (code >= 85 && code <= 86) return { description: 'Снегопад', icon: '🌨️' };
  if (code >= 95) return { description: 'Гроза', icon: '⛈️' };
  return { description: 'Облачно', icon: '🌤️' };
}

// ============================================================================
// ЭТАП 6: ЦЕНТР ЗАЩИТЫ ОТ МОШЕННИКОВ 2.0 (EMAIL, CALLS, POST-SCAM PLAN)
// ============================================================================

export interface EmailScamAnalysisResult {
  riskLevel: 'critical' | 'high' | 'medium' | 'caution';
  riskLabel: string;
  riskTitle: string;
  confidenceLabel: string;
  confidenceNote: string;
  detectedSigns: string[];
  warningSigns: string[];
  riskExplanation: string;
  summary: string;
  recommendations: string[];
  disclaimer: string;
}

export function analyzeSuspiciousEmail(
  inputOrSender:
    | {
        senderEmail: string;
        subject: string;
        bodyText: string;
      }
    | string,
  subjectArg?: string,
  bodyArg?: string
): EmailScamAnalysisResult {
  const input =
    typeof inputOrSender === 'string'
      ? { senderEmail: inputOrSender, subject: subjectArg || '', bodyText: bodyArg || '' }
      : inputOrSender;
  const sender = (input.senderEmail || '').trim().toLowerCase();
  const subject = (input.subject || '').trim().toLowerCase();
  const body = (input.bodyText || '').trim().toLowerCase();
  const combined = `${sender} ${subject} ${body}`;

  const detectedSigns: string[] = [];
  let score = 0;

  // Check sender domain spoofing
  const claimsOfficial =
    combined.includes('госуслуг') ||
    combined.includes('gosuslugi') ||
    combined.includes('сбер') ||
    combined.includes('sber') ||
    combined.includes('налог') ||
    combined.includes('фнс') ||
    combined.includes('социальный фонд') ||
    combined.includes('пенсионн');

  const isFreeMailSender =
    sender.endsWith('@mail.ru') ||
    sender.endsWith('@gmail.com') ||
    sender.endsWith('@yandex.ru') ||
    sender.endsWith('@bk.ru') ||
    sender.endsWith('@inbox.ru') ||
    sender.endsWith('@rambler.ru');

  if (claimsOfficial && isFreeMailSender) {
    detectedSigns.push(
      `Письмо подписано от имени государственной службы или банка, но отправлено с обычной бесплатной почты (${sender}). Официальные ведомства так никогда не пишут.`
    );
    score += 60;
  }

  if (/\.(xyz|top|click|loan|work|zip|monster|icu)\b/i.test(combined)) {
    detectedSigns.push('Обнаружен подозрительный иностранный или одноразовый домен (.xyz, .top, .click и др.).');
    score += 50;
  }

  if (
    combined.includes('пароль') ||
    combined.includes('код из смс') ||
    combined.includes('cvv') ||
    combined.includes('три цифры на обороте') ||
    combined.includes('введите данные карты')
  ) {
    detectedSigns.push('В письме запрашиваются секретные данные (пароль, код подтверждения или реквизиты банковской карты).');
    score += 70;
  }

  if (
    combined.includes('срочно в течение') ||
    combined.includes('аккаунт будет заблокирован') ||
    combined.includes('штраф за неуплату') ||
    combined.includes('вам положена компенсация') ||
    combined.includes('выплата 15 000') ||
    combined.includes('выигрыш')
  ) {
    detectedSigns.push(
      'Используется психологическое давление («срочно», «блокировка») или приманка обещанием неожиданной выплаты/компенсации.'
    );
    score += 45;
  }

  if (/\.(exe|apk|scr|bat|zip|rar)\b/i.test(combined)) {
    detectedSigns.push(
      'Письмо предлагает скачать исполняемый файл или архив (.apk, .exe, .zip) — внутри может находиться вредоносная программа.'
    );
    score += 65;
  }

  const disclaimer =
    'Важно: даже если автоматическая проверка не обнаружила явных угроз, это не даёт 100% гарантии безопасности письма. Никогда не переходите по ссылкам из неожиданных писем и не открывайте вложения от неизвестных отправителей.';

  if (score >= 60) {
    const riskLabel = 'КРИТИЧЕСКАЯ ОПАСНОСТЬ: Фишинговое письмо мошенников';
    const confidenceLabel = 'Высокая степень уверенности анализа (обнаружены прямые признаки фишинга)';
    const riskExplanation =
      'Это поддельное письмо (фишинг), цель которого — выманить ваш пароль от Госуслуг, данные банковской карты или заразить устройство.';
    return {
      riskLevel: 'critical',
      riskLabel,
      riskTitle: riskLabel,
      confidenceLabel,
      confidenceNote: confidenceLabel,
      detectedSigns,
      warningSigns: detectedSigns,
      riskExplanation,
      summary: riskExplanation,
      recommendations: [
        'Ни в коем случае не нажимайте на ссылки и кнопки внутри этого письма.',
        'Не скачивайте и не открывайте прикреплённые файлы.',
        'Отметьте письмо кнопкой «Это спам» и удалите его из почтового ящика.',
        'Если нужно проверить информацию о выплатах или налогах — откройте официальное приложение Госуслуг или банка вручную со своего рабочего стола.',
      ],
      disclaimer,
    };
  }

  if (score >= 35) {
    const riskLabel = 'ВЫСОКИЙ РИСК: Подозрительное электронное письмо';
    const confidenceLabel = 'Средне-высокая степень уверенности (найдены настораживающие признаки)';
    const riskExplanation =
      'В письме присутствуют приёмы манипуляции, спешки или несоответствие адреса отправителя.';
    return {
      riskLevel: 'high',
      riskLabel,
      riskTitle: riskLabel,
      confidenceLabel,
      confidenceNote: confidenceLabel,
      detectedSigns,
      warningSigns: detectedSigns,
      riskExplanation,
      summary: riskExplanation,
      recommendations: [
        'Не переходите по ссылкам из письма и не отвечайте отправителю.',
        'Сверьте адрес отправителя после знака @ с официальным сайтом организации.',
        'При сомнениях позвоните на горячую линию организации по номеру с вашей банковской карты или квитанции.',
      ],
      disclaimer,
    };
  }

  const riskLabel = 'ТРЕБУЕТСЯ ОСТОРОЖНОСТЬ: Явных угроз в тексте не найдено, но будьте бдительны';
  const confidenceLabel = 'Базовая эвристическая оценка (требуется ручная проверка отправителя)';
  const fallbackSigns =
    detectedSigns.length > 0
      ? detectedSigns
      : ['Явных мошеннических фраз-маркеров не обнаружено, однако злоумышленники могут маскировать письма под обычные уведомления.'];
  const riskExplanation =
    'Отсутствие опасных слов не означает, что письмо абсолютно безопасно. Всегда проверяйте точный адрес отправителя.';
  return {
    riskLevel: 'caution',
    riskLabel,
    riskTitle: riskLabel,
    confidenceLabel,
    confidenceNote: confidenceLabel,
    detectedSigns: fallbackSigns,
    warningSigns: fallbackSigns,
    riskExplanation,
    summary: riskExplanation,
    recommendations: [
      'Проверьте полный адрес электронной почты отправителя (нажмите на имя отправителя вверху письма).',
      'Не вводите пароли и данные карт, если перешли на сайт из письма.',
    ],
    disclaimer,
  };
}

export const SUSPICIOUS_CALL_RULES: Array<{
  id: string;
  title: string;
  dangerQuote: string;
  safeAction: string;
  description: string;
}> = [
  {
    id: 'rule-sms-code',
    title: '«Назовите код из СМС для записи к врачу / замены домофона / поверки счётчика»',
    dangerQuote: '«Мы меняем двери в подъезде / продлеваем договор связи, продиктуйте 4 цифры из СМС»',
    safeAction:
      'Сразу положите трубку! Четырёхзначный или шестизначный код из СМС даёт мошенникам доступ к вашим Госуслугам или онлайн-банку.',
    description:
      'Сразу положите трубку! Четырёхзначный или шестизначный код из СМС даёт мошенникам доступ к вашим Госуслугам или онлайн-банку.',
  },
  {
    id: 'rule-safe-account',
    title: '«Ваши деньги пытаются похитить, переведите их на безопасный счёт Центробанка»',
    dangerQuote: '«С вами говорит следователь / служба безопасности банка, никому не рассказывайте о звонке»',
    safeAction:
      'Никаких «безопасных счетов» не существует! Положите трубку и сами позвоните в свой банк по номеру 900 (СберБанк) или номеру на обороте карты.',
    description:
      'Никаких «безопасных счетов» не существует! Положите трубку и сами позвоните в свой банк по номеру 900 (СберБанк) или номеру на обороте карты.',
  },
  {
    id: 'rule-relative-trouble',
    title: '«Ваша дочь / внук попали в беду, срочно передайте деньги курьеру»',
    dangerQuote: 'Плачущий голос в трубке и требование немедленно собрать наличные деньги',
    safeAction:
      'Прервите разговор и сразу перезвоните своему родственнику по его обычному номеру телефона. В 99% случаев родной человек спокойно находится дома или на работе.',
    description:
      'Прервите разговор и сразу перезвоните своему родственнику по его обычному номеру телефона. В 99% случаев родной человек спокойно находится дома или на работе.',
  },
];

export const POST_SCAM_STEP_BY_STEP_PLAN: Array<{
  step: number;
  title: string;
  detail: string;
  action: string;
  phone?: string;
}> = [
  {
    step: 1,
    title: 'Немедленно заблокируйте карты и доступ в онлайн-банк',
    detail:
      'Если вы сообщили реквизиты карты, пароль или перевели деньги — сразу позвоните на горячую линию вашего банка (СберБанк: 900, ВТБ: 1000) и попросите заблокировать карты и приостановить подозрительную операцию.',
    action:
      'Сразу позвоните на горячую линию вашего банка (СберБанк: 900, ВТБ: 1000) и попросите заблокировать карты и приостановить операцию.',
    phone: '900',
  },
  {
    step: 2,
    title: 'Восстановите доступ к Госуслугам (если называли код из СМС)',
    detail:
      'Откройте приложение Госуслуг → Профиль → Безопасность → смените пароль и завершите все чужие сеансы. Если войти не получается — обратитесь с паспортом и СНИЛС в ближайший центр «Мои документы» (МФЦ) или позвоните по номеру 8 (800) 100-70-10.',
    action:
      'Смените пароль на Госуслугах и завершите чужие сеансы или обратитесь в МФЦ с паспортом и СНИЛС (8-800-100-70-10).',
    phone: '88001007010',
  },
  {
    step: 3,
    title: 'Удалите программы удалённого доступа с телефона',
    detail:
      'Если по просьбе звонившего вы установили приложение (AnyDesk, RustDesk или неизвестный файл .apk) — сразу включите «Авиарежим» (режим полёта) и удалите это приложение с телефона.',
    action:
      'Включите «Авиарежим» и удалите приложения удалённого доступа (AnyDesk, RustDesk или неизвестный .apk).',
  },
  {
    step: 4,
    title: 'Сохраните все доказательства и обратитесь в полицию (102 / 112)',
    detail:
      'Не удаляйте переписку, сделайте скриншоты номеров телефонов и чеков перевода, возьмите выписку в банке и подайте заявление в ближайшее отделение полиции или по телефону 102 (112).',
    action:
      'Сохраните скриншоты переписки, номеров и чеков и обратитесь в полицию по номеру 102 (112).',
    phone: '112',
  },
  {
    step: 5,
    title: 'Установите самозапрет на кредиты на Госуслугах',
    detail:
      'После восстановления доступа подайте бесплатное заявление «Самозапрет на заключение договоров потребительских займов» на Госуслугах, чтобы никто не мог оформить кредит на ваше имя.',
    action:
      'Подайте бесплатное заявление «Самозапрет на кредиты» на Госуслугах.',
  },
];

// ============================================================================
// ЭТАП 8: УМНЫЕ УВЕДОМЛЕНИЯ (SMART NOTIFICATIONS & DEDUPLICATION)
// ============================================================================

export type SmartNotificationCategory =
  | 'reminder'
  | 'calendar'
  | 'family'
  | 'important'
  | 'academy'
  | 'security';

export const SMART_NOTIFICATION_CATEGORIES: Array<{
  id: SmartNotificationCategory;
  icon: string;
  label: string;
  description: string;
}> = [
  { id: 'reminder', icon: '⏰', label: 'Напоминания о делах и лекарствах', description: 'Ваши задачи из Планировщика и Дневника здоровья' },
  { id: 'calendar', icon: '📅', label: 'События календаря и даты ЖКХ', description: 'Дни передачи показаний счётчиков и оплаты квитанций' },
  { id: 'family', icon: '👨‍👩‍👧', label: 'Семейные приглашения и видеовстречи', description: 'Новые материалы и звонки от родных из Семейного круга' },
  { id: 'important', icon: '💬', label: 'Важные сообщения сервиса', description: 'Ответы по вашим обращениям в Центр обратной связи' },
  { id: 'academy', icon: '🎓', label: 'Уведомления об обучении', description: 'Прогресс курсов Академии и новые инструкции' },
  { id: 'security', icon: '🛡️', label: 'Системные предупреждения безопасности', description: 'Памятки о новых схемах телефонного и интернет-обмана' },
];

export function appendDeduplicatedNotification(
  existingList: UserNotificationItem[],
  candidate: Omit<UserNotificationItem, 'id' | 'createdAt' | 'read'> & { id?: string; dedupeWindowMs?: number }
): { updated: UserNotificationItem[]; added: boolean } {
  const list = Array.isArray(existingList) ? [...existingList] : [];
  const now = Date.now();
  const windowMs = candidate.dedupeWindowMs ?? 1000 * 60 * 60 * 12; // 12 hours default deduplication

  const normalizedTitle = candidate.title.trim().toLowerCase();
  const normalizedMsg = candidate.message.trim().toLowerCase();

  const isDuplicate = list.some(
    (item) =>
      item.type === candidate.type &&
      item.title.trim().toLowerCase() === normalizedTitle &&
      item.message.trim().toLowerCase() === normalizedMsg &&
      now - (item.createdAt || 0) < windowMs
  );

  if (isDuplicate) {
    return { updated: list, added: false };
  }

  const newItem: UserNotificationItem = {
    id: candidate.id || `notif_${now}_${Math.random().toString(36).slice(2, 7)}`,
    type: candidate.type,
    title: candidate.title.trim(),
    message: candidate.message.trim(),
    createdAt: now,
    read: false,
    targetView: candidate.targetView,
  };

  return {
    updated: [newItem, ...list].slice(0, 60),
    added: true,
  };
}

export function formatTimestampInUserTimezone(
  timestamp: number,
  timeZone?: string
): string {
  try {
    const resolvedTz = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Moscow';
    return new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: resolvedTz,
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleString('ru-RU');
  }
}

// ============================================================================
// ЭТАП 9: ЦЕНТР ОБРАТНОЙ СВЯЗИ 10.0 (PRIVATE USER TICKETS & STATUSES)
// ============================================================================

export type FeedbackTicketStatus = 'new' | 'accepted' | 'in_progress' | 'resolved';

export const FEEDBACK_TICKET_STATUS_META: Record<
  FeedbackTicketStatus,
  { label: string; badgeClass: string }
> = {
  new: {
    label: 'Новое',
    badgeClass: 'bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 border border-sky-300 dark:border-sky-800',
  },
  accepted: {
    label: 'Принято',
    badgeClass: 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200 border border-indigo-300 dark:border-indigo-800',
  },
  in_progress: {
    label: 'В работе',
    badgeClass: 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-800',
  },
  resolved: {
    label: 'Решено',
    badgeClass: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-800',
  },
};

export interface UserFeedbackTicket {
  id: string;
  ownerUserId?: string;
  ownerClientToken?: string;
  authorName: string;
  category: 'bug' | 'feature' | 'question' | 'rating' | 'instruction';
  title: string;
  description: string;
  rating?: number;
  hasScreenshot?: boolean;
  screenshotDataUrl?: string;
  status: FeedbackTicketStatus;
  adminNote?: string;
  createdAt: number;
  updatedAt: number;
}

export function canUserAccessFeedbackTicket(
  ticket: UserFeedbackTicket,
  viewer: { userId?: string; isAdmin?: boolean; clientToken?: string }
): boolean {
  if (viewer.isAdmin) return true;
  if (viewer.userId && ticket.ownerUserId && viewer.userId === ticket.ownerUserId) {
    return true;
  }
  if (
    viewer.clientToken &&
    ticket.ownerClientToken &&
    viewer.clientToken.length >= 8 &&
    viewer.clientToken === ticket.ownerClientToken
  ) {
    return true;
  }
  return false;
}
