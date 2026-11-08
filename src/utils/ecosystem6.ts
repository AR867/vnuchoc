import { ALL_INSTRUCTIONS, SERVICES_CATALOG } from '../data/instructions/index.ts';
import { ACADEMY_LESSONS, ACADEMY_CATEGORIES } from '../data/academyData.ts';
import { AID_KIT_RESOURCES } from '../data/digitalAidKitData.ts';
import { tokenizeRussianQuery, stemRussianWord } from './vinniBrain.ts';
import type { ReminderItem } from '../types/index.ts';

// ============================================================================
// 1. СВЕРХУМНЫЙ ВИННИ — 4 РЕЖИМА ДЕТАЛИЗАЦИИ ОБЩЕНИЯ
// ============================================================================

export type VinniDetailMode = 'simple' | 'step_by_step' | 'brief' | 'detailed';

export interface VinniDetailModeInfo {
  id: VinniDetailMode;
  number: number;
  label: string;
  shortLabel: string;
  icon: string;
  description: string;
  systemPromptInstruction: string;
}

export const VINNI_DETAIL_MODES: VinniDetailModeInfo[] = [
  {
    id: 'simple',
    number: 1,
    label: '1. Просто объяснить',
    shortLabel: 'Просто объяснить',
    icon: '💡',
    description: 'Очень простыми словами, без сложных терминов, на понятных жизненных примерах.',
    systemPromptInstruction:
      'РЕЖИМ ОТВЕТА: «1. ПРОСТО ОБЪЯСНИТЬ». Объясни суть максимально простыми, тёплыми словами без компьютерного жаргона. Используй понятные бытовые сравнения, короткие абзацы и выдели самую главную мысль.',
  },
  {
    id: 'step_by_step',
    number: 2,
    label: '2. Пошаговая инструкция',
    shortLabel: 'Пошагово',
    icon: '👣',
    description: 'Чёткий порядок действий: Шаг 1, Шаг 2, Шаг 3 — куда именно нажать на экране.',
    systemPromptInstruction:
      'РЕЖИМ ОТВЕТА: «2. ПОШАГОВАЯ ИНСТРУКЦИЯ». Дай чёткую нумерованную пошаговую инструкцию: Шаг 1, Шаг 2, Шаг 3. В каждом шаге укажи только одно конкретное действие и напиши, где именно на экране находится нужная кнопка или значок.',
  },
  {
    id: 'brief',
    number: 3,
    label: '3. Краткий ответ',
    shortLabel: 'Кратко',
    icon: '⚡',
    description: 'Только самое главное в 2–4 коротких пунктах без лишних подробностей.',
    systemPromptInstruction:
      'РЕЖИМ ОТВЕТА: «3. КРАТКИЙ ОТВЕТ». Ответь максимально сжато и по делу: не более 3–4 коротких пунктов или одного небольшого абзаца. Сразу дай готовый ответ в первой строчке.',
  },
  {
    id: 'detailed',
    number: 4,
    label: '4. Подробное объяснение',
    shortLabel: 'Подробно',
    icon: '📘',
    description: 'Полный разбор со всеми нюансами, советами по безопасности и частыми ошибками.',
    systemPromptInstruction:
      'РЕЖИМ ОТВЕТА: «4. ПОДРОБНОЕ ОБЪЯСНЕНИЕ». Дай развёрнутый, обстоятельный ответ: объясни, как это устроено, приведи пошаговый план действий, перечисли возможные частые ошибки и обязательно добавь блок правил безопасности.',
  },
];

export function getVinniSystemInstructionForMode(mode?: VinniDetailMode): string {
  const found = VINNI_DETAIL_MODES.find((m) => m.id === mode) || VINNI_DETAIL_MODES[1];
  return found.systemPromptInstruction;
}

export function formatVinniAnswerByDetailMode(answer: string, mode?: VinniDetailMode): string {
  if (!mode || mode === 'step_by_step') return answer;

  if (mode === 'brief') {
    const paragraphs = answer
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    const concise = paragraphs.slice(0, 3).join('\n\n');
    return `⚡ **Краткий ответ по сути:**\n\n${concise}`;
  }

  if (mode === 'simple') {
    return `💡 **Объясняю простыми словами:**\n\n${answer}\n\n📌 *Главное правило:* не бойтесь нажать не туда — любое окно всегда можно спокойно закрыть стрелочкой «Назад» (\`←\`).`;
  }

  if (mode === 'detailed') {
    return `📘 **Подробный разбор и рекомендации:**\n\n${answer}\n\n🛡️ **Памятка безопасности от Винни:**\n• Никогда не сообщайте посторонним коды из СМС, пароли и 3 цифры с оборота карты (CVV).\n• Проверяйте адрес официального сайта в верхней строке браузера перед вводом любых данных.`;
  }

  return answer;
}

// ============================================================================
// 2. ПРОВЕРКА ССЫЛОК (URL CHECKER) — ЦЕНТР ЦИФРОВОЙ БЕЗОПАСНОСТИ
// ============================================================================

export type UrlRiskLevel = 'safe_official' | 'low' | 'medium' | 'high' | 'critical';

export interface UrlCheckResult {
  inputUrl: string;
  normalizedDomain: string;
  isValidFormat: boolean;
  riskLevel: UrlRiskLevel;
  riskTitle: string;
  summary: string;
  matchedOfficialService?: {
    name: string;
    officialDomain: string;
    phone?: string;
  };
  warningSigns: string[];
  safeActions: string[];
  disclaimer: string;
}

const OFFICIAL_TRUSTED_DOMAINS: Array<{
  domain: string;
  name: string;
  phone?: string;
  brandKeywords: string[];
}> = [
  { domain: 'gosuslugi.ru', name: 'Портал Госуслуг РФ', phone: '8 800 100-70-10', brandKeywords: ['gosuslug', 'gos-uslug', 'gu-ru', 'gouslugi', 'gosus1ugi'] },
  { domain: 'sberbank.ru', name: 'СберБанк', phone: '900', brandKeywords: ['sber', 'sberbank', 'sber-online'] },
  { domain: 'online.sberbank.ru', name: 'СберБанк Онлайн', phone: '900', brandKeywords: ['sber'] },
  { domain: 'vtb.ru', name: 'Банк ВТБ', phone: '1000', brandKeywords: ['vtb'] },
  { domain: 'tbank.ru', name: 'Т-Банк (Тинькофф)', phone: '8 800 555-77-78', brandKeywords: ['tbank', 'tinkoff', 't-bank'] },
  { domain: 'alfabank.ru', name: 'Альфа-Банк', phone: '8 800 200-00-00', brandKeywords: ['alfabank', 'alfa-bank'] },
  { domain: 'pochtabank.ru', name: 'Почта Банк', phone: '8 800 550-07-70', brandKeywords: ['pochtabank', 'pochta-bank'] },
  { domain: 'psbank.ru', name: 'Промсвязьбанк (ПСБ)', phone: '8 800 333-03-03', brandKeywords: ['psbank'] },
  { domain: 'rshb.ru', name: 'Россельхозбанк', phone: '8 800 100-01-00', brandKeywords: ['rshb'] },
  { domain: 'sovcombank.ru', name: 'Совкомбанк', phone: '8 800 100-00-06', brandKeywords: ['sovcombank', 'halvacard'] },
  { domain: 'sfr.gov.ru', name: 'Социальный фонд России (СФР)', phone: '8 800 100-00-01', brandKeywords: ['sfr', 'pfrf', 'pfr'] },
  { domain: 'nalog.gov.ru', name: 'Федеральная налоговая служба (ФНС)', phone: '8 800 222-22-22', brandKeywords: ['nalog'] },
  { domain: 'cbr.ru', name: 'Банк России (Центробанк РФ)', phone: '300', brandKeywords: ['cbr', 'centrobank'] },
  { domain: 'мвд.рф', name: 'МВД России (Полиция)', phone: '102', brandKeywords: ['mvd'] },
  { domain: 'mail.ru', name: 'Почта Mail.ru', brandKeywords: ['mail-ru'] },
  { domain: 'yandex.ru', name: 'Яндекс', brandKeywords: ['yandex', 'ya-ru'] },
  { domain: 'vk.com', name: 'ВКонтакте', brandKeywords: ['vkontakte'] },
  { domain: 'ok.ru', name: 'Одноклассники', brandKeywords: ['odnoklassniki'] },
  { domain: 'pochta.ru', name: 'Почта России', phone: '8 800 100-00-00', brandKeywords: ['pochta'] },
  { domain: 'rzd.ru', name: 'РЖД', phone: '8 800 775-00-00', brandKeywords: ['rzd'] },
  { domain: 'apteka.ru', name: 'Аптека.ру', phone: '8 800 700-88-88', brandKeywords: ['apteka'] },
  { domain: 'mts.ru', name: 'МТС', phone: '0890', brandKeywords: ['mts'] },
  { domain: 'beeline.ru', name: 'Билайн', phone: '0611', brandKeywords: ['beeline'] },
  { domain: 'megafon.ru', name: 'МегаФон', phone: '0500', brandKeywords: ['megafon'] },
  { domain: 't2.ru', name: 'Т2 (Tele2)', phone: '611', brandKeywords: ['tele2'] },
  { domain: 'rt.ru', name: 'Ростелеком', phone: '8 800 100-08-00', brandKeywords: ['rostelecom'] },
];

