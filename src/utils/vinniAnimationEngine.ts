export type VinniAnimationState =
  | 'idle'
  | 'blink'
  | 'look_around'
  | 'greeting'
  | 'happy'
  | 'curious'
  | 'thinking'
  | 'excited'
  | 'sleeping'
  | 'listening'
  | 'speaking'
  | 'encouraging'
  | 'surprised'
  | 'celebration'
  | 'dance'
  | 'heart'
  | 'wave'
  | 'jump'
  | 'sit'
  | 'stand'
  | 'play'
  | 'scan'
  | 'hologram_interaction';

export type LegacyVinniEmotion = 'happy' | 'thinking' | 'yay' | 'sad' | 'love';

export type VinniChestCoreMode =
  | 'calm_blue'
  | 'pulse_comm'
  | 'think_modulate'
  | 'joy_burst';

export type VinniHologramProp =
  | 'none'
  | 'tablet_pointer'
  | 'newspaper'
  | 'teacher_pointer'
  | 'scam_scanner'
  | 'profile_badge'
  | 'energy_orb';

export type VinniSectionContextId =
  | 'home'
  | 'chat'
  | 'instructions'
  | 'news'
  | 'scenarios'
  | 'scam'
  | 'profile'
  | 'favorites'
  | 'family'
  | 'settings'
  | 'auth';

export interface VinniKinematicsPose {
  headRotateZ: number;
  headTranslateY: number;
  headScale: number;
  bodyTranslateY: number;
  bodyRotateY: number;
  bodyScale: number;
  leftArmPose:
    | 'rest'
    | 'heart'
    | 'wave'
    | 'raised'
    | 'chin'
    | 'thumb'
    | 'spread'
    | 'dance'
    | 'play_orb'
    | 'sit_lap';
  rightArmPose:
    | 'rest'
    | 'heart'
    | 'wave'
    | 'raised'
    | 'chin'
    | 'thumb'
    | 'spread'
    | 'dance'
    | 'play_orb'
    | 'sit_lap'
    | 'pointer';
  eyeStyle:
    | 'normal'
    | 'arc_happy'
    | 'curious'
    | 'thinking'
    | 'sleeping'
    | 'listening'
    | 'wink_thumb'
    | 'wide_surprised'
    | 'scan_hud'
    | 'love_eyes'
    | 'look_around';
  mouthStyle:
    | 'smile'
    | 'big_smile'
    | 'curious_o'
    | 'thinking_hmm'
    | 'sleeping_calm'
    | 'speaking_eq'
    | 'surprised_o';
  effectType:
    | 'ambient'
    | 'wave_sparkles'
    | 'particles'
    | 'hologram'
    | 'zzz'
    | 'sonar'
    | 'confetti'
    | 'scan_laser'
    | 'heart_hologram'
    | 'energy_orb'
    | 'dance_notes';
  chestCoreMode: VinniChestCoreMode;
  auraColor: string;
}

export interface VinniStateMetadata {
  id: VinniAnimationState;
  label: string;
  badgeIcon: string;
  statusLine: string;
  priority: number; // 1 = ambient/autonomous, 2 = page greeting, 3 = user click/interaction, 4 = active assistant state
  defaultDurationMs: number | null; // null = sustained until state changes
  pose: VinniKinematicsPose;
}

/**
 * Interval for the Autonomous Vinni Animation Controller (15 seconds).
 */
export const AUTONOMOUS_CYCLE_INTERVAL_MS = 15000;

export const ALL_VINNI_ANIMATION_STATES: VinniAnimationState[] = [
  'idle',
  'blink',
  'look_around',
  'greeting',
  'wave',
  'dance',
  'heart',
  'jump',
  'play',
  'scan',
  'hologram_interaction',
  'sit',
  'stand',
  'happy',
  'curious',
  'thinking',
  'excited',
  'sleeping',
  'listening',
  'speaking',
  'encouraging',
  'surprised',
  'celebration',
];

/**
 * Full 16-state pool for the 15-second Autonomous Animation Controller.
 */
export const AUTONOMOUS_16_STATES: VinniAnimationState[] = [
  'idle',
  'blink',
  'look_around',
  'wave',
  'happy',
  'curious',
  'thinking',
  'dance',
  'heart',
  'play',
  'jump',
  'sit',
  'sleeping',
  'surprised',
  'celebration',
  'hologram_interaction',
];

export const CLICKABLE_FRIENDLY_STATES: VinniAnimationState[] = [
  'wave',
  'happy',
  'heart',
  'dance',
  'play',
  'hologram_interaction',
  'curious',
  'encouraging',
  'jump',
  'surprised',
  'celebration',
  'greeting',
];

export const IDLE_MICRO_ACTION_STATES: VinniAnimationState[] = [
  'blink',
  'look_around',
  'curious',
  'wave',
  'hologram_interaction',
  'heart',
  'play',
  'happy',
  'dance',
];

