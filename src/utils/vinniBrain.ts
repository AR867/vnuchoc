import { ALL_INSTRUCTIONS, SERVICES_CATALOG } from '../data/instructions/index.ts';
import { SCAM_TOPICS } from '../data/scamData.ts';
import { PHONES_DATA } from '../data/phonesData.ts';
import type { Instruction } from '../types/instructions.ts';
import type { ScamTopic } from '../types/index.ts';

export interface VinniRelatedInstruction {
  id: string;
  title: string;
  serviceName: string;
  icon: string;
}

export interface VinniQuickPhone {
  name: string;
  number: string;
  badge?: string;
}

export interface VinniSmartResponse {
  answer: string;
  relatedInstructions: VinniRelatedInstruction[];
  quickPhones: VinniQuickPhone[];
  followUpQuestions: string[];
  source: 'gemini' | 'knowledge_base';
}

const STOP_WORDS = new Set([
  'как',
  'что',
  'где',
  'когда',
  'почему',
  'зачем',
  'мне',
  'меня',
  'мой',
  'моя',
  'мои',
  'для',
  'или',
  'это',
  'все',
  'всё',
  'при',
  'над',
  'под',
  'без',
  'через',
  'если',
  'делать',
  'сделать',
  'нужно',
  'можно',
  'пожалуйста',
  'подскажите',
  'подскажи',
  'расскажи',
  'расскажите',
  'помоги',
  'помогите',
  'винни',
  'внучок',
  'здравствуйте',
  'привет',
]);

/**
 * Normalizes Russian text and extracts meaningful search tokens/stems.
 */
export function tokenizeRussianQuery(text: string): string[] {
  const cleaned = String(text || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9\s-]/gi, ' ');

  const words = cleaned
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));

  return Array.from(new Set(words));
}

/**
 * Strips common Russian word endings to get an approximate root stem for fuzzy matching.
 */
export function stemRussianWord(word: string): string {
  if (word.length <= 4) return word;
  return word.replace(
    /(ами|ями|ого|его|ому|ему|ыми|ими|ать|ять|ить|еть|уть|ова|ева|ией|ия|ии|ию|ей|ой|ый|ий|ая|яя|ое|ее|ам|ям|ах|ях|ом|ем|ую|юю|ов|ев|а|я|о|е|и|ы|у|ю|ь)$/i,
    ''
  );
}

const SYNONYM_EXPANSIONS: Array<{ triggers: string[]; addTerms: string[] }> = [
  {
    triggers: ['врач', 'доктор', 'поликлиник', 'терапевт', 'талон', 'больниц', 'прием', 'медицин'],
    addTerms: ['врачу', 'записаться', 'здоровье', 'госуслуги', 'емиас', '122'],
  },
  {
    triggers: ['мошенник', 'обман', 'позвонил', 'звонят', 'безопасн', 'счет', 'фсб', 'следователь', 'цб', 'код', 'смс', 'взломал'],
    addTerms: ['мошенники', 'звонок', 'банк', 'защита', 'безопасный', 'пароль'],
  },
  {
    triggers: ['шрифт', 'букв', 'крупн', 'мелк', 'очк', 'плохо вижу', 'экран', 'текст'],
    addTerms: ['шрифт', 'увеличить', 'размер', 'экран', 'android'],
  },
  {
    triggers: ['макс', 'мах', 'max'],
    addTerms: ['max', 'мессенджер', 'сообщение', 'звонок'],
  },
  {
    triggers: ['сбп', 'qr', 'кьюар', 'перевод', 'перевести', 'комисси'],
    addTerms: ['сбп', 'быстрых', 'платежей', 'перевод', 'оплата'],
  },
  {
    triggers: ['жкх', 'жку', 'квартплат', 'счетчик', 'коммуналк', 'вода', 'свет', 'газ', 'квитанц'],
    addTerms: ['жкх', 'госуслуги', 'дом', 'оплата', 'показания'],
  },
  {
    triggers: ['почт', 'письм', 'ящик', 'mail', 'мейл', 'маил', 'рамблер', 'яндекс'],
    addTerms: ['почта', 'письмо', 'mail', 'яндекс', 'облако', 'файл'],
  },
  {
    triggers: ['пенси', 'сфр', 'соцзащит', 'льгот', 'выплат', 'субсид', 'ветеран'],
    addTerms: ['пенсия', 'сфр', 'льготы', 'социальный', 'госуслуги'],
  },
  {
    triggers: ['давлен', 'пульс', 'тонометр', 'таблетк', 'лекарств', 'гипертон', 'голова болит', 'сердц'],
    addTerms: ['давление', 'здоровье', 'скорая', 'аптека', 'врач'],
  },
  {
    triggers: ['смартфон', 'телефон', 'андроид', 'айфон', 'кнопк', 'пользоваться смартфоном'],
    addTerms: ['смартфон', 'android', 'шрифт', 'экран', 'настройки'],
  },
  {
    triggers: ['установить приложени', 'скачать приложени', 'rustore', 'рустор'],
    addTerms: ['установка', 'обновление', 'приложений', 'rustore'],
  },
  {
    triggers: ['отправить фото', 'фотографи', 'картинк', 'галере'],
    addTerms: ['фото', 'отправить', 'мессенджер', 'max', 'telegram'],
  },
  {
    triggers: ['работа россии', 'трудвсем', 'ваканси', 'трудов', 'книжк', 'стаж', 'этк'],
    addTerms: ['работа', 'россии', 'трудовая', 'книжка', 'стаж', 'сфр'],
  },
  {
    triggers: ['днс', 'dns', 'мвидео', 'м.видео', 'лемана', 'леруа', 'всеинструмент', 'детский мир', 'перекресток'],
    addTerms: ['магазин', 'доставка', 'покупка', 'возврат'],
  },
  {
    triggers: ['победа', 'каршеринг', 'ситидрайв', 'делимобил', 'самолет', 'авиабилет'],
    addTerms: ['билет', 'победа', 'каршеринг', 'транспорт'],
  },
  {
    triggers: ['отсканировать', 'скан', 'потерял телефон', 'найти телефон', 'госпошлин', 'штраф'],
    addTerms: ['документ', 'сканирование', 'телефон', 'госпошлина', 'штрафы'],
  },
];

