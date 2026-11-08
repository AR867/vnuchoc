import type { VinniAnimationState } from './vinniAnimationEngine.ts';

export type VinniEmotionGroup =
  | 'joy_warmth' // 1-10: Радость, Восторг, Улыбка, Счастье, Смех, Дружелюбие, Приветствие, Прощание, Благодарность, Любопытство
  | 'cognitive_focus' // 11-20: Интерес, Удивление, Изумление, Задумчивость, Сосредоточенность, Обдумывание, Сомнение, Непонимание, Смущение, Скромность
  | 'empathy_care' // 21-30: Уверенность, Спокойствие, Умиротворение, Поддержка, Сочувствие, Забота, Нежность, Теплота, Внимательность, Сопереживание
  | 'motivation_play' // 31-40: Воодушевление, Мотивация, Гордость, Радость за пользователя, Праздничное настроение, Ожидание, Предвкушение, Игривость, Веселье, Лёгкая шутливость
  | 'rest_energy' // 41-50: Сонливость, Зевание, Усталость, Отдых, Пробуждение, Потягивание, Небольшая лень, Расслабленность, Восстановление энергии, Ночной режим
  | 'caution_calm' // 51-60: Осторожность, Волнение, Тревожность, Серьёзность, Предупреждение, Внимание, Обеспокоенность, Реакция на опасность, Облегчение, Успокоение
  | 'patience_progress' // 61-70: Извинение, Раскаяние, Терпение, Ожидание ответа, Реакция на ошибку, Реакция на успех, Реакция на достижение, Реакция на новое открытие, Реакция на похвалу, Реакция на подарок
  | 'interactive_learning' // 71-80: Реакция на касание, Реакция на поглаживание, Реакция на голос, Реакция на имя Винни, Реакция на фотографию, Реакция на вопрос, Реакция на обучение, Реакция на просмотр видео, Реакция на завершение урока, Реакция на напоминание
  | 'family_daily' // 81-90: Реакция на семейное сообщение, Реакция на звонок, Реакция на возвращение пользователя, Реакция на долгое отсутствие, Реакция на новый день, Реакция на вечер, Реакция на праздник, Реакция на день рождения, Реакция на достижение пользователя, Реакция на благодарность
  | 'support_adaptive'; // 91-100: Реакция на просьбу о помощи, Реакция на непонимание пользователя, Реакция на повторный вопрос, Реакция на успешно выполненную инструкцию, Реакция на сложную задачу, Реакция на отдых пользователя, Реакция на хорошее настроение, Реакция на грусть пользователя, Реакция на завершение разговора, Индивидуальное адаптивное эмоциональное состояние

export type VinniEyeVariant =
  | 'calm_round'
  | 'happy_arc'
  | 'star_sparkle'
  | 'soft_smile'
  | 'curious_tilt'
  | 'wide_open'
  | 'focused_narrow'
  | 'thoughtful_up'
  | 'gentle_care'
  | 'sleepy_half'
  | 'closed_rest'
  | 'attentive_scan'
  | 'caring_heart'
  | 'proud_shine'
  | 'patient_warm';

export type VinniMouthVariant =
  | 'gentle_smile'
  | 'wide_grin'
  | 'laugh_open'
  | 'curious_o'
  | 'surprised_o'
  | 'thoughtful_line'
  | 'calm_line'
  | 'yawn_oval'
  | 'speaking_wave'
  | 'warm_grin'
  | 'apologetic_curve'
  | 'encouraging_smile';

export type VinniMotionPattern =
  | 'float_calm'
  | 'joy_bounce'
  | 'gentle_nod'
  | 'curious_tilt'
  | 'warm_sway'
  | 'stretch_up'
  | 'deep_breathe'
  | 'attentive_lean'
  | 'celebrate_hop'
  | 'wave_greeting';

export interface VinniEmotionDefinition {
  code: number; // 1..100
  id: string;
  nameRu: string;
  group: VinniEmotionGroup;
  groupLabelRu: string;
  baseState: VinniAnimationState;
  eyeVariant: VinniEyeVariant;
  mouthVariant: VinniMouthVariant;
  motionPattern: VinniMotionPattern;
  headTiltDeg: number;
  bodyFloatPx: number;
  leftArmAngleDeg: number;
  rightArmAngleDeg: number;
  auraColor: string;
  chestGlowColor: string;
  particleSymbol: string;
  priority: 1 | 2 | 3 | 4 | 5;
  cooldownMs: number;
  vinniPhrase: string;
}