export const VINNI_STATE_METADATA: Record<VinniAnimationState, VinniStateMetadata> = {
  idle: {
    id: 'idle',
    label: 'Спокойное парение',
    badgeIcon: '💙',
    statusLine: 'Плавно парит в цифровом пространстве и готов помочь вам в любую секунду',
    priority: 1,
    defaultDurationMs: null,
    pose: {
      headRotateZ: 0,
      headTranslateY: 0,
      headScale: 1,
      bodyTranslateY: 0,
      bodyRotateY: 0,
      bodyScale: 1,
      leftArmPose: 'heart',
      rightArmPose: 'heart',
      eyeStyle: 'normal',
      mouthStyle: 'smile',
      effectType: 'ambient',
      chestCoreMode: 'calm_blue',
      auraColor: '#38BDF8',
    },
  },
  blink: {
    id: 'blink',
    label: 'Тёплый взгляд',
    badgeIcon: '✨',
    statusLine: 'Мягко моргает, слегка наклонив голову с доброй улыбкой',
    priority: 1,
    defaultDurationMs: 4200,
    pose: {
      headRotateZ: 5,
      headTranslateY: -2,
      headScale: 1.01,
      bodyTranslateY: -3,
      bodyRotateY: 3,
      bodyScale: 1,
      leftArmPose: 'heart',
      rightArmPose: 'heart',
      eyeStyle: 'normal',
      mouthStyle: 'smile',
      effectType: 'ambient',
      chestCoreMode: 'calm_blue',
      auraColor: '#38BDF8',
    },
  },
  look_around: {
    id: 'look_around',
    label: 'Осматривается вокруг',
    badgeIcon: '👀',
    statusLine: 'Внимательно осматривает разделы и следит, чтобы всё работало чётко',
    priority: 1,
    defaultDurationMs: 4800,
    pose: {
      headRotateZ: -6,
      headTranslateY: -3,
      headScale: 1.02,
      bodyTranslateY: -4,
      bodyRotateY: -8,
      bodyScale: 1.01,
      leftArmPose: 'rest',
      rightArmPose: 'rest',
      eyeStyle: 'look_around',
      mouthStyle: 'smile',
      effectType: 'ambient',
      chestCoreMode: 'calm_blue',
      auraColor: '#0EA5E9',
    },
  },
  greeting: {
    id: 'greeting',
    label: 'Приветствие',
    badgeIcon: '👋',
    statusLine: 'Здравствуйте! Рад видеть вас в проекте «Внучок»!',
    priority: 2,
    defaultDurationMs: 4200,
    pose: {
      headRotateZ: -4,
      headTranslateY: -4,
      headScale: 1.02,
      bodyTranslateY: -6,
      bodyRotateY: 0,
      bodyScale: 1.02,
      leftArmPose: 'rest',
      rightArmPose: 'wave',
      eyeStyle: 'normal',
      mouthStyle: 'big_smile',
      effectType: 'wave_sparkles',
      chestCoreMode: 'pulse_comm',
      auraColor: '#38BDF8',
    },
  },
  wave: {
    id: 'wave',
    label: 'Дружелюбный взмах',
    badgeIcon: '👋',
    statusLine: 'Радостно машет вам рукой и желает хорошего настроения!',
    priority: 2,
    defaultDurationMs: 4500,
    pose: {
      headRotateZ: 3,
      headTranslateY: -6,
      headScale: 1.03,
      bodyTranslateY: -8,
      bodyRotateY: 0,
      bodyScale: 1.03,
      leftArmPose: 'wave',
      rightArmPose: 'wave',
      eyeStyle: 'arc_happy',
      mouthStyle: 'big_smile',
      effectType: 'wave_sparkles',
      chestCoreMode: 'pulse_comm',
      auraColor: '#22D3EE',
    },
  },
  dance: {
    id: 'dance',
    label: 'Лёгкий танец',
    badgeIcon: '🎶',
    statusLine: 'Исполняет плавный голографический танец для бодрости духа!',
    priority: 2,
    defaultDurationMs: 5200,
    pose: {
      headRotateZ: -7,
      headTranslateY: -8,
      headScale: 1.04,
      bodyTranslateY: -10,
      bodyRotateY: 12,
      bodyScale: 1.04,
      leftArmPose: 'dance',
      rightArmPose: 'dance',
      eyeStyle: 'arc_happy',
      mouthStyle: 'big_smile',
      effectType: 'dance_notes',
      chestCoreMode: 'joy_burst',
      auraColor: '#38BDF8',
    },
  },
  heart: {
    id: 'heart',
    label: 'Дарит сердечко',
    badgeIcon: '💖',
    statusLine: 'Передаёт вам тёплое голографическое сердечко и заботу 💙',
    priority: 2,
    defaultDurationMs: 4800,
    pose: {
      headRotateZ: -3,
      headTranslateY: -4,
      headScale: 1.03,
      bodyTranslateY: -5,
      bodyRotateY: 0,
      bodyScale: 1.03,
      leftArmPose: 'heart',
      rightArmPose: 'heart',
      eyeStyle: 'love_eyes',
      mouthStyle: 'big_smile',
      effectType: 'heart_hologram',
      chestCoreMode: 'joy_burst',
      auraColor: '#F472B6',
    },
  },
  jump: {
    id: 'jump',
    label: 'Радостный прыжок',
    badgeIcon: '🚀',
    statusLine: 'Бодро подпрыгивает над парящей платформой!',
    priority: 2,
    defaultDurationMs: 4000,
    pose: {
      headRotateZ: 0,
      headTranslateY: -18,
      headScale: 1.05,
      bodyTranslateY: -24,
      bodyRotateY: 0,
      bodyScale: 1.05,
      leftArmPose: 'raised',
      rightArmPose: 'raised',
      eyeStyle: 'arc_happy',
      mouthStyle: 'big_smile',
      effectType: 'particles',
      chestCoreMode: 'joy_burst',
      auraColor: '#34D399',
    },
  },
  sit: {
    id: 'sit',
    label: 'Отдых на платформе',
    badgeIcon: '🪑',
    statusLine: 'Уютно присел на парящую платформу и внимательно ждёт вашего вопроса',
    priority: 1,
    defaultDurationMs: 5500,
    pose: {
      headRotateZ: 3,
      headTranslateY: 8,
      headScale: 0.99,
      bodyTranslateY: 22,
      bodyRotateY: 0,
      bodyScale: 0.96,
      leftArmPose: 'sit_lap',
      rightArmPose: 'sit_lap',
      eyeStyle: 'normal',
      mouthStyle: 'smile',
      effectType: 'ambient',
      chestCoreMode: 'calm_blue',
      auraColor: '#60A5FA',
    },
  },
  stand: {
    id: 'stand',
    label: 'Готов к работе',
    badgeIcon: '🧍',
    statusLine: 'Плавно поднялся над платформой и готов помогать!',
    priority: 2,
    defaultDurationMs: 3200,
    pose: {
      headRotateZ: 0,
      headTranslateY: -5,
      headScale: 1.02,
      bodyTranslateY: -6,
      bodyRotateY: 0,
      bodyScale: 1.02,
      leftArmPose: 'rest',
      rightArmPose: 'thumb',
      eyeStyle: 'normal',
      mouthStyle: 'big_smile',
      effectType: 'wave_sparkles',
      chestCoreMode: 'calm_blue',
      auraColor: '#38BDF8',
    },
  },
  play: {
    id: 'play',
    label: 'Игра со световой сферой',
    badgeIcon: '🔮',
    statusLine: 'Увлечённо перекатывает парящий световой шарик в руках',
    priority: 2,
    defaultDurationMs: 5200,
    pose: {
      headRotateZ: 6,
      headTranslateY: -4,
      headScale: 1.03,
      bodyTranslateY: -6,
      bodyRotateY: 6,
      bodyScale: 1.02,
      leftArmPose: 'play_orb',
      rightArmPose: 'play_orb',
      eyeStyle: 'curious',
      mouthStyle: 'big_smile',
      effectType: 'energy_orb',
      chestCoreMode: 'joy_burst',
      auraColor: '#22D3EE',
    },
  },
  scan: {
    id: 'scan',
    label: 'Сканирование защиты',
    badgeIcon: '🛡️',
    statusLine: 'Запустил голографическое сканирование безопасности и проверку данных',
    priority: 2,
    defaultDurationMs: 4800,
    pose: {
      headRotateZ: 0,
      headTranslateY: -2,
      headScale: 1.03,
      bodyTranslateY: -3,
      bodyRotateY: 0,
      bodyScale: 1.01,
      leftArmPose: 'rest',
      rightArmPose: 'pointer',
      eyeStyle: 'scan_hud',
      mouthStyle: 'thinking_hmm',
      effectType: 'scan_laser',
      chestCoreMode: 'think_modulate',
      auraColor: '#06B6D4',
    },
  },
  hologram_interaction: {
    id: 'hologram_interaction',
    label: 'Работа с голограммой',
    badgeIcon: '💠',
    statusLine: 'Проверяет голографическую панель подсказок и настраивает быстрый доступ',
    priority: 2,
    defaultDurationMs: 5000,
    pose: {
      headRotateZ: -4,
      headTranslateY: -3,
      headScale: 1.03,
      bodyTranslateY: -4,
      bodyRotateY: 5,
      bodyScale: 1.02,
      leftArmPose: 'rest',
      rightArmPose: 'pointer',
      eyeStyle: 'curious',
      mouthStyle: 'smile',
      effectType: 'hologram',
      chestCoreMode: 'pulse_comm',
      auraColor: '#38BDF8',
    },
  },
  happy: {
    id: 'happy',
    label: 'Радостная улыбка',
    badgeIcon: '😊',
    statusLine: 'Искренне радуется встрече с вами и излучает тёплый свет!',
    priority: 2,
    defaultDurationMs: 4500,
    pose: {
      headRotateZ: 0,
      headTranslateY: -10,
      headScale: 1.04,
      bodyTranslateY: -14,
      bodyRotateY: 0,
      bodyScale: 1.04,
      leftArmPose: 'raised',
      rightArmPose: 'raised',
      eyeStyle: 'arc_happy',
      mouthStyle: 'big_smile',
      effectType: 'particles',
      chestCoreMode: 'joy_burst',
      auraColor: '#22D3EE',
    },
  },
  curious: {
    id: 'curious',
    label: 'Любопытство',
    badgeIcon: '🧐',
    statusLine: 'С интересом изучает экран: «Подсказать вам нужную инструкцию?»',
    priority: 2,
    defaultDurationMs: 4500,
    pose: {
      headRotateZ: 9,
      headTranslateY: -2,
      headScale: 1.03,
      bodyTranslateY: -2,
      bodyRotateY: 8,
      bodyScale: 1,
      leftArmPose: 'rest',
      rightArmPose: 'chin',
      eyeStyle: 'curious',
      mouthStyle: 'curious_o',
      effectType: 'ambient',
      chestCoreMode: 'think_modulate',
      auraColor: '#38BDF8',
    },
  },
  thinking: {
    id: 'thinking',
    label: 'Размышление',
    badgeIcon: '🤔',
    statusLine: 'Подбирает самый понятный пошаговый ответ…',
    priority: 4,
    defaultDurationMs: 4500,
    pose: {
      headRotateZ: -5,
      headTranslateY: -3,
      headScale: 1.02,
      bodyTranslateY: -4,
      bodyRotateY: -6,
      bodyScale: 1,
      leftArmPose: 'rest',
      rightArmPose: 'chin',
      eyeStyle: 'thinking',
      mouthStyle: 'thinking_hmm',
      effectType: 'hologram',
      chestCoreMode: 'think_modulate',
      auraColor: '#38BDF8',
    },
  },
  excited: {
    id: 'excited',
    label: 'Восторг',
    badgeIcon: '⚡',
    statusLine: 'Полон энергии и готов помочь вам разобраться с любой задачей!',
    priority: 3,
    defaultDurationMs: 3600,
    pose: {
      headRotateZ: 0,
      headTranslateY: -16,
      headScale: 1.06,
      bodyTranslateY: -18,
      bodyRotateY: 360,
      bodyScale: 1.05,
      leftArmPose: 'raised',
      rightArmPose: 'raised',
      eyeStyle: 'arc_happy',
      mouthStyle: 'big_smile',
      effectType: 'particles',
      chestCoreMode: 'joy_burst',
      auraColor: '#34D399',
    },
  },
  sleeping: {
    id: 'sleeping',
    label: 'Короткий отдых',
    badgeIcon: '😌',
    statusLine: 'Спокойно отдыхает в тихом режиме и мгновенно откликнется на ваш вопрос',
    priority: 1,
    defaultDurationMs: 5500,
    pose: {
      headRotateZ: 6,
      headTranslateY: 6,
      headScale: 0.98,
      bodyTranslateY: 8,
      bodyRotateY: 0,
      bodyScale: 0.98,
      leftArmPose: 'rest',
      rightArmPose: 'rest',
      eyeStyle: 'sleeping',
      mouthStyle: 'sleeping_calm',
      effectType: 'zzz',
      chestCoreMode: 'calm_blue',
      auraColor: '#60A5FA',
    },
  },
  listening: {
    id: 'listening',
    label: 'Слушает вас',
    badgeIcon: '🎧',
    statusLine: 'Внимательно слушает ваш вопрос — говорите спокойно, без спешки',
    priority: 4,
    defaultDurationMs: null,
    pose: {
      headRotateZ: -3,
      headTranslateY: -4,
      headScale: 1.06,
      bodyTranslateY: -4,
      bodyRotateY: 0,
      bodyScale: 1.04,
      leftArmPose: 'rest',
      rightArmPose: 'rest',
      eyeStyle: 'listening',
      mouthStyle: 'smile',
      effectType: 'sonar',
      chestCoreMode: 'pulse_comm',
      auraColor: '#06B6D4',
    },
  },
  speaking: {
    id: 'speaking',
    label: 'Озвучивает ответ',
    badgeIcon: '🔊',
    statusLine: 'Рассказывает вам решение вслух спокойным и разборчивым голосом',
    priority: 4,
    defaultDurationMs: null,
    pose: {
      headRotateZ: 2,
      headTranslateY: -3,
      headScale: 1.03,
      bodyTranslateY: -4,
      bodyRotateY: 0,
      bodyScale: 1.02,
      leftArmPose: 'rest',
      rightArmPose: 'wave',
      eyeStyle: 'normal',
      mouthStyle: 'speaking_eq',
      effectType: 'sonar',
      chestCoreMode: 'pulse_comm',
      auraColor: '#10B981',
    },
  },
  encouraging: {
    id: 'encouraging',
    label: 'Поддержка',
    badgeIcon: '👍',
    statusLine: 'У вас всё отлично получается! Один спокойный шаг — уже победа!',
    priority: 3,
    defaultDurationMs: 4200,
    pose: {
      headRotateZ: -4,
      headTranslateY: -5,
      headScale: 1.03,
      bodyTranslateY: -6,
      bodyRotateY: 0,
      bodyScale: 1.03,
      leftArmPose: 'rest',
      rightArmPose: 'thumb',
      eyeStyle: 'wink_thumb',
      mouthStyle: 'big_smile',
      effectType: 'particles',
      chestCoreMode: 'joy_burst',
      auraColor: '#10B981',
    },
  },
  surprised: {
    id: 'surprised',
    label: 'Приятное удивление',
    badgeIcon: '😮',
    statusLine: 'Нашел для вас интересную и полезную цифровую подсказку!',
    priority: 2,
    defaultDurationMs: 3800,
    pose: {
      headRotateZ: 0,
      headTranslateY: -8,
      headScale: 1.05,
      bodyTranslateY: -6,
      bodyRotateY: -5,
      bodyScale: 0.97,
      leftArmPose: 'spread',
      rightArmPose: 'spread',
      eyeStyle: 'wide_surprised',
      mouthStyle: 'surprised_o',
      effectType: 'wave_sparkles',
      chestCoreMode: 'joy_burst',
      auraColor: '#38BDF8',
    },
  },
  celebration: {
    id: 'celebration',
    label: 'Радость успеха',
    badgeIcon: '🎉',
    statusLine: 'Гордится вашими успехами в освоении современных технологий! 💙✨',
    priority: 3,
    defaultDurationMs: 4800,
    pose: {
      headRotateZ: 0,
      headTranslateY: -12,
      headScale: 1.05,
      bodyTranslateY: -14,
      bodyRotateY: 0,
      bodyScale: 1.05,
      leftArmPose: 'raised',
      rightArmPose: 'raised',
      eyeStyle: 'arc_happy',
      mouthStyle: 'big_smile',
      effectType: 'confetti',
      chestCoreMode: 'joy_burst',
      auraColor: '#38BDF8',
    },
  },
};