const URL_SHORTENERS = new Set([
  'bit.ly',
  'clck.ru',
  'vk.cc',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'is.gd',
  'cutt.ly',
  'rb.gy',
  'u.to',
]);

const SUSPICIOUS_URL_KEYWORDS = [
  'bonus',
  'vyplata',
  'viplata',
  'kompensac',
  'compensat',
  'priz',
  'win',
  'lottery',
  'opros',
  'vhod-lk',
  'verify',
  'security-check',
  'safe-account',
  'arrest',
  'unlock',
  'return-money',
  'poluchit',
  'subsidia',
];

const SUSPICIOUS_TLDS = ['.xyz', '.top', '.click', '.loan', '.work', '.gq', '.tk', '.ml', '.cf', '.icu', '.buzz', '.shop', '.site', '.online', '.fun'];

const URL_CHECK_DISCLAIMER =
  'Важно: автоматическая проверка ссылок оценивает адрес сайта по внешним признакам и не может гарантировать 100% безопасность. Никогда не переходите по сомнительным ссылкам из СМС и не вводите на них пароли или данные карт.';

export function analyzeSuspiciousUrl(rawInput: string): UrlCheckResult {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return {
      inputUrl: '',
      normalizedDomain: '',
      isValidFormat: false,
      riskLevel: 'low',
      riskTitle: 'Введите адрес сайта или ссылку для проверки',
      summary: 'Скопируйте ссылку из СМС, письма или мессенджера и вставьте её в поле выше (нажимать на саму ссылку не нужно!).',
      warningSigns: [],
      safeActions: [
        'Никогда не нажимайте на подозрительную ссылку напрямую — удерживайте её пальцем и выберите «Скопировать», чтобы проверить здесь.',
      ],
      disclaimer: URL_CHECK_DISCLAIMER,
    };
  }

  const hasExplicitHttp = /^http:\/\//i.test(trimmed);
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsedUrl: URL | null = null;
  try {
    parsedUrl = new URL(withProtocol);
  } catch {
    return {
      inputUrl: trimmed,
      normalizedDomain: '',
      isValidFormat: false,
      riskLevel: 'medium',
      riskTitle: 'Некорректный формат адреса',
      summary: 'Эта строка не похожа на стандартный интернет-адрес (например, gosuslugi.ru или sberbank.ru).',
      warningSigns: ['Адрес содержит пробелы, опечатки или нестандартные символы.'],
      safeActions: [
        'Не переходите по непонятным ссылкам из сообщений.',
        'Открывайте нужный сервис только через официальное приложение на телефоне.',
      ],
      disclaimer: URL_CHECK_DISCLAIMER,
    };
  }

  const rawHost = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
  const fullPathLower = `${rawHost}${parsedUrl.pathname}${parsedUrl.search}`.toLowerCase();
  const warningSigns: string[] = [];

  // 1. Check if it is an exact match or official subdomain of a trusted Russian service
  const matchedOfficial = OFFICIAL_TRUSTED_DOMAINS.find(
    (item) => rawHost === item.domain || rawHost.endsWith(`.${item.domain}`)
  );

  if (matchedOfficial && !hasExplicitHttp) {
    return {
      inputUrl: trimmed,
      normalizedDomain: rawHost,
      isValidFormat: true,
      riskLevel: 'safe_official',
      riskTitle: `Подтверждённый официальный домен: ${matchedOfficial.name}`,
      summary: `Домен «${rawHost}» принадлежит официальному сервису «${matchedOfficial.name}».`,
      matchedOfficialService: {
        name: matchedOfficial.name,
        officialDomain: matchedOfficial.domain,
        phone: matchedOfficial.phone,
      },
      warningSigns: [],
      safeActions: [
        `Всегда проверяйте, чтобы в адресной строке браузера было написано именно ${matchedOfficial.domain} без лишних дефисов и букв.`,
        'Даже на официальном сайте никогда никому не диктуйте по телефону коды подтверждения из СМС.',
      ],
      disclaimer: URL_CHECK_DISCLAIMER,
    };
  }

  // 2. Check for brand impersonation / typosquatting (e.g., sberbank-bonus.ru, gosuslugi-vhod.com)
  for (const trusted of OFFICIAL_TRUSTED_DOMAINS) {
    const isImpersonating = trusted.brandKeywords.some((kw) => rawHost.includes(kw));
    if (isImpersonating && rawHost !== trusted.domain && !rawHost.endsWith(`.${trusted.domain}`)) {
      warningSigns.push(
        `ОПАСНОСТЬ ПОДДЕЛКИ (Фишинг): адрес «${rawHost}» маскируется под «${trusted.name}», но настоящим официальным сайтом является только «${trusted.domain}»!`
      );
    }
  }

  // 3. Check for raw IP address
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(rawHost)) {
    warningSigns.push(
      'Адрес состоит из цифр (IP-адрес) вместо нормального названия сайта — официальные банки и госорганы никогда так не делают.'
    );
  }

  // 4. Check for Punycode / homograph attack
  if (rawHost.includes('xn--') && rawHost !== 'xn--b1aew.xn--p1ai') {
    warningSigns.push(
      'В адресе используется скрытая кодировка символов (Punycode «xn--») — мошенники часто используют её для подмены похожих букв.'
    );
  }

  // 5. Check for URL shorteners
  if (URL_SHORTENERS.has(rawHost)) {
    warningSigns.push(
      `Это сокращённая ссылка (${rawHost}), которая скрывает настоящий адрес сайта, куда вы попадёте после нажатия.`
    );
  }

  // 6. Check for unencrypted HTTP
  if (hasExplicitHttp) {
    warningSigns.push(
      'Ссылка использует незащищённое соединение «http://» (без буквы «s» и замочка безопасности) — вводить пароли и данные на таком сайте опасно.'
    );
  }

  // 7. Check for suspicious lures/keywords in URL
  const foundKeywords = SUSPICIOUS_URL_KEYWORDS.filter((kw) => fullPathLower.includes(kw));
  if (foundKeywords.length > 0) {
    warningSigns.push(
      'В адресе содержатся слова-приманки («выплата», «бонус», «компенсация», «приз», «проверка»), которые часто используются на мошеннических страницах.'
    );
  }

  // 8. Check for suspicious TLDs
  const matchedTld = SUSPICIOUS_TLDS.find((tld) => rawHost.endsWith(tld));
  if (matchedTld) {
    warningSigns.push(
      `Сайт расположен в подозрительной доменной зоне «${matchedTld}», где часто регистрируются однодневные сайты мошенников.`
    );
  }

  // 9. Excessive hyphens or subdomains
  const hyphenCount = (rawHost.match(/-/g) || []).length;
  if (hyphenCount >= 2) {
    warningSigns.push(
      'В названии сайта слишком много дефисов — так мошенники пытаются добавить лишние слова к названию известного банка или сервиса.'
    );
  }

  let riskLevel: UrlRiskLevel = 'low';
  let riskTitle = 'Явных признаков подделки не обнаружено, но соблюдайте осторожность';
  let summary = `Адрес сайта: «${rawHost}». Этого адреса нет в списке главных государственных порталов и крупных банков.`;

  const hasBrandImpersonation = warningSigns.some((w) => w.includes('ОПАСНОСТЬ ПОДДЕЛКИ'));
  if (hasBrandImpersonation || (/^\d{1,3}(\.\d{1,3}){3}$/.test(rawHost))) {
    riskLevel = 'critical';
    riskTitle = 'КРИТИЧЕСКАЯ ОПАСНОСТЬ: Поддельный сайт (Фишинг)!';
    summary = `Ни в коем случае не открывайте ссылку «${rawHost}» и не вводите на ней пароли, телефон или данные банковской карты!`;
  } else if (warningSigns.length >= 2 || URL_SHORTENERS.has(rawHost)) {
    riskLevel = 'high';
    riskTitle = 'Высокий риск: подозрительная ссылка';
    summary = `Ссылка «${rawHost}» вызывает серьёзные подозрения (${warningSigns.length} тревожных признака). Переходить по ней из СМС или чата не рекомендуется.`;
  } else if (warningSigns.length === 1) {
    riskLevel = 'medium';
    riskTitle = 'Средний риск: требуется осторожность';
    summary = `У ссылки «${rawHost}» обнаружен настораживающий признак. Не вводите на этом сайте личные данные и номера карт.`;
  }

  return {
    inputUrl: trimmed,
    normalizedDomain: rawHost,
    isValidFormat: true,
    riskLevel,
    riskTitle,
    summary,
    warningSigns:
      warningSigns.length > 0
        ? warningSigns
        : [
            'Сайт не входит в реестр основных государственных порталов и банков РФ — будьте внимательны при вводе любых личных данных.',
          ],
    safeActions: [
      'НЕ открывайте подозрительную ссылку и НЕ вводите на ней номер карты, три цифры с оборота (CVV) или код из СМС.',
      'Если сообщение пришло якобы от банка или Госуслуг — закройте сообщение и откройте официальное приложение на своём телефоне вручную.',
      'В случае сомнений позвоните на официальную горячую линию (Сбербанк: 900, ВТБ: 1000, Госуслуги: 8 800 100-70-10) или посоветуйтесь с близкими.',
    ],
    disclaimer: URL_CHECK_DISCLAIMER,
  };
}