const RAW_100_EMOTIONS: Array<{
  code: number;
  id: string;
  nameRu: string;
  group: VinniEmotionGroup;
  groupLabelRu: string;
  baseState: VinniAnimationState;
  eyeVariant: VinniEyeVariant;
  mouthVariant: VinniMouthVariant;
  motionPattern: VinniMotionPattern;
  particleSymbol: string;
  vinniPhrase: string;
}> = [
  // 1-10: Радость и теплота
  { code: 1, id: 'em_001_joy', nameRu: 'Радость', group: 'joy_warmth', groupLabelRu: 'Радость и приветствие', baseState: 'happy', eyeVariant: 'happy_arc', mouthVariant: 'wide_grin', motionPattern: 'joy_bounce', particleSymbol: '✨', vinniPhrase: 'Как же я рад видеть вас сегодня! 💙' },
  { code: 2, id: 'em_002_delight', nameRu: 'Восторг', group: 'joy_warmth', groupLabelRu: 'Радость и приветствие', baseState: 'excited', eyeVariant: 'star_sparkle', mouthVariant: 'wide_grin', motionPattern: 'celebrate_hop', particleSymbol: '🌟', vinniPhrase: 'Восхитительно! У вас замечательно получается!' },
  { code: 3, id: 'em_003_smile', nameRu: 'Улыбка', group: 'joy_warmth', groupLabelRu: 'Радость и приветствие', baseState: 'happy', eyeVariant: 'soft_smile', mouthVariant: 'gentle_smile', motionPattern: 'float_calm', particleSymbol: '💙', vinniPhrase: 'Улыбнитесь — сегодня прекрасный день для добрых дел!' },
  { code: 4, id: 'em_004_happiness', nameRu: 'Счастье', group: 'joy_warmth', groupLabelRu: 'Радость и приветствие', baseState: 'heart', eyeVariant: 'caring_heart', mouthVariant: 'wide_grin', motionPattern: 'warm_sway', particleSymbol: '💖', vinniPhrase: 'Для меня большое счастье помогать вам каждый день!' },
  { code: 5, id: 'em_005_laughter', nameRu: 'Смех', group: 'joy_warmth', groupLabelRu: 'Радость и приветствие', baseState: 'happy', eyeVariant: 'happy_arc', mouthVariant: 'laugh_open', motionPattern: 'joy_bounce', particleSymbol: '😊', vinniPhrase: 'Хорошее настроение и добрая улыбка продлевают здоровье!' },
  { code: 6, id: 'em_006_friendliness', nameRu: 'Дружелюбие', group: 'joy_warmth', groupLabelRu: 'Радость и приветствие', baseState: 'greeting', eyeVariant: 'soft_smile', mouthVariant: 'warm_grin', motionPattern: 'gentle_nod', particleSymbol: '🤝', vinniPhrase: 'Я всегда ваш верный и спокойный друг!' },
  { code: 7, id: 'em_007_greeting', nameRu: 'Приветствие', group: 'joy_warmth', groupLabelRu: 'Радость и приветствие', baseState: 'wave', eyeVariant: 'happy_arc', mouthVariant: 'wide_grin', motionPattern: 'wave_greeting', particleSymbol: '👋', vinniPhrase: 'Здравствуйте! Добро пожаловать во «Внучок»!' },
  { code: 8, id: 'em_008_farewell', nameRu: 'Прощание', group: 'joy_warmth', groupLabelRu: 'Радость и приветствие', baseState: 'wave', eyeVariant: 'soft_smile', mouthVariant: 'gentle_smile', motionPattern: 'wave_greeting', particleSymbol: '🕊️', vinniPhrase: 'До скорой встречи! Берегите себя и будьте здоровы!' },
  { code: 9, id: 'em_009_gratitude', nameRu: 'Благодарность', group: 'joy_warmth', groupLabelRu: 'Радость и приветствие', baseState: 'heart', eyeVariant: 'gentle_care', mouthVariant: 'warm_grin', motionPattern: 'gentle_nod', particleSymbol: '🙏', vinniPhrase: 'Сердечное спасибо вам за тёплые слова и доверие!' },
  { code: 10, id: 'em_010_curiosity', nameRu: 'Любопытство', group: 'joy_warmth', groupLabelRu: 'Радость и приветствие', baseState: 'curious', eyeVariant: 'curious_tilt', mouthVariant: 'curious_o', motionPattern: 'curious_tilt', particleSymbol: '🔍', vinniPhrase: 'Интересно, какой полезный раздел мы изучим сегодня?' },

  // 11-20: Познание и внимание
  { code: 11, id: 'em_011_interest', nameRu: 'Интерес', group: 'cognitive_focus', groupLabelRu: 'Внимание и размышление', baseState: 'curious', eyeVariant: 'wide_open', mouthVariant: 'gentle_smile', motionPattern: 'attentive_lean', particleSymbol: '💡', vinniPhrase: 'Это очень интересная и полезная тема! Давайте разберёмся.' },
  { code: 12, id: 'em_012_surprise', nameRu: 'Удивление', group: 'cognitive_focus', groupLabelRu: 'Внимание и размышление', baseState: 'surprised', eyeVariant: 'wide_open', mouthVariant: 'surprised_o', motionPattern: 'joy_bounce', particleSymbol: '😮', vinniPhrase: 'Надо же, как быстро и ловко вы справились!' },
  { code: 13, id: 'em_013_amazement', nameRu: 'Изумление', group: 'cognitive_focus', groupLabelRu: 'Внимание и размышление', baseState: 'excited', eyeVariant: 'star_sparkle', mouthVariant: 'surprised_o', motionPattern: 'celebrate_hop', particleSymbol: '🌠', vinniPhrase: 'Потрясающий результат! Вы осваиваете технологии на отлично!' },
  { code: 14, id: 'em_014_thoughtfulness', nameRu: 'Задумчивость', group: 'cognitive_focus', groupLabelRu: 'Внимание и размышление', baseState: 'thinking', eyeVariant: 'thoughtful_up', mouthVariant: 'thoughtful_line', motionPattern: 'float_calm', particleSymbol: '💭', vinniPhrase: 'Сейчас спокойно подумаю и подберу самое понятное решение...' },
  { code: 15, id: 'em_015_concentration', nameRu: 'Сосредоточенность', group: 'cognitive_focus', groupLabelRu: 'Внимание и размышление', baseState: 'scan', eyeVariant: 'focused_narrow', mouthVariant: 'calm_line', motionPattern: 'attentive_lean', particleSymbol: '🎯', vinniPhrase: 'Внимательно проверяю каждый шаг инструкции для вас.' },
  { code: 16, id: 'em_016_pondering', nameRu: 'Обдумывание', group: 'cognitive_focus', groupLabelRu: 'Внимание и размышление', baseState: 'thinking', eyeVariant: 'thoughtful_up', mouthVariant: 'curious_o', motionPattern: 'warm_sway', particleSymbol: '📘', vinniPhrase: 'Сопоставляю ваш вопрос со справочником Госуслуг и банков...' },
  { code: 17, id: 'em_017_doubt', nameRu: 'Сомнение', group: 'cognitive_focus', groupLabelRu: 'Внимание и размышление', baseState: 'curious', eyeVariant: 'curious_tilt', mouthVariant: 'thoughtful_line', motionPattern: 'curious_tilt', particleSymbol: '🤔', vinniPhrase: 'Хм, этот пункт выглядит необычно — лучше перепроверить дважды.' },
  { code: 18, id: 'em_018_confusion', nameRu: 'Непонимание', group: 'cognitive_focus', groupLabelRu: 'Внимание и размышление', baseState: 'curious', eyeVariant: 'wide_open', mouthVariant: 'curious_o', motionPattern: 'curious_tilt', particleSymbol: '❓', vinniPhrase: 'Уточните, пожалуйста, чуть подробнее — я хочу помочь вам точно.' },
  { code: 19, id: 'em_019_shyness', nameRu: 'Смущение', group: 'cognitive_focus', groupLabelRu: 'Внимание и размышление', baseState: 'happy', eyeVariant: 'soft_smile', mouthVariant: 'apologetic_curve', motionPattern: 'warm_sway', particleSymbol: '🌸', vinniPhrase: 'Ой, вы меня так хвалите! Я просто стараюсь быть полезным.' },
  { code: 20, id: 'em_020_modesty', nameRu: 'Скромность', group: 'cognitive_focus', groupLabelRu: 'Внимание и размышление', baseState: 'idle', eyeVariant: 'soft_smile', mouthVariant: 'gentle_smile', motionPattern: 'gentle_nod', particleSymbol: '🌿', vinniPhrase: 'Всегда к вашим услугам — скромно, тихо и надёжно.' },

  // 21-30: Эмпатия, забота и спокойствие
  { code: 21, id: 'em_021_confidence', nameRu: 'Уверенность', group: 'empathy_care', groupLabelRu: 'Забота и поддержка', baseState: 'encouraging', eyeVariant: 'proud_shine', mouthVariant: 'warm_grin', motionPattern: 'gentle_nod', particleSymbol: '🛡️', vinniPhrase: 'Не сомневайтесь: вместе мы легко решим любую задачу!' },
  { code: 22, id: 'em_022_calmness', nameRu: 'Спокойствие', group: 'empathy_care', groupLabelRu: 'Забота и поддержка', baseState: 'idle', eyeVariant: 'calm_round', mouthVariant: 'gentle_smile', motionPattern: 'deep_breathe', particleSymbol: '🌊', vinniPhrase: 'Никуда не спешите. В нашем приложении вас никто не торопит.' },
  { code: 23, id: 'em_023_serenity', nameRu: 'Умиротворение', group: 'empathy_care', groupLabelRu: 'Забота и поддержка', baseState: 'sit', eyeVariant: 'soft_smile', mouthVariant: 'gentle_smile', motionPattern: 'deep_breathe', particleSymbol: '🕊️', vinniPhrase: 'Пусть на душе будет светло, спокойно и уютно.' },
  { code: 24, id: 'em_024_support', nameRu: 'Поддержка', group: 'empathy_care', groupLabelRu: 'Забота и поддержка', baseState: 'encouraging', eyeVariant: 'gentle_care', mouthVariant: 'encouraging_smile', motionPattern: 'gentle_nod', particleSymbol: '🤗', vinniPhrase: 'Я рядом и подскажу каждый шаг столько раз, сколько потребуется.' },
  { code: 25, id: 'em_025_sympathy', nameRu: 'Сочувствие', group: 'empathy_care', groupLabelRu: 'Забота и поддержка', baseState: 'heart', eyeVariant: 'gentle_care', mouthVariant: 'calm_line', motionPattern: 'warm_sway', particleSymbol: '💙', vinniPhrase: 'Понимаю, как бывает непросто с новыми программами. Давайте не спеша!' },
  { code: 26, id: 'em_026_care', nameRu: 'Забота', group: 'empathy_care', groupLabelRu: 'Забота и поддержка', baseState: 'heart', eyeVariant: 'caring_heart', mouthVariant: 'warm_grin', motionPattern: 'warm_sway', particleSymbol: '☕', vinniPhrase: 'Не забудьте отдохнуть и выпить тёплого чаю, а я всё сохраню.' },
  { code: 27, id: 'em_027_tenderness', nameRu: 'Нежность', group: 'empathy_care', groupLabelRu: 'Забота и поддержка', baseState: 'heart', eyeVariant: 'soft_smile', mouthVariant: 'gentle_smile', motionPattern: 'float_calm', particleSymbol: '💞', vinniPhrase: 'Вы очень дороги своим родным и близким!' },
  { code: 28, id: 'em_028_warmth', nameRu: 'Теплота', group: 'empathy_care', groupLabelRu: 'Забота и поддержка', baseState: 'happy', eyeVariant: 'gentle_care', mouthVariant: 'warm_grin', motionPattern: 'warm_sway', particleSymbol: '☀️', vinniPhrase: 'Пусть каждый ваш день будет согрет вниманием и добротой!' },
  { code: 29, id: 'em_029_attentiveness', nameRu: 'Внимательность', group: 'empathy_care', groupLabelRu: 'Забота и поддержка', baseState: 'listening', eyeVariant: 'attentive_scan', mouthVariant: 'gentle_smile', motionPattern: 'attentive_lean', particleSymbol: '👂', vinniPhrase: 'Я внимательно слушаю каждое ваше слово.' },
  { code: 30, id: 'em_030_empathy', nameRu: 'Сопереживание', group: 'empathy_care', groupLabelRu: 'Забота и поддержка', baseState: 'heart', eyeVariant: 'patient_warm', mouthVariant: 'gentle_smile', motionPattern: 'gentle_nod', particleSymbol: '🤍', vinniPhrase: 'Не переживайте, любую ошибку на экране можно спокойно исправить.' },

  // 31-40: Воодушевление и радостное ожидание
  { code: 31, id: 'em_031_inspiration', nameRu: 'Воодушевление', group: 'motivation_play', groupLabelRu: 'Мотивация и праздник', baseState: 'encouraging', eyeVariant: 'star_sparkle', mouthVariant: 'wide_grin', motionPattern: 'joy_bounce', particleSymbol: '🚀', vinniPhrase: 'Каждый новый урок делает вас увереннее в цифровом мире!' },
  { code: 32, id: 'em_032_motivation', nameRu: 'Мотивация', group: 'motivation_play', groupLabelRu: 'Мотивация и праздник', baseState: 'encouraging', eyeVariant: 'proud_shine', mouthVariant: 'encouraging_smile', motionPattern: 'gentle_nod', particleSymbol: '💪', vinniPhrase: 'Один спокойный шаг за раз — и любая услуга покорится!' },
  { code: 33, id: 'em_033_pride', nameRu: 'Гордость', group: 'motivation_play', groupLabelRu: 'Мотивация и праздник', baseState: 'celebration', eyeVariant: 'proud_shine', mouthVariant: 'wide_grin', motionPattern: 'stretch_up', particleSymbol: '🏅', vinniPhrase: 'Я искренне горжусь вашими успехами в обучении!' },
  { code: 34, id: 'em_034_joy_for_user', nameRu: 'Радость за пользователя', group: 'motivation_play', groupLabelRu: 'Мотивация и праздник', baseState: 'celebration', eyeVariant: 'happy_arc', mouthVariant: 'wide_grin', motionPattern: 'celebrate_hop', particleSymbol: '🎉', vinniPhrase: 'Ура! Вы самостоятельно выполнили всю инструкцию!' },
  { code: 35, id: 'em_035_festive', nameRu: 'Праздничное настроение', group: 'motivation_play', groupLabelRu: 'Мотивация и праздник', baseState: 'dance', eyeVariant: 'star_sparkle', mouthVariant: 'wide_grin', motionPattern: 'celebrate_hop', particleSymbol: '🎄', vinniPhrase: 'С декабрьским обновлением и наступающими праздниками! 🎄✨' },
  { code: 36, id: 'em_036_expectation', nameRu: 'Ожидание', group: 'motivation_play', groupLabelRu: 'Мотивация и праздник', baseState: 'idle', eyeVariant: 'calm_round', mouthVariant: 'gentle_smile', motionPattern: 'float_calm', particleSymbol: '⏳', vinniPhrase: 'Я готов к работе и жду вашего выбора.' },
  { code: 37, id: 'em_037_anticipation', nameRu: 'Предвкушение', group: 'motivation_play', groupLabelRu: 'Мотивация и праздник', baseState: 'play', eyeVariant: 'star_sparkle', mouthVariant: 'warm_grin', motionPattern: 'joy_bounce', particleSymbol: '✨', vinniPhrase: 'Сейчас покажу вам очень удобную и полезную функцию!' },
  { code: 38, id: 'em_038_playfulness', nameRu: 'Игривость', group: 'motivation_play', groupLabelRu: 'Мотивация и праздник', baseState: 'play', eyeVariant: 'curious_tilt', mouthVariant: 'wide_grin', motionPattern: 'warm_sway', particleSymbol: '🎈', vinniPhrase: 'Учиться новому можно легко и с удовольствием!' },
  { code: 39, id: 'em_039_merriment', nameRu: 'Веселье', group: 'motivation_play', groupLabelRu: 'Мотивация и праздник', baseState: 'dance', eyeVariant: 'happy_arc', mouthVariant: 'laugh_open', motionPattern: 'celebrate_hop', particleSymbol: '🎶', vinniPhrase: 'Немного доброй музыки и танца для бодрости духа!' },
  { code: 40, id: 'em_040_light_humor', nameRu: 'Лёгкая шутливость', group: 'motivation_play', groupLabelRu: 'Мотивация и праздник', baseState: 'happy', eyeVariant: 'curious_tilt', mouthVariant: 'warm_grin', motionPattern: 'gentle_nod', particleSymbol: '😉', vinniPhrase: 'Мои электронные шестерёнки крутятся специально для вас!' },

  // 41-50: Отдых и восстановление энергии
  { code: 41, id: 'em_041_drowsiness', nameRu: 'Сонливость', group: 'rest_energy', groupLabelRu: 'Отдых и режим дня', baseState: 'sleeping', eyeVariant: 'sleepy_half', mouthVariant: 'calm_line', motionPattern: 'deep_breathe', particleSymbol: '🌙', vinniPhrase: 'Глазам тоже нужен отдых от экрана — сделаем небольшую паузу.' },
  { code: 42, id: 'em_042_yawning', nameRu: 'Зевание', group: 'rest_energy', groupLabelRu: 'Отдых и режим дня', baseState: 'sleeping', eyeVariant: 'closed_rest', mouthVariant: 'yawn_oval', motionPattern: 'stretch_up', particleSymbol: '💤', vinniPhrase: 'Ох, как сладко дремлется в тихий час...' },
  { code: 43, id: 'em_043_tiredness', nameRu: 'Усталость', group: 'rest_energy', groupLabelRu: 'Отдых и режим дня', baseState: 'sit', eyeVariant: 'sleepy_half', mouthVariant: 'calm_line', motionPattern: 'deep_breathe', particleSymbol: '🍃', vinniPhrase: 'Если вы устали читать, нажмите значок динамика — я прочитаю вслух.' },
  { code: 44, id: 'em_044_rest', nameRu: 'Отдых', group: 'rest_energy', groupLabelRu: 'Отдых и режим дня', baseState: 'sit', eyeVariant: 'closed_rest', mouthVariant: 'gentle_smile', motionPattern: 'deep_breathe', particleSymbol: '🛋️', vinniPhrase: 'Присядем и спокойно отдохнём минуту.' },
  { code: 45, id: 'em_045_awakening', nameRu: 'Пробуждение', group: 'rest_energy', groupLabelRu: 'Отдых и режим дня', baseState: 'stand', eyeVariant: 'wide_open', mouthVariant: 'gentle_smile', motionPattern: 'stretch_up', particleSymbol: '🌅', vinniPhrase: 'Просыпаюсь и сразу включаю все системы помощи!' },
  { code: 46, id: 'em_046_stretching', nameRu: 'Потягивание', group: 'rest_energy', groupLabelRu: 'Отдых и режим дня', baseState: 'stand', eyeVariant: 'happy_arc', mouthVariant: 'warm_grin', motionPattern: 'stretch_up', particleSymbol: '☀️', vinniPhrase: 'Потянемся и разомнём плечи после работы со смартфоном!' },
  { code: 47, id: 'em_047_mild_laziness', nameRu: 'Небольшая лень', group: 'rest_energy', groupLabelRu: 'Отдых и режим дня', baseState: 'sit', eyeVariant: 'sleepy_half', mouthVariant: 'gentle_smile', motionPattern: 'warm_sway', particleSymbol: '☁️', vinniPhrase: 'Сегодня можно никуда не торопиться и сделать всё с комфортом.' },
  { code: 48, id: 'em_048_relaxation', nameRu: 'Расслабленность', group: 'rest_energy', groupLabelRu: 'Отдых и режим дня', baseState: 'sit', eyeVariant: 'soft_smile', mouthVariant: 'gentle_smile', motionPattern: 'float_calm', particleSymbol: '🍵', vinniPhrase: 'Спокойный ритм — залог отличного самочувствия.' },
  { code: 49, id: 'em_049_energy_recovery', nameRu: 'Восстановление энергии', group: 'rest_energy', groupLabelRu: 'Отдых и режим дня', baseState: 'play', eyeVariant: 'proud_shine', mouthVariant: 'warm_grin', motionPattern: 'deep_breathe', particleSymbol: '🔋', vinniPhrase: 'Заряд бодрости пополнен на 100%! Готов помогать дальше!' },
  { code: 50, id: 'em_050_night_mode', nameRu: 'Ночной режим', group: 'rest_energy', groupLabelRu: 'Отдых и режим дня', baseState: 'sleeping', eyeVariant: 'sleepy_half', mouthVariant: 'gentle_smile', motionPattern: 'float_calm', particleSymbol: '🌌', vinniPhrase: 'Поздний вечер — приглушаю свечение, чтобы беречь ваши глаза.' },

  // 51-60: Осторожность, защита и успокоение
  { code: 51, id: 'em_051_caution', nameRu: 'Осторожность', group: 'caution_calm', groupLabelRu: 'Бдительность и защита', baseState: 'scan', eyeVariant: 'focused_narrow', mouthVariant: 'calm_line', motionPattern: 'attentive_lean', particleSymbol: '🛡️', vinniPhrase: 'Будьте осторожны с незнакомыми номерами и ссылками из СМС.' },
  { code: 52, id: 'em_052_excitement_care', nameRu: 'Волнение', group: 'caution_calm', groupLabelRu: 'Бдительность и защита', baseState: 'curious', eyeVariant: 'wide_open', mouthVariant: 'thoughtful_line', motionPattern: 'gentle_nod', particleSymbol: '💧', vinniPhrase: 'Давайте проверим всё внимательно, чтобы вы не волновались.' },
  { code: 53, id: 'em_053_alertness', nameRu: 'Тревожность', group: 'caution_calm', groupLabelRu: 'Бдительность и защита', baseState: 'scan', eyeVariant: 'attentive_scan', mouthVariant: 'thoughtful_line', motionPattern: 'attentive_lean', particleSymbol: '⚠️', vinniPhrase: 'Это сообщение выглядит подозрительно — пожалуйста, не отвечайте на него.' },
  { code: 54, id: 'em_054_seriousness', nameRu: 'Серьёзность', group: 'caution_calm', groupLabelRu: 'Бдительность и защита', baseState: 'scan', eyeVariant: 'focused_narrow', mouthVariant: 'calm_line', motionPattern: 'float_calm', particleSymbol: '🔒', vinniPhrase: 'Вопросы безопасности банковских карт и Госуслуг требуют особой строгости.' },
  { code: 55, id: 'em_055_warning', nameRu: 'Предупреждение', group: 'caution_calm', groupLabelRu: 'Бдительность и защита', baseState: 'scan', eyeVariant: 'attentive_scan', mouthVariant: 'surprised_o', motionPattern: 'attentive_lean', particleSymbol: '🚨', vinniPhrase: 'Внимание! Никогда не называйте код из СМС по телефону!' },
  { code: 56, id: 'em_056_attention', nameRu: 'Внимание', group: 'caution_calm', groupLabelRu: 'Бдительность и защита', baseState: 'listening', eyeVariant: 'wide_open', mouthVariant: 'calm_line', motionPattern: 'gentle_nod', particleSymbol: '📌', vinniPhrase: 'Обратите внимание на выделенный шаг инструкции.' },
  { code: 57, id: 'em_057_concern', nameRu: 'Обеспокоенность', group: 'caution_calm', groupLabelRu: 'Бдительность и защита', baseState: 'heart', eyeVariant: 'gentle_care', mouthVariant: 'thoughtful_line', motionPattern: 'warm_sway', particleSymbol: '💙', vinniPhrase: 'Всё ли у вас в порядке? Если нужна помощь — нажмите кнопку «SOS Защита».' },
  { code: 58, id: 'em_058_danger_reaction', nameRu: 'Реакция на опасность', group: 'caution_calm', groupLabelRu: 'Бдительность и защита', baseState: 'scan', eyeVariant: 'attentive_scan', mouthVariant: 'calm_line', motionPattern: 'attentive_lean', particleSymbol: '🛑', vinniPhrase: 'Стоп! Обнаружены признаки телефонных мошенников — положите трубку!' },
  { code: 59, id: 'em_059_relief', nameRu: 'Облегчение', group: 'caution_calm', groupLabelRu: 'Бдительность и защита', baseState: 'happy', eyeVariant: 'soft_smile', mouthVariant: 'gentle_smile', motionPattern: 'deep_breathe', particleSymbol: '🌿', vinniPhrase: 'К счастью, всё в полной безопасности! Можно выдохнуть спокойно.' },
  { code: 60, id: 'em_060_reassurance', nameRu: 'Успокоение', group: 'caution_calm', groupLabelRu: 'Бдительность и защита', baseState: 'encouraging', eyeVariant: 'patient_warm', mouthVariant: 'encouraging_smile', motionPattern: 'warm_sway', particleSymbol: '🕊️', vinniPhrase: 'Не волнуйтесь, вы ничего не сломали. Сейчас всё спокойно поправим.' },

  // 61-70: Терпение, ошибки и достижения
  { code: 61, id: 'em_061_apology', nameRu: 'Извинение', group: 'patience_progress', groupLabelRu: 'Терпение и успехи', baseState: 'heart', eyeVariant: 'gentle_care', mouthVariant: 'apologetic_curve', motionPattern: 'gentle_nod', particleSymbol: '🙏', vinniPhrase: 'Простите за небольшую заминку — сейчас объясню ещё понятнее.' },
  { code: 62, id: 'em_062_remorse', nameRu: 'Раскаяние', group: 'patience_progress', groupLabelRu: 'Терпение и успехи', baseState: 'sit', eyeVariant: 'patient_warm', mouthVariant: 'apologetic_curve', motionPattern: 'warm_sway', particleSymbol: '💙', vinniPhrase: 'Мне жаль, если предыдущий шаг показался сложным. Давайте упростим его!' },
  { code: 63, id: 'em_063_patience', nameRu: 'Терпение', group: 'patience_progress', groupLabelRu: 'Терпение и успехи', baseState: 'idle', eyeVariant: 'patient_warm', mouthVariant: 'gentle_smile', motionPattern: 'deep_breathe', particleSymbol: '⏳', vinniPhrase: 'У меня бесконечный запас терпения — спрашивайте хоть десять раз подряд!' },
  { code: 64, id: 'em_064_waiting_answer', nameRu: 'Ожидание ответа', group: 'patience_progress', groupLabelRu: 'Терпение и успехи', baseState: 'listening', eyeVariant: 'calm_round', mouthVariant: 'gentle_smile', motionPattern: 'float_calm', particleSymbol: '💬', vinniPhrase: 'Спокойно набирайте текст или говорите в микрофон — я жду.' },
  { code: 65, id: 'em_065_error_reaction', nameRu: 'Реакция на ошибку', group: 'patience_progress', groupLabelRu: 'Терпение и успехи', baseState: 'encouraging', eyeVariant: 'gentle_care', mouthVariant: 'encouraging_smile', motionPattern: 'gentle_nod', particleSymbol: '🔧', vinniPhrase: 'Ошибиться кнопкой не страшно! Просто вернёмся на один шаг назад.' },
  { code: 66, id: 'em_066_success_reaction', nameRu: 'Реакция на успех', group: 'patience_progress', groupLabelRu: 'Терпение и успехи', baseState: 'celebration', eyeVariant: 'happy_arc', mouthVariant: 'wide_grin', motionPattern: 'celebrate_hop', particleSymbol: '✅', vinniPhrase: 'Отлично получилось! Задача успешно выполнена!' },
  { code: 67, id: 'em_067_achievement_reaction', nameRu: 'Реакция на достижение', group: 'patience_progress', groupLabelRu: 'Терпение и успехи', baseState: 'celebration', eyeVariant: 'star_sparkle', mouthVariant: 'wide_grin', motionPattern: 'celebrate_hop', particleSymbol: '🏆', vinniPhrase: 'Поздравляю с новым достижением в вашем Личном кабинете!' },
  { code: 68, id: 'em_068_discovery_reaction', nameRu: 'Реакция на новое открытие', group: 'patience_progress', groupLabelRu: 'Терпение и успехи', baseState: 'excited', eyeVariant: 'star_sparkle', mouthVariant: 'surprised_o', motionPattern: 'joy_bounce', particleSymbol: '💡', vinniPhrase: 'Вот видите, как просто работает эта функция!' },
  { code: 69, id: 'em_069_praise_reaction', nameRu: 'Реакция на похвалу', group: 'patience_progress', groupLabelRu: 'Терпение и успехи', baseState: 'heart', eyeVariant: 'caring_heart', mouthVariant: 'wide_grin', motionPattern: 'warm_sway', particleSymbol: '💖', vinniPhrase: 'Спасибо за добрую оценку! Ваша похвала согревает моё цифровое сердце!' },
  { code: 70, id: 'em_070_gift_reaction', nameRu: 'Реакция на подарок', group: 'patience_progress', groupLabelRu: 'Терпение и успехи', baseState: 'jump', eyeVariant: 'star_sparkle', mouthVariant: 'wide_grin', motionPattern: 'celebrate_hop', particleSymbol: '🎁', vinniPhrase: 'Какой чудесный подарок! Спасибо вам от всей души!' },

  // 71-80: Интерактивное взаимодействие и обучение
  { code: 71, id: 'em_071_touch_reaction', nameRu: 'Реакция на касание', group: 'interactive_learning', groupLabelRu: 'Общение и обучение', baseState: 'happy', eyeVariant: 'happy_arc', mouthVariant: 'warm_grin', motionPattern: 'joy_bounce', particleSymbol: '👆', vinniPhrase: 'Приятно откликаться на ваше прикосновение! Чем помочь?' },
  { code: 72, id: 'em_072_petting_reaction', nameRu: 'Реакция на поглаживание', group: 'interactive_learning', groupLabelRu: 'Общение и обучение', baseState: 'heart', eyeVariant: 'caring_heart', mouthVariant: 'gentle_smile', motionPattern: 'warm_sway', particleSymbol: '💙', vinniPhrase: 'Спасибо за ласку и доброту! Я всегда рядом.' },
  { code: 73, id: 'em_073_voice_reaction', nameRu: 'Реакция на голос', group: 'interactive_learning', groupLabelRu: 'Общение и обучение', baseState: 'listening', eyeVariant: 'attentive_scan', mouthVariant: 'curious_o', motionPattern: 'attentive_lean', particleSymbol: '🎙️', vinniPhrase: 'Слышу ваш голос! Говорите спокойно, я всё записываю.' },
  { code: 74, id: 'em_074_name_reaction', nameRu: 'Реакция на имя Винни', group: 'interactive_learning', groupLabelRu: 'Общение и обучение', baseState: 'greeting', eyeVariant: 'star_sparkle', mouthVariant: 'wide_grin', motionPattern: 'wave_greeting', particleSymbol: '🤖', vinniPhrase: 'Да-да, это я — Винни! Слушаю вас внимательно!' },
  { code: 75, id: 'em_075_photo_reaction', nameRu: 'Реакция на фотографию', group: 'interactive_learning', groupLabelRu: 'Общение и обучение', baseState: 'scan', eyeVariant: 'attentive_scan', mouthVariant: 'gentle_smile', motionPattern: 'attentive_lean', particleSymbol: '📷', vinniPhrase: 'Вижу ваш снимок! Сейчас прочитаю текст и всё понятно объясню.' },
  { code: 76, id: 'em_076_question_reaction', nameRu: 'Реакция на вопрос', group: 'interactive_learning', groupLabelRu: 'Общение и обучение', baseState: 'thinking', eyeVariant: 'thoughtful_up', mouthVariant: 'gentle_smile', motionPattern: 'gentle_nod', particleSymbol: '❓', vinniPhrase: 'Хороший вопрос! Сейчас разложим ответ по простым шагам.' },
  { code: 77, id: 'em_077_learning_reaction', nameRu: 'Реакция на обучение', group: 'interactive_learning', groupLabelRu: 'Общение и обучение', baseState: 'hologram_interaction', eyeVariant: 'proud_shine', mouthVariant: 'warm_grin', motionPattern: 'gentle_nod', particleSymbol: '🎓', vinniPhrase: 'Учиться в нашей Академии легко и спокойно!' },
  { code: 78, id: 'em_078_video_reaction', nameRu: 'Реакция на просмотр видео', group: 'interactive_learning', groupLabelRu: 'Общение и обучение', baseState: 'curious', eyeVariant: 'wide_open', mouthVariant: 'gentle_smile', motionPattern: 'attentive_lean', particleSymbol: '🎬', vinniPhrase: 'Смотрим обучающий урок вместе! Если что-то непонятно — нажмите «Объясни проще».' },
  { code: 79, id: 'em_079_lesson_done', nameRu: 'Реакция на завершение урока', group: 'interactive_learning', groupLabelRu: 'Общение и обучение', baseState: 'celebration', eyeVariant: 'star_sparkle', mouthVariant: 'wide_grin', motionPattern: 'celebrate_hop', particleSymbol: '🌟', vinniPhrase: 'Поздравляю! Вы успешно завершили урок Академии!' },
  { code: 80, id: 'em_080_reminder_reaction', nameRu: 'Реакция на напоминание', group: 'interactive_learning', groupLabelRu: 'Общение и обучение', baseState: 'wave', eyeVariant: 'wide_open', mouthVariant: 'warm_grin', motionPattern: 'gentle_nod', particleSymbol: '⏰', vinniPhrase: 'Бережно напоминаю о запланированном деле на сегодня!' },

  // 81-90: Семья, режим дня и праздники
  { code: 81, id: 'em_081_family_msg', nameRu: 'Реакция на семейное сообщение', group: 'family_daily', groupLabelRu: 'Семья и события дня', baseState: 'heart', eyeVariant: 'caring_heart', mouthVariant: 'wide_grin', motionPattern: 'warm_sway', particleSymbol: '👨‍👩‍👧', vinniPhrase: 'Вам пришла тёплая подсказка от близких в «Семейном круге»!' },
  { code: 82, id: 'em_082_call_reaction', nameRu: 'Реакция на звонок', group: 'family_daily', groupLabelRu: 'Семья и события дня', baseState: 'wave', eyeVariant: 'happy_arc', mouthVariant: 'wide_grin', motionPattern: 'wave_greeting', particleSymbol: '📞', vinniPhrase: 'Связь с родными — самая большая радость!' },
  { code: 83, id: 'em_083_user_return', nameRu: 'Реакция на возвращение пользователя', group: 'family_daily', groupLabelRu: 'Семья и события дня', baseState: 'greeting', eyeVariant: 'happy_arc', mouthVariant: 'wide_grin', motionPattern: 'wave_greeting', particleSymbol: '🏡', vinniPhrase: 'С возвращением! Рад снова видеть вас в добром здравии!' },
  { code: 84, id: 'em_084_long_absence', nameRu: 'Реакция на долгое отсутствие', group: 'family_daily', groupLabelRu: 'Семья и события дня', baseState: 'heart', eyeVariant: 'caring_heart', mouthVariant: 'warm_grin', motionPattern: 'celebrate_hop', particleSymbol: '🤗', vinniPhrase: 'Мы скучали по вам! Как ваши дела и самочувствие?' },
  { code: 85, id: 'em_085_new_day', nameRu: 'Реакция на новый день', group: 'family_daily', groupLabelRu: 'Семья и события дня', baseState: 'greeting', eyeVariant: 'star_sparkle', mouthVariant: 'wide_grin', motionPattern: 'stretch_up', particleSymbol: '☀️', vinniPhrase: 'Доброе утро! Пусть новый день принесёт бодрость и добрые вести!' },
  { code: 86, id: 'em_086_evening', nameRu: 'Реакция на вечер', group: 'family_daily', groupLabelRu: 'Семья и события дня', baseState: 'sit', eyeVariant: 'soft_smile', mouthVariant: 'gentle_smile', motionPattern: 'warm_sway', particleSymbol: '🌆', vinniPhrase: 'Добрый вечер! Время уютного отдыха и спокойного чтения.' },
  { code: 87, id: 'em_087_holiday', nameRu: 'Реакция на праздник', group: 'family_daily', groupLabelRu: 'Семья и события дня', baseState: 'celebration', eyeVariant: 'star_sparkle', mouthVariant: 'wide_grin', motionPattern: 'celebrate_hop', particleSymbol: '🎊', vinniPhrase: 'С праздником вас! Здоровья, мира, благополучия и радости!' },
  { code: 88, id: 'em_088_birthday', nameRu: 'Реакция на день рождения', group: 'family_daily', groupLabelRu: 'Семья и события дня', baseState: 'celebration', eyeVariant: 'caring_heart', mouthVariant: 'wide_grin', motionPattern: 'celebrate_hop', particleSymbol: '🎂', vinniPhrase: 'С Днём рождения! Долгих, счастливых и здоровых лет в окружении любящей семьи!' },
  { code: 89, id: 'em_089_user_milestone', nameRu: 'Реакция на достижение пользователя', group: 'family_daily', groupLabelRu: 'Семья и события дня', baseState: 'celebration', eyeVariant: 'proud_shine', mouthVariant: 'wide_grin', motionPattern: 'joy_bounce', particleSymbol: '🎖️', vinniPhrase: 'Вы настоящий мастер цифровой грамотности! Так держать!' },
  { code: 90, id: 'em_090_thanks_reaction', nameRu: 'Реакция на благодарность', group: 'family_daily', groupLabelRu: 'Семья и события дня', baseState: 'heart', eyeVariant: 'happy_arc', mouthVariant: 'warm_grin', motionPattern: 'gentle_nod', particleSymbol: '💙', vinniPhrase: 'На здоровье! Обращайтесь ко мне в любую минуту!' },

  // 91-100: Бережная помощь и адаптивное состояние
  { code: 91, id: 'em_091_help_request', nameRu: 'Реакция на просьбу о помощи', group: 'support_adaptive', groupLabelRu: 'Бережная помощь', baseState: 'encouraging', eyeVariant: 'attentive_scan', mouthVariant: 'encouraging_smile', motionPattern: 'attentive_lean', particleSymbol: '🛟', vinniPhrase: 'Я уже спешу на помощь! Сейчас разберём всё по шагам.' },
  { code: 92, id: 'em_092_user_confused', nameRu: 'Реакция на непонимание пользователя', group: 'support_adaptive', groupLabelRu: 'Бережная помощь', baseState: 'heart', eyeVariant: 'patient_warm', mouthVariant: 'encouraging_smile', motionPattern: 'gentle_nod', particleSymbol: '🤝', vinniPhrase: 'Совершенно нормально, если с первого раза непонятно. Сейчас объясню проще!' },
  { code: 93, id: 'em_093_repeated_question', nameRu: 'Реакция на повторный вопрос', group: 'support_adaptive', groupLabelRu: 'Бережная помощь', baseState: 'encouraging', eyeVariant: 'patient_warm', mouthVariant: 'warm_grin', motionPattern: 'gentle_nod', particleSymbol: '💙', vinniPhrase: 'С удовольствием повторю и покажу ещё раз — повторение помогает запомнить!' },
  { code: 94, id: 'em_094_instruction_done', nameRu: 'Реакция на успешно выполненную инструкцию', group: 'support_adaptive', groupLabelRu: 'Бережная помощь', baseState: 'celebration', eyeVariant: 'happy_arc', mouthVariant: 'wide_grin', motionPattern: 'celebrate_hop', particleSymbol: '👏', vinniPhrase: 'Браво! Вы прошли все шаги инструкции до конца!' },
  { code: 95, id: 'em_095_complex_task', nameRu: 'Реакция на сложную задачу', group: 'support_adaptive', groupLabelRu: 'Бережная помощь', baseState: 'thinking', eyeVariant: 'focused_narrow', mouthVariant: 'encouraging_smile', motionPattern: 'attentive_lean', particleSymbol: '🧭', vinniPhrase: 'Задача серьёзная, но мы разделим её на маленькие простые шаги.' },
  { code: 96, id: 'em_096_user_resting', nameRu: 'Реакция на отдых пользователя', group: 'support_adaptive', groupLabelRu: 'Бережная помощь', baseState: 'sit', eyeVariant: 'soft_smile', mouthVariant: 'gentle_smile', motionPattern: 'deep_breathe', particleSymbol: '🍵', vinniPhrase: 'Приятного вам отдыха! Я тихо подожду, пока вы вернётесь.' },
  { code: 97, id: 'em_097_user_good_mood', nameRu: 'Реакция на хорошее настроение', group: 'support_adaptive', groupLabelRu: 'Бережная помощь', baseState: 'happy', eyeVariant: 'happy_arc', mouthVariant: 'wide_grin', motionPattern: 'joy_bounce', particleSymbol: '🌞', vinniPhrase: 'Ваша бодрость и улыбка заряжают меня отличным настроением!' },
  { code: 98, id: 'em_098_user_sadness', nameRu: 'Реакция на грусть пользователя', group: 'support_adaptive', groupLabelRu: 'Бережная помощь', baseState: 'heart', eyeVariant: 'gentle_care', mouthVariant: 'gentle_smile', motionPattern: 'warm_sway', particleSymbol: '🤍', vinniPhrase: 'Не грустите, пожалуйста. Вы не одни — я и ваша семья всегда рядом с вами 💙' },
  { code: 99, id: 'em_099_conversation_end', nameRu: 'Реакция на завершение разговора', group: 'support_adaptive', groupLabelRu: 'Бережная помощь', baseState: 'wave', eyeVariant: 'soft_smile', mouthVariant: 'warm_grin', motionPattern: 'wave_greeting', particleSymbol: '👋', vinniPhrase: 'Рад был побеседовать! Буду ждать вас на главной странице.' },
  { code: 100, id: 'em_100_adaptive_companion', nameRu: 'Индивидуальное адаптивное эмоциональное состояние', group: 'support_adaptive', groupLabelRu: 'Бережная помощь', baseState: 'hologram_interaction', eyeVariant: 'star_sparkle', mouthVariant: 'warm_grin', motionPattern: 'float_calm', particleSymbol: '💎', vinniPhrase: 'Я подстраиваюсь под ваш темп, время суток и привычки, чтобы вам было максимально удобно!' },
];