export interface VinniActionMenuItem {
  id: 'greet' | 'dance' | 'heart' | 'play' | 'rest' | 'talk';
  label: string;
  icon: string;
  targetState?: VinniAnimationState;
  bubbleReply: string;
}

export const VINNI_ACTION_MENU_ITEMS: VinniActionMenuItem[] = [
  {
    id: 'greet',
    label: 'Поздороваться',
    icon: '👋',
    targetState: 'wave',
    bubbleReply: 'Здравствуйте! Очень рад вас видеть! Я всегда рядом 💙',
  },
  {
    id: 'dance',
    label: 'Попросить потанцевать',
    icon: '💃',
    targetState: 'dance',
    bubbleReply: 'С удовольствием потанцую для вашего хорошего настроения! ✨🎶',
  },
  {
    id: 'heart',
    label: 'Показать сердечко',
    icon: '💖',
    targetState: 'heart',
    bubbleReply: 'Дарю вам самое тёплое сердечко! Берегите себя! 💖',
  },
  {
    id: 'play',
    label: 'Поиграть',
    icon: '🔮',
    targetState: 'play',
    bubbleReply: 'Посмотрите, какой красивый световой шарик парит в моём мини-мире! 🔮✨',
  },
  {
    id: 'rest',
    label: 'Отдохнуть',
    icon: '🪑',
    targetState: 'sit',
    bubbleReply: 'Присяду на парящую платформу передохнуть. Позовите меня в любой момент! 🪑💙',
  },
  {
    id: 'talk',
    label: 'Поговорить',
    icon: '💬',
    bubbleReply: 'Открываю наш диалог — задайте мне любой вопрос голосом или текстом!',
  },
];

