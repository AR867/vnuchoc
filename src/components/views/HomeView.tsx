import React, { useState, useEffect, useMemo } from 'react';
import {
  Search,
  MessageSquare,
  BookOpen,
  CheckCircle2,
  PhoneCall,
  ArrowRight,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Zap,
  GraduationCap,
  Users,
  Bell,
  Landmark,
  Lightbulb,
  ShieldCheck,
  Calendar,
  Clock,
  Star,
  Newspaper,
  Heart,
} from 'lucide-react';
import { ViewType, Instruction, ReminderItem, NewsItem } from '../../types';
import { VinniMascot } from '../VinniMascot';
import { api } from '../../services/api';
import {
  getVinniVisitGreeting,
  VinniAnimationState,
} from '../../utils/vinniAnimationEngine';
import {
  AnimatedBookIcon,
  AnimatedChatIcon,
  AnimatedShieldIcon,
  AnimatedNewsIcon,
  AnimatedPhoneIcon,
  AnimatedHeartIcon,
} from '../AnimatedSectionIcons';
import { useSettings } from '../../context/SettingsContext';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { FavoriteContactsWidget } from '../FavoriteContactsWidget';
import { HealthDiaryWidget } from '../HealthDiaryWidget';
import { SmartPersonalDashboard } from '../SmartPersonalDashboard';
import { ALL_INSTRUCTIONS } from '../../data/instructions';
import {
  RUSSIAN_CITIES_COORDS,
  getTipOfTheDay,
} from '../../utils/vnuchok10';
import { Video, Eye, Smile, Compass } from 'lucide-react';

interface HomeViewProps {
  onNavigate: (view: ViewType) => void;
  onSelectInstruction: (instruction: Instruction) => void;
  onOpenEmergency: () => void;
  onSearchQuery: (query: string) => void;
  onAskVinni?: (prompt: string) => void;
  onOpenMiniWorld?: () => void;
  onOpenUniversalSearch?: () => void;
  onOpenOnboardingTour?: (tab?: 'tour' | 'emotions') => void;
}

const VISIT_STORAGE_KEY = 'vnuchok_vinni_visited_v4';
const SESSION_GREET_KEY = 'vnuchok_vinni_session_greeted_v4';