// ============================================================================
// 3. ПОМОЩЬ ПРИ ВЗЛОМЕ — ПОШАГОВЫЕ ИНСТРУКЦИИ ВОССТАНОВЛЕНИЯ ДОСТУПА
// ============================================================================

export interface AccountRecoveryGuide {
  id: string;
  title: string;
  shortTitle: string;
  icon: string;
  urgencyBadge: string;
  symptoms: string[];
  immediateSteps: string[];
  howToTerminateSessions: string[];
  howToEnable2FA: string[];
  officialSupportContact: {
    label: string;
    phoneOrUrl: string;
  };
}

export const ACCOUNT_RECOVERY_GUIDES: AccountRecoveryGuide[] = [
  {
    id: 'recovery-telegram-max',
    title: 'Что делать при взломе Telegram или мессенджера',
    shortTitle: 'Взлом Telegram / Мессенджера',
    icon: '💬',
    urgencyBadge: 'Защита переписки и контактов',
    symptoms: [
      'От вашего имени друзьям и родным рассылаются сообщения с просьбой «одолжить денег» или проголосовать по ссылке.',
      'В мессенджере появилось уведомление о входе с нового незнакомого устройства.',
    ],
    immediateSteps: [
      'Шаг 1. Если у вас ещё открывается приложение — срочно завершите все чужие сеансы (инструкция ниже).',
      'Шаг 2. Позвоните близким обычным телефонным звонком и предупредите их: «Меня взломали в мессенджере, никому не переводите деньги!».',
      'Шаг 3. Если вас выбросило из аккаунта — войдите заново по своему номеру телефона и коду из СМС.',
    ],
    howToTerminateSessions: [
      'Откройте «Настройки» в Telegram → нажмите «Устройства» (или «Активные сеансы»).',
      'Нажмите красную кнопку «Завершить все другие сеансы» прямо под вашим телефоном.',
      'Проверьте список привязанных устройств — в нём должен остаться только ваш собственный смартфон.',
    ],
    howToEnable2FA: [
      'Откройте «Настройки» → «Конфиденциальность» → «Облачный пароль» (Двухэтапная аутентификация).',
      'Задайте надёжный пароль, который будете знать только вы, и укажите вашу электронную почту для восстановления.',
    ],
    officialSupportContact: {
      label: 'Горячая линия полиции при вымогательстве',
      phoneOrUrl: '102 или 112',
    },
  },
  {
    id: 'recovery-gosuslugi',
    title: 'Что делать при взломе Госуслуг',
    shortTitle: 'Взлом Госуслуг',
    icon: '🏛️',
    urgencyBadge: 'Экстренная защита документов',
    symptoms: [
      'Не подходит ваш пароль при входе на Госуслуги или изменился номер телефона в профиле.',
      'Пришло СМС о входе в учётную запись, запросе кредитной истории или выпуске электронной подписи, которых вы не делали.',
    ],
    immediateSteps: [
      'Шаг 1. Если вы назвали кому-то код из СМС от Госуслуг — немедленно позвоните на горячую линию Госуслуг: 8 800 100-70-10 (или короткий номер 115).',
      'Шаг 2. Если не получается войти с телефона — возьмите паспорт и СНИЛС и обратитесь в ближайший центр «Мои документы» (МФЦ): сотрудник за 5 минут восстановит доступ и заблокирует мошенников.',
      'Шаг 3. После восстановления доступа проверьте раздел «Согласия и доверенности» и «Действия в системе» в профиле Госуслуг и отзовите все незнакомые разрешения.',
      'Шаг 4. Подайте на Госуслугах заявление на «Самозапрет на выдачу кредитов», чтобы никто не мог оформить заём на ваше имя.',
    ],
    howToTerminateSessions: [
      'Войдите в приложение «Госуслуги» → нажмите на своё имя (Профиль) → «Безопасность».',
      'Откройте пункт «Действия в системе» и «Мобильные приложения».',
      'Нажмите «Выйти со всех устройств, кроме текущего».',
    ],
    howToEnable2FA: [
      'В разделе «Профиль» → «Безопасность» → «Вход в систему» убедитесь, что включён «Вход с подтверждением по СМС» или «Одноразовый код (ТОТР)».',
      'Включите уведомления на электронную почту о каждом входе в аккаунт.',
    ],
    officialSupportContact: {
      label: 'Официальная линия Госуслуг РФ',
      phoneOrUrl: '8 800 100-70-10 (короткий 115)',
    },
  },
  {
    id: 'recovery-email',
    title: 'Что делать при взломе электронной почты (Mail.ru / Яндекс)',
    shortTitle: 'Взлом электронной почты',
    icon: '📧',
    urgencyBadge: 'Защита привязанных сервисов',
    symptoms: [
      'Почта перестала открываться, пишет «Неверный пароль».',
      'В папке «Отправленные» появились незнакомые письма или настроена пересылка ваших писем на чужой адрес.',
    ],
    immediateSteps: [
      'Шаг 1. На экране входа в Почту нажмите кнопку «Забыли пароль?» (или «Восстановить доступ») и получите код восстановления по СМС на свой номер телефона.',
      'Шаг 2. Придумайте новый сложный пароль, который вы раньше нигде не использовали.',
      'Шаг 3. Проверьте настройки фильтрации и пересылки писем в почтовом ящике — удалите любые чужие адреса пересылки.',
    ],
    howToTerminateSessions: [
      'В Почте Mail.ru или Яндекс Почте откройте «Настройки аккаунта» → «Безопасность» → «Устройства и сессии».',
      'Нажмите кнопку «Выйти на всех устройствах» (завершить все активные сессии).',
    ],
    howToEnable2FA: [
      'В разделе «Безопасность» включите «Двухфакторную аутентификацию» (вход по паролю + коду из СМС).',
      'Проверьте, чтобы в качестве резервного номера телефона был указан только ваш личный номер.',
    ],
    officialSupportContact: {
      label: 'Официальные порталы почты',
      phoneOrUrl: 'mail.ru / mail.yandex.ru',
    },
  },
  {
    id: 'recovery-social',
    title: 'Что делать при взломе социальных сетей (ВКонтакте / Одноклассники)',
    shortTitle: 'Взлом ВК / Одноклассников',
    icon: '👥',
    urgencyBadge: 'Защита друзей от обмана',
    symptoms: [
      'На вашей странице появились чужие записи, а друзьям рассылаются просьбы перевести деньги на незнакомую карту.',
      'При входе в приложение требуется ввести пароль заново, а старый не подходит.',
    ],
    immediateSteps: [
      'Шаг 1. Нажмите «Забыли пароль?» на экране входа и восстановите доступ через СМС-код на ваш привязанный телефон.',
      'Шаг 2. Опубликуйте на своей стене запись и напишите близким: «Мою страницу взломали, деньги никому не переводите!».',
      'Шаг 3. Удалите все сообщения и записи, которые злоумышленники успели отправить от вашего имени.',
    ],
    howToTerminateSessions: [
      'Откройте «Настройки» → «Безопасность и вход» (в ВК — «История активности», в ОК — «Все сессии»).',
      'Нажмите кнопку «Завершить все сеансы, кроме текущего».',
    ],
    howToEnable2FA: [
      'В разделе «Безопасность» включите «Подтверждение входа» (Двухфакторная аутентификация по СМС или коду).',
      'Никогда не вводите логин и пароль от ВК или Одноклассников на сторонних сайтах «голосований» и «конкурсов».',
    ],
    officialSupportContact: {
      label: 'Официальные сайты соцсетей',
      phoneOrUrl: 'vk.com / ok.ru',
    },
  },
  {
    id: 'recovery-general-2fa',
    title: 'Как проверить активные сеансы и включить двухфакторную защиту (2FA)',
    shortTitle: 'Проверка сеансов и 2FA',
    icon: '🔐',
    urgencyBadge: 'Профилактика и защита',
    symptoms: [
      'Вы хотите убедиться, что никто посторонний не подключён к вашему телефону, почте или аккаунту «Внучок».',
      'Вы хотите поставить двойной замок защиты на свои важные сервисы.',
    ],
    immediateSteps: [
      'Шаг 1. Раз в месяц заглядывайте в раздел «Безопасность» → «Активные устройства» в Госуслугах, Telegram и банковском приложении.',
      'Шаг 2. Если видите в списке незнакомый компьютер или модель телефона — сразу нажимайте «Завершить сеанс» и меняйте пароль.',
      'Шаг 3. Здесь во «Внучке» вы также можете включить двухфакторную защиту (2FA) в разделе «Кабинет» → «Безопасность аккаунта».',
    ],
    howToTerminateSessions: [
      'В любом современном приложении (Госуслуги, СберБанк, Telegram, ВК, Внучок) есть кнопка «Выйти со всех остальных устройств».',
      'После нажатия этой кнопки любой чужой компьютер мгновенно потеряет доступ к вашему профилю.',
    ],
    howToEnable2FA: [
      'Двухфакторная защита (2FA) — это правило «Двух ключей»: даже если кто-то подсмотрит ваш обычный пароль, он не сможет войти без второго одноразового шестизначного кода с вашего телефона.',
      'Во «Внучке» включить 2FA можно за 1 минуту в разделе «Кабинет».',
    ],
    officialSupportContact: {
      label: 'Безопасность аккаунта «Внучок»',
      phoneOrUrl: 'Раздел «Кабинет» → 2FA',
    },
  },
];

