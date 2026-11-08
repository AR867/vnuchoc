import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Bookmark,
  BookmarkCheck,
  ChevronRight,
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  MessageSquare,
  HelpCircle,
  ShieldCheck,
  Clock,
  Layers,
  Sparkles,
  BookOpen,
  Check,
  History,
  Grid,
  Filter,
  Type,
  Maximize2,
  X,
} from 'lucide-react';
import { Instruction, ServiceCategory, ServiceItem } from '../../types/instructions';
import {
  ALL_INSTRUCTIONS,
  INSTRUCTION_CATEGORIES,
  SERVICES_CATALOG,
  getRelatedInstructions,
  getInstructionsByService,
  getServicesByCategory,
  doesInstructionMatchService,
  doesInstructionMatchCategory,
} from '../../data/instructions/index';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';
import { VinniFaceIcon, VinniSectionCompanion } from '../VinniMascot';
import { AnimatedBookIcon } from '../AnimatedSectionIcons';
import {
  InstructionFamilyAndVoiceBar,
  InstructionFeedbackCard,
  ProposeTopicBanner,
} from '../InstructionActionsAndFeedback';

interface InstructionsViewProps {
  selectedInstruction?: Instruction | null;
  onSelectInstruction: (inst: Instruction | null) => void;
  onAskVinni: (prompt: string) => void;
  initialSearchQuery?: string;
}