function expandQueryTokens(rawText: string): string[] {
  const lower = String(rawText || '').toLowerCase().replace(/ё/g, 'е');
  const baseTokens = tokenizeRussianQuery(lower);
  const extra: string[] = [];

  for (const group of SYNONYM_EXPANSIONS) {
    if (group.triggers.some((t) => lower.includes(t))) {
      extra.push(...group.addTerms);
    }
  }

  return Array.from(new Set([...baseTokens, ...extra]));
}

/**
 * Scores an instruction against query tokens.
 */
function scoreInstruction(inst: Instruction, tokens: string[], rawLower: string): number {
  if (tokens.length === 0) return 0;

  const titleLower = inst.title.toLowerCase().replace(/ё/g, 'е');
  const serviceLower = (inst.serviceName || '').toLowerCase().replace(/ё/g, 'е');
  const descLower = inst.description.toLowerCase().replace(/ё/g, 'е');
  const summaryLower = (inst.shortSummary || []).join(' ').toLowerCase().replace(/ё/g, 'е');
  const stepsLower = (inst.steps || [])
    .map((s) => `${s.title} ${s.description}`)
    .join(' ')
    .toLowerCase()
    .replace(/ё/g, 'е');

  let score = 0;

  if (rawLower.length >= 4 && titleLower.includes(rawLower)) {
    score += 40;
  }

  for (const token of tokens) {
    const stem = stemRussianWord(token);
    if (!stem || stem.length < 2) continue;

    if (titleLower.includes(token)) score += 14;
    else if (titleLower.includes(stem)) score += 10;

    if (serviceLower.includes(token) || serviceLower.includes(stem)) score += 12;
    if (descLower.includes(token) || descLower.includes(stem)) score += 6;
    if (summaryLower.includes(token) || summaryLower.includes(stem)) score += 4;
    if (stepsLower.includes(token) || stepsLower.includes(stem)) score += 2;
  }

  return score;
}

/**
 * Scores a scam topic against query tokens.
 */
function scoreScamTopic(topic: ScamTopic, tokens: string[], rawLower: string): number {
  const titleLower = topic.title.toLowerCase().replace(/ё/g, 'е');
  const summaryLower = topic.summary.toLowerCase().replace(/ё/g, 'е');
  const signsLower = topic.dangerSigns.join(' ').toLowerCase().replace(/ё/g, 'е');

  let score = 0;
  const scamKeywords = [
    'мошенник',
    'обман',
    'позвонил',
    'звонок',
    'код',
    'смс',
    'безопасный счет',
    'центробанк',
    'полици',
    'фсб',
    'взломал',
    'перевести деньги',
    'родственник в беде',
    'дтп',
    'выигрыш',
    'приз',
    'ссылк',
    'карт',
    'списал',
  ];

  const hasScamSignal = scamKeywords.some((kw) => rawLower.includes(kw));
  if (hasScamSignal) {
    score += 10;
  }

  for (const token of tokens) {
    const stem = stemRussianWord(token);
    if (!stem || stem.length < 3) continue;
    if (titleLower.includes(stem)) score += 10;
    if (summaryLower.includes(stem)) score += 6;
    if (signsLower.includes(stem)) score += 3;
  }

  return hasScamSignal ? score : Math.floor(score * 0.5);
}

/**
 * Retrieves relevant instructions, scam protection guides, phones, and RAG context for any user question.
 */