// ============================================================================
// 4. РЕАЛЬНАЯ СИСТЕМА ДОСТИЖЕНИЙ (ТОЛЬКО ЗА НАСТОЯЩИЕ ДЕЙСТВИЯ ПОЛЬЗОВАТЕЛЯ)
// ============================================================================

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  icon: string;
  category: 'vinni' | 'academy' | 'instructions' | 'security' | 'mastery';
  howToEarn: string;
}

export interface UserActivityMetrics {
  visitedVinniChat?: boolean;
  completedLessonIds: string[];
  readInstructionIds: string[];
  completedQuizIds: string[];
  scamChecksCount?: number;
  plannerCompletedCount?: number;
}

export interface ComputedAchievement extends AchievementDefinition {
  unlocked: boolean;
  progressCurrent: number;
  progressTarget: number;
}

export const ACHIEVEMENTS_CATALOG: AchievementDefinition[] = [
  {
    id: 'first_vinni_chat',
    title: 'Первое знакомство с Винни',
    description: 'Вы задали свой первый вопрос умному ИИ-помощнику Винни.',
    icon: '🤖',
    category: 'vinni',
    howToEarn: 'Напишите или скажите голосом любой вопрос помощнику Винни.',
  },
  {
    id: 'first_lesson',
    title: 'Первый пройденный урок',
    description: 'Вы успешно завершили свой первый интерактивный урок в Академии.',
    icon: '🎓',
    category: 'academy',
    howToEarn: 'Пройдите любой урок в разделе «Академия».',
  },
  {
    id: 'first_instruction',
    title: 'Первая изученная инструкция',
    description: 'Вы открыли и изучили пошаговую инструкцию по российскому сервису.',
    icon: '📘',
    category: 'instructions',
    howToEarn: 'Откройте любую пошаговую инструкцию в библиотеке «Инструкции».',
  },
  {
    id: 'first_quiz',
    title: 'Отличник практики',
    description: 'Вы правильно ответили на проверочный вопрос по цифровой грамотности.',
    icon: '✅',
    category: 'academy',
    howToEarn: 'Выберите правильный ответ в тесте внутри любого урока Академии.',
  },
  {
    id: 'security_basics',
    title: 'Щит цифровой безопасности',
    description: 'Вы освоили правила защиты от мошенников или проверили подозрительное сообщение/ссылку.',
    icon: '🛡️',
    category: 'security',
    howToEarn: 'Пройдите урок по безопасности или проверьте сообщение/ссылку в разделе «Безопасность».',
  },
  {
    id: 'seven_steps',
    title: 'Семь шагов уверенности',
    description: 'Вы изучили в сумме 7 уроков Академии и пошаговых инструкций.',
    icon: '🌟',
    category: 'mastery',
    howToEarn: 'Пройдите в сумме 7 уроков или пошаговых инструкций.',
  },
  {
    id: 'digital_skills_master',
    title: 'Мастер цифровых навыков',
    description: 'Вы прошли не менее 5 уроков Академии и изучили не менее 3 инструкций.',
    icon: '🏆',
    category: 'mastery',
    howToEarn: 'Завершите 5 уроков в Академии и прочитайте 3 инструкции.',
  },
];

