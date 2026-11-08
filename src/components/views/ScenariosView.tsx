import React, { useState, useEffect, useMemo } from 'react';
import {
  HelpCircle,
  CheckCircle2,
  AlertTriangle,
  PhoneCall,
  Volume2,
  VolumeX,
  Printer,
  GraduationCap,
  ChevronRight,
  MessageSquare,
  Award,
  Sparkles,
  History,
} from 'lucide-react';
import { useSettings } from '../../context/SettingsContext';
import { useAuth } from '../../context/AuthContext';
import { VinniSectionCompanion } from '../VinniMascot';
import {
  ACADEMY_CATEGORIES,
  ACADEMY_LESSONS,
  AcademyCategoryId,
  calculateAcademyProgress,
} from '../../data/academyData';
import { computeUnlockedAchievements } from '../../utils/ecosystem6';
import { LessonHistoryEntry } from '../../types';

interface ScenariosViewProps {
  onAskVinni: (prompt: string) => void;
  onNavigateToInstructions: () => void;
}

interface ScenarioItem {
  id: string;
  icon: string;
  urgency: 'critical' | 'important' | 'everyday';
  title: string;
  shortDesc: string;
  firstRule: string;
  steps: Array<{
    title: string;
    detail: string;
    phone?: string;
  }>;
  vinniPrompt: string;
}