const SECTION_AUTONOMOUS_POOLS: Record<
  VinniSectionContextId,
  { calm: VinniAnimationState[]; normal: VinniAnimationState[] }
> = {
  home: {
    calm: [
      'blink',
      'look_around',
      'wave',
      'curious',
      'heart',
      'hologram_interaction',
      'sit',
      'happy',
    ],
    normal: [
      'blink',
      'look_around',
      'wave',
      'happy',
      'curious',
      'thinking',
      'dance',
      'heart',
      'play',
      'jump',
      'sit',
      'sleeping',
      'surprised',
      'celebration',
      'hologram_interaction',
    ],
  },
  instructions: {
    calm: ['hologram_interaction', 'curious', 'blink', 'look_around', 'encouraging'],
    normal: [
      'hologram_interaction',
      'curious',
      'thinking',
      'encouraging',
      'look_around',
      'blink',
      'happy',
      'wave',
    ],
  },
  news: {
    calm: ['look_around', 'curious', 'blink', 'hologram_interaction'],
    normal: [
      'look_around',
      'curious',
      'hologram_interaction',
      'thinking',
      'blink',
      'surprised',
      'wave',
    ],
  },
  scenarios: {
    calm: ['encouraging', 'hologram_interaction', 'blink', 'happy', 'curious'],
    normal: [
      'encouraging',
      'hologram_interaction',
      'celebration',
      'happy',
      'curious',
      'thinking',
      'wave',
    ],
  },
  scam: {
    calm: ['scan', 'look_around', 'hologram_interaction', 'thinking'],
    normal: ['scan', 'look_around', 'hologram_interaction', 'thinking', 'curious', 'surprised'],
  },
  profile: {
    calm: ['wave', 'heart', 'blink', 'happy', 'sit'],
    normal: ['wave', 'heart', 'happy', 'celebration', 'blink', 'look_around', 'sit'],
  },
  chat: {
    calm: ['blink', 'look_around', 'wave', 'happy'],
    normal: ['blink', 'look_around', 'wave', 'happy', 'encouraging', 'heart'],
  },
  favorites: {
    calm: ['hologram_interaction', 'blink', 'happy', 'encouraging', 'sit'],
    normal: [
      'hologram_interaction',
      'happy',
      'encouraging',
      'celebration',
      'blink',
      'look_around',
      'wave',
    ],
  },
  family: {
    calm: ['heart', 'wave', 'happy', 'blink', 'encouraging'],
    normal: ['heart', 'wave', 'happy', 'celebration', 'dance', 'encouraging', 'blink'],
  },
  settings: {
    calm: ['blink', 'wave', 'happy', 'sit', 'hologram_interaction'],
    normal: ['wave', 'happy', 'hologram_interaction', 'blink', 'encouraging', 'look_around'],
  },
  auth: {
    calm: ['wave', 'greeting', 'blink', 'happy'],
    normal: ['greeting', 'wave', 'happy', 'encouraging', 'heart', 'blink'],
  },
};