export function computeUnlockedAchievements(metrics: UserActivityMetrics): ComputedAchievement[] {
  const lessonsCount = new Set(metrics.completedLessonIds || []).size;
  const instructionsCount = new Set(metrics.readInstructionIds || []).size;
  const quizzesCount = new Set(metrics.completedQuizIds || []).size;
  const scamChecks = metrics.scamChecksCount || 0;
  const hasSecurityLesson = (metrics.completedLessonIds || []).includes('acad-security-6');
  const combinedSteps = lessonsCount + instructionsCount;

  return ACHIEVEMENTS_CATALOG.map((def) => {
    let unlocked = false;
    let progressCurrent = 0;
    let progressTarget = 1;

    switch (def.id) {
      case 'first_vinni_chat':
        progressCurrent = metrics.visitedVinniChat ? 1 : 0;
        progressTarget = 1;
        unlocked = progressCurrent >= 1;
        break;
      case 'first_lesson':
        progressCurrent = Math.min(1, lessonsCount);
        progressTarget = 1;
        unlocked = lessonsCount >= 1;
        break;
      case 'first_instruction':
        progressCurrent = Math.min(1, instructionsCount);
        progressTarget = 1;
        unlocked = instructionsCount >= 1;
        break;
      case 'first_quiz':
        progressCurrent = Math.min(1, quizzesCount);
        progressTarget = 1;
        unlocked = quizzesCount >= 1;
        break;
      case 'security_basics':
        progressCurrent = hasSecurityLesson || scamChecks >= 1 ? 1 : 0;
        progressTarget = 1;
        unlocked = progressCurrent >= 1;
        break;
      case 'seven_steps':
        progressCurrent = Math.min(7, combinedSteps);
        progressTarget = 7;
        unlocked = combinedSteps >= 7;
        break;
      case 'digital_skills_master':
        progressCurrent = Math.min(8, Math.min(5, lessonsCount) + Math.min(3, instructionsCount));
        progressTarget = 8;
        unlocked = lessonsCount >= 5 && instructionsCount >= 3;
        break;
      default:
        break;
    }

    return {
      ...def,
      unlocked,
      progressCurrent,
      progressTarget,
    };
  });
}

// ============================================================================
// 5. ВИННИ-ПРОВОДНИК (ИНТЕРАКТИВНОЕ ПОШАГОВОЕ СОПРОВОЖДЕНИЕ ПО ЦЕЛИ)
// ============================================================================

export interface VinniGuideStep {
  stepNumber: number;
  stageLabel: string;
  title: string;
  simpleExplanation: string;
  screenHint: string;
  difficultyHelp: string;
}

export interface VinniGuideFlow {
  id: string;
  goalTitle: string;
  goalIcon: string;
  clarificationQuestion: string;
  relatedInstructionId: string;
  relatedInstructionTitle: string;
  completionSummary: string;
  steps: VinniGuideStep[];
}

export const VINNI_GUIDE_FLOWS: VinniGuideFlow[] = [
  {
    id: 'guide-gosuslugi',
    goalTitle: 'Хочу научиться пользоваться Госуслугами',
    goalIcon: '🏛️',
    clarificationQuestion:
      'Отличная цель! На Госуслугах можно не выходя из дома записаться к врачу, проверить пенсию и льготы. Давайте пройдём этот путь вместе за 4 спокойных шага.',
    relatedInstructionId: 'gosuslugi-doctor',
    relatedInstructionTitle: 'Как записаться к врачу через Госуслуги',
    completionSummary:
      'Поздравляю! Вы освоили вход на Госуслуги, поиск нужной услуги и проверку своих заявлений. Теперь вы можете пользоваться порталом уверенно и безопасно!',
    steps: [
      {
        stepNumber: 1,
        stageLabel: 'Шаг 1 из 4 · Открытие и вход',
        title: 'Откройте приложение «Госуслуги» на телефоне',
        simpleExplanation:
          'Найдите на экране телефона сине-красный значок «Госуслуги». При входе приложение попросит ввести ваш 4-значный код доступа или приложить палец.',
        screenHint: 'Синий значок с надписью «госуслуги» на главном экране телефона.',
        difficultyHelp:
          'Если вы забыли пароль от Госуслуг — не переживайте! Нажмите «Восстановить доступ» или обратитесь с паспортом в ближайший МФЦ «Мои документы».',
      },
      {
        stepNumber: 2,
        stageLabel: 'Шаг 2 из 4 · Поиск нужной услуги',
        title: 'Выберите раздел «Здоровье» или «Пенсии и пособия»',
        simpleExplanation:
          'На главном экране приложения сверху расположены понятные карточки разделов: «Здоровье» (для записи к врачу), «Документы» и «Пенсии и пособия».',
        screenHint: 'Крупные цветные карточки в верхней части экрана приложения.',
        difficultyHelp:
          'Если не видите нужный раздел — нажмите на значок лупы «Поиск» вверху и напишите одно слово, например: «Врач» или «Справка СФР».',
      },
      {
        stepNumber: 3,
        stageLabel: 'Шаг 3 из 4 · Проверка своих данных',
        title: 'Проверьте предзаполненные данные и выберите удобное время',
        simpleExplanation:
          'Огромный плюс Госуслуг в том, что ваши ФИО, паспорт и полис ОМС уже заполнены автоматически — вам нужно только нажать «Далее» и выбрать поликлинику или вид справки.',
        screenHint: 'Синяя кнопка «Далее» или «Выбрать время» в самом низу экрана.',
        difficultyHelp:
          'Если в списке нет свободных талонов к узкому специалисту — запишитесь сначала к участковому терапевту или позвоните по бесплатному номеру 122.',
      },
      {
        stepNumber: 4,
        stageLabel: 'Шаг 4 из 4 · Подтверждение и безопасность',
        title: 'Подтвердите заявление и запомните главное правило защиты',
        simpleExplanation:
          'После нажатия кнопки «Подать заявление» уведомление о результате придёт прямо в раздел «Уведомления» внутри приложения.',
        screenHint: 'Значок колокольчика в правом верхнем углу экрана.',
        difficultyHelp:
          'Правило безопасности: настоящие сотрудники Госуслуг НИКОГДА не звонят по телефону и не просят назвать код из СМС!',
      },
    ],
  },
  {
    id: 'guide-zhkh',
    goalTitle: 'Хочу научиться оплачивать ЖКХ через телефон',
    goalIcon: '🏠',
    clarificationQuestion:
      'С удовольствием проведу вас по шагам! Самый удобный способ оплатить квитанцию ЖКХ без очереди — навести камеру в приложении банка на квадратный QR-код на бумажной квитанции.',
    relatedInstructionId: 'sber-qr-utility',
    relatedInstructionTitle: 'Оплата квитанций ЖКХ по QR-коду в СберБанк Онлайн',
    completionSummary:
      'Замечательно! Вы научились оплачивать коммунальные услуги по QR-коду и сохранять электронный чек на телефоне.',
    steps: [
      {
        stepNumber: 1,
        stageLabel: 'Шаг 1 из 4 · Подготовка квитанции',
        title: 'Положите бумажную квитанцию на стол при хорошем свете',
        simpleExplanation:
          'Найдите на бумажной квитанции чёрно-белый квадратик с узором (QR-код). В этом квадратике уже зашифрованы ваш лицевой счёт и реквизиты управляющей компании.',
        screenHint: 'Чёрно-белый квадратный код в углу бумажной квитанции.',
        difficultyHelp:
          'Если бумажная квитанция помялась и код не читается — можно выбрать «Оплата по лицевому счёту» или приложение «Госуслуги Дом».',
      },
      {
        stepNumber: 2,
        stageLabel: 'Шаг 2 из 4 · Вход в банк',
        title: 'Откройте приложение вашего банка и нажмите «Платежи»',
        simpleExplanation:
          'Войдите в СберБанк Онлайн, ВТБ или Т-Банк и в нижней строке меню нажмите на значок «Платежи» → «Оплатить по QR-коду».',
        screenHint: 'Кнопка «Оплатить по QR или фото» с изображением квадратной рамки.',
        difficultyHelp:
          'Если приложение спросит разрешение на использование Камеры — нажмите «Разрешить при использовании приложения».',
      },
      {
        stepNumber: 3,
        stageLabel: 'Шаг 3 из 4 · Сканирование и проверка суммы',
        title: 'Наведите телефон на квадратик QR-кода и сверьте сумму',
        simpleExplanation:
          'Подержите телефон в 15–20 сантиметрах над квитанцией. Через секунду на экране появятся название вашей управляющей компании, ваш адрес и сумма к оплате.',
        screenHint: 'Проверьте совпадение адреса и итоговой суммы с бумажной квитанцией.',
        difficultyHelp:
          'Если на вашей квитанции два разных QR-кода (например, за квартиру и за капремонт) — отсканируйте и оплатите их по очереди.',
      },
      {
        stepNumber: 4,
        stageLabel: 'Шаг 4 из 4 · Оплата и сохранение чека',
        title: 'Нажмите «Оплатить» и сохраните чек',
        simpleExplanation:
          'После оплаты на экране появится зелёная галочка «Платёж выполнен». Вы всегда можете открыть «Историю операций» и показать или распечатать чек в любой момент.',
        screenHint: 'Кнопка «Сохранить или отправить чек» под суммой платежа.',
        difficultyHelp:
          'Все чеки в приложении банка хранятся бессрочно — они имеют такую же юридическую силу, как бумажный чек из кассы.',
      },
    ],
  },
  {
    id: 'guide-security',
    goalTitle: 'Хочу защитить телефон от мошенников',
    goalIcon: '🛡️',
    clarificationQuestion:
      'Очень правильное решение! Давайте вместе проверим 3 главных рубежа защиты вашего телефона и банковской карты.',
    relatedInstructionId: 'gosuslugi-credit-ban',
    relatedInstructionTitle: 'Как установить самозапрет на кредиты через Госуслуги',
    completionSummary:
      'Отлично! Теперь вы знаете золотые правила безопасности и умеете защищать свой телефон, карту и Госуслуги от любых телефонных уловок.',
    steps: [
      {
        stepNumber: 1,
        stageLabel: 'Шаг 1 из 3 · Правило СМС-кодов',
        title: 'Запомните главное правило: код из СМС — это ваша подпись',
        simpleExplanation:
          'Ни сотрудники банка, ни полиция, ни Социальный фонд, ни Госуслуги, ни почтальоны НИКОГДА не просят назвать код из СМС по телефону.',
        screenHint: 'Любой звонок с просьбой назвать цифры из СМС — это 100% мошенники.',
        difficultyHelp:
          'Если звонящий торопит или пугает («вашу карту взламывают прямо сейчас!») — просто молча положите трубку.',
      },
      {
        stepNumber: 2,
        stageLabel: 'Шаг 2 из 3 · Защита от поддельных ссылок',
        title: 'Проверяйте подозрительные сообщения и ссылки во «Внучке»',
        simpleExplanation:
          'Если вам пришло странное СМС о «выплате», «блокировке» или со ссылкой — не нажимайте на ссылку. Скопируйте текст в раздел «Безопасность» во «Внучке».',
        screenHint: 'Раздел «Безопасность» → «Проверка сообщений» и «Проверка ссылок».',
        difficultyHelp:
          'Вы также можете сделать снимок экрана и прикрепить его сюда мне в чат кнопкой «Фото / Скрин».',
      },
      {
        stepNumber: 3,
        stageLabel: 'Шаг 3 из 3 · Самозапрет на кредиты',
        title: 'Установите бесплатный самозапрет на онлайн-кредиты',
        simpleExplanation:
          'На портале Госуслуг можно за 2 минуты включить услугу «Самозапрет на заключение договоров потребительских займов» — тогда ни один банк не выдаст кредит мошенникам.',
        screenHint: 'В поиске Госуслуг наберите: «Самозапрет на кредиты».',
        difficultyHelp:
          'При необходимости вы сможете в любой момент снять этот запрет на Госуслугах или через МФЦ.',
      },
    ],
  },
  {
    id: 'guide-email',
    goalTitle: 'Хочу научиться пользоваться электронной почтой',
    goalIcon: '📧',
    clarificationQuestion:
      'Электронная почта (Mail.ru или Яндекс Почта) очень удобна для получения электронных билетов, чеков и отправки фотографий документов. Давайте разберём всё за 3 простых шага!',
    relatedInstructionId: 'mail-ru-complete-guide',
    relatedInstructionTitle: 'Почта Mail.ru: как войти, читать и отправлять письма',
    completionSummary:
      'Прекрасно! Вы освоили чтение входящих писем, отправку фотографий через значок «Скрепка» и защиту почтового ящика от спама.',
    steps: [
      {
        stepNumber: 1,
        stageLabel: 'Шаг 1 из 3 · Папка «Входящие»',
        title: 'Откройте приложение Почты и прочитайте письмо',
        simpleExplanation:
          'Все новые письма приходят в верхнюю папку «Входящие». Жирным шрифтом выделены ещё не прочитанные письма — нажмите на строчку письма один раз, чтобы открыть его.',
        screenHint: 'Папка «Входящие» со счётчиком новых писем.',
        difficultyHelp:
          'Если вы ждёте письмо с квитанцией или кодом, а его нет во «Входящих» — проверьте папку «Спам» или «Рассылки».',
      },
      {
        stepNumber: 2,
        stageLabel: 'Шаг 2 из 3 · Написание письма',
        title: 'Нажмите «Написать» и укажите адрес получателя',
        simpleExplanation:
          'Нажмите кружок с карандашом внизу экрана. В строке «Кому» напишите электронный адрес (с символом @), а ниже — текст вашего сообщения.',
        screenHint: 'Кнопка с карандашом в правом нижнем углу экрана.',
        difficultyHelp:
          'Если вы уже переписывались с этим человеком раньше, просто откройте его письмо и нажмите кнопку «Ответить» (стрелочка влево).',
      },
      {
        stepNumber: 3,
        stageLabel: 'Шаг 3 из 3 · Прикрепление фото или файла',
        title: 'Нажмите на «Скрепку» 📎, чтобы приложить фотографию',
        simpleExplanation:
          'Значок канцелярской скрепки позволяет выбрать любую фотографию из Галереи телефона и прикрепить её к письму перед нажатием кнопки «Отправить».',
        screenHint: 'Значок 📎 рядом с кнопкой отправки письма.',
        difficultyHelp:
          'Перед отправкой фотографии документа убедитесь, что вы отправляете её только проверенной официальной организации или близкому человеку.',
      },
    ],
  },
];

