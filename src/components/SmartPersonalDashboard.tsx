import React, { useState, useEffect, useMemo } from 'react';
import {
  Sparkles,
  BookOpen,
  Star,
  Bell,
  GraduationCap,
  Users,
  ShieldCheck,
  Mic,
  ArrowRight,
  SlidersHorizontal,
  Orbit,
  Search,
  Trophy,
} from 'lucide-react';
import { ViewType, Instruction, ReminderItem } from '../types';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { ALL_INSTRUCTIONS } from '../data/instructions';
import { calculateAcademyProgress } from '../data/academyData';
import { computeUnlockedAchievements } from '../utils/ecosystem6';

interface SmartPersonalDashboardProps {
  onNavigate: (view: ViewType) => void;
  onSelectInstruction: (instruction: Instruction) => void;
  onOpenMiniWorld?: () => void;
  onOpenUniversalSearch?: () => void;
}

export const SmartPersonalDashboard: React.FC<SmartPersonalDashboardProps> = ({
  onNavigate,
  onSelectInstruction,
  onOpenMiniWorld,
  onOpenUniversalSearch,
}) => {
  const { user, favorites } = useAuth();
  const { settings, updateSettings, playClickSound } = useSettings();
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [completedLessons, setCompletedLessons] = useState<string[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [visitedVinni, setVisitedVinni] = useState(false);
  const [scamChecksCount, setScamChecksCount] = useState(0);

  useEffect(() => {
    try {
      const savedRecent = localStorage.getItem('vnuchok_read_instructions_v1');
      if (savedRecent) {
        const parsed = JSON.parse(savedRecent);
        if (Array.isArray(parsed)) setRecentIds(parsed);
      } else if (user?.readInstructionIds) {
        setRecentIds(user.readInstructionIds);
      }

      const savedAcademy = localStorage.getItem('vnuchok_academy_completed_v2');
      if (savedAcademy) {
        const parsed = JSON.parse(savedAcademy);
        if (Array.isArray(parsed)) setCompletedLessons(parsed);
      } else if (user?.completedLessons) {
        setCompletedLessons(user.completedLessons);
      }

      const savedRem = localStorage.getItem('vnuchok_reminders_v1');
      if (savedRem) {
        const parsed = JSON.parse(savedRem);
        if (Array.isArray(parsed)) setReminders(parsed);
      } else if (user?.reminders) {
        setReminders(user.reminders);
      }

      setVisitedVinni(localStorage.getItem('vnuchok_visited_vinni_chat_v1') === '1' || Boolean(user?.visitedVinniChat));
      setScamChecksCount(Number(localStorage.getItem('vnuchok_scam_checks_count_v1') || user?.scamChecksCount || 0));
    } catch {}
  }, [user]);

  const blocksConfig = {
    showRecommendations: settings.homeBlocks?.showRecommendations ?? true,
    showRecentInstructions: settings.homeBlocks?.showRecentInstructions ?? true,
    showFavorites: settings.homeBlocks?.showFavorites ?? true,
    showReminders: settings.homeBlocks?.showReminders ?? true,
    showAcademy: settings.homeBlocks?.showAcademy ?? true,
    showFamily: settings.homeBlocks?.showFamily ?? true,
  };

  const toggleBlock = (key: keyof typeof blocksConfig) => {
    playClickSound();
    updateSettings({
      homeBlocks: {
        ...blocksConfig,
        [key]: !blocksConfig[key],
      },
    });
  };

  const recentInstructions = useMemo(() => {
    return recentIds
      .map((id) => ALL_INSTRUCTIONS.find((inst) => inst.id === id))
      .filter((inst): inst is Instruction => Boolean(inst))
      .slice(0, 3);
  }, [recentIds]);

  const favoriteInstructions = useMemo(() => {
    return (favorites || [])
      .map((id) => ALL_INSTRUCTIONS.find((inst) => inst.id === id))
      .filter((inst): inst is Instruction => Boolean(inst))
      .slice(0, 3);
  }, [favorites]);

  const upcomingReminders = useMemo(() => {
    return reminders.filter((r) => !r.completed).slice(0, 3);
  }, [reminders]);

  const academyProgress = useMemo(
    () => calculateAcademyProgress(completedLessons),
    [completedLessons]
  );

  const achievements = useMemo(
    () =>
      computeUnlockedAchievements({
        visitedVinniChat: visitedVinni,
        completedLessonIds: completedLessons,
        readInstructionIds: recentIds,
        completedQuizIds: completedLessons,
        scamChecksCount,
      }),
    [visitedVinni, completedLessons, recentIds, scamChecksCount]
  );

  const unlockedCount = achievements.filter((a) => a.unlocked).length;

  return (
    <section
      aria-label="Умная персональная главная — центр управления"
      className="p-5 sm:p-7 rounded-3xl bg-white dark:bg-[#0B1936] border border-sky-200/85 dark:border-sky-800/60 shadow-sm space-y-5"
    >
      {/* Top Bar: Title + Quick Ecosystem Actions + Customize Layout Button */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-sky-900/60">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-sky-500/10 text-sky-700 dark:text-sky-300 text-xs font-extrabold uppercase tracking-wider mb-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            Умный персональный центр • Внучок 6.0
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white leading-tight">
            {user ? `Добро пожаловать, ${user.username}! 💙` : 'Ваша персональная панель помощника'}
          </h2>
          <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 mt-0.5">
            Адаптируется под вашу активность: обучение, избранное, напоминания, безопасность и связь с семьёй
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenUniversalSearch && (
            <button
              type="button"
              onClick={() => {
                playClickSound();
                onOpenUniversalSearch();
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs sm:text-sm font-extrabold shadow-xs transition-all cursor-pointer"
            >
              <Search className="w-4 h-4" />
              <span>Единый умный поиск</span>
            </button>
          )}

          {onOpenMiniWorld && (
            <button
              type="button"
              onClick={() => {
                playClickSound();
                onOpenMiniWorld();
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-[#06132E] to-[#0D326E] hover:from-[#0B224E] hover:to-[#12418E] text-white text-xs sm:text-sm font-extrabold border border-sky-400/40 shadow-xs transition-all cursor-pointer"
            >
              <Orbit className="w-4 h-4 text-cyan-300" />
              <span>Мини-мир Винни 🪐</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('chat');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#F0F7FF] dark:bg-[#10254F] hover:bg-sky-100 text-sky-800 dark:text-sky-100 border border-sky-200 dark:border-sky-700 text-xs sm:text-sm font-extrabold transition-all cursor-pointer"
          >
            <Mic className="w-4 h-4 text-sky-600 dark:text-sky-300" />
            <span>Голосовой Винни</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playClickSound();
              setCustomizeOpen((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>Настроить блоки</span>
          </button>
        </div>
      </div>

      {/* Customize Home Blocks Drawer */}
      {customizeOpen && (
        <div className="p-4 rounded-2xl bg-[#F4F8FD] dark:bg-[#08152E] border border-sky-200 dark:border-sky-800 space-y-2.5">
          <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
            Выберите, какие персональные блоки показывать на главной странице:
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {[
              { key: 'showAcademy' as const, label: '🎓 Прогресс обучения и Достижения' },
              { key: 'showRecentInstructions' as const, label: '📘 Недавно изученные инструкции' },
              { key: 'showFavorites' as const, label: '⭐ Мои избранные инструкции' },
              { key: 'showReminders' as const, label: '⏰ Ближайшие напоминания' },
              { key: 'showFamily' as const, label: '👨‍👩‍👧 Семейный круг и Безопасность' },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => toggleBlock(item.key)}
                className={`p-2.5 rounded-xl border text-left text-xs font-extrabold flex items-center justify-between cursor-pointer ${
                  blocksConfig[item.key]
                    ? 'bg-white dark:bg-[#10254F] border-sky-500 text-slate-900 dark:text-white'
                    : 'bg-slate-100/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 text-slate-400'
                }`}
              >
                <span>{item.label}</span>
                <span>{blocksConfig[item.key] ? 'Показан ✓' : 'Скрыт'}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Adaptive Personal Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* 1. Academy Learning Progress & Real Achievements */}
        {blocksConfig.showAcademy && (
          <div className="p-4 sm:p-5 rounded-2xl bg-[#F0F7FF] dark:bg-[#0E224A] border border-sky-200/80 dark:border-sky-800/70 flex flex-col justify-between gap-3">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                  <GraduationCap className="w-4 h-4" />
                  Академия и уровень
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-white dark:bg-[#08152E] text-[11px] font-black text-sky-800 dark:text-sky-200 border border-sky-200 dark:border-sky-700">
                  {academyProgress.currentLevel}
                </span>
              </div>

              <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                <span>Пройдено курсов: {academyProgress.completedCount} из {academyProgress.totalCount}</span>
                <span>{academyProgress.percentage}%</span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-white dark:bg-slate-900 overflow-hidden border border-sky-200/60 dark:border-sky-800">
                <div
                  className="h-full bg-gradient-to-r from-sky-500 to-blue-600 transition-all duration-300"
                  style={{ width: `${Math.max(6, academyProgress.percentage)}%` }}
                />
              </div>

              <div className="p-3 rounded-xl bg-white/90 dark:bg-[#08152E]/90 border border-sky-200/60 dark:border-sky-800/70">
                <div className="text-[11px] font-bold text-sky-700 dark:text-sky-300">
                  Рекомендуемый урок:
                </div>
                <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white mt-0.5 line-clamp-2">
                  Урок {academyProgress.recommendedLesson.number}. {academyProgress.recommendedLesson.title}
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
                <Trophy className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Открыто реальных достижений: {unlockedCount} из {achievements.length}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                playClickSound();
                onNavigate('scenarios');
              }}
              className="w-full py-2.5 px-3 rounded-xl bg-[#06132E] hover:bg-[#0D2758] dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>Продолжить обучение в Академии</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 2. Recently Viewed Instructions (Honest Empty State if none viewed yet) */}
        {blocksConfig.showRecentInstructions && (
          <div className="p-4 sm:p-5 rounded-2xl bg-[#F0F7FF] dark:bg-[#0E224A] border border-sky-200/80 dark:border-sky-800/70 flex flex-col justify-between gap-3">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                  <BookOpen className="w-4 h-4" />
                  Недавно изученные инструкции
                </span>
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  {recentInstructions.length} шт.
                </span>
              </div>

              {recentInstructions.length === 0 ? (
                <div className="p-3.5 rounded-xl bg-white/90 dark:bg-[#08152E]/90 border border-sky-200/60 dark:border-sky-800/70 space-y-1.5">
                  <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                    Вы ещё не открывали инструкции в этой сессии
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Выберите любое пошаговое руководство из 128 инструкций — оно автоматически появится здесь для быстрого возврата.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {recentInstructions.map((inst) => (
                    <button
                      key={inst.id}
                      type="button"
                      onClick={() => {
                        playClickSound();
                        onSelectInstruction(inst);
                      }}
                      className="w-full p-2.5 rounded-xl bg-white dark:bg-[#08152E] hover:bg-sky-50 border border-sky-200/70 dark:border-sky-800 text-left flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-lg shrink-0">{inst.icon || '📘'}</span>
                        <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                          {inst.title}
                        </span>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                playClickSound();
                onNavigate('instructions');
              }}
              className="w-full py-2.5 px-3 rounded-xl bg-white dark:bg-[#08152E] hover:bg-sky-50 text-slate-900 dark:text-white border border-sky-200 dark:border-sky-700 font-extrabold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>Выбрать пошаговую инструкцию</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 3. Favorite Instructions & Upcoming Reminders */}
        {(blocksConfig.showFavorites || blocksConfig.showReminders) && (
          <div className="p-4 sm:p-5 rounded-2xl bg-[#F0F7FF] dark:bg-[#0E224A] border border-sky-200/80 dark:border-sky-800/70 flex flex-col justify-between gap-3">
            <div className="space-y-3">
              {blocksConfig.showFavorites && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                      <Star className="w-4 h-4 text-amber-500" />
                      Избранные инструкции
                    </span>
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      {favoriteInstructions.length} сохр.
                    </span>
                  </div>
                  {favoriteInstructions.length === 0 ? (
                    <div className="p-2.5 rounded-xl bg-white/90 dark:bg-[#08152E]/90 border border-sky-200/60 dark:border-sky-800 text-xs text-slate-600 dark:text-slate-300">
                      Нажмите «В избранное» внутри любой инструкции, чтобы закрепить её здесь под рукой.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {favoriteInstructions.slice(0, 2).map((inst) => (
                        <button
                          key={inst.id}
                          type="button"
                          onClick={() => {
                            playClickSound();
                            onSelectInstruction(inst);
                          }}
                          className="w-full p-2 rounded-xl bg-white dark:bg-[#08152E] border border-sky-200/70 dark:border-sky-800 text-left flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                            ★ {inst.title}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {blocksConfig.showReminders && (
                <div className="space-y-1.5 pt-1 border-t border-sky-200/60 dark:border-sky-800/60">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                      <Bell className="w-4 h-4" />
                      Ближайшие напоминания
                    </span>
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      {upcomingReminders.length} актив.
                    </span>
                  </div>
                  {upcomingReminders.slice(0, 2).map((rem) => (
                    <div
                      key={rem.id}
                      className="p-2 rounded-xl bg-white dark:bg-[#08152E] border border-sky-200/70 dark:border-sky-800 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-bold text-slate-900 dark:text-white truncate">
                        ⏰ {rem.title}
                      </span>
                      <span className="text-[11px] font-extrabold text-sky-700 dark:text-sky-300 shrink-0">
                        {rem.time}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                playClickSound();
                onNavigate('favorites');
              }}
              className="w-full py-2.5 px-3 rounded-xl bg-white dark:bg-[#08152E] hover:bg-sky-50 text-slate-900 dark:text-white border border-sky-200 dark:border-sky-700 font-extrabold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>Открыть Умный планировщик и Избранное</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Quick Family Circle & Digital Security Center Strip */}
      {blocksConfig.showFamily && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <div className="p-4 rounded-2xl bg-gradient-to-r from-[#F0F7FF] to-[#E0F2FE] dark:from-[#0E224A] dark:to-[#122B5C] border border-sky-200 dark:border-sky-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-white dark:bg-[#08152E] border border-sky-200 dark:border-sky-700 flex items-center justify-center text-sky-600 dark:text-sky-300 shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                  Семейный круг и помощь близких
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Пригласите родственника по коду, делитесь инструкциями и общими напоминаниями
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                onNavigate('family');
              }}
              className="px-4 py-2 rounded-xl bg-[#06132E] hover:bg-[#0D2758] text-white text-xs font-extrabold shrink-0 cursor-pointer"
            >
              Семейный круг →
            </button>
          </div>

          <div className="p-4 rounded-2xl bg-gradient-to-r from-[#F0F7FF] to-[#E0F2FE] dark:from-[#0E224A] dark:to-[#122B5C] border border-sky-200 dark:border-sky-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-white dark:bg-[#08152E] border border-sky-200 dark:border-sky-700 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                  Центр безопасности: СМС, ссылки и взлом
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Проверка подозрительных ссылок, сообщений и инструкции при взломе
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                onNavigate('scam');
              }}
              className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-extrabold shrink-0 cursor-pointer"
            >
              Моя безопасность →
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