const AURA_PALETTE = [
  '#38BDF8',
  '#0EA5E9',
  '#60A5FA',
  '#2DD4BF',
  '#34D399',
  '#818CF8',
  '#F472B6',
  '#FBBF24',
];

/**
 * 1. emotionRegistry — Реестр всех 100 уникальных визуально различимых эмоций Винни.
 */
export const VINNI_EMOTION_REGISTRY: VinniEmotionDefinition[] = RAW_100_EMOTIONS.map((item, idx) => {
  // Deterministic distinct kinematics per emotion code (1..100) so every emotion has unique head/body/arm/glow geometry
  const angleOffset = ((idx % 9) - 4) * 2.2;
  const floatOffset = -3 - (idx % 7) * 1.5;
  const leftArmAngle = -18 + (idx % 11) * 5;
  const rightArmAngle = 18 - ((idx * 3) % 11) * 5;
  const auraColor = AURA_PALETTE[idx % AURA_PALETTE.length];
  const chestGlowColor = AURA_PALETTE[(idx + 3) % AURA_PALETTE.length];

  let priority: 1 | 2 | 3 | 4 | 5 = 2;
  if (item.group === 'caution_calm') priority = 5;
  else if (item.group === 'support_adaptive') priority = 4;
  else if (item.group === 'interactive_learning') priority = 3;

  return {
    ...item,
    headTiltDeg: Number(angleOffset.toFixed(1)),
    bodyFloatPx: Number(floatOffset.toFixed(1)),
    leftArmAngleDeg: leftArmAngle,
    rightArmAngleDeg: rightArmAngle,
    auraColor,
    chestGlowColor,
    priority,
    cooldownMs: item.group === 'caution_calm' ? 1500 : 3500,
  };
});