// ============================================================================
// 6. ОФОРМЛЕНИЕ ВИННИ И МИНИ-МИР ВИННИ (3D ФУТУРИСТИЧЕСКАЯ КОМНАТА)
// ============================================================================

export type VinniAccessoryId = 'classic' | 'academic' | 'guardian' | 'festive' | 'cosmos';

export interface VinniAccessoryTheme {
  id: VinniAccessoryId;
  name: string;
  badge: string;
  icon: string;
  description: string;
  accentGradient: string;
  floatingBadgeEmoji: string;
}

export const VINNI_ACCESSORY_THEMES: VinniAccessoryTheme[] = [
  {
    id: 'classic',
    name: 'Классический Винни',
    badge: 'По умолчанию',
    icon: '💙',
    description: 'Фирменный голубой светящийся образ доброго цифрового помощника.',
    accentGradient: 'from-blue-500 to-cyan-400',
    floatingBadgeEmoji: '💙',
  },
  {
    id: 'academic',
    name: 'Академик знаний',
    badge: 'Обучение',
    icon: '🎓',
    description: 'Образ наставника Академии цифровой грамотности с голографической книгой.',
    accentGradient: 'from-indigo-500 to-blue-400',
    floatingBadgeEmoji: '🎓',
  },
  {
    id: 'guardian',
    name: 'Защитник безопасности',
    badge: 'Киберщит',
    icon: '🛡️',
    description: 'Энергетический щит защиты от телефонных и интернет-мошенников.',
    accentGradient: 'from-emerald-500 to-teal-400',
    floatingBadgeEmoji: '🛡️',
  },
  {
    id: 'festive',
    name: 'Тёплый праздник',
    badge: 'Уют',
    icon: '🎄',
    description: 'Праздничное золотисто-голубое сияние и уютное настроение.',
    accentGradient: 'from-amber-500 to-sky-400',
    floatingBadgeEmoji: '✨',
  },
  {
    id: 'cosmos',
    name: 'Звёздный навигатор',
    badge: 'Будущее',
    icon: '🚀',
    description: 'Космическое неоновое свечение с орбитальными голограммами.',
    accentGradient: 'from-violet-500 to-cyan-400',
    floatingBadgeEmoji: '🪐',
  },
];