export const HomeView: React.FC<HomeViewProps> = ({
  onNavigate,
  onSelectInstruction,
  onOpenEmergency,
  onSearchQuery,
  onAskVinni,
  onOpenMiniWorld,
  onOpenUniversalSearch,
  onOpenOnboardingTour,
}) => {
  const { playClickSound, settings, updateSettings, toggleComfortableMode } = useSettings();
  const [searchInput, setSearchInput] = useState('');
  const [weatherInfo, setWeatherInfo] = useState<{
    cityId: string;
    cityName: string;
    temperatureC: number;
    windSpeedKmh: number;
    description: string;
    icon: string;
    fetchedAt: number;
  } | null>(null);
  const dailyTip = useMemo(() => getTipOfTheDay(), []);

  // Determine first-visit vs returning-visit and time-of-day greeting once on mount
  const visitGreeting = useMemo(() => {
    let isFirst = true;
    let alreadyGreeted = false;
    try {
      isFirst = !localStorage.getItem(VISIT_STORAGE_KEY);
      alreadyGreeted = sessionStorage.getItem(SESSION_GREET_KEY) === '1';
    } catch {}
    const hour = new Date().getHours();
    return getVinniVisitGreeting({
      hour,
      isFirstVisit: isFirst,
      alreadyGreetedInSession: alreadyGreeted,
    });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(VISIT_STORAGE_KEY, '1');
      sessionStorage.setItem(SESSION_GREET_KEY, '1');
    } catch {}
  }, []);

  const [bubbleText, setBubbleText] = useState(visitGreeting.bubbleText);
  const [nextReminder, setNextReminder] = useState<{ title: string; time: string }>({
    title: 'Позвонить дочери',
    time: '14:00',
  });
  const [featuredNews, setFeaturedNews] = useState<NewsItem>({
    id: 'home-news-1',
    title: 'Госуслуги: новые возможности для пенсионеров',
    src: 'ТАСС',
    date: '24 апреля 2025',
    timestamp: Date.now(),
    cat: 'Общество',
    desc: 'На портале Госуслуг появились новые пошаговые сервисы для оформления справок и льгот без личного визита.',
    url: 'https://www.gosuslugi.ru',
  });

  const todayFormattedRu = useMemo(() => {
    try {
      return new Date().toLocaleDateString('ru-RU', {
        day: 'numeric',
        month: 'long',
      });
    } catch {
      return '25 апреля';
    }
  }, []);

  useEffect(() => {
    try {
      const rawRem = localStorage.getItem('vnuchok_reminders_v1');
      if (rawRem) {
        const parsed: ReminderItem[] = JSON.parse(rawRem);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const active = parsed.find((r) => !r.completed) || parsed[0];
          if (active && active.title) {
            setNextReminder({
              title: active.title,
              time: active.time || '14:00',
            });
          }
        }
      }
    } catch {}

    api
      .fetchNews()
      .then((res) => {
        if (res.items && res.items.length > 0) {
          setFeaturedNews(res.items[0]);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const city = settings.weatherCityId || 'moscow';
    api
      .fetchWeather(city)
      .then((res) => {
        if (res.weather) {
          setWeatherInfo(res.weather);
        }
      })
      .catch(() => {});
  }, [settings.weatherCityId]);

  const vinniPhrases = [
    visitGreeting.bubbleText,
    'Привет! Я Винни, ваш цифровой помощник всегда рядом 💙',
    'Спросите меня о чём угодно — отвечу простыми словами по шагам!',
    'Не спешите: один спокойный шаг — это уже победа!',
    'Помогу с Госуслугами, телефоном, банками и защитой от обмана',
    'Внучок всегда рядом, когда нужна подсказка 💙',
  ];

  const handleVinniClick = (_state?: VinniAnimationState, customReply?: string) => {
    if (customReply) {
      setBubbleText(customReply);
      return;
    }
    const next = vinniPhrases[(vinniPhrases.indexOf(bubbleText) + 1) % vinniPhrases.length];
    setBubbleText(next);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchInput.trim()) {
      playClickSound();
      onSearchQuery(searchInput.trim());
      onNavigate('instructions');
    }
  };

  const handleAskVinniSubmit = () => {
    const q = searchInput.trim();
    playClickSound();
    if (q && onAskVinni) {
      onAskVinni(q);
    } else {
      onNavigate('chat');
    }
  };

  const openPopularInstruction = (queryTitle: string) => {
    playClickSound();
    const found = ALL_INSTRUCTIONS.find(
      (item) =>
        item.title.toLowerCase().includes(queryTitle.toLowerCase()) ||
        (item.serviceId && item.serviceId.toLowerCase().includes(queryTitle.toLowerCase()))
    );
    if (found) {
      onSelectInstruction(found);
    } else {
      onSearchQuery(queryTitle);
      onNavigate('instructions');
    }
  };

  const todayChips = [
    'Как пользоваться смартфоном?',
    'Как защититься от мошенников?',
    'Как пользоваться Госуслугами?',
    'Как установить приложение?',
    'Как оплатить коммунальные услуги?',
    'Как отправить фотографию?',
  ];

  const quickDemandedFunctions = [
    {
      label: 'Запись к врачу (Госуслуги)',
      badge: 'Госуслуги',
      icon: '🏥',
      action: () => openPopularInstruction('врач'),
    },
    {
      label: 'Настройка мессенджера MAX',
      badge: 'Связь',
      icon: '💬',
      action: () => openPopularInstruction('MAX'),
    },
    {
      label: 'Оплата ЖКХ без комиссии',
      badge: 'Платежи',
      icon: '🏠',
      action: () => openPopularInstruction('ЖКХ'),
    },
    {
      label: 'Сканер подозрительных СМС',
      badge: 'Безопасность',
      icon: '🛡️',
      action: () => {
        playClickSound();
        onNavigate('scam');
      },
    },
    {
      label: 'Записать давление и пульс',
      badge: 'Здоровье',
      icon: '❤️',
      action: () => {
        playClickSound();
        onNavigate('health');
      },
    },
    {
      label: 'Экстренные телефоны 112',
      badge: 'Справочник',
      icon: '📞',
      action: () => {
        playClickSound();
        onNavigate('phones');
      },
    },
  ];

  const isHoliday = settings.holidayTheme !== false;

  return (
    <div className="space-y-4 sm:space-y-7 animate-in fade-in pb-12">
      {/* Removable December 2026 New Year Festive Layer (Desktop top, Mobile compact below signature cards) */}
      {isHoliday && (
        <div
          aria-label="Новогоднее поздравление Внучка"
          className="hidden sm:flex p-4 sm:px-6 sm:py-4 rounded-2xl bg-gradient-to-r from-[#06132E] via-[#0B2559] to-[#0284C7] text-white border border-sky-400/35 shadow-md flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <span className="text-2xl sm:text-3xl flex-shrink-0">🎄</span>
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                <span>❄️ Декабрьское обновление 2026 • Внучок 8.0 Next Gen</span>
              </div>
              <p className="text-sm sm:text-base font-bold text-sky-50 leading-snug">
                С наступающим Новым годом! В библиотеке 128 пошаговых инструкций по 134 сервисам, умная защита от мошенников и живой цифровой компаньон Винни.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              playClickSound();
              updateSettings({ holidayTheme: false });
            }}
            className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-sky-100 border border-white/20 flex-shrink-0 cursor-pointer transition-colors"
            title="Отключить новогоднее оформление"
          >
            Скрыть ❄️
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VINNUCHOK 8.0 SIGNATURE HERO STAGE (MOBILE + DESKTOP)                 */}
      {/* ===================================================================== */}
      <section
        aria-label="Главный экран с помощником Винни"
        className="relative rounded-3xl bg-gradient-to-b from-[#1E4F91] via-[#2B6CB0] to-[#DCEBFF] dark:from-[#06132E] dark:via-[#0B224E] dark:to-[#0F316E] border border-sky-300/60 dark:border-sky-500/40 shadow-[0_14px_38px_rgba(2,132,199,0.2)] overflow-hidden p-3 sm:p-7 lg:p-9"
      >
        {/* Ambient Volumetric Lighting & Floating Glowing Hearts */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -left-16 w-72 h-72 rounded-full bg-sky-300/30 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-20 -right-16 w-80 h-80 rounded-full bg-blue-400/25 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-2.5 right-4 text-sky-200/80 animate-pulse"
        >
          <Heart className="w-5 h-5 sm:w-6 sm:h-6 fill-sky-300/50 drop-shadow-[0_0_10px_rgba(56,189,248,0.85)]" />
        </div>

        <div className="relative z-10 space-y-2.5 sm:space-y-6">
          {/* Top Row: 3D Vinni on Left + Signature Speech Bubble on Right */}
          <div className="grid grid-cols-12 gap-2.5 sm:gap-6 items-center">
            {/* Left Column: Living 3D Vinni Mascot */}
            <div className="col-span-5 sm:col-span-5 lg:col-span-5 flex flex-col items-center justify-center">
              <div className="w-full max-w-[140px] sm:max-w-[250px] lg:max-w-[290px] flex items-center justify-center">
                <VinniMascot
                  size="hero"
                  sectionContext="home"
                  emotion="happy"
                  showBubble={false}
                  showMiniWorld={true}
                  showStatusCard={false}
                  autoGreetOnMount={visitGreeting.shouldPlayGreetingAnimation}
                  initialGreetingState={visitGreeting.initialState}
                  onClick={handleVinniClick}
                />
              </div>
            </div>

            {/* Right Column: Glassmorphic Speech Bubble + Context Badges */}
            <div className="col-span-7 sm:col-span-7 lg:col-span-7 space-y-2 sm:space-y-4">
              <div className="hidden sm:flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 backdrop-blur-md border border-white/30 text-white text-xs font-extrabold">
                  <span className="w-2 h-2 rounded-full bg-emerald-300 animate-pulse" />
                  <span>Внучок 8.0 • Живой 3D-компаньон</span>
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 border border-white/25 text-sky-50 text-xs font-bold">
                  <span>{visitGreeting.periodBadge}</span>
                </span>
              </div>

              {/* Signature Frosted Speech Bubble matching Reference Mockup */}
              <div className="relative p-3 sm:p-6 rounded-2xl sm:rounded-3xl bg-white/92 dark:bg-[#0B1E42]/92 backdrop-blur-xl border-2 border-white/95 dark:border-sky-400/40 shadow-[0_10px_28px_rgba(6,19,46,0.15)] text-left space-y-0.5 sm:space-y-2">
                <h1 className="text-[15px] sm:text-3xl lg:text-4xl font-black tracking-tight text-[#081A3E] dark:text-white leading-snug">
                  Здравствуйте!
                  <span className="block">Я Винни 💙</span>
                </h1>

                <p className="text-xs sm:text-xl font-extrabold text-[#1E3A8A] dark:text-sky-200 leading-snug">
                  Чем могу помочь?
                </p>

                <p className="hidden sm:block text-xs sm:text-sm font-semibold text-slate-600 dark:text-sky-100/85 leading-relaxed pt-0.5">
                  «{bubbleText}»
                </p>
              </div>

              {/* Desktop & Mobile Quick Utility Pills (December 2026 Senior Care) */}
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    toggleComfortableMode();
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer ${
                    settings.comfortableMode
                      ? 'bg-emerald-500 text-white border border-emerald-300'
                      : 'bg-amber-300 hover:bg-amber-200 text-slate-950'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                  <span>{settings.comfortableMode ? 'Режим «Мне удобно» ВКЛ ✓' : 'Мне удобно (крупно)'}</span>
                </button>

                {onOpenOnboardingTour && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        playClickSound();
                        onOpenOnboardingTour('tour');
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white/90 dark:bg-sky-900/70 hover:bg-white text-[#081A3E] dark:text-sky-100 border border-white/60 text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer"
                    >
                      <Compass className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                      <span>Знакомство с Винни</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        playClickSound();
                        onOpenOnboardingTour('emotions');
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white/90 dark:bg-sky-900/70 hover:bg-white text-[#081A3E] dark:text-sky-100 border border-white/60 text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer"
                    >
                      <Smile className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                      <span>100 эмоций Винни</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    onOpenEmergency();
                  }}
                  className="hidden sm:inline-flex px-3 py-1.5 rounded-xl bg-red-600/90 hover:bg-red-600 text-white text-xs font-extrabold items-center gap-1.5 shadow-xs transition-all cursor-pointer"
                >
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>Мне кажется, меня обманывают!</span>
                </button>
                {onOpenMiniWorld && (
                  <button
                    type="button"
                    onClick={() => {
                      playClickSound();
                      onOpenMiniWorld();
                    }}
                    className="hidden sm:inline-flex px-3 py-1.5 rounded-xl bg-white/80 dark:bg-sky-900/60 hover:bg-white text-[#081A3E] dark:text-sky-100 border border-white/60 dark:border-sky-400/30 text-xs font-extrabold items-center gap-1.5 transition-all cursor-pointer"
                  >
                    <span>🪐 Мини-мир и образы Винни</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Hero Row: Signature Pill CTA Buttons */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-4 pt-0.5">
            {/* 1. Primary Blue Glowing Button: Поговорить с Винни */}
            <button
              type="button"
              onClick={() => {
                playClickSound();
                onNavigate('chat');
              }}
              className="min-h-[48px] sm:min-h-[68px] px-2.5 sm:px-6 py-2 sm:py-4 rounded-2xl sm:rounded-3xl bg-gradient-to-r from-[#0284C7] via-[#0EA5E9] to-[#2563EB] hover:from-[#0369A1] hover:to-[#1D4ED8] text-white font-black text-left shadow-[0_8px_22px_rgba(2,132,199,0.45)] border-2 border-sky-200/70 flex items-center gap-2 sm:gap-3.5 transition-all hover:-translate-y-0.5 active:scale-95 cursor-pointer"
            >
              <span className="w-8 h-8 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-white/20 backdrop-blur-md border border-white/40 flex items-center justify-center shrink-0 shadow-inner">
                <MessageSquare className="w-4 h-4 sm:w-6 sm:h-6 text-white fill-white/20" />
              </span>
              <span className="text-[11.5px] sm:text-lg leading-tight font-black min-w-0">
                Поговорить
                <span className="block">с Винни</span>
              </span>
            </button>

            {/* 2. Secondary Frosted White Button: Найти инструкцию */}
            <button
              type="button"
              onClick={() => {
                playClickSound();
                onNavigate('instructions');
              }}
              className="min-h-[48px] sm:min-h-[68px] px-2.5 sm:px-6 py-2 sm:py-4 rounded-2xl sm:rounded-3xl bg-white/95 dark:bg-[#0D2149]/95 hover:bg-white text-[#081A3E] dark:text-white font-black text-left shadow-[0_8px_20px_rgba(6,19,46,0.12)] border-2 border-white dark:border-sky-400/40 flex items-center gap-2 sm:gap-3.5 transition-all hover:-translate-y-0.5 active:scale-95 cursor-pointer"
            >
              <span className="w-8 h-8 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-sky-100 dark:bg-sky-900/70 border border-sky-200 dark:border-sky-700 flex items-center justify-center shrink-0">
                <BookOpen className="w-4 h-4 sm:w-6 sm:h-6 text-blue-600 dark:text-sky-300" />
              </span>
              <span className="text-[11.5px] sm:text-lg leading-tight font-black min-w-0">
                Найти
                <span className="block">инструкцию</span>
              </span>
            </button>

            {/* 3. Обучающие Видеоуроки с Винни (42 урока) */}
            <button
              type="button"
              onClick={() => {
                playClickSound();
                onNavigate('videos');
              }}
              className="col-span-2 sm:col-span-1 min-h-[48px] sm:min-h-[68px] px-3 sm:px-6 py-2 sm:py-4 rounded-2xl sm:rounded-3xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-black text-left shadow-[0_8px_20px_rgba(79,70,229,0.3)] border-2 border-indigo-200/70 flex items-center gap-2.5 sm:gap-3.5 transition-all hover:-translate-y-0.5 active:scale-95 cursor-pointer"
            >
              <span className="w-8 h-8 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-white/20 border border-white/40 flex items-center justify-center shrink-0">
                <Video className="w-4 h-4 sm:w-6 sm:h-6 text-white" />
              </span>
              <span className="text-xs sm:text-lg leading-tight font-black min-w-0">
                Видеоуроки с Винни
                <span className="block text-[11px] sm:text-xs font-bold text-indigo-100">
                  42 наглядных урока
                </span>
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* VINNUCHOK 10.0 / DEC 2026: «⭐ МОЙ ДЕНЬ • УТРЕННИЙ ВИННИ»              */}
      {/* ===================================================================== */}
      <section
        aria-label="Мой день, погода и утренний брифинг Винни"
        className="relative overflow-hidden p-3.5 sm:p-6 rounded-3xl bg-white/90 dark:bg-[#0B1936]/95 backdrop-blur-xl border-2 border-white dark:border-sky-800/70 shadow-[0_8px_24px_rgba(2,132,199,0.1)] space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-2xl bg-amber-100 dark:bg-amber-950/70 border border-amber-300/70 dark:border-amber-700 flex items-center justify-center text-amber-500 shadow-2xs">
              <Star className="w-4 h-4 sm:w-5 sm:h-5 fill-amber-400 text-amber-500" />
            </span>
            <div>
              <h2 className="text-base sm:text-xl font-black text-[#081A3E] dark:text-white tracking-tight">
                Мой день • Утренний Винни
              </h2>
              <p className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">
                Погода в реальном времени, напоминания и совет дня
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Выбрать город для погоды"
              value={settings.weatherCityId || 'moscow'}
              onChange={(e) => updateSettings({ weatherCityId: e.target.value })}
              className="px-2.5 py-1 rounded-xl bg-sky-50 dark:bg-slate-800 border border-sky-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200"
            >
              {Object.entries(RUSSIAN_CITIES_COORDS).map(([id, c]) => (
                <option key={id} value={id}>
                  {c.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                playClickSound();
                onNavigate('favorites');
              }}
              className="px-3 py-1 rounded-xl bg-sky-50 dark:bg-sky-900/50 hover:bg-sky-100 text-blue-700 dark:text-sky-300 font-extrabold text-xs sm:text-sm flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
            >
              <span>Все дела</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Date & Real Weather Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          <div className="p-3 rounded-2xl bg-[#F0F7FF] dark:bg-[#10254F] border border-sky-200/80 dark:border-sky-800/70 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold text-slate-800 dark:text-sky-100">
              <Calendar className="w-4 h-4 text-blue-600 dark:text-sky-400 shrink-0" />
              <span>Сегодня, {todayFormattedRu}</span>
            </div>
            {weatherInfo ? (
              <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-sky-900 dark:text-sky-200">
                <span className="text-lg">{weatherInfo.icon}</span>
                <span>
                  {weatherInfo.cityName}: {weatherInfo.temperatureC > 0 ? `+${weatherInfo.temperatureC}` : weatherInfo.temperatureC}°C, {weatherInfo.description}
                </span>
              </div>
            ) : (
              <span className="text-xs font-semibold text-slate-500">Погода загружается...</span>
            )}
          </div>

          <div className="p-3 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 flex items-center gap-2.5 text-xs sm:text-sm font-bold text-slate-800 dark:text-amber-100">
            <Lightbulb className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="line-clamp-2">
              <strong>Совет дня от Винни:</strong> {dailyTip}
            </span>
          </div>
        </div>

        {/* Next Reminder Pill */}
        <button
          type="button"
          onClick={() => {
            playClickSound();
            onNavigate('favorites');
          }}
          className="w-full p-2.5 sm:p-4 rounded-2xl bg-[#F0F7FF] dark:bg-[#10254F] hover:bg-sky-100/80 dark:hover:bg-[#153166] border border-sky-200/90 dark:border-sky-700/70 flex items-center justify-between gap-2.5 text-left transition-all active:scale-[0.99] cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-white dark:bg-[#08152E] border border-sky-200 dark:border-sky-800 flex items-center justify-center text-blue-600 dark:text-sky-300 shrink-0">
              <Clock className="w-4 h-4 sm:w-5 sm:h-5" />
            </span>
            <span className="font-extrabold text-xs sm:text-base text-[#081A3E] dark:text-white truncate">
              {nextReminder.title}
            </span>
          </div>
          <span className="px-2.5 py-1 rounded-xl bg-white dark:bg-[#08152E] text-blue-800 dark:text-sky-200 font-black text-xs sm:text-sm shrink-0 border border-sky-200/70 dark:border-sky-800">
            {nextReminder.time}
          </span>
        </button>
      </section>

      {/* ===================================================================== */}
      {/* VINNUCHOK 8.0 SIGNATURE BLOCK 2: «⚡ БЫСТРЫЙ ДОСТУП» (2x2 GRID)       */}
      {/* ===================================================================== */}
      <section aria-label="Быстрый доступ к ключевым разделам" className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 sm:w-5 sm:h-5 text-amber-500 fill-amber-400" />
            <h2 className="text-base sm:text-xl font-black text-[#081A3E] dark:text-white tracking-tight">
              Быстрый доступ
            </h2>
          </div>
          <span className="text-xs font-bold text-slate-500 dark:text-slate-400 hidden sm:inline">
            Главные разделы экосистемы в одно касание
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
          {/* 1. Академия */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('scenarios');
            }}
            className="p-3 sm:p-5 rounded-3xl bg-gradient-to-br from-white via-[#F5F3FF] to-[#EDE9FE] dark:from-[#0B1936] dark:via-[#132347] dark:to-[#1E1B4B] border-2 border-white dark:border-indigo-800/60 shadow-[0_8px_24px_rgba(79,70,229,0.1)] flex items-center justify-between gap-1.5 text-left transition-all hover:-translate-y-0.5 active:scale-95 cursor-pointer group"
          >
            <div className="flex items-center gap-2 sm:gap-3.5 min-w-0">
              <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-indigo-600 to-blue-700 text-white flex items-center justify-center shrink-0 shadow-md">
                <GraduationCap className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <div className="font-black text-[13px] sm:text-base text-[#081A3E] dark:text-white leading-tight">
                  Академия
                </div>
                <div className="text-[10.5px] sm:text-xs font-semibold text-slate-600 dark:text-indigo-200 leading-tight mt-0.5">
                  Обучение и курсы
                </div>
              </div>
            </div>
            <span className="hidden sm:flex w-7 h-7 rounded-full bg-white/80 dark:bg-white/10 items-center justify-center text-indigo-700 dark:text-indigo-300 shrink-0 group-hover:translate-x-0.5 transition-transform">
              <ArrowRight className="w-4 h-4" />
            </span>
          </button>

          {/* 2. Безопасность */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('scam');
            }}
            className="p-3 sm:p-5 rounded-3xl bg-gradient-to-br from-white via-[#ECFDF5] to-[#D1FAE5] dark:from-[#0B1936] dark:via-[#0D2E3A] dark:to-[#064E3B] border-2 border-white dark:border-emerald-800/60 shadow-[0_8px_24px_rgba(16,185,129,0.12)] flex items-center justify-between gap-1.5 text-left transition-all hover:-translate-y-0.5 active:scale-95 cursor-pointer group"
          >
            <div className="flex items-center gap-2 sm:gap-3.5 min-w-0">
              <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-md">
                <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <div className="font-black text-[13px] sm:text-base text-[#081A3E] dark:text-white leading-tight">
                  Безопасность
                </div>
                <div className="text-[10.5px] sm:text-xs font-semibold text-slate-600 dark:text-emerald-200 leading-tight mt-0.5">
                  Проверить СМС
                </div>
              </div>
            </div>
            <span className="hidden sm:flex w-7 h-7 rounded-full bg-white/80 dark:bg-white/10 items-center justify-center text-emerald-700 dark:text-emerald-300 shrink-0 group-hover:translate-x-0.5 transition-transform">
              <ArrowRight className="w-4 h-4" />
            </span>
          </button>

          {/* 3. Семейный круг */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('family');
            }}
            className="p-3 sm:p-5 rounded-3xl bg-gradient-to-br from-white via-[#FAF5FF] to-[#F3E8FF] dark:from-[#0B1936] dark:via-[#1E1B4B] dark:to-[#311042] border-2 border-white dark:border-purple-800/60 shadow-[0_8px_24px_rgba(147,51,234,0.1)] flex items-center justify-between gap-1.5 text-left transition-all hover:-translate-y-0.5 active:scale-95 cursor-pointer group"
          >
            <div className="flex items-center gap-2 sm:gap-3.5 min-w-0">
              <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-purple-500 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-md">
                <Users className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <div className="font-black text-[13px] sm:text-base text-[#081A3E] dark:text-white leading-tight">
                  Семейный круг
                </div>
                <div className="text-[10.5px] sm:text-xs font-semibold text-slate-600 dark:text-purple-200 leading-tight mt-0.5">
                  Родные рядом
                </div>
              </div>
            </div>
            <span className="hidden sm:flex w-7 h-7 rounded-full bg-white/80 dark:bg-white/10 items-center justify-center text-purple-700 dark:text-purple-300 shrink-0 group-hover:translate-x-0.5 transition-transform">
              <ArrowRight className="w-4 h-4" />
            </span>
          </button>

          {/* 4. Планировщик */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('favorites');
            }}
            className="p-3 sm:p-5 rounded-3xl bg-gradient-to-br from-white via-[#F0F9FF] to-[#E0F2FE] dark:from-[#0B1936] dark:via-[#0F2952] dark:to-[#0C4A6E] border-2 border-white dark:border-sky-800/60 shadow-[0_8px_24px_rgba(2,132,199,0.12)] flex items-center justify-between gap-1.5 text-left transition-all hover:-translate-y-0.5 active:scale-95 cursor-pointer group"
          >
            <div className="flex items-center gap-2 sm:gap-3.5 min-w-0">
              <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shrink-0 shadow-md">
                <Calendar className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <div className="font-black text-[13px] sm:text-base text-[#081A3E] dark:text-white leading-tight">
                  Планировщик
                </div>
                <div className="text-[10.5px] sm:text-xs font-semibold text-slate-600 dark:text-sky-200 leading-tight mt-0.5">
                  Мои дела
                </div>
              </div>
            </div>
            <span className="hidden sm:flex w-7 h-7 rounded-full bg-white/80 dark:bg-white/10 items-center justify-center text-sky-700 dark:text-sky-300 shrink-0 group-hover:translate-x-0.5 transition-transform">
              <ArrowRight className="w-4 h-4" />
            </span>
          </button>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* VINNUCHOK 8.0 SIGNATURE BLOCK 3: «📰 НОВОСТИ» PREVIEW CARD            */}
      {/* ===================================================================== */}
      <section
        aria-label="Свежие проверенные новости"
        className="p-4 sm:p-6 rounded-3xl bg-white/90 dark:bg-[#0B1936]/95 backdrop-blur-xl border-2 border-white dark:border-sky-800/70 shadow-[0_10px_30px_rgba(2,132,199,0.1)] space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-2xl bg-blue-100 dark:bg-sky-900/70 border border-blue-200 dark:border-sky-700 flex items-center justify-center text-blue-700 dark:text-sky-300">
              <Newspaper className="w-5 h-5" />
            </span>
            <h2 className="text-lg sm:text-xl font-black text-[#081A3E] dark:text-white tracking-tight">
              Новости
            </h2>
          </div>

          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('news');
            }}
            className="px-3 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-900/50 hover:bg-sky-100 text-blue-700 dark:text-sky-300 font-extrabold text-xs sm:text-sm flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
          >
            <span>Все</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            playClickSound();
            onNavigate('news');
          }}
          className="w-full p-3 sm:p-4 rounded-2xl bg-[#F4F8FD] dark:bg-[#10254F]/80 hover:bg-sky-50 dark:hover:bg-[#153166] border border-sky-200/80 dark:border-sky-800/70 flex items-center justify-between gap-3 sm:gap-4 text-left transition-all active:scale-[0.99] cursor-pointer group"
        >
          {/* Left Visual Thumbnail */}
          <div className="w-24 h-18 sm:w-32 sm:h-22 rounded-2xl bg-gradient-to-br from-[#06132E] via-[#0284C7] to-[#38BDF8] p-2 flex flex-col items-center justify-center text-white shrink-0 shadow-sm border border-sky-300/40">
            <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-white/20 text-white">
              {featuredNews.src || 'ГОСУСЛУГИ'}
            </span>
            <span className="text-xs font-extrabold text-sky-100 mt-1 text-center leading-tight line-clamp-1">
              {featuredNews.cat || 'Общество'}
            </span>
          </div>

          {/* Center Headline & Date */}
          <div className="flex-1 min-w-0 space-y-1">
            <div className="font-black text-sm sm:text-base text-[#081A3E] dark:text-white leading-snug line-clamp-2 group-hover:text-blue-700 dark:group-hover:text-sky-300 transition-colors">
              {featuredNews.title}
            </div>
            <div className="text-xs font-bold text-slate-500 dark:text-sky-300/80">
              {featuredNews.date} • {featuredNews.src}
            </div>
          </div>

          {/* Right Circular Arrow */}
          <span className="w-9 h-9 rounded-full bg-sky-100 dark:bg-sky-900/80 text-blue-700 dark:text-sky-300 flex items-center justify-center shrink-0 group-hover:translate-x-0.5 transition-transform">
            <ArrowRight className="w-4 h-4" />
          </span>
        </button>
      </section>

      {/* ===================================================================== */}
      {/* SMART PERSONAL DASHBOARD (VNUCHOK 6.0 SECTION 1)                      */}
      {/* ===================================================================== */}
      <SmartPersonalDashboard
        onNavigate={onNavigate}
        onSelectInstruction={onSelectInstruction}
        onOpenMiniWorld={onOpenMiniWorld}
        onOpenUniversalSearch={onOpenUniversalSearch}
      />

      {/* ===================================================================== */}
      {/* QUICK ACCESS TO MOST DEMANDED FUNCTIONS                               */}
      {/* ===================================================================== */}
      <section
        aria-label="Быстрый доступ к востребованным функциям"
        className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-[#0B1936] border border-sky-200/85 dark:border-sky-800/60 shadow-sm space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#E0F2FE] dark:bg-sky-900/60 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white leading-tight">
                Быстрый доступ к частым задачам
              </h2>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Откройте нужную инструкцию или инструмент в одно нажатие
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('instructions');
            }}
            className="text-xs font-extrabold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1 self-start sm:self-auto cursor-pointer"
          >
            <span>Все 128 инструкций</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
          {quickDemandedFunctions.map((fn) => (
            <button
              key={fn.label}
              type="button"
              onClick={fn.action}
              className="p-3.5 rounded-2xl bg-[#F0F7FF] dark:bg-[#0D2149] hover:bg-[#E0F2FE] dark:hover:bg-[#132E63] border border-sky-200/80 dark:border-sky-800/70 flex items-center justify-between gap-3 text-left transition-all hover:-translate-y-0.5 cursor-pointer group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-white dark:bg-[#08152E] border border-sky-200/70 dark:border-sky-800 flex items-center justify-center text-xl shrink-0 shadow-2xs">
                  {fn.icon}
                </span>
                <div className="min-w-0">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                    {fn.badge}
                  </div>
                  <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate group-hover:text-sky-700 dark:group-hover:text-sky-300">
                    {fn.label}
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 group-hover:translate-x-0.5 transition-transform" />
            </button>
          ))}
        </div>
      </section>

      {/* Quick Search & Direct Ask Vinni Bar */}
      <form
        onSubmit={handleSearchSubmit}
        className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-[#0B1936] border border-sky-200/85 dark:border-sky-800/60 shadow-sm space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <label
            htmlFor="home-search"
            className="block text-base sm:text-lg font-extrabold text-slate-900 dark:text-white"
          >
            🔍 Умный поиск по инструкциям или вопрос для Винни
          </label>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-700 dark:text-sky-300">
            <CheckCircle2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <span>Простыми словами без сложных терминов</span>
          </span>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1 flex items-center">
            <Search className="absolute left-4 w-5 h-5 text-sky-600 dark:text-sky-400 pointer-events-none" />
            <input
              id="home-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Например: как записаться к врачу на Госуслугах?"
              className="w-full pl-12 pr-4 py-3.5 text-base sm:text-lg bg-[#F4F8FD] dark:bg-[#071229] border border-sky-200 dark:border-sky-800 rounded-2xl focus:outline-none focus:border-sky-500 text-slate-900 dark:text-white font-semibold"
            />
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleAskVinniSubmit}
              className="flex-1 sm:flex-initial px-5 py-3.5 bg-sky-600 hover:bg-sky-500 text-white font-extrabold rounded-2xl text-sm sm:text-base shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <MessageSquare className="w-4 h-4" />
              <span>Спросить Винни</span>
            </button>
            <button
              type="submit"
              className="flex-1 sm:flex-initial px-5 py-3.5 bg-[#06132E] hover:bg-[#0D2758] text-white font-extrabold rounded-2xl text-sm sm:text-base shadow-sm transition-all cursor-pointer"
            >
              Найти инструкцию
            </button>
          </div>
        </div>

        {/* Quick Question Chips */}
        <div className="pt-1 flex flex-wrap items-center gap-2">
          <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-1">
            Популярные запросы:
          </span>
          {todayChips.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => {
                playClickSound();
                if (onAskVinni) {
                  onAskVinni(chip);
                } else {
                  onSearchQuery(chip);
                  onNavigate('chat');
                }
              }}
              className="px-3.5 py-1.5 rounded-xl bg-[#F0F7FF] dark:bg-[#10254F] hover:bg-sky-100 dark:hover:bg-sky-800/70 border border-sky-200/80 dark:border-sky-700/60 text-slate-800 dark:text-sky-100 text-xs sm:text-sm font-bold transition-all cursor-pointer"
            >
              {chip}
            </button>
          ))}
        </div>
      </form>

      {/* Interactive Health Diary Widgets: Latest Blood Pressure, Trend Sparkline & Today's Medications */}
      <HealthDiaryWidget
        onOpenHealthDiary={() => onNavigate('health')}
        onAskVinni={onAskVinni}
      />

      {/* Quick-Access Favorite Contacts Widget (Ambulance, Social Protection, Relatives) */}
      <FavoriteContactsWidget onOpenAllPhones={() => onNavigate('phones')} />

      {/* PWA Install Banner */}
      <PWAInstallButton variant="banner" />

      {/* ===================================================================== */}
      {/* COMPLETELY NEW BESPOKE CARD SYSTEM FOR ALL 12 SECTIONS (SECTION 3)   */}
      {/* ===================================================================== */}
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <div className="text-xs font-extrabold uppercase tracking-wider text-sky-600 dark:text-sky-400">
              Экосистема помощи «Внучок»
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
              Все возможности в одном месте
            </h2>
          </div>
          <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-400">
            Каждый раздел адаптирован для комфортного чтения и пошаговой работы
          </p>
        </div>

        <div
          className={
            settings.simplifiedMode
              ? 'grid grid-cols-1 gap-4'
              : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5'
          }
        >
          {/* 1. Помощник Винни — Flagship Spatial AI Companion Card */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('chat');
            }}
            className="vn-spatial-card relative overflow-hidden p-6 rounded-3xl bg-gradient-to-br from-[#06132E] via-[#0B224E] to-[#0284C7] text-white border border-sky-400/50 text-left group cursor-pointer flex flex-col justify-between"
          >
            <div className="pointer-events-none absolute -top-12 -right-12 w-36 h-36 rounded-full bg-sky-300/20 blur-2xl" />
            <div>
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="w-14 h-14 rounded-2xl bg-white/15 backdrop-blur-md border border-sky-300/40 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <AnimatedChatIcon size={40} />
                </div>
                <span className="px-3 py-1 rounded-full bg-sky-400/20 border border-sky-300/40 text-sky-100 text-[11px] font-black uppercase tracking-wider">
                  Голос • Текст • Фото
                </span>
              </div>
              <div className="font-black text-xl text-white group-hover:text-sky-200 transition-colors">
                Помощник Винни
              </div>
              <p className="text-xs sm:text-sm text-sky-100/90 mt-1.5 leading-relaxed">
                Живой ИИ-собеседник: задайте вопрос голосом или отправьте фотографию экрана — Винни разберёт всё по шагам и озвучит ответ.
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <span className="px-2.5 py-0.5 rounded-lg bg-white/10 text-[11px] font-bold text-sky-100">
                  🎙️ Голосовой ввод
                </span>
                <span className="px-2.5 py-0.5 rounded-lg bg-white/10 text-[11px] font-bold text-sky-100">
                  📷 Разбор фото
                </span>
              </div>
            </div>
            <div className="mt-5 pt-3 border-t border-white/15 flex items-center justify-between text-xs font-extrabold text-sky-200">
              <span>Начать диалог с Винни</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>

          {/* 2. Инструкции — Digital Knowledge Library Card */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('instructions');
            }}
            className="vn-spatial-card relative overflow-hidden p-6 rounded-3xl bg-white dark:bg-[#0B1936] border-2 border-sky-200 dark:border-sky-800/80 hover:border-sky-500 text-left group cursor-pointer flex flex-col justify-between"
          >
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#06132E] via-[#0284C7] to-[#38BDF8]" />
            <div>
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="w-14 h-14 rounded-2xl bg-[#F0F7FF] dark:bg-[#10254F] border border-sky-200 dark:border-sky-700/60 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <AnimatedBookIcon size={40} />
                </div>
                <span className="px-3 py-1 rounded-full bg-[#E0F2FE] dark:bg-sky-900/70 text-[#06132E] dark:text-sky-200 text-[11px] font-black">
                  128 инструкций • 134 сервиса
                </span>
              </div>
              <div className="font-black text-xl text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                Инструкции и сервисы
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                Пошаговая библиотека по Госуслугам, мессенджеру MAX, СберБанку, поликлиникам, маркетплейсам и настройке смартфона.
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <span className="px-2.5 py-0.5 rounded-lg bg-[#F0F7FF] dark:bg-[#10254F] text-[11px] font-bold text-sky-800 dark:text-sky-200">
                  Госуслуги
                </span>
                <span className="px-2.5 py-0.5 rounded-lg bg-[#F0F7FF] dark:bg-[#10254F] text-[11px] font-bold text-sky-800 dark:text-sky-200">
                  MAX и VK
                </span>
                <span className="px-2.5 py-0.5 rounded-lg bg-[#F0F7FF] dark:bg-[#10254F] text-[11px] font-bold text-sky-800 dark:text-sky-200">
                  Банки и ЖКХ
                </span>
              </div>
            </div>
            <div className="mt-5 pt-3 border-t border-slate-100 dark:border-sky-900/50 flex items-center justify-between text-xs font-extrabold text-sky-600 dark:text-sky-400">
              <span>Открыть каталог инструкций</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>

          {/* 3. Антимошенник — Calm Authoritative Security Shield Card */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('scam');
            }}
            className="vn-spatial-card relative overflow-hidden p-6 rounded-3xl bg-gradient-to-br from-[#F8FAFC] via-[#F0F7FF] to-[#FEF3C7]/45 dark:from-[#0B1936] dark:via-[#0F2347] dark:to-[#1E293B] border-2 border-amber-300/80 dark:border-amber-700/60 hover:border-amber-500 text-left group cursor-pointer flex flex-col justify-between"
          >
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#06132E] via-amber-500 to-sky-500" />
            <div>
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-700/60 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <AnimatedShieldIcon size={40} />
                </div>
                <span className="px-3 py-1 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-900 dark:text-amber-200 text-[11px] font-black uppercase tracking-wider">
                  ИИ-сканер СМС и скриншотов
                </span>
              </div>
              <div className="font-black text-xl text-slate-900 dark:text-white group-hover:text-amber-700 dark:group-hover:text-amber-300 transition-colors">
                Антимошенник
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                Спокойная проверка подозрительных СМС, писем и фотографий экрана. Понятное объяснение признаков обмана и безопасных шагов.
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <span className="px-2.5 py-0.5 rounded-lg bg-white/80 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  🛡️ Проверка текста и фото
                </span>
                <span className="px-2.5 py-0.5 rounded-lg bg-white/80 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  20 схем обмана
                </span>
              </div>
            </div>
            <div className="mt-5 pt-3 border-t border-amber-200/60 dark:border-sky-900/50 flex items-center justify-between text-xs font-extrabold text-amber-800 dark:text-amber-300">
              <span>Проверить сообщение</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>

          {/* 4. Проверенные новости — Editorial Digest Card */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('news');
            }}
            className="vn-spatial-card relative overflow-hidden p-6 rounded-3xl bg-white dark:bg-[#0B1936] border border-sky-200/90 dark:border-sky-800/70 hover:border-sky-500 text-left group cursor-pointer flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="w-14 h-14 rounded-2xl bg-[#F0F7FF] dark:bg-[#10254F] border border-sky-200 dark:border-sky-700/60 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <AnimatedNewsIcon size={40} />
                </div>
                <span className="px-3 py-1 rounded-full bg-sky-50 dark:bg-sky-950 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-[11px] font-black">
                  РИА • ТАСС • РБК
                </span>
              </div>
              <div className="font-black text-xl text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                Проверенные новости
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                Редакционная сводка главных событий дня из официальных российских информационных агентств без слухов и пугающих заголовков.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-slate-100 dark:border-sky-900/50 flex items-center justify-between text-xs font-extrabold text-sky-600 dark:text-sky-400">
              <span>Читать главные новости</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>

          {/* 5. Академия цифровой грамотности — Interactive Learning Card */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('scenarios');
            }}
            className="vn-spatial-card relative overflow-hidden p-6 rounded-3xl bg-gradient-to-br from-white via-[#F0F7FF] to-[#E0F2FE]/70 dark:from-[#0B1936] dark:via-[#0E224A] dark:to-[#122D63] border border-sky-300/80 dark:border-sky-700/70 hover:border-sky-500 text-left group cursor-pointer flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="w-14 h-14 rounded-2xl bg-[#06132E] text-sky-300 border border-sky-400/40 flex items-center justify-center group-hover:scale-105 transition-transform shadow-xs">
                  <GraduationCap className="w-7 h-7" />
                </div>
                <span className="px-3 py-1 rounded-full bg-[#06132E] text-white dark:bg-sky-500 dark:text-slate-950 text-[11px] font-black">
                  8 курсов • Достижения
                </span>
              </div>
              <div className="font-black text-xl text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                Академия цифровой грамотности
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                Интерактивные уроки с Винни-преподавателем, жизненные сценарии «Что делать, если…», тесты самопроверки и награды за прогресс.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-sky-200/60 dark:border-sky-900/50 flex items-center justify-between text-xs font-extrabold text-sky-700 dark:text-sky-300">
              <span>Перейти к обучению</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>

          {/* 6. Моя цифровая аптечка (112) — Emergency & Hotlines Directory Card */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('phones');
            }}
            className="vn-spatial-card relative overflow-hidden p-6 rounded-3xl bg-white dark:bg-[#0B1936] border-2 border-red-200/80 dark:border-red-900/60 hover:border-red-500 text-left group cursor-pointer flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="w-14 h-14 rounded-2xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/60 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <AnimatedPhoneIcon size={40} />
                </div>
                <span className="px-3 py-1 rounded-full bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-200 text-[11px] font-black">
                  112 • Банки • СФР
                </span>
              </div>
              <div className="font-black text-xl text-slate-900 dark:text-white group-hover:text-red-600 dark:group-hover:text-red-400 transition-colors">
                Моя цифровая аптечка
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                Официальные номера экстренных служб 112/102/103, горячие линии банков, Социального фонда и поликлиник с вызовом в 1 клик.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-slate-100 dark:border-sky-900/50 flex items-center justify-between text-xs font-extrabold text-red-600 dark:text-red-400">
              <span>Открыть номера помощи</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>

          {/* 7. Дневник здоровья — Vital Signs & Medication Tracker Card */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('health');
            }}
            className="vn-spatial-card relative overflow-hidden p-6 rounded-3xl bg-white dark:bg-[#0B1936] border border-teal-200/90 dark:border-teal-800/60 hover:border-teal-500 text-left group cursor-pointer flex flex-col justify-between"
          >
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-teal-500 to-sky-500" />
            <div>
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="w-14 h-14 rounded-2xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <AnimatedHeartIcon size={40} />
                </div>
                <span className="px-3 py-1 rounded-full bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-200 border border-teal-200 dark:border-teal-800 text-[11px] font-black">
                  Давление • Пульс • Таблетки
                </span>
              </div>
              <div className="font-black text-xl text-slate-900 dark:text-white group-hover:text-teal-600 dark:group-hover:text-teal-400 transition-colors">
                Дневник здоровья
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                Удобный журнал утренних и вечерних измерений артериального давления, наглядный график динамики и контроль приёма лекарств.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-slate-100 dark:border-sky-900/50 flex items-center justify-between text-xs font-extrabold text-teal-700 dark:text-teal-300">
              <span>Записать показатели</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>

          {/* 8. Семейный круг — Family Connection Card */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('family');
            }}
            className="vn-spatial-card relative overflow-hidden p-6 rounded-3xl bg-white dark:bg-[#0B1936] border border-sky-200/90 dark:border-sky-800/70 hover:border-sky-500 text-left group cursor-pointer flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="w-14 h-14 rounded-2xl bg-[#F0F7FF] dark:bg-[#10254F] border border-sky-200 dark:border-sky-700/60 flex items-center justify-center text-sky-600 dark:text-sky-300 group-hover:scale-105 transition-transform">
                  <Users className="w-7 h-7" />
                </div>
                <span className="px-3 py-1 rounded-full bg-[#F0F7FF] dark:bg-[#10254F] text-sky-800 dark:text-sky-200 text-[11px] font-black">
                  Забота близких
                </span>
              </div>
              <div className="font-black text-xl text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                Семейный круг
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                Подключите детей или внуков по коду приглашения, чтобы они могли присылать вам полезные памятки, инструкции и напоминания.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-slate-100 dark:border-sky-900/50 flex items-center justify-between text-xs font-extrabold text-sky-600 dark:text-sky-400">
              <span>Открыть семейный круг</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>

          {/* 9. Мои напоминания — Monthly Schedule & Bookmarks Card */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('favorites');
            }}
            className="vn-spatial-card relative overflow-hidden p-6 rounded-3xl bg-white dark:bg-[#0B1936] border border-sky-200/90 dark:border-sky-800/70 hover:border-sky-500 text-left group cursor-pointer flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="w-14 h-14 rounded-2xl bg-[#F0F7FF] dark:bg-[#10254F] border border-sky-200 dark:border-sky-700/60 flex items-center justify-center text-sky-600 dark:text-sky-300 group-hover:scale-105 transition-transform">
                  <Bell className="w-7 h-7" />
                </div>
                <span className="px-3 py-1 rounded-full bg-[#F0F7FF] dark:bg-[#10254F] text-sky-800 dark:text-sky-200 text-[11px] font-black">
                  Счётчики • ЖКХ • Избранное
                </span>
              </div>
              <div className="font-black text-xl text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                Мои напоминания
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                Умные ежемесячные напоминания о передаче показаний воды и света, оплате квитанций ЖКХ и ваши сохранённые инструкции.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-slate-100 dark:border-sky-900/50 flex items-center justify-between text-xs font-extrabold text-sky-600 dark:text-sky-400">
              <span>Настроить напоминания</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </button>

          {!settings.simplifiedMode && (
            <>
              {/* 10. Социальная поддержка — Regional Benefits & Longevity Centers */}
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  onNavigate('social');
                }}
                className="vn-spatial-card relative overflow-hidden p-6 rounded-3xl bg-white dark:bg-[#0B1936] border border-sky-200/90 dark:border-sky-800/70 hover:border-sky-500 text-left group cursor-pointer flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <div className="w-14 h-14 rounded-2xl bg-[#F0F7FF] dark:bg-[#10254F] border border-sky-200 dark:border-sky-700/60 flex items-center justify-center text-sky-700 dark:text-sky-300 group-hover:scale-105 transition-transform">
                      <Landmark className="w-7 h-7" />
                    </div>
                    <span className="px-3 py-1 rounded-full bg-[#F0F7FF] dark:bg-[#10254F] text-sky-800 dark:text-sky-200 text-[11px] font-black">
                      СФР • МФЦ • Долголетие
                    </span>
                  </div>
                  <div className="font-black text-xl text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                    Социальная поддержка
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                    Пенсии, субсидии на ЖКХ, льготы по регионам, адреса клиентских служб Социального фонда, МФЦ и центров активного долголетия.
                  </p>
                </div>
                <div className="mt-5 pt-3 border-t border-slate-100 dark:border-sky-900/50 flex items-center justify-between text-xs font-extrabold text-sky-600 dark:text-sky-400">
                  <span>Узнать о льготах</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </button>

              {/* 11. Помощь участникам СВО — State Support & Foundation Card */}
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  onNavigate('svo');
                }}
                className="vn-spatial-card relative overflow-hidden p-6 rounded-3xl bg-white dark:bg-[#0B1936] border border-sky-200/90 dark:border-sky-800/70 hover:border-sky-500 text-left group cursor-pointer flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <div className="w-14 h-14 rounded-2xl bg-[#F0F7FF] dark:bg-[#10254F] border border-sky-200 dark:border-sky-700/60 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <AnimatedHeartIcon size={40} />
                    </div>
                    <span className="px-3 py-1 rounded-full bg-[#F0F7FF] dark:bg-[#10254F] text-sky-800 dark:text-sky-200 text-[11px] font-black">
                      Защитники Отечества
                    </span>
                  </div>
                  <div className="font-black text-xl text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                    Помощь участникам СВО
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                    Государственные меры поддержки, фонд «Защитники Отечества», оформление удостоверений, выплат и медицинской реабилитации.
                  </p>
                </div>
                <div className="mt-5 pt-3 border-t border-slate-100 dark:border-sky-900/50 flex items-center justify-between text-xs font-extrabold text-sky-600 dark:text-sky-400">
                  <span>Открыть справочник</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </button>

              {/* 12. Центр предложений — Product Feedback & Community Ideas Card */}
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  onNavigate('feedback');
                }}
                className="vn-spatial-card relative overflow-hidden p-6 rounded-3xl bg-white dark:bg-[#0B1936] border border-sky-200/90 dark:border-sky-800/70 hover:border-sky-500 text-left group cursor-pointer flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <div className="w-14 h-14 rounded-2xl bg-[#F0F7FF] dark:bg-[#10254F] border border-sky-200 dark:border-sky-700/60 flex items-center justify-center text-amber-500 group-hover:scale-105 transition-transform">
                      <Lightbulb className="w-7 h-7" />
                    </div>
                    <span className="px-3 py-1 rounded-full bg-[#F0F7FF] dark:bg-[#10254F] text-sky-800 dark:text-sky-200 text-[11px] font-black">
                      Идеи и отзывы
                    </span>
                  </div>
                  <div className="font-black text-xl text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                    Центр предложений
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                    Поделитесь идеей новой инструкции, оцените удобство сервиса и посмотрите, какие функции мы готовим в следующих выпусках.
                  </p>
                </div>
                <div className="mt-5 pt-3 border-t border-slate-100 dark:border-sky-900/50 flex items-center justify-between text-xs font-extrabold text-sky-600 dark:text-sky-400">
                  <span>Предложить идею</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Simple Interface Mode Quick Toggle Card */}
      <div className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-[#0B1936] border border-sky-200/80 dark:border-sky-800/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xs">
        <div>
          <div className="font-black text-lg text-slate-900 dark:text-white">
            👓 Режим простого интерфейса
          </div>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-0.5">
            Увеличенный шрифт, крупные кнопки в один столбец, высокая контрастность и только главные разделы.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            playClickSound();
            updateSettings({ simplifiedMode: !settings.simplifiedMode });
          }}
          className={`px-5 py-3 rounded-2xl font-extrabold text-sm shrink-0 cursor-pointer transition-all ${
            settings.simplifiedMode
              ? 'bg-sky-500 text-white shadow-sm'
              : 'bg-[#06132E] dark:bg-sky-600 text-white hover:bg-[#0D2758]'
          }`}
        >
          {settings.simplifiedMode ? 'Выключить простой режим' : 'Включить простой режим'}
        </button>
      </div>

      {/* Emergency Alert 112 Banner */}
      <div className="p-5 sm:p-6 rounded-3xl bg-red-50/90 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 text-center sm:text-left">
          <div className="w-12 h-12 rounded-2xl bg-red-600 text-white flex items-center justify-center font-black text-xl flex-shrink-0 shadow-xs">
            112
          </div>
          <div>
            <div className="font-extrabold text-lg text-red-900 dark:text-red-200">
              Если что-то угрожает жизни или безопасности — звоните 112
            </div>
            <p className="text-xs sm:text-sm text-red-700 dark:text-red-300">
              Единый номер экстренных служб доступен бесплатно с любого телефона даже без сим-карты.
            </p>
          </div>
        </div>
        <a
          href="tel:112"
          onClick={playClickSound}
          className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-center flex items-center justify-center gap-2 shadow-sm transition-transform active:scale-95 shrink-0"
        >
          <PhoneCall className="w-4 h-4" /> Позвонить 112
        </a>
      </div>
    </div>
  );
};