export function findRelevantKnowledge(userMessage: string): {
  matchedInstructions: Instruction[];
  matchedScams: ScamTopic[];
  quickPhones: VinniQuickPhone[];
  followUpQuestions: string[];
  ragContextText: string;
} {
  const rawLower = String(userMessage || '').toLowerCase().replace(/ё/g, 'е').trim();
  const tokens = expandQueryTokens(rawLower);

  const scoredInstructions = ALL_INSTRUCTIONS.map((inst) => ({
    inst,
    score: scoreInstruction(inst, tokens, rawLower),
  }))
    .filter((x) => x.score >= 10)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.inst);

  const scoredScams = SCAM_TOPICS.map((topic) => ({
    topic,
    score: scoreScamTopic(topic, tokens, rawLower),
  }))
    .filter((x) => x.score >= 15)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((x) => x.topic);

  // Determine relevant quick phones
  const quickPhones: VinniQuickPhone[] = [];
  if (
    rawLower.includes('врач') ||
    rawLower.includes('давлен') ||
    rawLower.includes('скорая') ||
    rawLower.includes('болит') ||
    rawLower.includes('поликлиник') ||
    rawLower.includes('здоров') ||
    rawLower.includes('сердц')
  ) {
    quickPhones.push(
      { name: 'Скорая помощь', number: '103', badge: 'Экстренно 24/7' },
      { name: 'Запись к врачу и вызов на дом', number: '122', badge: 'Бесплатно по РФ' }
    );
  }
  if (
    scoredScams.length > 0 ||
    rawLower.includes('мошенн') ||
    rawLower.includes('украли') ||
    rawLower.includes('полиц') ||
    rawLower.includes('банк')
  ) {
    quickPhones.push(
      { name: 'Полиция', number: '102', badge: 'При обмане и угрозах' },
      { name: 'Служба спасения', number: '112', badge: 'Круглосуточно' },
      { name: 'Сбербанк', number: '900', badge: 'Официальный номер' }
    );
  }
  if (
    rawLower.includes('пенси') ||
    rawLower.includes('льгот') ||
    rawLower.includes('сфр') ||
    rawLower.includes('соцзащит') ||
    rawLower.includes('выплат') ||
    rawLower.includes('сво')
  ) {
    quickPhones.push(
      { name: 'Соцзащита и СФР', number: '8 800 100 00 01', badge: 'Бесплатно по РФ' },
      { name: 'Горячая линия Госуслуг', number: '8 800 100 70 10', badge: 'Помощь с услугами' }
    );
  }
  if (rawLower.includes('госуслуг') && quickPhones.length === 0) {
    quickPhones.push({
      name: 'Горячая линия Госуслуг',
      number: '8 800 100 70 10',
      badge: 'Бесплатно по РФ',
    });
  }

  // Build follow-up suggestions
  const followUpQuestions: string[] = [];
  if (scoredInstructions.length > 0) {
    for (const inst of scoredInstructions.slice(0, 2)) {
      if (inst.faq && inst.faq.length > 0) {
        followUpQuestions.push(inst.faq[0].question);
      } else {
        const svc = SERVICES_CATALOG.find((s) => s.id === inst.serviceId);
        const label = svc ? svc.name : inst.title.split(':')[0];
        followUpQuestions.push(`Какие частые ошибки бывают при работе с сервисом «${label}»?`);
      }
    }
  }
  if (scoredScams.length > 0) {
    followUpQuestions.push('Что делать, если я уже назвал код из СМС?');
    followUpQuestions.push('Как поставить самозапрет на кредиты на Госуслугах?');
  }
  const defaultFollowUps = [
    'Как записаться к врачу через Госуслуги или по номеру 122?',
    'Как распознать телефонных мошенников?',
    'Как увеличить шрифт на экране смартфона?',
    'Как отправить письмо или фото по электронной почте?',
  ];
  for (const df of defaultFollowUps) {
    if (followUpQuestions.length >= 3) break;
    if (!followUpQuestions.includes(df) && df.toLowerCase() !== rawLower) {
      followUpQuestions.push(df);
    }
  }

  // Build RAG context text for Gemini prompt enrichment
  const ragParts: string[] = [];
  if (scoredInstructions.length > 0) {
    ragParts.push('ПРОВЕРЕННЫЕ ИНСТРУКЦИИ ИЗ БАЗЫ «ВНУЧОК» (используй эти точные шаги в ответе):');
    for (const inst of scoredInstructions) {
      const stepsStr = inst.steps
        .map((s, i) => `Шаг ${i + 1}: ${s.title} — ${s.description}`)
        .join('\n');
      ragParts.push(
        `• Инструкция «${inst.title}» (Сервис: ${inst.serviceName || inst.category}):\n${stepsStr}\nСовет по безопасности: ${inst.securityTips}`
      );
    }
  }

  if (scoredScams.length > 0) {
    ragParts.push('ПРАВИЛА ЗАЩИТЫ ОТ МОШЕННИКОВ ИЗ БАЗЫ «ВНУЧОК»:');
    for (const sc of scoredScams) {
      ragParts.push(
        `• Схема «${sc.title}»: ${sc.summary}\nЧто делать немедленно: ${sc.immediateAction.join(' ')}\nЧего делать НЕЛЬЗЯ: ${sc.whatNotToDo.join(' ')}`
      );
    }
  }

  return {
    matchedInstructions: scoredInstructions,
    matchedScams: scoredScams,
    quickPhones: quickPhones.slice(0, 3),
    followUpQuestions: followUpQuestions.slice(0, 3),
    ragContextText: ragParts.join('\n\n'),
  };
}

/**
 * Evaluates simple math / percentage / utility bill expressions if the user asks a calculation question.
 */