export interface VinniMiniWorldObject {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  positionLabel: string;
  vinniReactionText: string;
  vinniMood: 'happy' | 'explaining' | 'proud' | 'surprised' | 'greeting';
  actionView?: 'instructions' | 'scenarios' | 'scam' | 'family' | 'chat';
  actionButtonLabel?: string;
}

export const VINNI_MINI_WORLD_OBJECTS: VinniMiniWorldObject[] = [
  {
    id: 'holo-globe',
    title: 'Голографический глобус сервисов',
    subtitle: '134 российских сервиса на ладони',
    icon: '🌐',
    positionLabel: 'Слева на парящей панели',
    vinniReactionText:
      'На этом голографическом глобусе я собрал для вас 134 проверенных российских сервиса — от Госуслуг и Сбербанка до аптек и поездов РЖД! Всегда проверяю для вас только официальные адреса.',
    vinniMood: 'explaining',
    actionView: 'instructions',
    actionButtonLabel: 'Открыть каталог сервисов',
  },
  {
    id: 'knowledge-crystal',
    title: 'Книга цифровых знаний',
    subtitle: '10 курсов Академии и 128 инструкций',
    icon: '📘',
    positionLabel: 'На центральном пьедестале',
    vinniReactionText:
      'Это моя любимая Книга знаний! В ней 10 интерактивных уроков Академии — включая новые курсы по Электронной почте и Искусственному интеллекту. Учиться никогда не поздно и очень интересно!',
    vinniMood: 'proud',
    actionView: 'scenarios',
    actionButtonLabel: 'Перейти в Академию',
  },
  {
    id: 'cyber-shield',
    title: 'Энергетический щит безопасности',
    subtitle: 'Проверка сообщений, ссылок и защита от взлома',
    icon: '🛡️',
    positionLabel: 'Справа у защитного контура',
    vinniReactionText:
      'Мой энергетический щит всегда начеку! Он проверяет подозрительные СМС, распознаёт поддельные ссылки-ловушки и подсказывает, что делать при взломе мессенджеров или Госуслуг.',
    vinniMood: 'happy',
    actionView: 'scam',
    actionButtonLabel: 'Открыть Центр безопасности',
  },
  {
    id: 'family-hearth',
    title: 'Кристалл Семейного круга',
    subtitle: 'Тёплая связь с детьми и внуками',
    icon: '👨‍👩‍👧‍👦',
    positionLabel: 'У тёплого светового маяка',
    vinniReactionText:
      'Этот светящийся кристалл символизирует связь с вашими близкими! В «Семейном круге» родные могут бережно прислать вам полезную инструкцию, подсказку или общее напоминание с вашего согласия.',
    vinniMood: 'greeting',
    actionView: 'family',
    actionButtonLabel: 'Открыть Семейный круг',
  },
  {
    id: 'star-window',
    title: 'Панорамное окно будущего',
    subtitle: 'Живой диалог голосом и разбор фотографий',
    icon: '✨',
    positionLabel: 'Над платформой комнаты',
    vinniReactionText:
      'Через это окно я смотрю на цифровой мир и помогаю вам! Вы можете поговорить со мной голосом, показать фотографию непонятного документа или выбрать режим «Винни-проводник».',
    vinniMood: 'surprised',
    actionView: 'chat',
    actionButtonLabel: 'Поговорить с Винни',
  },
];

// ============================================================================
// 7. ЕДИНЫЙ УМНЫЙ ПОИСК ПО ВСЕЙ ЭКОСИСТЕМЕ «ВНУЧОК 6.0»
// ============================================================================

export type UniversalSearchCategory =
  | 'instructions'
  | 'services'
  | 'courses'
  | 'news'
  | 'sections'
  | 'contacts'
  | 'personal';

export interface UniversalSearchResultItem {
  id: string;
  category: UniversalSearchCategory;
  categoryLabel: string;
  title: string;
  subtitle: string;
  icon: string;
  badge?: string;
  score: number;
  targetView: 'home' | 'chat' | 'instructions' | 'news' | 'scenarios' | 'scam' | 'family' | 'favorites' | 'profile';
  entityId?: string;
  phone?: string;
  officialUrl?: string;
}

export interface UniversalSearchInputContext {
  query: string;
  newsItems?: Array<{ id: string; title: string; summary: string; category: string; date: string }>;
  favoriteInstructionIds?: string[];
  reminders?: ReminderItem[];
}

const SITE_SECTIONS_INDEX: Array<{
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  keywords: string[];
  targetView: UniversalSearchResultItem['targetView'];
}> = [
  {
    id: 'sec-chat',
    title: 'Помощник Винни (Чат, Голос и Фото)',
    subtitle: 'Задать вопрос ИИ-помощнику, озвучить ответ, проверить снимок экрана или включить Винни-проводник',
    icon: '🤖',
    keywords: ['винни', 'чат', 'вопрос', 'голос', 'озвучить', 'фото', 'скриншот', 'проводник', 'ии', 'помощник'],
    targetView: 'chat',
  },
  {
    id: 'sec-instructions',
    title: 'Библиотека инструкций и российских сервисов',
    subtitle: '128 пошаговых руководств и 134 официальных сервиса РФ',
    icon: '📘',
    keywords: ['инструкции', 'сервисы', 'госуслуги', 'сбербанк', 'почта', 'жкх', 'руководства', 'каталог'],
    targetView: 'instructions',
  },
  {
    id: 'sec-scenarios',
    title: 'Академия цифровой грамотности (10 курсов)',
    subtitle: 'Короткие интерактивные уроки, практические задания, тесты и достижения',
    icon: '🎓',
    keywords: ['академия', 'уроки', 'обучение', 'курсы', 'тесты', 'достижения', 'грамотность', 'учиться'],
    targetView: 'scenarios',
  },
  {
    id: 'sec-scam',
    title: 'Центр цифровой безопасности («Моя безопасность»)',
    subtitle: 'Проверка подозрительных сообщений, проверка ссылок, помощь при взломе и официальные номера',
    icon: '🛡️',
    keywords: ['безопасность', 'мошенники', 'антимошенник', 'проверить ссылку', 'взлом', 'обман', 'смс', 'аптечка'],
    targetView: 'scam',
  },
  {
    id: 'sec-family',
    title: 'Семейный круг и помощь родственников',
    subtitle: 'Приглашение близких по коду, совместные инструкции, подсказки и семейные напоминания',
    icon: '👨‍👩‍👧‍👦',
    keywords: ['семья', 'семейный круг', 'родственники', 'внуки', 'дети', 'пригласить', 'код', 'помощь близких'],
    targetView: 'family',
  },
  {
    id: 'sec-favorites',
    title: 'Умный планировщик, Избранное и Дневник здоровья',
    subtitle: 'Календарь напоминаний, приоритеты задач, история выполнения, тонометр и сохранённые инструкции',
    icon: '📅',
    keywords: ['планировщик', 'напоминания', 'календарь', 'задачи', 'лекарства', 'давление', 'избранное', 'закладки'],
    targetView: 'favorites',
  },
  {
    id: 'sec-news',
    title: 'Добрые и полезные новости',
    subtitle: 'Проверенные новости о пенсиях, льготах, здоровье и технологиях',
    icon: '📰',
    keywords: ['новости', 'пенсии', 'льготы', 'законы', 'события', 'статьи'],
    targetView: 'news',
  },
  {
    id: 'sec-profile',
    title: 'Личный кабинет, Достижения и Настройки экрана',
    subtitle: 'Размер шрифта, тема оформления, двухфакторная защита (2FA) и резервная копия',
    icon: '👤',
    keywords: ['кабинет', 'профиль', 'настройки', 'шрифт', 'тема', 'пароль', '2fa', 'аккаунт'],
    targetView: 'profile',
  },
];