/**
 * Autonomous Animation Controller selector:
 * - Called every 15 seconds (AUTONOMOUS_CYCLE_INTERVAL_MS).
 * - Guarantees no immediate repeat and avoids repeating the last 3 animations in `recentHistory`.
 * - Adapts naturally to the current section and intensity ('calm' vs 'normal').
 */
export function pickNextAutonomousAnimation(params: {
  section?: VinniSectionContextId;
  recentHistory: VinniAnimationState[];
  intensity?: 'calm' | 'normal';
  randomValue?: number; // injectable [0, 1) for deterministic testing
}): {
  nextState: VinniAnimationState;
  updatedHistory: VinniAnimationState[];
  platformOffsetX: number;
  durationMs: number;
} {
  const section = params.section || 'home';
  const intensity = params.intensity || 'normal';
  const poolConfig = SECTION_AUTONOMOUS_POOLS[section] || SECTION_AUTONOMOUS_POOLS.home;
  const basePool = intensity === 'calm' ? poolConfig.calm : poolConfig.normal;

  const recentWindow = params.recentHistory.slice(-3);
  const candidates = basePool.filter((st) => !recentWindow.includes(st));
  const effectivePool =
    candidates.length > 0
      ? candidates
      : basePool.filter((st) => st !== params.recentHistory[params.recentHistory.length - 1]);

  const rand =
    typeof params.randomValue === 'number'
      ? Math.max(0, Math.min(0.9999, params.randomValue))
      : Math.random();
  const chosenIndex = Math.floor(rand * effectivePool.length);
  const nextState = effectivePool[chosenIndex] || 'blink';

  const updatedHistory = [...params.recentHistory.slice(-5), nextState];

  let platformOffsetX = 0;
  if (nextState === 'play') platformOffsetX = -18;
  else if (nextState === 'hologram_interaction' || nextState === 'scan') platformOffsetX = 16;
  else if (nextState === 'look_around') platformOffsetX = -10;
  else if (nextState === 'sit') platformOffsetX = 10;

  const durationMs = VINNI_STATE_METADATA[nextState]?.defaultDurationMs ?? 4800;

  return {
    nextState,
    updatedHistory,
    platformOffsetX,
    durationMs,
  };
}

/**
 * Picks the next friendly animation when the user clicks/taps Vinni,
 * guaranteeing that repeated clicks always switch to a different animation.
 */
export function pickNextClickAnimation(
  currentState: VinniAnimationState,
  lastClickIndex: number
): { nextState: VinniAnimationState; nextIndex: number } {
  const count = CLICKABLE_FRIENDLY_STATES.length;
  let nextIndex = (lastClickIndex + 1) % count;
  if (CLICKABLE_FRIENDLY_STATES[nextIndex] === currentState) {
    nextIndex = (nextIndex + 1) % count;
  }
  return {
    nextState: CLICKABLE_FRIENDLY_STATES[nextIndex],
    nextIndex,
  };
}

/**
 * Resolves the highest-priority animation state from assistant context,
 * explicit/autonomous trigger, or ambient lifecycle state.
 */