const SCENARIOS: ScenarioItem[] = [
  {
    id: 'scen-scam-call',
    icon: '🚨',
    urgency: 'critical',
    title: 'Что делать, если позвонили из «банка», «полиции» или «Госуслуг» и пугают?',
    shortDesc: 'Звонящий торопит, говорит про «безопасный счёт», «оформление кредита» или просит код из СМС.',
    firstRule: 'Немедленно положите трубку! Настоящие сотрудники банка, полиции и Госуслуг НИКОГДА не просят коды из СМС и не переводят деньги на «безопасные счета».',
    steps: [
      {
        title: 'Шаг 1. Сразу прервите разговор',
        detail: 'Нажмите красную кнопку отбоя вызова. Не спорьте и не объясняйтесь со звонящим — мошенники специально обучены удерживать внимание.',
      },
      {
        title: 'Шаг 2. Не перезванивайте на входящий номер',
        detail: 'Даже если номер похож на настоящий, мошенники могут использовать подмену номера.',
      },
      {
        title: 'Шаг 3. Позвоните близкому человеку или в банк сами',
        detail: 'Переверните свою банковскую карту и наберите короткий номер, напечатанный на её обратной стороне (например, 900 для Сбербанка), либо позвоните родственнику.',
      },
      {
        title: 'Шаг 4. Если вы ничего не называли — ваши деньги в безопасности',
        detail: 'Сам по себе телефонный разговор не даёт мошенникам доступа к счёту, если вы не называли код из СМС и не вводили данные карты.',
      },
    ],
    vinniPrompt: 'Мне только что поступил подозрительный звонок. Подскажи по шагам, как убедиться, что мои счета и Госуслуги в безопасности?',
  },
  {
    id: 'scen-gave-code',
    icon: '🛑',
    urgency: 'critical',
    title: 'Что делать, если я случайно назвал код из СМС или данные карты?',
    shortDesc: 'Вы сообщили код подтверждения, пароль или перевели деньги незнакомцам.',
    firstRule: 'Действуйте без паники, но быстро: каждая минута помогает заблокировать операцию.',
    steps: [
      {
        title: 'Шаг 1. Заблокируйте карту в банке',
        detail: 'Немедленно позвоните на горячую линию вашего банка (Сбербанк — 900, ВТБ — 1000) или откройте приложение банка и нажмите «Заблокировать карту». Сообщите оператору, что данные попали к мошенникам.',
      },
      {
        title: 'Шаг 2. Если код был от Госуслуг — смените пароль или обратитесь в МФЦ',
        detail: 'Зайдите на gosuslugi.ru → Профиль → Безопасность и выйдите со всех устройств. Если войти не получается — возьмите паспорт и СНИЛС и обратитесь в ближайший центр «Мои Документы» (МФЦ).',
        phone: '88001007010',
      },
      {
        title: 'Шаг 3. Обратитесь в полицию',
        detail: 'Позвоните по номеру 102 или 112 и сообщите о факте мошенничества. Сохраните скриншоты переписки, СМС и номера телефонов.',
        phone: '112',
      },
    ],
    vinniPrompt: 'Я случайно сообщил код из СМС постороннему человеку. Что нужно сделать прямо сейчас?',
  },
  {
    id: 'scen-forgot-gosuslugi',
    icon: '🔑',
    urgency: 'important',
    title: 'Что делать, если забыл пароль от Госуслуг или не получается войти?',
    shortDesc: 'Портал пишет «Неверный логин или пароль» или не приходит СМС.',
    firstRule: 'Не пользуйтесь сторонними сайтами-посредниками. Восстанавливайте доступ только на официальном сайте gosuslugi.ru или в официальном приложении.',
    steps: [
      {
        title: 'Шаг 1. Нажмите «Не удаётся войти?» на экране входа',
        detail: 'На странице входа gosuslugi.ru под полем пароля нажмите синюю ссылку «Восстановить пароль».',
      },
      {
        title: 'Шаг 2. Введите номер телефона или СНИЛС',
        detail: 'Укажите номер телефона, к которому привязан ваш профиль, и введите проверочный код из пришедшей СМС.',
      },
      {
        title: 'Шаг 3. Запишите новый пароль в надёжную домашнюю тетрадь',
        detail: 'Храните бумажную запись дома в укромном месте, но не приклеивайте стикер с паролем на сам телефон.',
      },
      {
        title: 'Шаг 4. Если сменился номер телефона — поможет МФЦ',
        detail: 'Если старый номер телефона больше не работает, возьмите паспорт и СНИЛС и подойдите в любой МФЦ «Мои Документы» — сотрудник бесплатно восстановит доступ за 5 минут.',
      },
    ],
    vinniPrompt: 'Помоги мне по шагам восстановить забытый пароль от Госуслуг.',
  },
  {
    id: 'scen-phone-problem',
    icon: '📱',
    urgency: 'everyday',
    title: 'Что делать, если на телефоне пропал звук, интернет или мало памяти?',
    shortDesc: 'Смартфон не звонит, не открывает сайты или пишет «Недостаточно места».',
    firstRule: 'Большинство бытовых сбоев телефона решаются за 2 минуты без похода в платный ремонт.',
    steps: [
      {
        title: 'Шаг 1. Перезагрузите телефон',
        detail: 'Зажмите кнопку включения на боковой грани на 3–5 секунд и выберите «Перезагрузить». Это безопасно и не удаляет ваши фотографии или контакты.',
      },
      {
        title: 'Шаг 2. Проверьте «Режим полёта» (значок самолётика) и «Без звука»',
        detail: 'Проведите пальцем сверху вниз по экрану телефона: убедитесь, что значок «Самолётик» выключен (серый), а значок «Мобильные данные» или «Wi-Fi» включён.',
      },
      {
        title: 'Шаг 3. Прибавьте громкость боковой клавишей',
        detail: 'Нажмите верхнюю часть качельки громкости сбоку телефона несколько раз и проверьте, не включён ли режим «Не беспокоить».',
      },
    ],
    vinniPrompt: 'У меня на телефоне пропал звук или плохо работает интернет. Подскажи по шагам, что проверить?',
  },
  {
    id: 'scen-jkh-bill',
    icon: '🧾',
    urgency: 'everyday',
    title: 'Что делать, если пришла квитанция ЖКХ с непонятной суммой?',
    shortDesc: 'В платёжке сумма больше обычной или пришло письмо о «срочной поверке счётчиков».',
    firstRule: 'Остерегайтесь рекламных листовок в почтовом ящике, похожих на квитанции, с требованием «срочно заменить счётчик»!',
    steps: [
      {
        title: 'Шаг 1. Сверьте реквизиты со старой оплаченной квитанцией',
        detail: 'Сравните ваш лицевой счёт и название управляющей компании (или ЕИРЦ) с прошлой настоящей квитанцией.',
      },
      {
        title: 'Шаг 2. Проверьте дату следующей поверки счётчика в паспорте прибора или на Госуслугах',
        detail: 'Реальный срок поверки указан в квитанции ЕИРЦ и в приложении «Госуслуги Дом». Мошенники часто рассылают фальшивые извещения со штампами.',
      },
      {
        title: 'Шаг 3. Позвоните в свою управляющую компанию или МФЦ',
        detail: 'Наберите телефон диспетчерской или расчётного центра, указанный на вашей прошлой квитанции, и попросите разъяснить начисления.',
      },
    ],
    vinniPrompt: 'Мне пришла квитанция ЖКХ с непонятной суммой. Как проверить, настоящая ли она?',
  },
];