const NATURAL_QUERY_SYNONYMS: Array<{ triggers: string[]; boostTerms: string[] }> = [
  {
    triggers: ['свет', 'электричеств', 'воду', 'газ', 'коммуналк', 'квартплат', 'квитанц', 'счетчик'],
    boostTerms: ['жкх', 'оплата', 'qr', 'показания', 'госуслуги дом'],
  },
  {
    triggers: ['врач', 'поликлиник', 'талон', 'доктор', 'терапевт', 'заболел', 'давлен', 'скорая'],
    boostTerms: ['врачу', 'госуслуги', '122', '103', 'здоровье', 'медицин'],
  },
  {
    triggers: ['обман', 'позвонил', 'код из смс', 'безопасный счет', 'ссылк', 'взломал', 'украли'],
    boostTerms: ['мошенники', 'безопасность', 'взлом', 'полиция', '102', '900'],
  },
  {
    triggers: ['письм', 'ящик', 'электронк', 'мейл'],
    boostTerms: ['почта', 'mail.ru', 'яндекс', 'спам'],
  },
  {
    triggers: ['крупн', 'мелк', 'плохо вижу', 'букв'],
    boostTerms: ['шрифт', 'увеличить', 'экран', 'настройки'],
  },
];

function computeTextMatchScore(haystack: string, tokens: string[], rawLower: string): number {
  const cleanHaystack = haystack.toLowerCase().replace(/ё/g, 'е');
  let score = 0;

  if (rawLower.length >= 3 && cleanHaystack.includes(rawLower)) {
    score += 35;
  }

  for (const token of tokens) {
    const stem = stemRussianWord(token);
    if (!stem || stem.length < 2) continue;
    if (cleanHaystack.includes(token)) {
      score += 12;
    } else if (cleanHaystack.includes(stem)) {
      score += 8;
    }
  }

  return score;
}

export function runUniversalSearch(context: UniversalSearchInputContext): UniversalSearchResultItem[] {
  const rawQuery = String(context.query || '').trim();
  if (!rawQuery || rawQuery.length < 2) return [];

  const rawLower = rawQuery.toLowerCase().replace(/ё/g, 'е');
  const baseTokens = tokenizeRussianQuery(rawLower);
  const boostedTokens = [...baseTokens];

  for (const syn of NATURAL_QUERY_SYNONYMS) {
    if (syn.triggers.some((t) => rawLower.includes(t))) {
      boostedTokens.push(...syn.boostTerms);
    }
  }
  const tokens = Array.from(new Set(boostedTokens));
  if (tokens.length === 0 && rawLower.length >= 2) {
    tokens.push(rawLower);
  }

  const results: UniversalSearchResultItem[] = [];
  const favSet = new Set(context.favoriteInstructionIds || []);

  // 1. Search Instructions (128+)
  for (const inst of ALL_INSTRUCTIONS) {
    const text = `${inst.title} ${inst.serviceName || ''} ${inst.description} ${(inst.shortSummary || []).join(' ')}`;
    const score = computeTextMatchScore(text, tokens, rawLower);
    if (score >= 10) {
      results.push({
        id: `inst-${inst.id}`,
        category: 'instructions',
        categoryLabel: 'Пошаговые инструкции',
        title: inst.title,
        subtitle: `${inst.serviceName || inst.category} • ${inst.steps.length} шагов`,
        icon: inst.icon || '📘',
        badge: favSet.has(inst.id) ? '★ В избранном' : inst.serviceName,
        score: score + (favSet.has(inst.id) ? 5 : 0),
        targetView: 'instructions',
        entityId: inst.id,
      });

      if (favSet.has(inst.id)) {
        results.push({
          id: `fav-${inst.id}`,
          category: 'personal',
          categoryLabel: 'Избранное и напоминания',
          title: `★ ${inst.title}`,
          subtitle: 'Сохранено в вашем Избранном',
          icon: '⭐',
          badge: 'Избранное',
          score: score + 8,
          targetView: 'instructions',
          entityId: inst.id,
        });
      }
    }
  }

  // 2. Search Russian Services (134+)
  for (const srv of SERVICES_CATALOG) {
    const text = `${srv.name} ${srv.categoryName} ${srv.shortDescription} ${srv.officialUrl || ''}`;
    const score = computeTextMatchScore(text, tokens, rawLower);
    if (score >= 10) {
      results.push({
        id: `srv-${srv.id}`,
        category: 'services',
        categoryLabel: 'Российские сервисы',
        title: srv.name,
        subtitle: srv.shortDescription,
        icon: srv.icon || '🏛️',
        badge: srv.categoryName,
        score,
        targetView: 'instructions',
        entityId: srv.id,
        officialUrl: srv.officialUrl,
      });
    }
  }

  // 3. Search Academy Courses & Lessons (10 categories)
  for (const lesson of ACADEMY_LESSONS) {
    const cat = ACADEMY_CATEGORIES.find((c) => c.id === lesson.categoryId);
    const text = `${lesson.title} ${cat?.title || ''} ${lesson.summary} ${lesson.keyRules.join(' ')}`;
    const score = computeTextMatchScore(text, tokens, rawLower);
    if (score >= 8) {
      results.push({
        id: `course-${lesson.id}`,
        category: 'courses',
        categoryLabel: 'Курсы и уроки Академии',
        title: `Урок ${lesson.number}: ${lesson.title}`,
        subtitle: `${cat?.title || 'Академия'} • ${lesson.duration}`,
        icon: cat?.icon || '🎓',
        badge: lesson.level,
        score,
        targetView: 'scenarios',
        entityId: lesson.id,
      });
    }
  }

  // 4. Search Official & Emergency Contacts
  for (const contact of AID_KIT_RESOURCES) {
    const text = `${contact.name} ${contact.phone || ''} ${contact.officialDomain || ''} ${contact.description}`;
    const score = computeTextMatchScore(text, tokens, rawLower);
    if (score >= 8 || (contact.phone && rawLower.includes(contact.phone.toLowerCase()))) {
      results.push({
        id: `contact-${contact.id}`,
        category: 'contacts',
        categoryLabel: 'Официальные контакты и номера',
        title: contact.name,
        subtitle: contact.description,
        icon: contact.icon,
        badge: contact.phone ? `Тел: ${contact.phone}` : contact.officialDomain,
        score: score + 10,
        targetView: 'scam',
        entityId: contact.id,
        phone: contact.phone,
        officialUrl: contact.officialUrl,
      });
    }
  }

  // 5. Search News
  for (const news of context.newsItems || []) {
    const text = `${news.title} ${news.summary} ${news.category}`;
    const score = computeTextMatchScore(text, tokens, rawLower);
    if (score >= 8) {
      results.push({
        id: `news-${news.id}`,
        category: 'news',
        categoryLabel: 'Полезные новости',
        title: news.title,
        subtitle: news.summary,
        icon: '📰',
        badge: news.category,
        score,
        targetView: 'news',
        entityId: news.id,
      });
    }
  }

  // 6. Search Site Sections
  for (const sec of SITE_SECTIONS_INDEX) {
    const text = `${sec.title} ${sec.subtitle} ${sec.keywords.join(' ')}`;
    const score = computeTextMatchScore(text, tokens, rawLower);
    if (score >= 8) {
      results.push({
        id: sec.id,
        category: 'sections',
        categoryLabel: 'Разделы сайта',
        title: sec.title,
        subtitle: sec.subtitle,
        icon: sec.icon,
        badge: 'Раздел',
        score,
        targetView: sec.targetView,
      });
    }
  }

  // 7. Search User Reminders
  for (const rem of context.reminders || []) {
    const text = `${rem.title} ${rem.time} ${rem.dateLabel || ''}`;
    const score = computeTextMatchScore(text, tokens, rawLower);
    if (score >= 8) {
      results.push({
        id: `rem-${rem.id}`,
        category: 'personal',
        categoryLabel: 'Избранное и напоминания',
        title: `⏰ Напоминание: ${rem.title}`,
        subtitle: `Время: ${rem.time}${rem.date ? ` • Дата: ${rem.date}` : ''}`,
        icon: '⏰',
        badge: rem.completed ? 'Выполнено' : 'Запланировано',
        score: score + 10,
        targetView: 'favorites',
        entityId: rem.id,
      });
    }
  }

  return results.sort((a, b) => b.score - a.score).slice(0, 28);
}