export function resolveActiveVinniState(params: {
  isSpeaking?: boolean;
  isThinking?: boolean;
  isListening?: boolean;
  triggeredState?: VinniAnimationState | null;
  ambientState?: VinniAnimationState;
  legacyEmotion?: LegacyVinniEmotion;
}): VinniAnimationState {
  // Priority 4: Active assistant states always override autonomous background animations
  if (params.isSpeaking) return 'speaking';
  if (params.isThinking) return 'thinking';
  if (params.isListening) return 'listening';

  // Priority 3 / 2: Triggered state (greeting, autonomous 15s state, or friendly click reaction)
  if (params.triggeredState && VINNI_STATE_METADATA[params.triggeredState]) {
    return params.triggeredState;
  }

  // Legacy emotion compatibility mapping
  if (params.legacyEmotion) {
    if (params.legacyEmotion === 'thinking') return 'thinking';
    if (params.legacyEmotion === 'yay') return 'celebration';
    if (params.legacyEmotion === 'love') return 'heart';
    if (params.legacyEmotion === 'sad') return 'curious';
  }

  // Priority 1: Ambient base state (idle)
  if (params.ambientState && VINNI_STATE_METADATA[params.ambientState]) {
    return params.ambientState;
  }

  return 'idle';
}

/**
 * Computes normalized eye pupil & 3D parallax offsets from pointer coordinates.
 */
export function computePointerTracking(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number }
): {
  pupilX: number;
  pupilY: number;
  tiltX: number;
  tiltY: number;
} {
  if (!rect.width || !rect.height) {
    return { pupilX: 0, pupilY: 0, tiltX: 0, tiltY: 0 };
  }
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height * 0.46;
  const normX = Math.max(-1, Math.min(1, (clientX - cx) / (rect.width / 2)));
  const normY = Math.max(-1, Math.min(1, (clientY - cy) / (rect.height / 2)));

  return {
    pupilX: Number((normX * 6.5).toFixed(2)),
    pupilY: Number((normY * 5.0).toFixed(2)),
    tiltX: Number((-normY * 8.5).toFixed(2)),
    tiltY: Number((normX * 10.5).toFixed(2)),
  };
}

export type TimeOfDayPeriod = 'morning' | 'day' | 'evening' | 'night';

export interface VinniVisitGreetingInfo {
  period: TimeOfDayPeriod;
  periodBadge: string;
  headline: string;
  subline: string;
  bubbleText: string;
  shouldPlayGreetingAnimation: boolean;
  initialState: VinniAnimationState;
}

/**
 * Resolves time-of-day and first-visit vs returning-visit behavior without
 * spamming full greeting animations on every page reload in the same session.
 */
export function getVinniVisitGreeting(params: {
  hour: number;
  isFirstVisit: boolean;
  alreadyGreetedInSession: boolean;
}): VinniVisitGreetingInfo {
  const h = ((params.hour % 24) + 24) % 24;
  let period: TimeOfDayPeriod = 'day';
  let periodBadge = '☀️ Добрый день';
  let timeGreeting = 'Добрый день';

  if (h >= 5 && h < 12) {
    period = 'morning';
    periodBadge = '🌅 Доброе утро';
    timeGreeting = 'Доброе утро';
  } else if (h >= 12 && h < 17) {
    period = 'day';
    periodBadge = '☀️ Добрый день';
    timeGreeting = 'Добрый день';
  } else if (h >= 17 && h < 23) {
    period = 'evening';
    periodBadge = '🌆 Добрый вечер';
    timeGreeting = 'Добрый вечер';
  } else {
    period = 'night';
    periodBadge = '🌙 Спокойной ночи';
    timeGreeting = 'Доброй ночи';
  }

  const shouldPlayGreetingAnimation = !params.alreadyGreetedInSession;

  if (params.isFirstVisit) {
    return {
      period,
      periodBadge: '✨ Первое знакомство • ' + periodBadge,
      headline: 'Здравствуйте! Я Винни 💙',
      subline: 'Ваш цифровой помощник всегда рядом',
      bubbleText: `${timeGreeting}! Рад познакомиться! Я Винни — ваш спокойный цифровой помощник.`,
      shouldPlayGreetingAnimation,
      initialState: shouldPlayGreetingAnimation ? 'wave' : 'idle',
    };
  }

  const periodWishMap: Record<TimeOfDayPeriod, string> = {
    morning: 'Доброе утро! Пусть ваш день пройдёт спокойно, бодро и с улыбкой ☀️💙',
    day: 'Добрый день! Рад снова видеть вас! Подсказать инструкцию или проверить сообщение? 💙',
    evening: 'Добрый вечер! Уютного вам отдыха. Если нужна помощь — я всегда рядом ✨',
    night: 'Доброй ночи! Я работаю в тихом ночном режиме, чтобы не мешать вашему отдыху 🌙💙',
  };

  return {
    period,
    periodBadge,
    headline: 'Здравствуйте! Я Винни 💙',
    subline: 'Ваш цифровой помощник всегда рядом',
    bubbleText: periodWishMap[period],
    shouldPlayGreetingAnimation,
    initialState: shouldPlayGreetingAnimation ? 'greeting' : 'idle',
  };
}

export interface VinniSectionContextBehavior {
  section: VinniSectionContextId;
  badgeText: string;
  title: string;
  statusMessage: string;
  propType: VinniHologramProp;
  recommendedState: VinniAnimationState;
  isWarningAlert: boolean;
}

/**
 * Determines Vinni's contextual role, holographic prop, and animation state
 * for each section of the application based on real application state.
 */