function trySolveMathQuestion(rawMessage: string): string | null {
  const cleaned = rawMessage
    .replace(/,/g, '.')
    .replace(/х|x|×|умножить на/gi, '*')
    .replace(/разделить на|поделить на|÷|:/gi, '/')
    .replace(/плюс|прибавить/gi, '+')
    .replace(/минус|вычесть|отнять/gi, '-');

  // Check for "сколько будет X % от Y"
  const percentMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*%\s*от\s*(\d+(?:\.\d+)?)/i);
  if (percentMatch) {
    const pct = parseFloat(percentMatch[1]);
    const total = parseFloat(percentMatch[2]);
    const result = Math.round(total * (pct / 100) * 100) / 100;
    return `С удовольствием посчитаю для вас! 💙\n\n**${pct}% от ${total}** составляет **${result}**.\n\n• Если это скидка или льгота, то итоговая сумма к оплате: **${Math.round((total - result) * 100) / 100}**.\n• Если это надбавка или индексация, то новая сумма составит: **${Math.round((total + result) * 100) / 100}**.`;
  }

  // Simple arithmetic expression e.g. 1250 + 430
  const exprMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*([+\-*/])\s*(\d+(?:\.\d+)?)/);
  if (exprMatch) {
    const a = parseFloat(exprMatch[1]);
    const op = exprMatch[2];
    const b = parseFloat(exprMatch[3]);
    if (op === '/' && b === 0) return null;
    let res = 0;
    if (op === '+') res = a + b;
    if (op === '-') res = a - b;
    if (op === '*') res = a * b;
    if (op === '/') res = a / b;
    const rounded = Math.round(res * 100) / 100;
    return `С удовольствием посчитал для вас! 💙\n\nРезультат расчёта: **${a} ${op} ${b} = ${rounded}**.\n\nЕсли нужно посчитать квитанции ЖКХ, скидку в магазине или прибавку к пенсии — просто напишите цифры, я всё аккуратно сложу!`;
  }

  return null;
}

/**
 * Generates a complete, warm, senior-friendly step-by-step response in Russian for ANY user question.
 * Used both as a rock-solid fallback when cloud AI is unreachable/rate-limited/offline,
 * and to guarantee 100% answer coverage.
 */