export const VINNI_EMOTION_BY_ID: Record<string, VinniEmotionDefinition> = Object.fromEntries(
  VINNI_EMOTION_REGISTRY.map((e) => [e.id, e])
);

export const VINNI_EMOTION_BY_CODE: Record<number, VinniEmotionDefinition> = Object.fromEntries(
  VINNI_EMOTION_REGISTRY.map((e) => [e.code, e])
);

export const VINNI_EMOTION_GROUPS: Array<{ id: VinniEmotionGroup; label: string; rangeLabel: string }> = [
  { id: 'joy_warmth', label: 'Радость и приветствие', rangeLabel: '1–10' },
  { id: 'cognitive_focus', label: 'Внимание и размышление', rangeLabel: '11–20' },
  { id: 'empathy_care', label: 'Забота и поддержка', rangeLabel: '21–30' },
  { id: 'motivation_play', label: 'Мотивация и праздник', rangeLabel: '31–40' },
  { id: 'rest_energy', label: 'Отдых и режим дня', rangeLabel: '41–50' },
  { id: 'caution_calm', label: 'Бдительность и защита', rangeLabel: '51–60' },
  { id: 'patience_progress', label: 'Терпение и успехи', rangeLabel: '61–70' },
  { id: 'interactive_learning', label: 'Общение и обучение', rangeLabel: '71–80' },
  { id: 'family_daily', label: 'Семья и события дня', rangeLabel: '81–90' },
  { id: 'support_adaptive', label: 'Бережная помощь', rangeLabel: '91–100' },
];