export function getVinniSectionBehavior(params: {
  section: VinniSectionContextId;
  scamRiskLevel?: 'low' | 'medium' | 'high' | 'critical';
  academyCompletedCount?: number;
  academyJustSucceeded?: boolean;
  academyAction?: 'idle' | 'correct' | 'mistake' | 'course_completed';
  instructionSelectedTitle?: string | null;
  instructionJustCompleted?: boolean;
  instructionStepNumber?: number;
  newsCount?: number;
  newsAction?: 'idle' | 'opened' | 'refreshed';
  plannerAction?: 'idle' | 'added' | 'completed' | 'important';
  plannerImportantCount?: number;
  familyAction?: 'idle' | 'invite_created' | 'invite_accepted' | 'item_shared';
  familyLinksCount?: number;
  settingsSaved?: boolean;
  username?: string | null;
}): VinniSectionContextBehavior {
  switch (params.section) {
    case 'instructions':
      if (params.instructionJustCompleted) {
        return {
          section: 'instructions',
          badgeText: '🎉 Инструкция успешно освоена!',
          title: 'Поздравляю! Вы прошли все шаги инструкции! 🌟',
          statusMessage:
            'Отличная работа! Если захотите повторить шаги или задать уточняющий вопрос — я всегда рядом.',
          propType: 'tablet_pointer',
          recommendedState: 'celebration',
          isWarningAlert: false,
        };
      }
      return {
        section: 'instructions',
        badgeText: '📋 Виртуальный гид с планшетом',
        title: params.instructionSelectedTitle
          ? `Помогаю разобрать: «${params.instructionSelectedTitle}»${
              params.instructionStepNumber ? ` (Шаг ${params.instructionStepNumber})` : ''
            }`
          : 'Винни с голографическим планшетом инструкций',
        statusMessage: params.instructionSelectedTitle
          ? 'Идите спокойно от шага к шагу. Если что-то непонятно — нажмите «Спросить Винни»!'
          : 'Выберите нужный сервис или введите запрос — я покажу пошаговую инструкцию с крупными кнопками.',
        propType: 'tablet_pointer',
        recommendedState: params.instructionSelectedTitle
          ? 'encouraging'
          : 'hologram_interaction',
        isWarningAlert: false,
      };

    case 'favorites': {
      if (params.plannerAction === 'completed') {
        return {
          section: 'favorites',
          badgeText: '🎉 Дело выполнено!',
          title: 'Отлично! Вы отметили задачу выполненной! 💙',
          statusMessage:
            'Каждое вовремя выполненное дело дарит спокойствие и порядок. Так держать!',
          propType: 'tablet_pointer',
          recommendedState: 'celebration',
          isWarningAlert: false,
        };
      }
      if (params.plannerAction === 'added') {
        return {
          section: 'favorites',
          badgeText: '📅 Новое напоминание сохранено',
          title: 'Записал ваше напоминание в Умный планировщик! ✨',
          statusMessage:
            'Я бережно сохраню эту дату и вовремя подскажу вам о важном событии.',
          propType: 'tablet_pointer',
          recommendedState: 'happy',
          isWarningAlert: false,
        };
      }
      return {
        section: 'favorites',
        badgeText: '📅 Помощник Умного планировщика',
        title:
          params.plannerImportantCount && params.plannerImportantCount > 0
            ? `Сегодня важных дел в списке: ${params.plannerImportantCount}`
            : 'Винни следит за вашими напоминаниями и избранным',
        statusMessage:
          'Добавляйте напоминания о лекарствах, передаче показаний счётчиков, оплате ЖКХ и записи к врачу — ничего не забудется!',
        propType: 'tablet_pointer',
        recommendedState:
          params.plannerImportantCount && params.plannerImportantCount > 0
            ? 'encouraging'
            : 'hologram_interaction',
        isWarningAlert: false,
      };
    }

    case 'family': {
      if (params.familyAction === 'invite_accepted') {
        return {
          section: 'family',
          badgeText: '💖 Родственник подключён!',
          title: 'Ура! Ваш Семейный круг стал ещё теплее! 🎉',
          statusMessage:
            'Семейная связь успешно установлена. Теперь близкие могут присылать вам полезные памятки и напоминания.',
          propType: 'profile_badge',
          recommendedState: 'heart',
          isWarningAlert: false,
        };
      }
      if (params.familyAction === 'invite_created') {
        return {
          section: 'family',
          badgeText: '🔗 Код приглашения готов',
          title: 'Приглашение создано! Отправьте код близкому человеку 💙',
          statusMessage:
            'Скопируйте код или прямую ссылку и перешлите детям или внукам в мессенджере MAX.',
          propType: 'profile_badge',
          recommendedState: 'wave',
          isWarningAlert: false,
        };
      }
      if (params.familyAction === 'item_shared') {
        return {
          section: 'family',
          badgeText: '📨 Помощь отправлена в семью',
          title: 'Полезная подсказка добавлена в Семейный круг! ✨',
          statusMessage:
            'Ваши близкие сразу увидят отправленную инструкцию или напоминание на своём экране.',
          propType: 'profile_badge',
          recommendedState: 'celebration',
          isWarningAlert: false,
        };
      }
      return {
        section: 'family',
        badgeText: '👨‍👩‍👧‍👦 Хранитель Семейного круга',
        title:
          params.familyLinksCount && params.familyLinksCount > 0
            ? `В вашем Семейном круге близких: ${params.familyLinksCount} 💙`
            : 'Подключите детей и внуков для заботливой дистанционной помощи',
        statusMessage:
          'Родные смогут присылать вам пошаговые инструкции и напоминания, а ваши личные переписки и пароли останутся в полной тайне.',
        propType: 'profile_badge',
        recommendedState: 'heart',
        isWarningAlert: false,
      };
    }

    case 'news':
      if (params.newsAction === 'opened') {
        return {
          section: 'news',
          badgeText: '📰 Разбор новости с Винни',
          title: 'Интересная новость! Хотите, объясню её простыми словами? 💙',
          statusMessage:
            'Нажмите «Объяснить новость с Винни» — я спокойно расскажу суть и подскажу, как это применить на практике.',
          propType: 'newspaper',
          recommendedState: 'encouraging',
          isWarningAlert: false,
        };
      }
      return {
        section: 'news',
        badgeText: '📰 Голографическая сводка новостей',
        title: 'Винни подготовил проверенные новости дня',
        statusMessage:
          params.newsCount && params.newsCount > 0
            ? `В свежей сводке ${params.newsCount} материалов из официальных агентств РИА Новости, ТАСС и РБК без слухов и спама.`
            : 'Показываю только официальные новости из проверенных источников.',
        propType: 'newspaper',
        recommendedState: 'curious',
        isWarningAlert: false,
      };

    case 'scenarios':
      if (params.academyAction === 'course_completed') {
        return {
          section: 'scenarios',
          badgeText: '🏆 Курс Академии завершён!',
          title: 'Блестяще! Вы полностью освоили курс цифровой грамотности! 🎉',
          statusMessage:
            'Горжусь вашими успехами! Ваша новая награда уже сохранена в личном кабинете.',
          propType: 'teacher_pointer',
          recommendedState: 'celebration',
          isWarningAlert: false,
        };
      }
      if (params.academyAction === 'mistake') {
        return {
          section: 'scenarios',
          badgeText: '🤝 Поддержка преподавателя Винни',
          title: 'Ничего страшного! Ошибаться во время учёбы — это нормально 💙',
          statusMessage:
            'Прочитайте мою спокойную подсказку ниже и попробуйте ещё раз. У вас обязательно получится!',
          propType: 'teacher_pointer',
          recommendedState: 'encouraging',
          isWarningAlert: false,
        };
      }
      return {
        section: 'scenarios',
        badgeText: '🎓 Виртуальный преподаватель Академии',
        title:
          params.academyJustSucceeded || params.academyAction === 'correct'
            ? 'Отличная работа! Задание выполнено верно! 🎉'
            : 'Винни — ваш спокойный преподаватель цифровой грамотности',
        statusMessage:
          params.academyJustSucceeded || params.academyAction === 'correct'
            ? 'Поздравляю с успешным ответом! Каждый пройденный урок делает вас увереннее!'
            : `Пройдено уроков: ${params.academyCompletedCount ?? 0}. Выбирайте любой урок и тренируйтесь без спешки!`,
        propType: 'teacher_pointer',
        recommendedState:
          params.academyJustSucceeded || params.academyAction === 'correct'
            ? 'celebration'
            : 'encouraging',
        isWarningAlert: false,
      };

    case 'scam': {
      const isDanger =
        params.scamRiskLevel === 'critical' || params.scamRiskLevel === 'high';
      return {
        section: 'scam',
        badgeText: isDanger
          ? '🚨 ВИЗУАЛЬНОЕ ПРЕДУПРЕЖДЕНИЕ СКАНЕРА'
          : '🛡️ Режим голографического сканирования',
        title: isDanger
          ? 'Внимание! Обнаружены опасные признаки мошенничества!'
          : 'Винни сканирует подозрительные звонки и сообщения',
        statusMessage: isDanger
          ? 'Ни в коем случае не называйте код из СМС и не переводите деньги! Положите трубку и перезвоните близким.'
          : 'Вставьте текст СМС, ссылку или выберите ситуацию ниже — мой сканер мгновенно проверит признаки обмана.',
        propType: 'scam_scanner',
        recommendedState: isDanger ? 'surprised' : 'scan',
        isWarningAlert: isDanger,
      };
    }

    case 'settings':
      return {
        section: 'settings',
        badgeText: params.settingsSaved
          ? '✓ Настройки бережно сохранены'
          : '⚙️ Комфорт и доступность с Винни',
        title: params.settingsSaved
          ? 'Отлично! Новые настройки сразу применены 💙'
          : 'Настройте «Внучок» так, как удобно вашим глазам',
        statusMessage:
          'Вы можете выбрать крупный шрифт, светлую или тёмную тему, скорость озвучивания и частоту моих движений.',
        propType: 'profile_badge',
        recommendedState: params.settingsSaved ? 'happy' : 'greeting',
        isWarningAlert: false,
      };

    case 'auth':
      return {
        section: 'auth',
        badgeText: '🔐 Безопасный вход в «Внучок»',
        title: 'Рад видеть вас! Войдите или создайте личный аккаунт 💙',
        statusMessage:
          'Личный аккаунт позволяет сохранять избранные инструкции, напоминания и прогресс Академии на всех ваших устройствах.',
        propType: 'profile_badge',
        recommendedState: 'wave',
        isWarningAlert: false,
      };

    case 'profile':
      return {
        section: 'profile',
        badgeText: params.settingsSaved
          ? '✓ Изменения сохранены'
          : '👤 Личный кабинет Внучка',
        title: params.username
          ? `Рад видеть вас в личном кабинете, ${params.username}! 💙`
          : 'Добро пожаловать в ваш личный кабинет!',
        statusMessage: params.settingsSaved
          ? 'Ваши персональные настройки обновлены и синхронизированы.'
          : 'Здесь хранятся ваши избранные инструкции, прогресс обучения в Академии и настройки безопасности.',
        propType: 'profile_badge',
        recommendedState: params.settingsSaved ? 'happy' : 'greeting',
        isWarningAlert: false,
      };

    case 'chat':
      return {
        section: 'chat',
        badgeText: '🎧 Интерактивный помощник Винни',
        title: 'Внимательно слушаю и отвечаю по шагам',
        statusMessage: 'Задайте вопрос голосом, текстом или загрузите фотографию экрана.',
        propType: 'none',
        recommendedState: 'listening',
        isWarningAlert: false,
      };

    case 'home':
    default:
      return {
        section: 'home',
        badgeText: '✨ Автономный цифровой компаньон',
        title: 'Здравствуйте! Я Винни 💙',
        statusMessage: 'Ваш цифровой помощник всегда рядом',
        propType: 'energy_orb',
        recommendedState: 'idle',
        isWarningAlert: false,
      };
  }
}
