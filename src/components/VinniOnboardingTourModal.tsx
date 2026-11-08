import React, { useState, useEffect } from 'react';
import {
  X,
  Volume2,
  ChevronRight,
  ChevronLeft,
  Sparkles,
  CheckCircle2,
  Eye,
  Play,
  Smile,
  Search,
} from 'lucide-react';
import {
  VINNI_ONBOARDING_TOUR_STEPS,
  markOnboardingCompleted,
  type OnboardingTourStep,
} from '../utils/vnuchok10.ts';
import {
  VINNI_EMOTION_REGISTRY,
  VINNI_EMOTION_GROUPS,
  computeEmotionAnimatorStyles,
  type VinniEmotionDefinition,
  type VinniEmotionGroup,
} from '../utils/vinniEmotions100.ts';
import { VinniMascot } from './VinniMascot.tsx';
import { useSettings } from '../context/SettingsContext.tsx';
import { ViewType } from '../types/index.ts';

interface VinniOnboardingTourModalProps {
  isOpen: boolean;
  initialTab?: 'tour' | 'emotions';
  onClose: () => void;
  onNavigate: (view: ViewType) => void;
}

export const VinniOnboardingTourModal: React.FC<VinniOnboardingTourModalProps> = ({
  isOpen,
  initialTab = 'tour',
  onClose,
  onNavigate,
}) => {
  const { settings, toggleComfortableMode, speakText, playClickSound } = useSettings();
  const [activeTab, setActiveTab] = useState<'tour' | 'emotions'>(initialTab);
  const [stepIndex, setStepIndex] = useState(0);
  const [selectedEmotion, setSelectedEmotion] = useState<VinniEmotionDefinition>(VINNI_EMOTION_REGISTRY[0]);
  const [emotionGroupFilter, setEmotionGroupFilter] = useState<VinniEmotionGroup | 'all'>('all');
  const [emotionSearch, setEmotionSearch] = useState('');

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const currentStep: OnboardingTourStep =
    VINNI_ONBOARDING_TOUR_STEPS[stepIndex] || VINNI_ONBOARDING_TOUR_STEPS[0];

  const handleFinishTour = () => {
    playClickSound();
    markOnboardingCompleted();
    onClose();
  };

  const handleActionStep = (step: OnboardingTourStep) => {
    playClickSound();
    markOnboardingCompleted();
    onClose();
    onNavigate((step.targetSection || 'home') as ViewType);
  };

  const filteredEmotions = VINNI_EMOTION_REGISTRY.filter((em) => {
    if (emotionGroupFilter !== 'all' && em.group !== emotionGroupFilter) return false;
    if (emotionSearch.trim()) {
      const q = emotionSearch.trim().toLowerCase();
      return (
        em.nameRu.toLowerCase().includes(q) ||
        em.vinniPhrase.toLowerCase().includes(q) ||
        String(em.code) === q
      );
    }
    return true;
  });

  const animatorStyle = computeEmotionAnimatorStyles(
    selectedEmotion,
    Boolean(settings.reduceMotion)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-md p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Знакомство с Винни и 100 эмоций"
    >
      <div className="relative w-full max-w-4xl rounded-3xl bg-white dark:bg-slate-900 border-2 border-sky-200 dark:border-slate-700 shadow-2xl overflow-hidden my-auto">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-600 text-white">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-white/20 font-bold text-lg">
              💙
            </span>
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                {activeTab === 'tour'
                  ? 'Знакомство с помощником Винни'
                  : 'Каталог 100 живых эмоций Винни'}
              </h2>
              <p className="text-xs sm:text-sm text-sky-100">
                Декабрьское обновление 2026 • Персональная забота и поддержка
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setActiveTab('tour');
              }}
              className={`px-3.5 py-2 rounded-xl text-sm font-bold transition cursor-pointer ${
                activeTab === 'tour'
                  ? 'bg-white text-sky-700 shadow-sm'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              Экскурсия (9 шагов)
            </button>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setActiveTab('emotions');
              }}
              className={`px-3.5 py-2 rounded-xl text-sm font-bold transition flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'emotions'
                  ? 'bg-white text-sky-700 shadow-sm'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              <Smile className="w-4 h-4" />
              100 эмоций Винни
            </button>
            <button
              type="button"
              onClick={handleFinishTour}
              className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white transition cursor-pointer"
              aria-label="Закрыть окно"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {activeTab === 'tour' ? (
          <div className="p-6 sm:p-8 space-y-6">
            {/* Step progress */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                {VINNI_ONBOARDING_TOUR_STEPS.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStepIndex(idx)}
                    className={`h-3 rounded-full transition-all cursor-pointer ${
                      idx === stepIndex
                        ? 'w-10 bg-sky-600'
                        : idx < stepIndex
                        ? 'w-4 bg-emerald-500'
                        : 'w-4 bg-slate-200 dark:bg-slate-700'
                    }`}
                    aria-label={`Шаг ${idx + 1}: ${s.title}`}
                  />
                ))}
              </div>
              <span className="text-sm font-bold text-slate-600 dark:text-slate-300">
                Шаг {stepIndex + 1} из {VINNI_ONBOARDING_TOUR_STEPS.length}
              </span>
            </div>

            {/* Step card */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center bg-sky-50/80 dark:bg-slate-800/70 rounded-3xl p-6 border border-sky-100 dark:border-slate-700">
              <div className="md:col-span-4 flex flex-col items-center text-center space-y-3">
                <div className="relative p-4 rounded-3xl bg-white dark:bg-slate-900 shadow-md border border-sky-100 dark:border-slate-700">
                  <VinniMascot
                    emotion="happy"
                    size="lg"
                    bubbleText={currentStep.title}
                  />
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-200">
                  <Sparkles className="w-3.5 h-3.5" />
                  Винни всегда рядом
                </span>
              </div>

              <div className="md:col-span-8 space-y-4">
                <h3 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white leading-tight">
                  {currentStep.title}
                </h3>
                <p className="text-lg text-slate-700 dark:text-slate-200 leading-relaxed">
                  {currentStep.description}
                </p>

                <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-sky-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-base font-medium">
                  💬 <span className="italic">«{currentStep.vinniSpeech}»</span>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => speakText(currentStep.vinniSpeech)}
                    className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-sky-100 hover:bg-sky-200 dark:bg-sky-900/60 dark:hover:bg-sky-900 text-sky-900 dark:text-sky-100 font-bold text-base transition cursor-pointer"
                  >
                    <Volume2 className="w-5 h-5" />
                    Озвучить голосом
                  </button>

                  {currentStep.targetSection && (
                    <button
                      type="button"
                      onClick={() => handleActionStep(currentStep)}
                      className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-base shadow-sm transition cursor-pointer"
                    >
                      <Play className="w-4 h-4" />
                      {currentStep.actionLabel || 'Открыть раздел'}
                    </button>
                  )}

                  {currentStep.interactiveType === 'font_size' && (
                    <button
                      type="button"
                      onClick={() => {
                        playClickSound();
                        toggleComfortableMode();
                      }}
                      className={`inline-flex items-center gap-2 px-4 py-3 rounded-2xl font-bold text-base border-2 transition cursor-pointer ${
                        settings.comfortableMode
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-amber-50 text-amber-900 border-amber-400 hover:bg-amber-100'
                      }`}
                    >
                      <Eye className="w-5 h-5" />
                      {settings.comfortableMode
                        ? 'Режим «Мне удобно» включён ✓'
                        : 'Включить «Мне удобно» прямо сейчас'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Footer controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={handleFinishTour}
                className="px-4 py-2.5 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-base cursor-pointer"
              >
                Пропустить знакомство
              </button>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={stepIndex === 0}
                  onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-bold disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                  Назад
                </button>

                {stepIndex < VINNI_ONBOARDING_TOUR_STEPS.length - 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setStepIndex((prev) =>
                        Math.min(VINNI_ONBOARDING_TOUR_STEPS.length - 1, prev + 1)
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold shadow-sm cursor-pointer"
                  >
                    Далее
                    <ChevronRight className="w-5 h-5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleFinishTour}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-sm cursor-pointer"
                  >
                    <CheckCircle2 className="w-5 h-5" />
                    Завершить знакомство
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* 100 EMOTIONS CATALOG TAB */
          <div className="p-6 sm:p-8 space-y-6">
            {/* Active Selected Emotion Showcase */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center p-5 rounded-3xl bg-gradient-to-br from-sky-50 to-indigo-50 dark:from-slate-800 dark:to-slate-800/70 border border-sky-200 dark:border-slate-700">
              <div className="md:col-span-4 flex flex-col items-center text-center">
                <div
                  style={{
                    transform: animatorStyle.transformCss,
                    transition: animatorStyle.transitionCss,
                  }}
                  className="p-4 rounded-3xl bg-white dark:bg-slate-900 shadow-lg border-2 border-sky-200 dark:border-slate-700"
                >
                  <VinniMascot
                    emotion={selectedEmotion.baseState as any}
                    size="lg"
                    bubbleText={selectedEmotion.vinniPhrase}
                  />
                </div>
                <span className="mt-2 text-xs font-bold px-3 py-1 rounded-full bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                  Эмоция #{selectedEmotion.code} из 100 • Приоритет {selectedEmotion.priority}/5
                </span>
              </div>

              <div className="md:col-span-8 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="px-3 py-1 rounded-full text-xs font-extrabold text-white"
                    style={{ backgroundColor: selectedEmotion.auraColor }}
                  >
                    #{selectedEmotion.code} • {selectedEmotion.nameRu}
                  </span>
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 bg-white/80 dark:bg-slate-900 px-3 py-1 rounded-full">
                    Глаза: {selectedEmotion.eyeVariant} • Улыбка: {selectedEmotion.mouthVariant} • Движение:{' '}
                    {selectedEmotion.motionPattern}
                  </span>
                </div>

                <h3 className="text-2xl font-extrabold text-slate-900 dark:text-white">
                  {selectedEmotion.particleSymbol} {selectedEmotion.nameRu}
                </h3>
                <p className="text-base text-slate-700 dark:text-slate-200">
                  Категория: {selectedEmotion.groupLabelRu}
                </p>
                <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-sky-200 dark:border-slate-700 text-base font-semibold text-slate-900 dark:text-white">
                  «{selectedEmotion.vinniPhrase}»
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => speakText(selectedEmotion.vinniPhrase)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-bold cursor-pointer"
                  >
                    <Volume2 className="w-4 h-4" />
                    Озвучить эмоцию
                  </button>
                </div>
              </div>
            </div>

            {/* Filters */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setEmotionGroupFilter('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
                    emotionGroupFilter === 'all'
                      ? 'bg-sky-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Все (100)
                </button>
                {VINNI_EMOTION_GROUPS.map((grp) => (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => setEmotionGroupFilter(grp.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
                      emotionGroupFilter === grp.id
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {grp.label} ({grp.rangeLabel})
                  </button>
                ))}
              </div>

              <div className="relative min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={emotionSearch}
                  onChange={(e) => setEmotionSearch(e.target.value)}
                  placeholder="Найти эмоцию (1–100)..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>

            {/* Grid of 100 emotions */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-72 overflow-y-auto pr-1">
              {filteredEmotions.map((em) => {
                const isSelected = em.id === selectedEmotion.id;
                return (
                  <button
                    key={em.id}
                    type="button"
                    onClick={() => {
                      playClickSound();
                      setSelectedEmotion(em);
                    }}
                    className={`text-left p-3 rounded-2xl border transition flex items-start gap-2.5 cursor-pointer ${
                      isSelected
                        ? 'border-sky-600 bg-sky-50 dark:bg-sky-950/60 shadow-sm'
                        : 'border-slate-200 dark:border-slate-800 hover:border-sky-300 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <span className="text-xl leading-none">{em.particleSymbol}</span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-400">#{em.code}</div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {em.nameRu}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