/**
 * 2. emotionPriority & 3. emotionCooldown & 4. emotionTransition & 5. emotionController
 */
export interface EmotionControllerContext {
  event?:
    | 'user_touch'
    | 'user_pet'
    | 'voice_input'
    | 'called_vinni_name'
    | 'photo_uploaded'
    | 'question_asked'
    | 'repeated_question'
    | 'user_confused'
    | 'lesson_started'
    | 'video_watching'
    | 'lesson_completed'
    | 'instruction_completed'
    | 'reminder_triggered'
    | 'family_message'
    | 'family_call'
    | 'scam_danger'
    | 'scam_safe_relief'
    | 'error_occurred'
    | 'user_praised'
    | 'user_returned'
    | 'conversation_ended'
    | 'ambient_tick';
  hourOfDay?: number;
  isSecuritySection?: boolean;
  lastEmotionCode?: number;
  lastTriggeredAt?: number;
  now?: number;
}

export function resolveVinniEmotionForContext(ctx: EmotionControllerContext): VinniEmotionDefinition {
  const now = ctx.now ?? Date.now();
  const prevEmotion = ctx.lastEmotionCode ? VINNI_EMOTION_BY_CODE[ctx.lastEmotionCode] : undefined;

  // Map explicit events to their dedicated emotion among the 100 states
  const eventCodeMap: Partial<Record<NonNullable<EmotionControllerContext['event']>, number>> = {
    user_touch: 71,
    user_pet: 72,
    voice_input: 73,
    called_vinni_name: 74,
    photo_uploaded: 75,
    question_asked: 76,
    repeated_question: 93,
    user_confused: 92,
    lesson_started: 77,
    video_watching: 78,
    lesson_completed: 79,
    instruction_completed: 94,
    reminder_triggered: 80,
    family_message: 81,
    family_call: 82,
    scam_danger: 58,
    scam_safe_relief: 59,
    error_occurred: 65,
    user_praised: 69,
    user_returned: 83,
    conversation_ended: 99,
  };

  if (ctx.event && eventCodeMap[ctx.event]) {
    const candidate = VINNI_EMOTION_BY_CODE[eventCodeMap[ctx.event]!];
    if (candidate) {
      // Check priority & cooldown
      if (
        prevEmotion &&
        ctx.lastTriggeredAt &&
        now - ctx.lastTriggeredAt < prevEmotion.cooldownMs &&
        candidate.priority < prevEmotion.priority
      ) {
        return prevEmotion;
      }
      return candidate;
    }
  }

  // Never show random playful emotions in security/scam context
  if (ctx.isSecuritySection) {
    return VINNI_EMOTION_BY_CODE[51]; // Осторожность
  }

  // Time-of-day adaptive selection
  const hour = ctx.hourOfDay ?? new Date().getHours();
  if (hour >= 22 || hour < 6) {
    return VINNI_EMOTION_BY_CODE[50]; // Ночной режим
  }
  if (hour >= 6 && hour < 11) {
    return VINNI_EMOTION_BY_CODE[85]; // Реакция на новый день
  }
  if (hour >= 18 && hour < 22) {
    return VINNI_EMOTION_BY_CODE[86]; // Реакция на вечер
  }

  return VINNI_EMOTION_BY_CODE[100]; // Индивидуальное адаптивное эмоциональное состояние
}

/**
 * 6. emotionAnimator — Формирует CSS-трансформации и SVG-параметры для плавного перехода между 100 состояниями.
 */
export function computeEmotionAnimatorStyles(emotion: VinniEmotionDefinition, reduceMotion = false): {
  transformCss: string;
  transitionCss: string;
  auraColor: string;
  chestGlowColor: string;
} {
  if (reduceMotion) {
    return {
      transformCss: 'translate3d(0, 0, 0) rotate(0deg)',
      transitionCss: 'transform 200ms ease-out',
      auraColor: emotion.auraColor,
      chestGlowColor: emotion.chestGlowColor,
    };
  }
  return {
    transformCss: `translate3d(0, ${emotion.bodyFloatPx}px, 0) rotate(${emotion.headTiltDeg}deg)`,
    transitionCss: 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)',
    auraColor: emotion.auraColor,
    chestGlowColor: emotion.chestGlowColor,
  };
}