const COMPLETED_LESSONS_STORAGE_KEY = 'vnuchok_academy_completed_v1';
const COMPLETED_QUIZZES_STORAGE_KEY = 'vnuchok_academy_quizzes_v1';
const LESSON_HISTORY_STORAGE_KEY = 'vnuchok_lesson_history_v1';

export const ScenariosView: React.FC<ScenariosViewProps> = ({
  onAskVinni,
  onNavigateToInstructions,
}) => {
  const { playClickSound, speakText, stopSpeaking, isSpeaking } = useSettings();
  const { user, favorites, syncProfile } = useAuth();
  const [activeTab, setActiveTab] = useState<'scenarios' | 'school'>('school');
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(SCENARIOS[0].id);
  const [selectedAcademyCat, setSelectedAcademyCat] = useState<AcademyCategoryId | 'all'>('all');
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [completedLessons, setCompletedLessons] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(COMPLETED_LESSONS_STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });
  const [completedQuizzes, setCompletedQuizzes] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(COMPLETED_QUIZZES_STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });
  const [lessonHistory, setLessonHistory] = useState<LessonHistoryEntry[]>(() => {
    try {
      const saved = localStorage.getItem(LESSON_HISTORY_STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  useEffect(() => {
    if (user && Array.isArray(user.completedLessons) && user.completedLessons.length > 0) {
      setCompletedLessons((prev) => Array.from(new Set([...prev, ...user.completedLessons!])));
    }
    if (user && Array.isArray(user.completedQuizIds) && user.completedQuizIds.length > 0) {
      setCompletedQuizzes((prev) => Array.from(new Set([...prev, ...user.completedQuizIds!])));
    }
    if (user && Array.isArray(user.lessonHistory) && user.lessonHistory.length > 0) {
      setLessonHistory((prev) => (prev.length > 0 ? prev : user.lessonHistory!));
    }
  }, [user?.id]);

  const [justSucceeded, setJustSucceeded] = useState(false);

  const markLessonCompleted = (lessonId: string, passedQuiz = false) => {
    setJustSucceeded(true);
    window.setTimeout(() => setJustSucceeded(false), 4500);

    const lessonObj = ACADEMY_LESSONS.find((l) => l.id === lessonId);
    const nextCompleted = completedLessons.includes(lessonId)
      ? completedLessons
      : [...completedLessons, lessonId];
    const nextQuizzes =
      passedQuiz && !completedQuizzes.includes(lessonId)
        ? [...completedQuizzes, lessonId]
        : completedQuizzes;

    setCompletedLessons(nextCompleted);
    setCompletedQuizzes(nextQuizzes);

    try {
      localStorage.setItem(COMPLETED_LESSONS_STORAGE_KEY, JSON.stringify(nextCompleted));
      localStorage.setItem(COMPLETED_QUIZZES_STORAGE_KEY, JSON.stringify(nextQuizzes));
    } catch {}

    let nextHistory = lessonHistory;
    if (lessonObj && !lessonHistory.some((h) => h.lessonId === lessonId)) {
      const entry: LessonHistoryEntry = {
        lessonId: lessonObj.id,
        title: lessonObj.title,
        categoryId: lessonObj.categoryId,
        completedAt: Date.now(),
        quizPassed: passedQuiz,
      };
      nextHistory = [entry, ...lessonHistory];
      setLessonHistory(nextHistory);
      try {
        localStorage.setItem(LESSON_HISTORY_STORAGE_KEY, JSON.stringify(nextHistory));
      } catch {}
    }

    if (user) {
      syncProfile({
        completedLessons: nextCompleted,
        completedQuizIds: nextQuizzes,
        lessonHistory: nextHistory,
      });
    }
  };

  const progress = useMemo(
    () => calculateAcademyProgress(completedLessons),
    [completedLessons]
  );

  const visibleLessons = useMemo(() => {
    if (selectedAcademyCat === 'all') return ACADEMY_LESSONS;
    return ACADEMY_LESSONS.filter((l) => l.categoryId === selectedAcademyCat);
  }, [selectedAcademyCat]);

  const activeScenario = SCENARIOS.find((s) => s.id === selectedScenarioId) || SCENARIOS[0];

  const handleReadScenario = (scen: ScenarioItem) => {
    playClickSound();
    if (isSpeaking) {
      stopSpeaking();
      return;
    }
    const stepsText = scen.steps.map((s) => `${s.title}. ${s.detail}`).join(' ');
    speakText(`${scen.title}. Главное правило: ${scen.firstRule}. ${stepsText}`);
  };

  // Real Achievements computed strictly from actual user activity
  const realAchievements = useMemo(() => {
    let readIds: string[] = [];
    let visitedVinniChat = false;
    let scamChecksCount = 0;
    let plannerCompletedCount = 0;

    try {
      const readRaw = localStorage.getItem('vnuchok_read_instructions_v1');
      if (readRaw) {
        const parsed = JSON.parse(readRaw);
        if (Array.isArray(parsed)) readIds = parsed;
      }
      visitedVinniChat =
        localStorage.getItem('vnuchok_visited_vinni_chat_v1') === 'true' ||
        Boolean(user?.visitedVinniChat);
      scamChecksCount = Number(localStorage.getItem('vnuchok_scam_checks_count_v1') || '0');
      const remRaw = localStorage.getItem('vnuchok_reminders_v1');
      if (remRaw) {
        const parsedRems = JSON.parse(remRaw);
        if (Array.isArray(parsedRems)) {
          plannerCompletedCount = parsedRems.filter((r: any) => r && r.completed).length;
        }
      }
    } catch {}

    const combinedReadIds = Array.from(
      new Set([...readIds, ...(user?.readInstructionIds || [])])
    );

    return computeUnlockedAchievements({
      visitedVinniChat,
      completedLessonIds: completedLessons,
      readInstructionIds: combinedReadIds,
      completedQuizIds: completedQuizzes,
      scamChecksCount: Math.max(scamChecksCount, user?.scamChecksCount || 0),
      plannerCompletedCount,
    });
  }, [completedLessons, completedQuizzes, favorites.length, user]);

  return (
    <div className="space-y-6 animate-in fade-in pb-14">
      {/* Next Gen Educational Platform Hero Header */}
      <div className="relative overflow-hidden p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-[#06132E] via-[#0A214C] to-[#0284C7] text-white border border-sky-400/40 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:border-none">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-20 w-72 h-72 rounded-full bg-sky-300/20 blur-3xl"
        />
        <div className="relative z-10 flex items-start sm:items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-white/15 backdrop-blur-md border border-sky-300/40 flex items-center justify-center text-3xl flex-shrink-0 shadow-sm">
            🎓
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-400/20 border border-sky-300/35 text-sky-100 text-xs font-extrabold mb-2">
              <Sparkles className="w-3.5 h-3.5 text-sky-300" />
              <span>Образовательная платформа «Внучок 6.0»</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
              Академия цифровой грамотности
            </h1>
            <p className="text-sm sm:text-base text-sky-100 mt-1 max-w-2xl">
              {ACADEMY_CATEGORIES.length} интерактивных курсов, наглядная шкала прогресса, мини-тесты самопроверки, история занятий, честные достижения и сценарии «Что делать, если…».
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            playClickSound();
            window.print();
          }}
          className="relative z-10 px-4 py-2.5 rounded-2xl bg-white text-[#06132E] hover:bg-sky-50 font-black text-xs sm:text-sm flex items-center gap-2 w-fit cursor-pointer shadow-sm print:hidden"
        >
          <Printer className="w-4 h-4 text-sky-600" />
          <span>🖨️ Распечатать памятку</span>
        </button>
      </div>

      {/* Contextual Vinni 3.0 Virtual Teacher Companion */}
      <div className="print:hidden">
        <VinniSectionCompanion
          section="scenarios"
          academyCompletedCount={completedLessons.length}
          academyJustSucceeded={justSucceeded}
          onAskVinni={onAskVinni}
        />
      </div>

      {/* Mode Switcher Tabs */}
      <div className="flex flex-wrap gap-2 print:hidden">
        <button
          type="button"
          onClick={() => {
            playClickSound();
            setActiveTab('school');
          }}
          className={`px-5 py-3 rounded-2xl font-black text-sm sm:text-base flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'school'
              ? 'bg-[#06132E] text-white dark:bg-sky-500 dark:text-slate-950 shadow-md'
              : 'bg-white dark:bg-[#0B1936] border border-sky-200 dark:border-sky-800 text-slate-700 dark:text-slate-300'
          }`}
        >
          <GraduationCap className="w-5 h-5" />
          <span>Курсы и уроки Академии ({ACADEMY_LESSONS.length})</span>
        </button>

        <button
          type="button"
          onClick={() => {
            playClickSound();
            setActiveTab('scenarios');
          }}
          className={`px-5 py-3 rounded-2xl font-black text-sm sm:text-base flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'scenarios'
              ? 'bg-[#0284C7] text-white shadow-md'
              : 'bg-white dark:bg-[#0B1936] border border-sky-200 dark:border-sky-800 text-slate-700 dark:text-slate-300'
          }`}
        >
          <HelpCircle className="w-5 h-5" />
          <span>Сценарии «Что делать, если…» ({SCENARIOS.length})</span>
        </button>
      </div>

      {/* TAB 1: DIGITAL LITERACY ACADEMY ("АКАДЕМИЯ ЦИФРОВОЙ ГРАМОТНОСТИ") */}
      {activeTab === 'school' && (
        <div className="space-y-6">
          {/* Progress Visualization & Achievements Dashboard */}
          <div className="p-5 sm:p-7 rounded-3xl bg-white dark:bg-[#0B1936] border-2 border-sky-200 dark:border-sky-800 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-sky-800 dark:text-sky-200 bg-[#F0F7FF] dark:bg-[#10254F] border border-sky-200 dark:border-sky-700 px-3 py-1 rounded-full mb-2">
                  <Award className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  <span>Реальный прогресс обучения</span>
                </div>
                <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
                  Ваш статус: {progress.level}
                </h2>
                <p className="text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300 mt-1">
                  Завершено уроков: {progress.completedCount} из {progress.totalCount} ({progress.percent}%) • Ступени: Начинающий → Уверенный пользователь → Продвинутый пользователь
                </p>
              </div>

              <div className="px-4 py-3 rounded-2xl bg-[#F0F7FF] dark:bg-[#10254F] border border-sky-200 dark:border-sky-800 text-center shrink-0">
                <div className="text-3xl font-black text-[#06132E] dark:text-sky-300">
                  {progress.percent}%
                </div>
                <div className="text-[11px] font-extrabold text-slate-500 dark:text-slate-300">
                  общий прогресс
                </div>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="w-full h-4 rounded-full bg-[#F0F7FF] dark:bg-[#061126] overflow-hidden border border-sky-200 dark:border-sky-800">
              <div
                className="h-full bg-gradient-to-r from-[#06132E] via-[#0284C7] to-[#38BDF8] transition-all duration-300"
                style={{ width: `${Math.max(4, progress.percent)}%` }}
              />
            </div>

            {/* Real Achievements Grid (7 Honest Achievements) */}
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  🏅 Ваши реальные достижения в экосистеме «Внучок» ({realAchievements.filter((a) => a.unlocked).length} из {realAchievements.length}):
                </div>
                <span className="text-[11px] font-bold text-slate-500">
                  Награды выдаются только за выполненные действия
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {realAchievements.map((ach) => (
                  <div
                    key={ach.id}
                    className={`p-3.5 rounded-2xl border flex flex-col justify-between gap-2 transition-all ${
                      ach.unlocked
                        ? 'bg-[#F0F7FF] dark:bg-sky-950/60 border-sky-400 dark:border-sky-600 shadow-2xs'
                        : 'bg-slate-50/80 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-80'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <span className="text-2xl shrink-0">{ach.icon}</span>
                      <div>
                        <div className="font-black text-xs sm:text-sm text-slate-900 dark:text-white leading-tight">
                          {ach.title}
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-snug">
                          {ach.description}
                        </p>
                      </div>
                    </div>
                    <div
                      className={`text-[11px] font-black px-2.5 py-1 rounded-lg w-fit ${
                        ach.unlocked
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {ach.unlocked
                        ? 'Достижение открыто ✓'
                        : `Прогресс: ${ach.progressCurrent} из ${ach.progressTarget}`}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Personal Recommendation */}
            {progress.recommendedNext && (
              <div className="p-3.5 rounded-2xl bg-[#F0F7FF] dark:bg-[#10254F]/70 border border-sky-200 dark:border-sky-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200">
                  <Sparkles className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span>
                    Следующий рекомендованный урок:{' '}
                    <strong>«{progress.recommendedNext.title}»</strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setSelectedAcademyCat(progress.recommendedNext!.categoryId);
                  }}
                  className="px-4 py-2 rounded-xl bg-[#06132E] dark:bg-sky-500 text-white dark:text-slate-950 text-xs font-black shrink-0 cursor-pointer"
                >
                  Открыть курс →
                </button>
              </div>
            )}

            {/* Lesson History ("История занятий") */}
            {lessonHistory.length > 0 && (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-black uppercase text-slate-600 dark:text-slate-300">
                  <History className="w-4 h-4 text-emerald-600" />
                  <span>История ваших занятий ({lessonHistory.length}):</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {lessonHistory.slice(0, 6).map((h, idx) => (
                    <div
                      key={`${h.lessonId}_${idx}`}
                      className="p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-bold text-slate-800 dark:text-slate-200 truncate">
                        ✓ {h.title}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-400 shrink-0">
                        {new Date(h.completedAt).toLocaleDateString('ru-RU')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 10 Course Cards Grid with Per-Course Progress */}
          <div className="space-y-3 print:hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Карточки курсов ({ACADEMY_CATEGORIES.length} учебных направлений):
              </span>
              {selectedAcademyCat !== 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setSelectedAcademyCat('all');
                  }}
                  className="text-xs font-extrabold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Показать все {ACADEMY_CATEGORIES.length} курсов ({ACADEMY_LESSONS.length} уроков)
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {ACADEMY_CATEGORIES.map((cat) => {
                const active = selectedAcademyCat === cat.id;
                const catLessons = ACADEMY_LESSONS.filter((l) => l.categoryId === cat.id);
                const catDone = catLessons.filter((l) => completedLessons.includes(l.id)).length;
                const catPercent =
                  catLessons.length > 0 ? Math.round((catDone / catLessons.length) * 100) : 0;

                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      playClickSound();
                      setSelectedAcademyCat(active ? 'all' : cat.id);
                    }}
                    className={`p-4 rounded-2xl text-left border-2 transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                      active
                        ? 'bg-[#06132E] text-white border-[#0284C7] shadow-md'
                        : 'bg-white dark:bg-[#0B1936] text-slate-900 dark:text-white border-sky-200/80 dark:border-sky-800/70 hover:border-sky-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-2xl">{cat.icon}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-black ${
                          active
                            ? 'bg-sky-400/20 text-sky-200'
                            : 'bg-[#F0F7FF] dark:bg-[#10254F] text-sky-700 dark:text-sky-300'
                        }`}
                      >
                        {catDone}/{catLessons.length} уроков
                      </span>
                    </div>
                    <div className="font-black text-sm leading-snug">{cat.title}</div>
                    <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-sky-500 transition-all"
                        style={{ width: `${Math.max(catDone > 0 ? 15 : 0, catPercent)}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lessons List */}
          <div className="space-y-5">
            {visibleLessons.map((lesson) => {
              const selectedOptionIdx = quizAnswers[lesson.id];
              const chosenOption =
                selectedOptionIdx !== undefined ? lesson.quiz.options[selectedOptionIdx] : null;
              const isDone = completedLessons.includes(lesson.id);
              const catInfo = ACADEMY_CATEGORIES.find((c) => c.id === lesson.categoryId);

              return (
                <div
                  key={lesson.id}
                  className="p-6 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 shadow-sm space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-black uppercase">
                      {catInfo?.icon || '🎓'} {catInfo?.title} • {lesson.duration} • Уровень: {lesson.level}
                    </span>
                    {isDone ? (
                      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-600 text-white text-xs font-black">
                        <Award className="w-4 h-4" /> Урок пройден!
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          playClickSound();
                          markLessonCompleted(lesson.id, false);
                        }}
                        className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        Отметить урок пройденным ✓
                      </button>
                    )}
                  </div>

                  <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
                    {lesson.title}
                  </h2>
                  <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300">
                    {lesson.summary}
                  </p>

                  {/* Key Rules */}
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2">
                    <span className="font-extrabold text-xs uppercase tracking-wider text-slate-500 block">
                      Главные правила урока:
                    </span>
                    <ul className="space-y-1.5 text-sm sm:text-base font-medium text-slate-800 dark:text-slate-200">
                      {lesson.keyRules.map((rule, rIdx) => (
                        <li key={rIdx} className="flex items-start gap-2">
                          <span className="text-emerald-600 font-black">✓</span>
                          <span>{rule}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Step-by-Step Practical Task */}
                  <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 space-y-2">
                    <span className="font-extrabold text-xs uppercase tracking-wider text-amber-800 dark:text-amber-300 block">
                      🛠️ Пошаговое практическое задание: {lesson.stepByStepTask.title}
                    </span>
                    <ol className="list-decimal pl-5 space-y-1 text-sm text-slate-800 dark:text-slate-200 font-medium">
                      {lesson.stepByStepTask.steps.map((step, sIdx) => (
                        <li key={sIdx}>{step}</li>
                      ))}
                    </ol>
                  </div>

                  {/* Interactive Self-Check Quiz */}
                  <div className="p-5 rounded-2xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 space-y-3 print:hidden">
                    <div className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-slate-100">
                      🧩 Тест для проверки знаний:
                    </div>
                    <p className="text-sm sm:text-base font-semibold text-slate-800 dark:text-slate-200">
                      {lesson.quiz.question}
                    </p>

                    <div className="space-y-2">
                      {lesson.quiz.options.map((opt, oIdx) => {
                        const isPicked = selectedOptionIdx === oIdx;
                        return (
                          <button
                            key={oIdx}
                            type="button"
                            onClick={() => {
                              playClickSound();
                              setQuizAnswers((prev) => ({ ...prev, [lesson.id]: oIdx }));
                              if (opt.isCorrect) {
                                markLessonCompleted(lesson.id, true);
                              }
                            }}
                            className={`w-full p-3.5 rounded-xl text-left font-bold text-sm border-2 transition-all cursor-pointer ${
                              isPicked
                                ? opt.isCorrect
                                  ? 'bg-emerald-100 dark:bg-emerald-950/70 border-emerald-500 text-emerald-950 dark:text-emerald-100'
                                  : 'bg-amber-100 dark:bg-amber-950/70 border-amber-500 text-amber-950 dark:text-amber-100'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-sky-400 text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {opt.text}
                          </button>
                        );
                      })}
                    </div>

                    {chosenOption && (
                      <div
                        className={`p-3.5 rounded-xl text-xs sm:text-sm font-bold ${
                          chosenOption.isCorrect
                            ? 'bg-emerald-600 text-white'
                            : 'bg-amber-600 text-white'
                        }`}
                      >
                        {chosenOption.explanation}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: INTERACTIVE SCENARIOS ("ЧТО ДЕЛАТЬ, ЕСЛИ...") */}
      {activeTab === 'scenarios' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Scenario Selector List */}
          <div className="lg:col-span-5 space-y-2.5 print:hidden">
            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500 px-1 block">
              Выберите вашу ситуацию:
            </span>
            {SCENARIOS.map((scen) => {
              const isSelected = scen.id === activeScenario.id;
              return (
                <button
                  key={scen.id}
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setSelectedScenarioId(scen.id);
                  }}
                  className={`w-full p-4 rounded-2xl text-left border-2 transition-all flex items-start gap-3 cursor-pointer ${
                    isSelected
                      ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-500 shadow-sm'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-sky-300'
                  }`}
                >
                  <span className="text-2xl flex-shrink-0 mt-0.5">{scen.icon}</span>
                  <div className="flex-1">
                    <div className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-slate-100 leading-snug">
                      {scen.title}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                      {scen.shortDesc}
                    </p>
                  </div>
                  <ChevronRight className={`w-5 h-5 flex-shrink-0 mt-1 ${isSelected ? 'text-sky-600' : 'text-slate-400'}`} />
                </button>
              );
            })}
          </div>

          {/* Active Scenario Step-by-Step Card */}
          <div className="lg:col-span-7">
            <div className="p-6 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 shadow-md space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider ${
                    activeScenario.urgency === 'critical'
                      ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  }`}
                >
                  {activeScenario.urgency === 'critical' ? '🚨 Экстренная памятка' : '✅ Спокойный разбор по шагам'}
                </span>

                <button
                  type="button"
                  onClick={() => handleReadScenario(activeScenario)}
                  className="px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-extrabold text-xs flex items-center gap-1.5 cursor-pointer print:hidden"
                >
                  {isSpeaking ? (
                    <>
                      <VolumeX className="w-4 h-4" /> Остановить озвучку
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4" /> Озвучить план действий
                    </>
                  )}
                </button>
              </div>

              <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100 leading-snug">
                {activeScenario.icon} {activeScenario.title}
              </h2>

              {/* Golden First Rule */}
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border-2 border-amber-300 dark:border-amber-800 flex items-start gap-3">
                <AlertTriangle className="w-6 h-6 text-amber-600 flex-shrink-0 mt-0.5" />
                <div>
                  <span className="font-black text-xs uppercase tracking-wider text-amber-800 dark:text-amber-300 block">
                    Главное правило прямо сейчас:
                  </span>
                  <p className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 mt-0.5">
                    {activeScenario.firstRule}
                  </p>
                </div>
              </div>

              {/* Numbered Action Steps */}
              <div className="space-y-3">
                {activeScenario.steps.map((st, idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2"
                  >
                    <h3 className="font-black text-base sm:text-lg text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                      <span>{st.title}</span>
                    </h3>
                    <p className="text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed">
                      {st.detail}
                    </p>
                    {st.phone && (
                      <a
                        href={`tel:${st.phone}`}
                        onClick={playClickSound}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-xs sm:text-sm shadow-2xs print:hidden"
                      >
                        <PhoneCall className="w-4 h-4" />
                        <span>Позвонить {st.phone}</span>
                      </a>
                    )}
                  </div>
                ))}
              </div>

              {/* Ask Vinni or Open Catalog */}
              <div className="pt-2 flex flex-col sm:flex-row gap-3 print:hidden">
                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    onAskVinni(activeScenario.vinniPrompt);
                  }}
                  className="flex-1 py-3.5 px-5 rounded-2xl bg-lime-400 hover:bg-lime-500 text-slate-950 font-black text-sm sm:text-base flex items-center justify-center gap-2 shadow-md cursor-pointer"
                >
                  <MessageSquare className="w-5 h-5" />
                  <span>Разобрать мою ситуацию с Винни</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    onNavigateToInstructions();
                  }}
                  className="py-3.5 px-5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-800 dark:text-slate-200 font-bold text-sm cursor-pointer"
                >
                  Все инструкции →
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