export const InstructionsView: React.FC<InstructionsViewProps> = ({
  selectedInstruction,
  onSelectInstruction,
  onAskVinni,
  initialSearchQuery = '',
}) => {
  const { playClickSound } = useSettings();
  const { favorites, isFavorite, toggleFavorite } = useAuth();

  // Tab mode: 'instructions' | 'services' | 'favorites' | 'recent'
  const [activeTab, setActiveTab] = useState<'instructions' | 'services' | 'favorites' | 'recent'>('instructions');

  // Filter & Search states
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>(initialSearchQuery);
  const [selectedServiceFilter, setSelectedServiceFilter] = useState<ServiceItem | null>(null);
  const [onlyNewFilter, setOnlyNewFilter] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<'default' | 'newest' | 'alphabetical'>('default');

  // Detail view reading options (persisted in localStorage)
  const [readingMode, setReadingMode] = useState<'detailed' | 'short'>('detailed');
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);
  const [detailFontSize, setDetailFontSizeState] = useState<'normal' | 'large' | 'huge'>(() => {
    try {
      const saved = localStorage.getItem('vnuchok_detail_fontsize');
      if (saved === 'normal' || saved === 'large' || saved === 'huge') return saved;
    } catch {}
    return 'large';
  });

  const setDetailFontSize = (size: 'normal' | 'large' | 'huge') => {
    setDetailFontSizeState(size);
    try {
      localStorage.setItem('vnuchok_detail_fontsize', size);
    } catch {}
  };

  // Progress tracking in localStorage
  const [readInstructionIds, setReadInstructionIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('vnuchok_read_instructions');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Recent history in localStorage
  const [recentInstructionIds, setRecentInstructionIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('vnuchok_recent_instructions');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Save read instructions to localStorage
  const toggleMarkAsRead = (id: string) => {
    playClickSound();
    setReadInstructionIds((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      try {
        localStorage.setItem('vnuchok_read_instructions', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  // Add to recents when opening detail
  const handleOpenDetail = (item: Instruction) => {
    playClickSound();
    setCurrentStepIndex(0);
    onSelectInstruction(item);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    setRecentInstructionIds((prev) => {
      const filtered = prev.filter((id) => id !== item.id);
      const next = [item.id, ...filtered].slice(0, 15);
      try {
        localStorage.setItem('vnuchok_recent_instructions', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const handleBackToList = () => {
    playClickSound();
    onSelectInstruction(null);
  };

  // Filter & sort instructions
  const filteredInstructions = useMemo(() => {
    const matched = ALL_INSTRUCTIONS.filter((item) => {
      // Only New filter
      if (onlyNewFilter && !item.isNew) {
        return false;
      }

      // Category match
      if (activeCategoryId !== 'all' && !doesInstructionMatchCategory(item, activeCategoryId)) {
        return false;
      }

      // Service filter match
      if (selectedServiceFilter && !doesInstructionMatchService(item, selectedServiceFilter.id)) {
        return false;
      }

      // Search match (by title, content, steps, mistakes, troubleshooting, service name, tags)
      const q = searchQuery.toLowerCase().trim();
      if (!q) return true;

      const inTitle = item.title.toLowerCase().includes(q);
      const inDesc = item.description.toLowerCase().includes(q);
      const inCategory = item.category.toLowerCase().includes(q);
      const inServiceName = (item.serviceName || '').toLowerCase().includes(q);
      const inPrereq = item.prerequisites.toLowerCase().includes(q);
      const inMistakes = (item.commonMistakes || '').toLowerCase().includes(q);
      const inTrouble = (item.troubleshooting || '').toLowerCase().includes(q);
      const inTags = (item.tags || []).some((t) => t.toLowerCase().includes(q));
      const inSteps = item.steps.some(
        (s) => s.title.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)
      );

      return inTitle || inDesc || inCategory || inServiceName || inPrereq || inMistakes || inTrouble || inTags || inSteps;
    });

    if (sortBy === 'newest') {
      return [...matched].sort((a, b) => Number(Boolean(b.isNew)) - Number(Boolean(a.isNew)));
    }
    if (sortBy === 'alphabetical') {
      return [...matched].sort((a, b) => a.title.localeCompare(b.title, 'ru'));
    }
    return matched;
  }, [activeCategoryId, selectedServiceFilter, searchQuery, onlyNewFilter, sortBy]);

  // Filter services catalog
  const filteredServices = useMemo(() => {
    const baseServices =
      activeCategoryId === 'all' ? SERVICES_CATALOG : getServicesByCategory(activeCategoryId);

    return baseServices.filter((srv) => {
      const q = searchQuery.toLowerCase().trim();
      if (!q) return true;

      return (
        srv.name.toLowerCase().includes(q) ||
        srv.shortDescription.toLowerCase().includes(q) ||
        srv.categoryName.toLowerCase().includes(q) ||
        srv.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [activeCategoryId, searchQuery]);

  // Favorite instructions list
  const favoriteInstructions = useMemo(() => {
    return ALL_INSTRUCTIONS.filter((inst) => favorites.includes(inst.id));
  }, [favorites]);

  // Recent instructions list
  const recentInstructions = useMemo(() => {
    return recentInstructionIds
      .map((id) => ALL_INSTRUCTIONS.find((inst) => inst.id === id))
      .filter((i): i is Instruction => Boolean(i));
  }, [recentInstructionIds]);

  // Popular instructions showcase list
  const popularInstructions = useMemo<Instruction[]>(() => {
    return ALL_INSTRUCTIONS.slice(0, 6);
  }, []);

  // -------------------------------------------------------------
  // DETAIL VIEW
  // -------------------------------------------------------------
  if (selectedInstruction) {
    const steps = selectedInstruction.steps;
    const isFirstStep = currentStepIndex === 0;
    const isLastStep = currentStepIndex === steps.length - 1;
    const currentStep = steps[currentStepIndex];
    const isRead = readInstructionIds.includes(selectedInstruction.id);
    const related = getRelatedInstructions(selectedInstruction, 3);

    // Font size classes
    const fontClasses = {
      normal: 'text-base sm:text-lg leading-relaxed',
      large: 'text-lg sm:text-xl leading-relaxed',
      huge: 'text-xl sm:text-2xl leading-relaxed font-medium',
    }[detailFontSize];

    return (
      <div className="max-w-3xl mx-auto space-y-6 animate-in fade-in pb-16">
        {/* Contextual Vinni 3.0 Companion with Virtual Tablet */}
        <VinniSectionCompanion
          section="instructions"
          instructionSelectedTitle={selectedInstruction.title}
          instructionJustCompleted={isRead}
          instructionStepNumber={currentStepIndex + 1}
          eventTriggerKey={`${selectedInstruction.id}_${isRead ? 'done' : 'open'}_${currentStepIndex}`}
          onAskVinni={onAskVinni}
        />

        {/* Navigation & Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            onClick={handleBackToList}
            className="inline-flex items-center gap-2 text-base font-extrabold text-sky-700 dark:text-sky-300 hover:text-sky-900 dark:hover:text-sky-100 transition-colors py-1.5 px-3 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800"
          >
            <ArrowLeft className="w-5 h-5" />
            <span>Назад ко всем инструкциям</span>
          </button>

          {/* Font Resizer */}
          <div className="inline-flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1 shadow-sm">
            <span className="text-xs font-bold text-slate-500 px-2 flex items-center gap-1">
              <Type className="w-3.5 h-3.5" /> Шрифт:
            </span>
            <button
              onClick={() => {
                playClickSound();
                setDetailFontSize('normal');
              }}
              className={`px-2 py-1 rounded-lg text-xs font-black transition-all ${
                detailFontSize === 'normal'
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Стандартный шрифт"
            >
              А
            </button>
            <button
              onClick={() => {
                playClickSound();
                setDetailFontSize('large');
              }}
              className={`px-2.5 py-1 rounded-lg text-sm font-black transition-all ${
                detailFontSize === 'large'
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Крупный шрифт"
            >
              А+
            </button>
            <button
              onClick={() => {
                playClickSound();
                setDetailFontSize('huge');
              }}
              className={`px-3 py-1 rounded-lg text-base font-black transition-all ${
                detailFontSize === 'huge'
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Максимально крупный шрифт"
            >
              А++
            </button>
          </div>
        </div>

        {/* Main Instruction Card */}
        <article className="p-6 sm:p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xl space-y-6">
          {/* Header & Badges */}
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-block px-3 py-1 rounded-full bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 font-extrabold text-xs uppercase tracking-wider">
                  {selectedInstruction.icon || '📖'} {selectedInstruction.category}
                </span>
                {selectedInstruction.serviceName && (
                  <span className="inline-block px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs">
                    {selectedInstruction.serviceName}
                  </span>
                )}
                {selectedInstruction.readTimeMinutes && (
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 font-medium">
                    <Clock className="w-3.5 h-3.5" /> ~{selectedInstruction.readTimeMinutes} мин
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-slate-100 tracking-tight leading-snug">
                {selectedInstruction.title}
              </h1>
              <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 font-medium leading-relaxed">
                {selectedInstruction.description}
              </p>
            </div>

            {/* Actions: Favorite & Read Check */}
            <div className="flex flex-col sm:flex-row gap-2 flex-shrink-0">
              <button
                onClick={() => {
                  playClickSound();
                  toggleFavorite(selectedInstruction.id);
                }}
                className={`p-3 rounded-2xl border transition-all ${
                  isFavorite(selectedInstruction.id)
                    ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-300 text-amber-600 shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
                title="Добавить в избранное"
                aria-label="В избранное"
              >
                {isFavorite(selectedInstruction.id) ? (
                  <BookmarkCheck className="w-6 h-6 fill-current" />
                ) : (
                  <Bookmark className="w-6 h-6" />
                )}
              </button>

              <button
                onClick={() => toggleMarkAsRead(selectedInstruction.id)}
                className={`p-3 rounded-2xl border transition-all ${
                  isRead
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 border-emerald-300 text-emerald-700 shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
                title={isRead ? 'Инструкция прочитана' : 'Отметить как прочитанную'}
                aria-label="Отметить как прочитанную"
              >
                <CheckCircle2 className={`w-6 h-6 ${isRead ? 'fill-emerald-500 text-white' : ''}`} />
              </button>
            </div>
          </div>

          {/* Voice Read-Aloud, Family Mode Share & Print Bar */}
          <InstructionFamilyAndVoiceBar instruction={selectedInstruction} />

          {/* Reading Mode Switcher: "Кратко" vs "Подробно" */}
          <div className="flex flex-col sm:flex-row gap-1 p-1.5 bg-slate-100 dark:bg-slate-800 rounded-2xl">
            <button
              onClick={() => {
                playClickSound();
                setReadingMode('detailed');
              }}
              className={`flex-1 py-2.5 px-3 rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition-all ${
                readingMode === 'detailed'
                  ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <BookOpen className="w-4 h-4 flex-shrink-0" />
              <span>Режим: Подробно по шагам</span>
            </button>
            <button
              onClick={() => {
                playClickSound();
                setReadingMode('short');
              }}
              className={`flex-1 py-2.5 px-3 rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition-all ${
                readingMode === 'short'
                  ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Sparkles className="w-4 h-4 flex-shrink-0" />
              <span>Режим: Краткая выжимка</span>
            </button>
          </div>

          {/* Target Audience & Prerequisites */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <span className="font-extrabold text-slate-900 dark:text-slate-100 block mb-1">
                👥 Кому пригодится:
              </span>
              <p className="text-slate-700 dark:text-slate-300">{selectedInstruction.targetAudience}</p>
            </div>
            <div className="p-4 rounded-2xl bg-sky-50/60 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900/50">
              <span className="font-extrabold text-sky-950 dark:text-sky-200 block mb-1">
                📋 Что понадобится:
              </span>
              <p className="text-sky-900 dark:text-sky-300">{selectedInstruction.prerequisites}</p>
            </div>
          </div>

          {/* ================= MODE: SHORT SUMMARY ================= */}
          {readingMode === 'short' ? (
            <div className="p-6 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 space-y-4">
              <div className="flex items-center gap-2">
                <span className="text-xl">⚡</span>
                <h2 className="text-xl font-black text-slate-900 dark:text-slate-100">
                  Краткие ключевые действия
                </h2>
              </div>

              {selectedInstruction.shortSummary && selectedInstruction.shortSummary.length > 0 ? (
                <ul className="space-y-3">
                  {selectedInstruction.shortSummary.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-3">
                      <span className="w-6 h-6 rounded-full bg-sky-500 text-white font-black text-xs flex items-center justify-center flex-shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <span className={fontClasses}>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <ul className="space-y-3">
                  {steps.map((s, idx) => (
                    <li key={idx} className="flex items-start gap-3">
                      <span className="w-6 h-6 rounded-full bg-sky-500 text-white font-black text-xs flex items-center justify-center flex-shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <div>
                        <strong className="block text-slate-900 dark:text-slate-100">{s.title}:</strong>
                        <span className={fontClasses}>{s.description}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <div className="pt-3 border-t border-sky-200 dark:border-sky-800 text-xs text-sky-800 dark:text-sky-300 font-medium">
                💡 Если нужен каждый шаг с картинками и экранами, переключитесь в режим «Подробно по шагам» вверху.
              </div>
            </div>
          ) : (
            /* ================= MODE: DETAILED STEP-BY-STEP WIZARD ================= */
            <div className="space-y-5">
              {/* Step Progress Bar */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider">
                  <span>
                    Шаг {currentStepIndex + 1} из {steps.length}: {currentStep.title}
                  </span>
                  <span>{Math.round(((currentStepIndex + 1) / steps.length) * 100)}%</span>
                </div>
                <div className="flex gap-1.5">
                  {steps.map((_, idx) => (
                    <button
                      key={idx}
                      onClick={() => {
                        playClickSound();
                        setCurrentStepIndex(idx);
                      }}
                      className={`h-2.5 flex-1 rounded-full transition-all cursor-pointer ${
                        idx === currentStepIndex
                          ? 'bg-sky-500 ring-2 ring-sky-300 dark:ring-sky-700'
                          : idx < currentStepIndex
                          ? 'bg-sky-400'
                          : 'bg-slate-200 dark:bg-slate-800'
                      }`}
                      title={`Перейти к шагу ${idx + 1}`}
                    />
                  ))}
                </div>
              </div>

              {/* Active Step Box */}
              <div className="p-6 rounded-3xl bg-sky-50/80 dark:bg-sky-950/30 border-2 border-sky-200 dark:border-sky-900/60 space-y-4 shadow-sm">
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-2xl bg-sky-500 text-white font-black flex items-center justify-center text-lg flex-shrink-0 shadow-sm">
                    {currentStepIndex + 1}
                  </span>
                  <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
                    {currentStep.title}
                  </h2>
                </div>

                <p className={`text-slate-800 dark:text-slate-200 ${fontClasses}`}>
                  {currentStep.description}
                </p>

                {currentStep.screenVisual && (
                  <div className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-sky-200 dark:border-sky-900/80 text-sm sm:text-base text-sky-950 dark:text-sky-200 flex items-start gap-3 shadow-xs">
                    <span className="text-xl flex-shrink-0">👀</span>
                    <div>
                      <strong className="block font-black text-sky-900 dark:text-sky-300 mb-0.5">
                        Что вы увидите на экране:
                      </strong>
                      <span>{currentStep.screenVisual}</span>
                    </div>
                  </div>
                )}

                {currentStep.detailTips && currentStep.detailTips.length > 0 ? (
                  <div className="p-4 bg-amber-50 dark:bg-amber-950/30 rounded-2xl border border-amber-200 dark:border-amber-900/50 text-sm text-amber-950 dark:text-amber-200 space-y-1">
                    <span className="font-bold block">
                      💡 Если нужная кнопка называется иначе / полезная деталь:
                    </span>
                    {currentStep.detailTips.map((tip, idx) => (
                      <p key={idx}>{tip}</p>
                    ))}
                  </div>
                ) : (
                  <div className="p-3.5 bg-amber-50/70 dark:bg-amber-950/20 rounded-2xl border border-amber-200/70 dark:border-amber-900/40 text-xs sm:text-sm text-amber-950 dark:text-amber-200">
                    <span className="font-bold">💡 Если кнопка называется иначе: </span>
                    На разных моделях телефонов и в новых версиях приложения название пункта может немного отличаться по смыслу — ориентируйтесь на значок или воспользуйтесь строкой поиска внутри настроек.
                  </div>
                )}

                {/* Ask Vinni about this specific step */}
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      playClickSound();
                      onAskVinni(
                        `Винни, объясни, пожалуйста, подробнее шаг ${currentStepIndex + 1} («${currentStep.title}») из инструкции «${selectedInstruction.title}». Что делать, если у меня на экране немного по-другому?`
                      );
                    }}
                    className="inline-flex items-center gap-2 py-2.5 px-4 rounded-xl bg-lime-300/90 hover:bg-lime-400 text-slate-950 font-extrabold text-xs sm:text-sm shadow-2xs transition-all cursor-pointer"
                  >
                    <VinniFaceIcon size={20} />
                    <span>Спросить Винни об этом шаге</span>
                  </button>
                </div>
              </div>

              {/* Next / Previous Buttons */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                <button
                  onClick={() => {
                    playClickSound();
                    if (!isFirstStep) setCurrentStepIndex((p) => p - 1);
                  }}
                  disabled={isFirstStep}
                  className="flex-1 py-4 px-5 rounded-2xl border-2 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-extrabold disabled:opacity-40 transition-all text-center text-base hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  ← Предыдущий шаг
                </button>
                <button
                  onClick={() => {
                    playClickSound();
                    if (!isLastStep) {
                      setCurrentStepIndex((p) => p + 1);
                    } else {
                      toggleMarkAsRead(selectedInstruction.id);
                      handleBackToList();
                    }
                  }}
                  className="flex-1 py-4 px-5 rounded-2xl bg-sky-500 hover:bg-sky-600 text-white font-black text-base shadow-lg transition-transform active:scale-95 text-center flex items-center justify-center gap-2"
                >
                  {isLastStep ? (
                    <>
                      <Check className="w-5 h-5" /> Завершить и закрыть
                    </>
                  ) : (
                    'Следующий шаг →'
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Common Mistakes & Troubleshooting */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-4 text-sm sm:text-base">
            <div className="p-4 rounded-2xl bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
              <div>
                <strong className="block font-black text-amber-900 dark:text-amber-300 mb-1">
                  Частые ошибки:
                </strong>
                <p className="text-slate-800 dark:text-slate-200">{selectedInstruction.commonMistakes}</p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 flex items-start gap-3">
              <HelpCircle className="w-6 h-6 text-emerald-600 dark:text-emerald-400 flex-shrink-0 mt-0.5" />
              <div>
                <strong className="block font-black text-emerald-900 dark:text-emerald-300 mb-1">
                  Что делать, если не получается:
                </strong>
                <p className="text-slate-800 dark:text-slate-200">{selectedInstruction.troubleshooting}</p>
              </div>
            </div>

            {selectedInstruction.securityTips && (
              <div className="p-4 rounded-2xl bg-rose-50/80 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 flex items-start gap-3">
                <ShieldCheck className="w-6 h-6 text-rose-600 dark:text-rose-400 flex-shrink-0 mt-0.5" />
                <div>
                  <strong className="block font-black text-rose-900 dark:text-rose-300 mb-1">
                    Совет по безопасности:
                  </strong>
                  <p className="text-slate-800 dark:text-slate-200">{selectedInstruction.securityTips}</p>
                </div>
              </div>
            )}
          </div>

          {/* Ask Vinni CTA — 4 Contextual Help Actions (Section 6) */}
          <div className="p-5 sm:p-6 rounded-3xl bg-lime-100/90 dark:bg-lime-950/40 border-2 border-lime-300 dark:border-lime-700/60 space-y-4">
            <div className="flex items-center gap-3">
              <VinniFaceIcon size={40} />
              <div>
                <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100">
                  Помощь Винни прямо по этой инструкции
                </h2>
                <p className="text-sm text-slate-700 dark:text-slate-300">
                  Нажмите на нужную кнопку — Винни сразу поймёт, какую инструкцию и какой шаг вы сейчас читаете:
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  onAskVinni(
                    `Винни, объясни мне это проще! Я читаю инструкцию «${selectedInstruction.title}» (${selectedInstruction.serviceName || selectedInstruction.category}). Расскажи самую суть простыми словами, без сложных терминов.`
                  );
                }}
                className="p-3.5 rounded-2xl bg-lime-400 hover:bg-lime-500 text-slate-950 font-black text-sm sm:text-base flex items-center gap-2.5 shadow-sm transition-transform active:scale-95 text-left cursor-pointer"
              >
                <span className="text-xl flex-shrink-0">✨</span>
                <span>Винни, объясни мне это проще</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  onAskVinni(
                    `У меня вопрос по шагу ${currentStepIndex + 1} («${currentStep.title}») в инструкции «${selectedInstruction.title}». Объясни подробнее, куда именно нажимать на экране?`
                  );
                }}
                className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 hover:bg-lime-50 dark:hover:bg-slate-800 border-2 border-lime-400 dark:border-lime-700 text-slate-900 dark:text-slate-100 font-extrabold text-sm sm:text-base flex items-center gap-2.5 shadow-2xs transition-transform active:scale-95 text-left cursor-pointer"
              >
                <span className="text-xl flex-shrink-0">❓</span>
                <span>Задать вопрос по текущему шагу</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  onAskVinni(
                    `В инструкции «${selectedInstruction.title}» мне встретился незнакомый термин. Объясни, пожалуйста, простыми словами все сложные слова из этой темы.`
                  );
                }}
                className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 hover:bg-lime-50 dark:hover:bg-slate-800 border-2 border-lime-400 dark:border-lime-700 text-slate-900 dark:text-slate-100 font-extrabold text-sm sm:text-base flex items-center gap-2.5 shadow-2xs transition-transform active:scale-95 text-left cursor-pointer"
              >
                <span className="text-xl flex-shrink-0">📖</span>
                <span>Объяснить незнакомый термин</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  onAskVinni(
                    `Я выполняю инструкцию «${selectedInstruction.title}» (сейчас на шаге ${currentStepIndex + 1}: «${currentStep.title}»), но у меня действие не получилось. Подскажи, в чём может быть причина и как попробовать по-другому?`
                  );
                }}
                className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 hover:bg-lime-50 dark:hover:bg-slate-800 border-2 border-lime-400 dark:border-lime-700 text-slate-900 dark:text-slate-100 font-extrabold text-sm sm:text-base flex items-center gap-2.5 shadow-2xs transition-transform active:scale-95 text-left cursor-pointer"
              >
                <span className="text-xl flex-shrink-0">🛠️</span>
                <span>Сообщить, что действие не получилось</span>
              </button>
            </div>
          </div>

          {/* Feedback & Rating Card */}
          <InstructionFeedbackCard instruction={selectedInstruction} />

          {/* Related Instructions */}
          {related.length > 0 && (
            <div className="border-t border-slate-100 dark:border-slate-800 pt-5 space-y-3">
              <h2 className="text-base font-black text-slate-900 dark:text-slate-100">
                Связанные полезные инструкции:
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {related.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => handleOpenDetail(item)}
                    className="p-3 text-left rounded-2xl bg-slate-50 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/40 border border-slate-200 dark:border-slate-700 hover:border-sky-300 transition-all cursor-pointer group"
                  >
                    <span className="text-xs font-bold text-slate-500 block mb-1">
                      {item.icon || '📖'} {item.serviceName || item.category}
                    </span>
                    <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100 group-hover:text-sky-600 dark:group-hover:text-sky-400 line-clamp-2">
                      {item.title}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Footer Metadata */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400 pt-4 border-t border-slate-100 dark:border-slate-800">
            <span>📅 Дата последней проверки материала: {selectedInstruction.verifiedDate}</span>
            {selectedInstruction.sourceUrl && (
              <a
                href={selectedInstruction.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sky-600 dark:text-sky-400 hover:underline font-bold"
              >
                Официальный сайт ({selectedInstruction.sourceLabel || 'ссылка'}){' '}
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </article>
      </div>
    );
  }

  // -------------------------------------------------------------
  // CATALOG & LIST VIEW
  // -------------------------------------------------------------
  return (
    <div className="space-y-6 animate-in fade-in pb-16">
      {/* Next Gen Knowledge Library Hero Header */}
      <div className="relative overflow-hidden flex flex-col lg:flex-row lg:items-center justify-between gap-5 p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-[#06132E] via-[#0A214C] to-[#0284C7] text-white border border-sky-400/40 shadow-xl">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-20 w-72 h-72 rounded-full bg-sky-300/20 blur-3xl"
        />
        <div className="relative z-10 flex items-start sm:items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-white/15 backdrop-blur-md border border-sky-300/40 flex items-center justify-center flex-shrink-0 shadow-sm">
            <AnimatedBookIcon size={50} />
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-400/20 border border-sky-300/35 text-sky-100 text-xs font-extrabold mb-2">
              <Sparkles className="w-3.5 h-3.5 text-sky-300" />
              <span>Профессиональная библиотека знаний Внучка</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
              Каталог пошаговых инструкций
            </h1>
            <p className="text-sm sm:text-base text-sky-100 mt-1.5 max-w-2xl font-medium leading-relaxed">
              Понятные руководства по всем основным сервисам: Госуслуги, СберБанк, мессенджер MAX, запись к врачу, оплата ЖКХ, настройка смартфонов Android и iPhone и защита от обмана.
            </p>
          </div>
        </div>
        <div className="relative z-10 flex flex-wrap items-center gap-2 text-xs font-extrabold text-white bg-white/15 backdrop-blur-md border border-sky-300/35 px-4 py-3 rounded-2xl w-fit flex-shrink-0">
          <span>📚 Инструкций: {ALL_INSTRUCTIONS.length}</span>
          <span>•</span>
          <span>🏛️ Сервисов: {SERVICES_CATALOG.length}</span>
          <span>•</span>
          <span>✅ Прочитано: {readInstructionIds.length}</span>
        </div>
      </div>

      {/* Contextual Vinni 3.0 Companion with Virtual Tablet */}
      <VinniSectionCompanion
        section="instructions"
        instructionSelectedTitle={selectedServiceFilter?.name || null}
        onAskVinni={onAskVinni}
      />

      {/* Large Prominent Search Bar */}
      <div className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-[#0B1936] border border-sky-200/90 dark:border-sky-800/70 shadow-sm space-y-3">
        <div className="relative">
          <Search className="absolute left-4 top-4 w-5 h-5 text-sky-600 dark:text-sky-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Крупный поиск по названию сервиса или задаче (например: Госуслуги, врач, СберБанк, MAX, ЖКХ)..."
            className="w-full pl-12 pr-24 py-3.5 bg-[#F4F8FD] dark:bg-[#061126] border-2 border-sky-200 dark:border-sky-800 rounded-2xl focus:outline-none focus:border-sky-500 text-base sm:text-lg font-semibold text-slate-900 dark:text-white"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-3.5 top-3.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Очистить</span>
            </button>
          )}
        </div>

        {/* Quick Topic Chips */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Быстрый фильтр по частым сервисам:
          </span>
          {(searchQuery || selectedServiceFilter || activeCategoryId !== 'all') && (
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setSearchQuery('');
                setSelectedServiceFilter(null);
                setActiveCategoryId('all');
              }}
              className="inline-flex items-center gap-1 text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
            >
              <span>Сбросить все фильтры</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5 sm:gap-2">
          {[
            { label: '📧 Почта Mail.ru', query: 'Почта Mail.ru' },
            { label: '✉️ Яндекс Почта', query: 'Яндекс Почта' },
            { label: '📩 Gmail и Chrome', query: 'Google' },
            { label: '📱 Android и iPhone', query: 'смартфон' },
            { label: '🔠 Крупный шрифт', query: 'шрифт' },
            { label: '🛡️ Защита от мошенников', query: 'мошенни' },
            { label: '🩺 Запись к врачу', query: 'врач' },
            { label: '📑 Пенсии и СФР', query: 'пенси' },
            { label: '🎗️ Поддержка участников СВО', query: 'СВО' },
            { label: '🏛️ Госуслуги и МФЦ', query: 'Госуслуги' },
            { label: '🏷️ Честный ЗНАК', query: 'Честный ЗНАК' },
            { label: '💊 Аптека.ру и лекарства', query: 'лекарств' },
            { label: '🟢 СберБанк и СБП', query: 'СберБанк' },
            { label: '📦 Почта России и СДЭК', query: 'Почта России' },
            { label: '💬 MAX и ВКонтакте', query: 'ВКонтакте' },
            { label: '🛒 Ozon, WB и Лавка', query: 'Ozon' },
            { label: '🏠 Госуслуги Дом и ЖКХ', query: 'ЖКХ' },
          ].map((chip) => {
            const isSelected = searchQuery.toLowerCase() === chip.query.toLowerCase();
            return (
              <button
                key={chip.label}
                type="button"
                onClick={() => {
                  playClickSound();
                  setActiveTab('instructions');
                  setSelectedServiceFilter(null);
                  setActiveCategoryId('all');
                  setSearchQuery(isSelected ? '' : chip.query);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-[#06132E] text-white dark:bg-sky-500 dark:text-slate-950 shadow-sm'
                    : 'bg-[#F0F7FF] dark:bg-[#10254F] text-slate-800 dark:text-sky-100 hover:bg-sky-100 dark:hover:bg-sky-800/70 border border-sky-200/70 dark:border-sky-800/60'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Dedicated Popular Instructions Showcase (when not filtering by search) */}
      {!searchQuery && activeCategoryId === 'all' && !selectedServiceFilter && activeTab === 'instructions' && (
        <section
          aria-label="Популярные инструкции"
          className="p-5 sm:p-6 rounded-3xl bg-gradient-to-br from-[#F0F7FF] via-white to-[#E0F2FE]/60 dark:from-[#0B1936] dark:via-[#0E2147] dark:to-[#102857] border border-sky-200 dark:border-sky-800/80 shadow-xs space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wider text-sky-700 dark:text-sky-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span>Самые востребованные руководства</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
                Популярные инструкции
              </h2>
            </div>
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
              Рекомендовано для ежедневных задач
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {popularInstructions.map((item) => (
              <button
                key={`pop_${item.id}`}
                type="button"
                onClick={() => handleOpenDetail(item)}
                className="p-4 rounded-2xl bg-white dark:bg-[#08152E] hover:bg-sky-50/70 dark:hover:bg-[#10254F] border border-sky-200/90 dark:border-sky-800 hover:border-sky-500 text-left transition-all hover:-translate-y-0.5 cursor-pointer flex flex-col justify-between group shadow-2xs"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="px-2.5 py-0.5 rounded-lg bg-[#F0F7FF] dark:bg-[#10254F] text-sky-800 dark:text-sky-200 text-[11px] font-black">
                      {item.icon || '📖'} {item.serviceName || item.category}
                    </span>
                    <span className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400">
                      {item.steps.length} шагов
                    </span>
                  </div>
                  <div className="font-black text-sm sm:text-base text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 line-clamp-2 leading-snug">
                    {item.title}
                  </div>
                </div>
                <div className="mt-3 pt-2 border-t border-slate-100 dark:border-sky-900/50 flex items-center justify-between text-xs font-extrabold text-sky-600 dark:text-sky-400">
                  <span>Открыть по шагам</span>
                  <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Main Tabs: All Instructions / Services Catalog / Favorites / Recent */}
      <div className="flex flex-wrap items-center gap-2 border-b border-sky-200/80 dark:border-sky-900/60 pb-3">
        <button
          type="button"
          onClick={() => {
            playClickSound();
            setActiveTab('instructions');
          }}
          className={`py-2.5 px-5 rounded-2xl font-black text-sm flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'instructions'
              ? 'bg-[#06132E] text-white dark:bg-sky-500 dark:text-slate-950 shadow-md'
              : 'bg-white dark:bg-[#0B1936] border border-sky-200 dark:border-sky-800 text-slate-700 dark:text-slate-300 hover:border-sky-400'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          <span>Все инструкции ({filteredInstructions.length})</span>
        </button>

        <button
          type="button"
          onClick={() => {
            playClickSound();
            setActiveTab('services');
          }}
          className={`py-2.5 px-5 rounded-2xl font-black text-sm flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'services'
              ? 'bg-[#06132E] text-white dark:bg-sky-500 dark:text-slate-950 shadow-md'
              : 'bg-white dark:bg-[#0B1936] border border-sky-200 dark:border-sky-800 text-slate-700 dark:text-slate-300 hover:border-sky-400'
          }`}
        >
          <Grid className="w-4 h-4" />
          <span>Каталог сервисов ({SERVICES_CATALOG.length})</span>
        </button>

        <button
          type="button"
          onClick={() => {
            playClickSound();
            setActiveTab('favorites');
          }}
          className={`py-2.5 px-5 rounded-2xl font-black text-sm flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'favorites'
              ? 'bg-[#0284C7] text-white shadow-md'
              : 'bg-white dark:bg-[#0B1936] border border-sky-200 dark:border-sky-800 text-slate-700 dark:text-slate-300 hover:border-sky-400'
          }`}
        >
          <Bookmark className="w-4 h-4" />
          <span>Избранные инструкции ({favoriteInstructions.length})</span>
        </button>

        <button
          type="button"
          onClick={() => {
            playClickSound();
            setActiveTab('recent');
          }}
          className={`py-2.5 px-5 rounded-2xl font-black text-sm flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'recent'
              ? 'bg-[#06132E] text-white dark:bg-sky-500 dark:text-slate-950 shadow-md'
              : 'bg-white dark:bg-[#0B1936] border border-sky-200 dark:border-sky-800 text-slate-700 dark:text-slate-300 hover:border-sky-400'
          }`}
        >
          <History className="w-4 h-4" />
          <span>Недавно просмотренные ({recentInstructions.length})</span>
        </button>
      </div>

      {/* Categories Cards Filter with Clear Indicators */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs font-extrabold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
          <span>Карточки категорий ({INSTRUCTION_CATEGORIES.length} направлений):</span>
          {activeCategoryId !== 'all' && (
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setActiveCategoryId('all');
                setSelectedServiceFilter(null);
              }}
              className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
            >
              Показать все категории
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-2 pb-1">
          <button
            type="button"
            onClick={() => {
              playClickSound();
              setActiveCategoryId('all');
              setSelectedServiceFilter(null);
            }}
            className={`px-4 py-2 rounded-2xl text-xs sm:text-sm font-black whitespace-nowrap transition-all cursor-pointer ${
              activeCategoryId === 'all'
                ? 'bg-[#06132E] text-white dark:bg-sky-500 dark:text-slate-950 shadow-sm'
                : 'bg-white dark:bg-[#0B1936] border border-sky-200 dark:border-sky-800 text-slate-700 dark:text-slate-300 hover:border-sky-400'
            }`}
          >
            Все категории ({ALL_INSTRUCTIONS.length})
          </button>

          {INSTRUCTION_CATEGORIES.map((cat) => {
            const catCount = ALL_INSTRUCTIONS.filter((inst) =>
              doesInstructionMatchCategory(inst, cat.id)
            ).length;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  playClickSound();
                  setActiveCategoryId(cat.id);
                  setSelectedServiceFilter(null);
                }}
                className={`px-3.5 py-2 rounded-2xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
                  activeCategoryId === cat.id
                    ? 'bg-[#0284C7] text-white shadow-md'
                    : 'bg-white dark:bg-[#0B1936] border border-sky-200/80 dark:border-sky-800 text-slate-700 dark:text-slate-300 hover:border-sky-400'
                }`}
              >
                <span>{cat.icon}</span>
                <span>{cat.shortName}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                    activeCategoryId === cat.id
                      ? 'bg-white/25 text-white'
                      : 'bg-[#F0F7FF] dark:bg-[#10254F] text-sky-700 dark:text-sky-300'
                  }`}
                >
                  {catCount}
                </span>
              </button>
            );
          })}
        </div>

        {/* Sorting & "New December 2026" Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setOnlyNewFilter((prev) => !prev);
                setActiveTab('instructions');
              }}
              className={`px-4 py-2 rounded-2xl text-xs sm:text-sm font-black inline-flex items-center gap-2 transition-all cursor-pointer ${
                onlyNewFilter
                  ? 'bg-[#0284C7] text-white shadow-sm'
                  : 'bg-[#F0F7FF] dark:bg-[#10254F] border border-sky-300 dark:border-sky-700 text-sky-900 dark:text-sky-200 hover:bg-sky-100'
              }`}
            >
              <span>🎄 Новинки обновления (Декабрь 2026)</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-extrabold text-slate-500 dark:text-slate-400">
              Сортировка:
            </span>
            <select
              aria-label="Сортировка инструкций"
              value={sortBy}
              onChange={(e) => {
                playClickSound();
                setSortBy(e.target.value as 'default' | 'newest' | 'alphabetical');
              }}
              className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#0B1936] border border-sky-200 dark:border-sky-800 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500"
            >
              <option value="default">По умолчанию (сначала актуальные)</option>
              <option value="newest">🎄 Сначала новинки декабря 2026</option>
              <option value="alphabetical">По алфавиту (А–Я)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Active Service Filter banner (if filtered by clicking on a specific service card) */}
      {selectedServiceFilter && (
        <div className="p-4 rounded-2xl bg-[#F0F7FF] dark:bg-sky-950/50 border border-sky-300 dark:border-sky-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-2xl">{selectedServiceFilter.icon}</span>
            <div>
              <span className="text-xs font-bold text-sky-800 dark:text-sky-300 uppercase">
                Показаны инструкции для сервиса:
              </span>
              <h2 className="text-base font-black text-slate-900 dark:text-slate-100">
                {selectedServiceFilter.name}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              playClickSound();
              setSelectedServiceFilter(null);
            }}
            className="py-1.5 px-3 rounded-xl bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700 text-xs font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-100 inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Показать все сервисы</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ================= TAB 1: ALL INSTRUCTIONS ================= */}
      {activeTab === 'instructions' && (
        <>
          {filteredInstructions.length === 0 ? (
            <div className="p-10 text-center bg-white dark:bg-[#0B1936] rounded-3xl border border-sky-200 dark:border-sky-800 space-y-4">
              <span className="text-4xl block">🔍</span>
              <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200">
                Ничего не нашлось по вашему запросу
              </h2>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                Попробуйте изменить формулировку, выбрать категорию «Все» или задать вопрос Винни напрямую.
              </p>
              <button
                type="button"
                onClick={() => onAskVinni(searchQuery || 'Помоги найти нужную инструкцию')}
                className="inline-flex items-center gap-2 px-6 py-3 bg-[#0284C7] hover:bg-[#0369A1] text-white font-black rounded-2xl text-sm transition-transform active:scale-95 shadow-md cursor-pointer"
              >
                <VinniFaceIcon size={24} />
                <span>Спросить Винни про «{searchQuery || 'этот сервис'}»</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
              {filteredInstructions.map((item) => {
                const isRead = readInstructionIds.includes(item.id);

                return (
                  <div
                    key={item.id}
                    onClick={() => handleOpenDetail(item)}
                    className="vn-spatial-card relative overflow-hidden p-5 sm:p-6 rounded-3xl bg-white dark:bg-[#0B1936] border border-sky-200/90 dark:border-sky-800/80 hover:border-sky-500 cursor-pointer flex flex-col justify-between group"
                  >
                    <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-[#06132E] via-[#0284C7] to-[#38BDF8] opacity-80" />
                    <div>
                      {/* Top Badges */}
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="inline-block px-3 py-1 rounded-xl bg-[#F0F7FF] dark:bg-[#10254F] text-sky-900 dark:text-sky-200 border border-sky-200/80 dark:border-sky-700/60 text-xs font-extrabold">
                            {item.icon || '📖'} {item.serviceName || item.category}
                          </span>
                          {item.isNew && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-900/70 text-sky-800 dark:text-sky-200 text-xs font-black">
                              ✨ Новое
                            </span>
                          )}
                          {isRead && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-bold">
                              <Check className="w-3 h-3" /> Изучено
                            </span>
                          )}
                        </div>

                        {isFavorite(item.id) && (
                          <BookmarkCheck className="w-5 h-5 text-amber-500 fill-current flex-shrink-0" />
                        )}
                      </div>

                      {/* Title & Description */}
                      <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors leading-snug">
                        {item.title}
                      </h2>
                      <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 line-clamp-2 leading-relaxed">
                        {item.description}
                      </p>
                    </div>

                    {/* Footer Row */}
                    <div className="flex items-center justify-between pt-4 mt-4 border-t border-slate-100 dark:border-sky-900/50 text-xs font-extrabold text-sky-600 dark:text-sky-400">
                      <span className="px-2.5 py-1 rounded-lg bg-[#F0F7FF] dark:bg-[#10254F] text-slate-700 dark:text-sky-200">
                        {item.steps.length}{' '}
                        {item.steps.length === 1
                          ? 'понятный шаг'
                          : item.steps.length >= 2 && item.steps.length <= 4
                            ? 'понятных шага'
                            : 'понятных шагов'}
                      </span>
                      <span className="flex items-center gap-1 group-hover:translate-x-1 transition-transform">
                        Открыть руководство <ChevronRight className="w-4 h-4" />
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ================= TAB 2: SERVICES CATALOG ================= */}
      {activeTab === 'services' && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-400 font-medium">
            Выберите интересующий сервис, чтобы просмотреть подробную информацию, официальный сайт и все руководства по нему.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredServices.map((service) => {
              const count = getInstructionsByService(service.id).length;

              return (
                <div
                  key={service.id}
                  onClick={() => {
                    playClickSound();
                    setSelectedServiceFilter(service);
                    setActiveTab('instructions');
                  }}
                  className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-400 shadow-sm hover:shadow-md transition-all cursor-pointer flex flex-col justify-between group"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-3xl">{service.icon}</span>
                      <span className="text-xs font-extrabold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 px-2.5 py-1 rounded-full">
                        {count > 0 ? `${count} ${count === 1 ? 'инструкция' : count < 5 ? 'инструкции' : 'инструкций'}` : 'Справочник'}
                      </span>
                    </div>

                    <h2 className="text-lg font-black text-slate-900 dark:text-slate-100 group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                      {service.name}
                    </h2>
                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                      {service.categoryName}
                    </p>
                    <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 line-clamp-2 leading-relaxed">
                      {service.shortDescription}
                    </p>
                  </div>

                  <div className="pt-3 mt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-bold text-sky-600 dark:text-sky-400">
                    <span>Открыть руководства</span>
                    <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================= TAB: FAVORITES ================= */}
      {activeTab === 'favorites' && (
        <div className="space-y-4">
          {favoriteInstructions.length === 0 ? (
            <div className="p-10 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-3">
              <Bookmark className="w-12 h-12 text-amber-400 mx-auto" />
              <h2 className="text-xl font-bold text-slate-700 dark:text-slate-300">
                В избранном пока нет инструкций
              </h2>
              <p className="text-sm text-slate-500 max-w-sm mx-auto">
                Нажмите на значок закладки внутри любой инструкции, чтобы сохранить её сюда для быстрого доступа.
              </p>
              <button
                onClick={() => setActiveTab('instructions')}
                className="inline-flex items-center gap-2 px-6 py-3 bg-sky-500 hover:bg-sky-600 text-white font-bold rounded-2xl text-sm cursor-pointer"
              >
                <span>Перейти ко всем инструкциям</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {favoriteInstructions.map((item) => (
                <div
                  key={item.id}
                  onClick={() => handleOpenDetail(item)}
                  className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900/60 hover:border-amber-400 shadow-sm transition-all cursor-pointer flex flex-col justify-between group"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-bold">
                        {item.icon} {item.serviceName || item.category}
                      </span>
                      <BookmarkCheck className="w-4 h-4 text-amber-500 fill-current" />
                    </div>
                    <h2 className="text-lg font-black text-slate-900 dark:text-slate-100 group-hover:text-sky-600">
                      {item.title}
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                      {item.description}
                    </p>
                  </div>
                  <div className="pt-3 mt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-bold text-sky-600 flex items-center justify-between">
                    <span>{item.steps.length} шагов</span>
                    <span>Открыть инструкцию →</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 3: RECENTLY VIEWED ================= */}
      {activeTab === 'recent' && (
        <div className="space-y-4">
          {recentInstructions.length === 0 ? (
            <div className="p-10 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-3">
              <History className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto" />
              <h2 className="text-xl font-bold text-slate-700 dark:text-slate-300">
                История просмотров пока пуста
              </h2>
              <p className="text-sm text-slate-500 max-w-sm mx-auto">
                Здесь будут появляться инструкции, которые вы открывали недавно, чтобы к ним можно было быстро вернуться.
              </p>
              <button
                onClick={() => setActiveTab('instructions')}
                className="inline-flex items-center gap-2 px-6 py-3 bg-sky-500 hover:bg-sky-600 text-white font-bold rounded-2xl text-sm"
              >
                <span>Перейти к каталогу инструкций</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {recentInstructions.map((item) => (
                <div
                  key={item.id}
                  onClick={() => handleOpenDetail(item)}
                  className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-400 shadow-sm transition-all cursor-pointer flex flex-col justify-between group"
                >
                  <div>
                    <span className="inline-block px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold mb-2">
                      {item.icon} {item.category}
                    </span>
                    <h2 className="text-lg font-black text-slate-900 dark:text-slate-100 group-hover:text-sky-600">
                      {item.title}
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                      {item.description}
                    </p>
                  </div>
                  <div className="pt-3 mt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-bold text-sky-600 flex items-center justify-between">
                    <span>{item.steps.length} шагов</span>
                    <span>Открыть снова →</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Propose New Instruction Topic / Report Error */}
      <ProposeTopicBanner />
    </div>
  );
};