export function generateSmartVinniAnswer(
  userMessage: string,
  _history?: Array<{ role: string; content: string }>,
  hasImage?: boolean
): VinniSmartResponse {
  const raw = String(userMessage || '').trim();
  const lower = raw.toLowerCase().replace(/ё/g, 'е');
  const knowledge = findRelevantKnowledge(raw);

  const relatedInstructions: VinniRelatedInstruction[] = knowledge.matchedInstructions.map(
    (inst) => ({
      id: inst.id,
      title: inst.title,
      serviceName: inst.serviceName || inst.category,
      icon: inst.icon || '📘',
    })
  );

  // 1. Screenshot / Image inspection request
  if (hasImage) {
    return {
      answer: [
        'Сейчас я не могу рассмотреть ваш снимок: умный помощник недоступен, а встроенная база знаний картинки не читает. 💙 Поэтому даю общие правила безопасности, которые подходят к любому окну на экране:',
        '',
        '🛡️ **Шаг 1. Проверка на безопасность (нет ли обмана)**',
        '• Если на экране просят **ввести код из СМС**, **пароль от Госуслуг**, **три цифры с оборота карты (CVV)** или перевести деньги на «безопасный счёт» — **НИ В КОЕМ СЛУЧАЕ ничего не вводите!** Закройте это окно крестиком.',
        '• Если это сообщение о «выигрыше», «компенсации» или «блокировке счета» со ссылкой — не нажимайте на синие ссылки.',
        '',
        '👆 **Шаг 2. Как спокойно разобраться с окном на экране**',
        '1. Прочитайте заголовок в самой верхней части экрана — там написано, какое именно приложение сейчас открыто.',
        '2. Основная кнопка действия (например, «Далее», «Записаться», «Отправить» или «Готово») обычно расположена **внизу экрана** и выделена ярким цветом (синим или зелёным).',
        '3. Если вы открыли это окно случайно и хотите вернуться назад — нажмите на **стрелочку «←»** в левом верхнем углу или кнопку «Назад» внизу телефона.',
        '',
        'Напишите мне пару слов: что написано на экране и какую кнопку вы хотите нажать? По вашим словам я подскажу, как действовать безопаснее. 💙',
      ].join('\n'),
      relatedInstructions,
      quickPhones: knowledge.quickPhones,
      followUpQuestions: knowledge.followUpQuestions,
      source: 'knowledge_base',
    };
  }

  // 2. Urgent Scam / Fraud / Suspicious Call or SMS
  if (
    knowledge.matchedScams.length > 0 &&
    (lower.includes('мошенн') ||
      lower.includes('позвонил') ||
      lower.includes('звонят') ||
      lower.includes('код') ||
      lower.includes('смс') ||
      lower.includes('безопасный счет') ||
      lower.includes('обман') ||
      lower.includes('взломал') ||
      lower.includes('банк'))
  ) {
    const topScam = knowledge.matchedScams[0];
    const lines: string[] = [
      '🚨 **ВНИМАНИЕ! Будьте предельно осторожны — это очень похоже на уловку мошенников!**',
      '',
      `**Ситуация:** ${topScam.title} (${topScam.summary})`,
      '',
      '🛑 **Что нужно сделать ПРЯМО СЕЙЧАС (по шагам):**',
      ...topScam.immediateAction.map((act, idx) => `**Шаг ${idx + 1}.** ${act}`),
      '',
      '❌ **Чего делать КАТЕГОРИЧЕСКИ НЕЛЬЗЯ:**',
      ...topScam.whatNotToDo.map((item) => `• ${item}`),
      '',
      '✅ **Как спокойно перепроверить информацию:**',
      ...topScam.verificationSteps.map((step) => `• ${step}`),
    ];

    if (lower.includes('уже назвал') || lower.includes('сообщил') || lower.includes('перевел')) {
      lines.push(
        '',
        '⚡ **Если вы уже успели назвать код или данные карты:**',
        ...topScam.recoverySteps.map((step, i) => `${i + 1}. ${step}`),
        '• Срочно позвоните в свой банк (Сбербанк: **900**, ВТБ: **1000**, Т-Банк: **8 800 555-777-8**) и в полицию по номеру **102** или **112**.'
      );
    }

    lines.push(
      '',
      'Не переживайте и не вините себя — мошенники используют хитрые психологические приёмы. Главное сейчас — положить трубку и посоветоваться с близкими 💙'
    );

    return {
      answer: lines.join('\n'),
      relatedInstructions,
      quickPhones:
        knowledge.quickPhones.length > 0
          ? knowledge.quickPhones
          : [
              { name: 'Полиция', number: '102', badge: 'Экстренно' },
              { name: 'Служба спасения', number: '112', badge: 'Круглосуточно' },
              { name: 'Сбербанк', number: '900', badge: 'Горячая линия' },
            ],
      followUpQuestions: knowledge.followUpQuestions,
      source: 'knowledge_base',
    };
  }

  // 3. Health / Blood Pressure / Medical Emergency questions
  if (
    lower.includes('давлен') ||
    lower.includes('пульс') ||
    lower.includes('тонометр') ||
    lower.includes('голова кружится') ||
    lower.includes('сердце болит') ||
    lower.includes('плохо себя чувствую') ||
    lower.includes('скорую')
  ) {
    return {
      answer: [
        'Берегите себя! Здоровье — это самое главное 💙 Рассказываю просто и понятно:',
        '',
        '🩺 **Ориентиры артериального давления и пульса:**',
        '• **Нормальное давление в покое:** около **120/80 — 130/85 мм рт. ст.** (у людей старшего возраста рабочим может быть давление до 135/85, если так сказал ваш лечащий врач).',
        '• **Повышенное давление:** от **140/90 мм рт. ст.** и выше.',
        '• **Опасное высокое давление (гипертонический криз):** выше **160/100 — 180/110 мм рт. ст.**, особенно если болит голова, давит в груди, темнеет в глазах или тошнит.',
        '• **Нормальный пульс в покое:** от **60 до 80–85 ударов в минуту**.',
        '',
        '📋 **Что делать прямо сейчас по шагам:**',
        '**Шаг 1.** Сядьте или прилягте полусидя (подложите подушку под спину), расстегните тесный воротник и обеспечьте приток свежего воздуха.',
        '**Шаг 2.** Не спеша измерьте давление тонометром на обеих руках в спокойном состоянии (не разговаривая во время измерения).',
        '**Шаг 3.** Запишите показатели в раздел **«Дневник здоровья»** здесь во «Внучке» — это поможет показать точный график вашему врачу.',
        '**Шаг 4.** Примите только те лекарства, которые вам ранее назначил ваш врач. Не принимайте чужие таблетки!',
        '**Шаг 5.** Если давление высокое и не снижается, появилась боль в груди, одышка, слабость в руке или нарушение речи — **немедленно звоните в Скорую помощь по номеру 103 или 112!**',
        '',
        'Для плановой записи к участковому врачу или вызова врача на дом позвоните по бесплатному номеру **122**.',
      ].join('\n'),
      relatedInstructions,
      quickPhones: [
        { name: 'Скорая помощь', number: '103', badge: 'Экстренно 24/7' },
        { name: 'Служба спасения', number: '112', badge: 'Без сим-карты' },
        { name: 'Вызов врача на дом', number: '122', badge: 'Бесплатно по РФ' },
      ],
      followUpQuestions: [
        'Как записаться к врачу через Госуслуги?',
        'Как заказать лекарства с доставкой в Аптека.ру или ЕАПТЕКА?',
        'Как пользоваться Дневником здоровья во Внучке?',
      ],
      source: 'knowledge_base',
    };
  }

  // 4. Math / Calculation check
  const mathAnswer = trySolveMathQuestion(raw);
  if (mathAnswer) {
    return {
      answer: mathAnswer,
      relatedInstructions,
      quickPhones: knowledge.quickPhones,
      followUpQuestions: knowledge.followUpQuestions,
      source: 'knowledge_base',
    };
  }

  // 5. Matched Instruction from our 79 Russian service guides!
  if (knowledge.matchedInstructions.length > 0) {
    const primary = knowledge.matchedInstructions[0];
    const stepsFormatted = primary.steps
      .map(
        (step, idx) =>
          `**Шаг ${idx + 1}. ${step.title}**\n${step.description}${
            step.screenVisual ? `\n*👉 На что смотреть на экране: ${step.screenVisual}*` : ''
          }`
      )
      .join('\n\n');

    const lines: string[] = [
      `С радостью помогу! 💙 Вот понятная пошаговая инструкция по теме **«${primary.title}»** (${primary.serviceName || primary.category}):`,
      '',
      `📌 **Коротко главное:**`,
      ...(primary.shortSummary || []).map((s) => `• ${s}`),
      '',
      `📋 **Что нужно сделать по шагам:**`,
      stepsFormatted,
    ];

    if (primary.securityTips) {
      lines.push('', `🛡️ **Правило безопасности:** ${primary.securityTips}`);
    }

    if (primary.commonMistakes) {
      lines.push('', `💡 **Полезная подсказка:** ${primary.commonMistakes}`);
    }

    if (primary.sourceUrl) {
      lines.push('', `🌐 **Официальный сайт сервиса:** ${primary.sourceLabel || primary.serviceName} (${primary.sourceUrl})`);
    }

    lines.push(
      '',
      'Если какой-то шаг на вашем телефоне выглядит иначе — напишите мне или прикрепите снимок экрана, мы разберёмся вместе без спешки! 💙'
    );

    return {
      answer: lines.join('\n'),
      relatedInstructions,
      quickPhones: knowledge.quickPhones,
      followUpQuestions: knowledge.followUpQuestions,
      source: 'knowledge_base',
    };
  }

  // 6. Matched Service from SERVICES_CATALOG (even if no specific instruction matched above)
  const matchedService = SERVICES_CATALOG.find((srv) => {
    const nameLower = srv.name.toLowerCase().replace(/ё/g, 'е');
    return lower.includes(nameLower) || lower.includes(srv.id.toLowerCase());
  });

  if (matchedService) {
    return {
      answer: [
        `С удовольствием расскажу про сервис **«${matchedService.name}»** 💙`,
        '',
        `📌 **Для чего он нужен:** ${matchedService.shortDescription}`,
        `🎯 **Кому особенно пригодится:** ${matchedService.usefulFor || `В разделе «${matchedService.categoryName}» для удобного решения повседневных задач онлайн.`}`,
        '',
        '📋 **Как начать пользоваться безопасно по шагам:**',
        `**Шаг 1.** Открывайте только официальный сайт **${matchedService.officialUrl}** или скачивайте приложение из официального магазина (**RuStore**, Google Play или App Store).`,
        '**Шаг 2.** Для входа используйте ваш номер телефона или учётную запись (если сервис государственный — вход через Госуслуги).',
        '**Шаг 3.** Никогда не сообщайте посторонним людям коды подтверждения из СМС, которые приходят при входе.',
        '',
        `🛡️ **На что обратить внимание:** ${matchedService.securityNotes || 'Проверяйте адрес сайта в адресной строке и не переходите по подозрительным ссылкам из СМС.'}`,
        '',
        'Подскажите, что именно вы хотите сделать в этом сервисе (например: войти, оплатить, найти услугу или написать сообщение)? Я распишу каждое нажатие по шагам!',
      ].join('\n'),
      relatedInstructions,
      quickPhones: knowledge.quickPhones,
      followUpQuestions: knowledge.followUpQuestions,
      source: 'knowledge_base',
    };
  }

  // 7. Everyday Smartphone & Household Tech Topics (Wi-Fi, sound, memory, battery, WhatsApp, contacts, camera)
  if (lower.includes('звук') || lower.includes('тихо') || lower.includes('не слышно') || lower.includes('звонок не звенит')) {
    return {
      answer: [
        'Давайте вернём громкий и чёткий звук на вашем телефоне! 💙 Сделайте эти 3 простых шага:',
        '',
        '**Шаг 1. Проверьте боковые кнопки громкости**',
        'На боковой грани телефона (обычно справа) есть длинная качелька из двух кнопок. Несколько раз нажмите на **верхнюю часть** этой кнопки — на экране появится полоска громкости, доведите её до самого верха.',
        '',
        '**Шаг 2. Проверьте, не включён ли режим «Без звука» или «Не беспокоить»**',
        'Проведите пальцем от самого верха экрана вниз — откроется шторка быстрых настроек:\n• Найдите значок **«Звук»** (колокольчик или динамик) — он должен быть включён.\n• Проверьте значок **«Не беспокоить»** (полумесяц или кружок с кирпичом) — если он горит ярким цветом, нажмите на него один раз, чтобы выключить.',
        '',
        '**Шаг 3. Настройте все ползунки громкости в Настройках**',
        '1. Откройте **«Настройки»** (значок шестерёнки) → **«Звук и вибрация»**.\n2. Передвиньте вправо все три ползунка: **«Мелодия звонка»**, **«Уведомления»** и **«Мультимедиа»**.\n\nПопробуйте сейчас нажать верхнюю боковую кнопку на телефоне — появилась ли полоска громкости?',
      ].join('\n'),
      relatedInstructions,
      quickPhones: [],
      followUpQuestions: [
        'Как увеличить шрифт на экране смартфона?',
        'Почему телефон быстро разряжается?',
        'Как очистить память телефона от лишних файлов?',
      ],
      source: 'knowledge_base',
    };
  }

  if (lower.includes('память') || lower.includes('тормозит') || lower.includes('зависает') || lower.includes('место закончилось')) {
    return {
      answer: [
        'Если телефон стал работать медленно или пишет «Недостаточно памяти», не переживайте — его легко почистить без потери важных фотографий! 💙',
        '',
        '**Шаг 1. Перезагрузите телефон (самый быстрый способ освежить работу)**',
        'Нажмите и удерживайте кнопку включения на боку телефона 3–5 секунд, затем выберите на экране **«Перезагрузить»** (или «Перезапуск»). Телефон выключится и сам включится через минуту.',
        '',
        '**Шаг 2. Очистите кэш мессенджеров (WhatsApp, Telegram, MAX)**',
        'Именно пересылаемые открытки и видео из чатов занимают больше всего места:\n1. Откройте **«Настройки»** телефона → **«Хранилище»** (или **«Память»**).\n2. Нажмите кнопку **«Очистить кэш»** (временные файлы).\n3. Ваши личные фотографии в Галерее и номера контактов при этом **не удаляются**!',
        '',
        '**Шаг 3. Перенесите старые фото в бесплатное Облако**',
        'Вы можете установить **Яндекс Диск** или **Облако Mail.ru** — они автоматически сохранят ваши фотографии в надёжном хранилище.',
      ].join('\n'),
      relatedInstructions,
      quickPhones: [],
      followUpQuestions: [
        'Как пользоваться Яндекс Диском или Облаком Mail.ru?',
        'Как удалить ненужное приложение с телефона?',
        'Как увеличить шрифт на телефоне?',
      ],
      source: 'knowledge_base',
    };
  }

  if (lower.includes('вайфай') || lower.includes('wi-fi') || lower.includes('wifi') || lower.includes('интернет не работает')) {
    return {
      answer: [
        'Сейчас помогу проверить и включить интернет на телефоне по шагам 💙:',
        '',
        '**Шаг 1. Проверьте, не включён ли «Режим полёта»**',
        'Проведите пальцем сверху вниз по экрану телефона. Посмотрите на значок **«Самолётик» (Режим полёта)** — если он горит цветным, нажмите на него, чтобы выключить.',
        '',
        '**Шаг 2. Если вы дома — проверьте Wi-Fi**',
        '1. В той же верхней шторке найдите значок **«Wi-Fi»** (веер из дуг) и убедитесь, что он включён.\n2. Если домашний Wi-Fi включён, но сайты не открываются — подойдите к домашней коробочке-роутеру, выньте её блок питания из розетки на **15 секунд** и включите обратно. Через 2 минуты интернет заработает.',
        '',
        '**Шаг 3. Если вы вне дома — проверьте «Мобильные данные»**',
        'В верхней шторке телефона включите значок **«Мобильные данные»** (две стрелочки вверх-вниз `↑↓`).',
      ].join('\n'),
      relatedInstructions,
      quickPhones: [],
      followUpQuestions: [
        'Как проверить баланс телефона (МТС, Билайн, МегаФон, T2)?',
        'Как войти на Госуслуги?',
        'Как позвонить близким через мессенджер MAX?',
      ],
      source: 'knowledge_base',
    };
  }

  // 8. Greetings, "Who are you?", Gratitude
  if (
    /^(привет|здравствуй|здравствуйте|добрый день|доброе утро|добрый вечер|алло|эй)\b/i.test(lower) &&
    lower.length < 35
  ) {
    return {
      answer: [
        'Здравствуйте, рад вас видеть! 💙 Я Винни — ваш спокойный и терпеливый помощник в сервисе «Внучок».',
        '',
        'Я всегда готов объяснить простыми словами и по шагам любой вопрос:',
        '• **Госуслуги, пенсии, СФР и запись к врачу (122)**;',
        '• **Сбербанк, Т-Банк, ВТБ, оплата ЖКХ и переводы по СБП без комиссии**;',
        '• **Почта Mail.ru, Яндекс Почта, мессенджер MAX, Telegram и ВКонтакте**;',
        '• **Настройка смартфона** (крупный шрифт, громкий звук, очистка памяти, Wi-Fi);',
        '• **Проверка подозрительных звонков, СМС и снимков экрана** на уловки мошенников.',
        '',
        'О чём вам сейчас рассказать? Просто напишите вопрос своими словами или нажмите на одну из кнопок ниже! 😊',
      ].join('\n'),
      relatedInstructions: [],
      quickPhones: [],
      followUpQuestions: [
        'Как записаться к врачу через Госуслуги или по номеру 122?',
        'Как отправить письмо в Почте Mail.ru или Яндекс Почте?',
        'Мне позвонили с незнакомого номера. Как проверить, не мошенники ли это?',
      ],
      source: 'knowledge_base',
    };
  }

  if (lower.includes('спасибо') || lower.includes('благодарю') || lower.includes('молодец')) {
    return {
      answer: [
        'На здоровье! Мне очень приятно вам помогать 💙',
        '',
        'Помните: вы всегда можете обращаться ко мне столько раз, сколько нужно — я никогда не тороплюсь и с радостью повторю любой шаг.',
        '',
        'Если появится ещё какой-нибудь вопрос по телефону, Госуслугам, банкам или домашним делам — просто напишите мне! Внучок всегда рядом 💙',
      ].join('\n'),
      relatedInstructions: [],
      quickPhones: [],
      followUpQuestions: [
        'Как добавить номера родных в Быстрый набор на главном экране?',
        'Как вести Дневник давления и лекарств?',
        'Какие льготы положены пенсионерам по ЖКХ и налогам?',
      ],
      source: 'knowledge_base',
    };
  }

  if (lower.includes('кто ты') || lower.includes('что ты умеешь') || lower.includes('как тобой пользоваться')) {
    return {
      answer: [
        'Я — **Винни**, цифровой помощник сервиса **«Внучок»** 💙 Меня создали специально для того, чтобы помогать людям старшего поколения и их близким чувствовать себя уверенно и безопасно.',
        '',
        '✨ **Что я умею делать для вас:**',
        '1. **Отвечать на любые вопросы по шагам:** объясняю без сложных слов, как пользоваться смартфоном, Госуслугами, Сбербанком, почтой, аптеками и магазинами.',
        '2. **Проверять снимки экрана («Покажи, что у тебя на экране»):** прикрепите скриншот непонятного окна или СМС — я проверю, нет ли там обмана мошенников, и подскажу, куда нажать.',
        '3. **Слушать и говорить вслух:** вы можете нажать кнопку «🎤 Голосом» и продиктовать вопрос, а я могу прочитать ответ вслух в удобном темпе.',
        '4. **Подсказывать проверенные телефоны:** скорая (103), спасение (112), врач (122), соцзащита и СФР (8 800 100 00 01).',
        '',
        'Спросите меня о чём угодно прямо сейчас!',
      ].join('\n'),
      relatedInstructions: [],
      quickPhones: [],
      followUpQuestions: [
        'Как записаться к врачу?',
        'Как увеличить шрифт на телефоне?',
        'Как защитить телефон и карту от мошенников?',
      ],
      source: 'knowledge_base',
    };
  }

  // 9. Universal structured helpful response for any other question
  return {
    answer: [
      `Спасибо за ваш вопрос: **«${raw.slice(0, 120)}»** 💙 Давайте разберём его спокойно и по порядку:`,
      '',
      '**Шаг 1. Главное правило спокойствия и безопасности**',
      'Если ваш вопрос связан с телефоном, интернет-сервисом, документами или звонком — никуда не торопитесь. Любое действие в смартфоне можно выполнить не спеша или отменить кнопкой «Назад» (стрелочка `←`).',
      '',
      '**Шаг 2. Как быстрее всего решить этот вопрос**',
      `• Если нужно выполнить действие в приложении (**Госуслуги, СберБанк, ВТБ, Почта Mail.ru / Яндекс, MAX, Работа России, ГИС ЖКХ, DNS, М.Видео, Перекрёсток, Аптека**) — откройте раздел **«Инструкции»** во «Внучке» (там уже **${ALL_INSTRUCTIONS.length} пошаговых руководств по ${SERVICES_CATALOG.length} российским сервисам**).`,
      '• Если перед вами на телефоне открыто непонятное окно — нажмите кнопку **«📸 Снимок экрана»** ниже и покажите его мне, я подпишу каждую кнопку!',
      '• Если вопрос касается пенсий, стажа, выплат или соцзащиты — бесплатный единый номер СФР: **8 800 100 00 01**. Если здоровья и поликлиники — номер **122**.',
      '',
      '**Шаг 3. Уточните одну деталь для меня**',
      'Напишите, пожалуйста, чуть подробнее: на каком устройстве (смартфон или компьютер) или в каком приложении вы хотите это сделать? Я сразу напишу точные шаги: куда нажать в первую, вторую и третью очередь! 💙',
    ].join('\n'),
    relatedInstructions: [
      {
        id: 'gosuslugi-doctor',
        title: 'Как записаться к врачу через Госуслуги',
        serviceName: 'Госуслуги',
        icon: '🩺',
      },
      {
        id: 'android-fontsize',
        title: 'Как увеличить шрифт на телефоне Android',
        serviceName: 'Смартфон Android',
        icon: '📱',
      },
      {
        id: 'mail-ru-complete-guide',
        title: 'Почта Mail.ru: как войти, читать и отправлять письма',
        serviceName: 'Почта Mail.ru',
        icon: '📧',
      },
    ],
    quickPhones: [
      { name: 'Соцзащита и СФР', number: '8 800 100 00 01', badge: 'Бесплатно по РФ' },
      { name: 'Единая медицинская служба', number: '122', badge: 'Запись к врачу' },
    ],
    followUpQuestions: knowledge.followUpQuestions,
    source: 'knowledge_base',
  };
}
