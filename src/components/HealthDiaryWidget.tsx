import React, { useState, useEffect, useMemo } from 'react';
import {
  HeartPulse,
  Plus,
  Check,
  Clock,
  Volume2,
  VolumeX,
  MessageCircle,
  TrendingUp,
  Pill,
  ArrowRight,
  X,
  AlertTriangle,
} from 'lucide-react';
import { useSettings } from '../context/SettingsContext';
import {
  BloodPressureEntry,
  MedicationReminder,
  BP_STORAGE_KEY,
  MED_STORAGE_KEY,
  parseStoredBloodPressureEntries,
  parseStoredMedicationReminders,
  validateBloodPressureInput,
  classifyBloodPressure,
  calculateHealthSummary,
  computeLineChartGeometry,
  computeBloodPressureDelta,
  getTodayDateKey,
  formatRussianShortDate,
} from '../utils/healthDiary';

interface HealthDiaryWidgetProps {
  onOpenHealthDiary: () => void;
  onAskVinni?: (prompt: string) => void;
}

export const HealthDiaryWidget: React.FC<HealthDiaryWidgetProps> = ({
  onOpenHealthDiary,
  onAskVinni,
}) => {
  const { playClickSound, speakText, stopSpeaking, isSpeaking } = useSettings();

  const [entries, setEntries] = useState<BloodPressureEntry[]>(() => {
    try {
      return parseStoredBloodPressureEntries(localStorage.getItem(BP_STORAGE_KEY));
    } catch {
      return parseStoredBloodPressureEntries(null);
    }
  });

  const [medications, setMedications] = useState<MedicationReminder[]>(() => {
    try {
      return parseStoredMedicationReminders(localStorage.getItem(MED_STORAGE_KEY));
    } catch {
      return parseStoredMedicationReminders(null);
    }
  });

  // Inline Quick BP Form State
  const [isQuickFormOpen, setIsQuickFormOpen] = useState(false);
  const [systolicInput, setSystolicInput] = useState('');
  const [diastolicInput, setDiastolicInput] = useState('');
  const [pulseInput, setPulseInput] = useState('70');
  const [noteInput, setNoteInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(BP_STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // ignore storage errors
    }
  }, [entries]);

  useEffect(() => {
    try {
      localStorage.setItem(MED_STORAGE_KEY, JSON.stringify(medications));
    } catch {
      // ignore storage errors
    }
  }, [medications]);

  const todayKey = getTodayDateKey();

  const summary = useMemo(() => calculateHealthSummary(entries, 7), [entries]);
  const delta = useMemo(() => computeBloodPressureDelta(entries), [entries]);
  const miniChart = useMemo(
    () =>
      computeLineChartGeometry(entries, 7, 320, 128, {
        top: 20,
        right: 18,
        bottom: 24,
        left: 34,
      }),
    [entries]
  );

  const latestClassification = useMemo(() => {
    if (!summary.latest) return null;
    return classifyBloodPressure(summary.latest.systolic, summary.latest.diastolic);
  }, [summary.latest]);

  const sortedMedications = useMemo(
    () => [...medications].sort((a, b) => a.time.localeCompare(b.time)),
    [medications]
  );

  const takenCountToday = useMemo(
    () => medications.filter((m) => m.takenDates.includes(todayKey)).length,
    [medications, todayKey]
  );

  const getStatusBadgeClasses = (level?: string) => {
    switch (level) {
      case 'critical':
      case 'high':
        return 'bg-rose-100 dark:bg-rose-950/70 text-rose-900 dark:text-rose-200 border-rose-300 dark:border-rose-800';
      case 'elevated':
        return 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-800';
      case 'low':
        return 'bg-sky-100 dark:bg-sky-950/70 text-sky-900 dark:text-sky-200 border-sky-300 dark:border-sky-800';
      default:
        return 'bg-teal-100 dark:bg-teal-950/70 text-teal-900 dark:text-teal-200 border-teal-300 dark:border-teal-800';
    }
  };

  const handleQuickRecordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    playClickSound();
    setFormError(null);

    const validation = validateBloodPressureInput(systolicInput, diastolicInput, pulseInput);
    if (!validation.valid || !validation.systolic || !validation.diastolic || !validation.pulse) {
      setFormError(validation.error || 'Пожалуйста, проверьте введённые числа.');
      return;
    }

    const now = new Date();
    const newEntry: BloodPressureEntry = {
      id: `bp-${Date.now()}`,
      systolic: validation.systolic,
      diastolic: validation.diastolic,
      pulse: validation.pulse,
      dateLabel: formatRussianShortDate(now),
      timestamp: now.getTime(),
      note: noteInput.trim() || 'Быстрая запись с главного экрана',
    };

    setEntries((prev) => [...prev, newEntry]);
    setSystolicInput('');
    setDiastolicInput('');
    setPulseInput('70');
    setNoteInput('');
    setIsQuickFormOpen(false);

    const status = classifyBloodPressure(newEntry.systolic, newEntry.diastolic);
    setStatusToast(
      `Записано в дневник: ${newEntry.systolic}/${newEntry.diastolic}, пульс ${newEntry.pulse} (${status.label})`
    );
    setTimeout(() => setStatusToast(null), 5000);
  };

  const handleToggleMedicationToday = (med: MedicationReminder) => {
    playClickSound();
    const alreadyTaken = med.takenDates.includes(todayKey);
    setMedications((prev) =>
      prev.map((item) => {
        if (item.id !== med.id) return item;
        const nextDates = alreadyTaken
          ? item.takenDates.filter((d) => d !== todayKey)
          : [...item.takenDates, todayKey];
        return { ...item, takenDates: nextDates };
      })
    );
    setStatusToast(
      alreadyTaken
        ? `Отметка снята: «${med.name}»`
        : `Отмечено принятым сегодня: «${med.name}» (${med.time})`
    );
    setTimeout(() => setStatusToast(null), 3500);
  };

  const handleSpeakHealthWidget = () => {
    playClickSound();
    if (isSpeaking) {
      stopSpeaking();
      return;
    }
    const latestPart = summary.latest
      ? `Последнее зафиксированное давление: ${summary.latest.systolic} на ${summary.latest.diastolic}, пульс ${summary.latest.pulse}. Оценка: ${
          latestClassification?.label || 'в норме'
        }.`
      : 'Записей давления пока нет.';
    const medPart = `Лекарства на сегодня: принято ${takenCountToday} из ${medications.length}.`;
    speakText(`Сводка Дневника здоровья. ${latestPart} Среднее давление: ${summary.avgSystolic} на ${summary.avgDiastolic}. ${medPart}`);
  };

  const handleAskVinniAboutBP = () => {
    playClickSound();
    const bpContext = summary.latest
      ? `У меня в дневнике здоровья последнее давление ${summary.latest.systolic} на ${summary.latest.diastolic}, пульс ${summary.latest.pulse} (${latestClassification?.label || ''}). Среднее за неделю: ${summary.avgSystolic} на ${summary.avgDiastolic}. Подскажи простыми словами, на что обратить внимание и что это значит?`
      : 'Какое артериальное давление считается нормальным в старшем возрасте и как правильно его измерять?';
    if (onAskVinni) {
      onAskVinni(bpContext);
    } else {
      onOpenHealthDiary();
    }
  };

  return (
    <section
      aria-label="Виджет Дневника здоровья на главном экране"
      data-testid="home-health-diary-widget"
      className="scroll-mt-24 p-5 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border-2 border-teal-300 dark:border-teal-800/80 shadow-lg space-y-5"
    >
      {/* Top Header Bar */}
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-14 h-14 rounded-2xl bg-teal-100 dark:bg-teal-950/80 border border-teal-300 dark:border-teal-700 flex items-center justify-center text-teal-700 dark:text-teal-300 flex-shrink-0 shadow-2xs">
            <HeartPulse className="w-8 h-8" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-teal-100 dark:bg-teal-950/70 text-teal-900 dark:text-teal-300 text-xs font-black uppercase tracking-wider mb-1">
              <HeartPulse className="w-3.5 h-3.5" /> Дневник здоровья • Быстрый доступ
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-slate-100 tracking-tight leading-tight">
              Ваше самочувствие: давление и лекарства
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 font-medium mt-1">
              Актуальные данные из вашего дневника: последнее давление, график за неделю и отметка о приёме таблеток.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              playClickSound();
              setFormError(null);
              setIsQuickFormOpen((prev) => !prev);
            }}
            data-testid="home-health-quick-add-btn"
            className="w-full sm:w-auto min-h-[46px] px-4 py-3 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 shadow-md transition-all active:scale-95 cursor-pointer"
          >
            <Plus className="w-5 h-5 shrink-0" />
            <span>{isQuickFormOpen ? 'Скрыть форму' : 'Записать давление'}</span>
          </button>

          <button
            type="button"
            onClick={handleSpeakHealthWidget}
            className="w-full sm:w-auto min-h-[46px] px-4 py-3 rounded-2xl bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/60 border border-teal-200 dark:border-teal-800 text-teal-900 dark:text-teal-200 font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {isSpeaking ? <VolumeX className="w-5 h-5 shrink-0" /> : <Volume2 className="w-5 h-5 shrink-0" />}
            <span>{isSpeaking ? 'Остановить' : 'Озвучить'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playClickSound();
              onOpenHealthDiary();
            }}
            data-testid="home-health-open-full-btn"
            className="w-full sm:w-auto min-h-[46px] px-4 py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-sm sm:text-base flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <span>Весь дневник</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </div>
      </div>

      {/* Confirmation Toast Banner */}
      {statusToast && (
        <div
          role="status"
          data-testid="home-health-toast"
          className="p-3.5 rounded-2xl bg-teal-600 text-white font-extrabold text-sm sm:text-base flex items-center justify-between gap-3 shadow-md animate-in fade-in"
        >
          <div className="flex items-center gap-2.5">
            <Check className="w-5 h-5 shrink-0" />
            <span>{statusToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusToast(null)}
            className="text-xs bg-white/20 hover:bg-white/30 px-2.5 py-1 rounded-lg font-bold cursor-pointer shrink-0"
          >
            Закрыть
          </button>
        </div>
      )}

      {/* Inline Quick Blood Pressure Entry Form */}
      {isQuickFormOpen && (
        <form
          onSubmit={handleQuickRecordSubmit}
          data-testid="home-health-quick-form"
          className="p-5 sm:p-6 rounded-2xl bg-teal-50/90 dark:bg-slate-800/95 border-2 border-teal-400 dark:border-teal-600 space-y-4 animate-in fade-in"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                ➕ Быстрая запись артериального давления
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-medium">
                Введите числа с тонометра — запись сразу сохранится в вашем «Дневнике здоровья».
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsQuickFormOpen(false)}
              aria-label="Закрыть форму записи давления"
              className="p-2 rounded-xl bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {formError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-100 dark:bg-rose-950/70 border border-rose-300 text-rose-800 dark:text-rose-200 text-sm font-bold"
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label
                htmlFor="home-bp-systolic"
                className="block text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 mb-1"
              >
                Верхнее (систол.) *
              </label>
              <input
                id="home-bp-systolic"
                type="number"
                inputMode="numeric"
                placeholder="Например: 125"
                value={systolicInput}
                onChange={(e) => setSystolicInput(e.target.value)}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 text-lg font-black text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label
                htmlFor="home-bp-diastolic"
                className="block text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 mb-1"
              >
                Нижнее (диастол.) *
              </label>
              <input
                id="home-bp-diastolic"
                type="number"
                inputMode="numeric"
                placeholder="Например: 80"
                value={diastolicInput}
                onChange={(e) => setDiastolicInput(e.target.value)}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 text-lg font-black text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label
                htmlFor="home-bp-pulse"
                className="block text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 mb-1"
              >
                Пульс (уд/мин)
              </label>
              <input
                id="home-bp-pulse"
                type="number"
                inputMode="numeric"
                placeholder="70"
                value={pulseInput}
                onChange={(e) => setPulseInput(e.target.value)}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 text-lg font-black text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="home-bp-note"
              className="block text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 mb-1"
            >
              Когда измеряли / самочувствие
            </label>
            <input
              id="home-bp-note"
              type="text"
              placeholder="Например: Утром после сна"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 text-sm sm:text-base font-bold text-slate-900 dark:text-white focus:outline-none focus:border-teal-600"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {['Утром до завтрака', 'Вечером', 'После прогулки', 'После приёма таблетки'].map(
                (preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      playClickSound();
                      setNoteInput(preset);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-teal-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                  >
                    {preset}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setIsQuickFormOpen(false)}
              className="min-h-[46px] px-5 py-2.5 rounded-xl bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-bold text-sm sm:text-base cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              data-testid="home-bp-submit-btn"
              className="min-h-[46px] px-6 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-black text-sm sm:text-base shadow-md cursor-pointer"
            >
              Сохранить измерение
            </button>
          </div>
        </form>
      )}

      {/* 3 Interactive Health Widgets Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        {/* WIDGET 1: Latest Blood Pressure & Pulse */}
        <div
          data-testid="widget-latest-bp"
          className="p-5 rounded-2xl bg-teal-50/50 dark:bg-slate-800/80 border-2 border-teal-200 dark:border-teal-900/70 flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-teal-800 dark:text-teal-300">
                🩺 Последнее давление
              </span>
              {latestClassification && (
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-extrabold border whitespace-nowrap shrink-0 ${getStatusBadgeClasses(
                    latestClassification.level
                  )}`}
                >
                  {latestClassification.label}
                </span>
              )}
            </div>

            {summary.latest ? (
              <>
                <div className="flex items-baseline gap-2.5 flex-wrap">
                  <span
                    data-testid="widget-latest-bp-value"
                    className="text-3xl sm:text-4xl font-black text-slate-950 dark:text-white tabular-nums tracking-tight"
                  >
                    {summary.latest.systolic} / {summary.latest.diastolic}
                  </span>
                  <span className="text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-400">
                    мм рт. ст.
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-rose-700 dark:text-rose-300">
                    ❤️ Пульс: {summary.latest.pulse} уд/мин
                  </span>
                  <span className="text-slate-600 dark:text-slate-300">
                    🕒 {summary.latest.dateLabel}
                  </span>
                </div>

                {summary.latest.note && (
                  <div className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-medium">
                    📝 {summary.latest.note}
                  </div>
                )}

                {delta.hasPrevious && (
                  <div className="text-xs font-bold text-slate-600 dark:text-slate-400 tabular-nums">
                    По сравнению с прошлым разом:{' '}
                    {delta.systolicDiff === 0 && delta.diastolicDiff === 0
                      ? 'без изменений'
                      : `${delta.systolicDiff > 0 ? `+${delta.systolicDiff}` : delta.systolicDiff} / ${
                          delta.diastolicDiff > 0 ? `+${delta.diastolicDiff}` : delta.diastolicDiff
                        } мм рт. ст.`}
                  </div>
                )}

                {latestClassification && (
                  <div className="p-3 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-teal-200/80 dark:border-slate-700 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-snug">
                    {latestClassification.level === 'high' ||
                    latestClassification.level === 'critical' ? (
                      <span className="inline-flex items-center gap-1 font-bold text-amber-700 dark:text-amber-300 mr-1">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        Совет:
                      </span>
                    ) : null}
                    {latestClassification.advice}
                  </div>
                )}
              </>
            ) : (
              <div className="py-4 text-sm text-slate-600 dark:text-slate-400">
                В дневнике пока нет записей. Нажмите «Записать давление», чтобы добавить первое измерение.
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setIsQuickFormOpen(true);
              }}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-2xs transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Новое измерение</span>
            </button>

            <button
              type="button"
              onClick={handleAskVinniAboutBP}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-teal-100/70 dark:hover:bg-slate-700 border border-teal-300 dark:border-slate-700 text-teal-900 dark:text-teal-200 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>Спросить Винни</span>
            </button>
          </div>
        </div>

        {/* WIDGET 2: 7-Reading Average & Mini Line Chart */}
        <div
          data-testid="widget-bp-trend"
          className="p-5 rounded-2xl bg-sky-50/50 dark:bg-slate-800/80 border-2 border-sky-200 dark:border-sky-900/70 flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-sky-900 dark:text-sky-300 flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 shrink-0" />
                <span>Динамика ({Math.min(entries.length, 7)} изм.)</span>
              </span>
              <span className="text-xs font-bold text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                Записей: {summary.count}
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-2 flex-wrap">
              <div>
                <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  Среднее давление:
                </div>
                <div className="text-2xl sm:text-3xl font-black text-slate-950 dark:text-white tabular-nums">
                  {summary.avgSystolic ? `${summary.avgSystolic} / ${summary.avgDiastolic}` : '—'}{' '}
                  <span className="text-xs font-bold text-slate-500">мм рт. ст.</span>
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  Средний пульс:
                </div>
                <div className="text-lg font-extrabold text-slate-800 dark:text-slate-200 tabular-nums">
                  {summary.avgPulse || '—'} уд/мин
                </div>
              </div>
            </div>

            {/* Interactive SVG Mini Sparkline */}
            {miniChart.points.length > 0 && (
              <div
                onClick={() => {
                  playClickSound();
                  onOpenHealthDiary();
                }}
                title="Нажмите, чтобы открыть большой график давления"
                className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-sky-200/80 dark:border-slate-700 cursor-pointer hover:border-sky-400 transition-colors"
              >
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1 px-1">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-sky-600 inline-block" /> Верхнее
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-teal-600 inline-block" /> Нижнее
                  </span>
                </div>
                <svg
                  viewBox={`0 0 ${miniChart.width} ${miniChart.height}`}
                  className="w-full h-28 select-none overflow-visible"
                  role="img"
                  aria-label="Мини-график динамики артериального давления"
                >
                  {miniChart.yTicks.map((tick) => (
                    <g key={tick.value}>
                      <line
                        x1={32}
                        y1={tick.y}
                        x2={miniChart.width - 12}
                        y2={tick.y}
                        stroke="currentColor"
                        className="text-slate-200 dark:text-slate-700"
                        strokeDasharray="3 3"
                        strokeWidth="1"
                      />
                      <text
                        x={28}
                        y={tick.y + 3}
                        textAnchor="end"
                        className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono tabular-nums"
                      >
                        {tick.value}
                      </text>
                    </g>
                  ))}

                  {miniChart.points.length > 1 && (
                    <>
                      <polyline
                        fill="none"
                        stroke="#0284c7"
                        strokeWidth="2.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={miniChart.systolicPolyline}
                      />
                      <polyline
                        fill="none"
                        stroke="#0d9488"
                        strokeWidth="2.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={miniChart.diastolicPolyline}
                      />
                    </>
                  )}

                  {miniChart.points.map((pt, idx) => {
                    const isLast = idx === miniChart.points.length - 1;
                    return (
                      <g key={pt.id}>
                        <circle
                          cx={pt.x}
                          cy={pt.ySystolic}
                          r={isLast ? 5 : 3.5}
                          fill="#0284c7"
                          stroke="#ffffff"
                          strokeWidth="1.5"
                        />
                        <circle
                          cx={pt.x}
                          cy={pt.yDiastolic}
                          r={isLast ? 5 : 3.5}
                          fill="#0d9488"
                          stroke="#ffffff"
                          strokeWidth="1.5"
                        />
                        {(idx === 0 || isLast || idx === Math.floor(miniChart.points.length / 2)) && (
                          <text
                            x={pt.x}
                            y={miniChart.height - 4}
                            textAnchor="middle"
                            className="fill-slate-500 dark:fill-slate-400 text-[9px] font-semibold"
                          >
                            {pt.entry.dateLabel.split(',')[0]}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              playClickSound();
              onOpenHealthDiary();
            }}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-sky-100/70 dark:hover:bg-slate-700 border border-sky-300 dark:border-slate-700 text-sky-900 dark:text-sky-200 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>Открыть подробный график</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </div>

        {/* WIDGET 3: Today's Medications Interactive Checklist */}
        <div
          data-testid="widget-medications-today"
          className="p-5 rounded-2xl bg-emerald-50/50 dark:bg-slate-800/80 border-2 border-emerald-200 dark:border-emerald-900/70 flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
                <Pill className="w-4 h-4 shrink-0" />
                <span>Лекарства сегодня</span>
              </span>
              <span className="px-2.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/80 text-emerald-900 dark:text-emerald-200 text-xs font-extrabold tabular-nums whitespace-nowrap shrink-0">
                {takenCountToday} из {medications.length}
              </span>
            </div>

            {/* Progress Bar */}
            <div className="w-full h-2.5 rounded-full bg-emerald-100 dark:bg-slate-700 overflow-hidden">
              <div
                className="h-full bg-emerald-600 transition-all duration-300 rounded-full"
                style={{
                  width: `${
                    medications.length > 0
                      ? Math.round((takenCountToday / medications.length) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>

            {/* Interactive Medication Items */}
            <div className="space-y-2">
              {sortedMedications.slice(0, 3).map((med) => {
                const isTaken = med.takenDates.includes(todayKey);
                return (
                  <button
                    key={med.id}
                    type="button"
                    onClick={() => handleToggleMedicationToday(med)}
                    className={`w-full text-left p-3 rounded-xl border transition-all space-y-1.5 cursor-pointer ${
                      isTaken
                        ? 'bg-emerald-100/80 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800'
                        : 'bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-800 dark:text-emerald-300 tabular-nums whitespace-nowrap">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>{med.time}</span>
                      </div>

                      <span
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 whitespace-nowrap shrink-0 ${
                          isTaken
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        <Check className="w-3 h-3 shrink-0" />
                        <span>{isTaken ? 'Принято' : 'Отметить'}</span>
                      </span>
                    </div>

                    <div
                      className={`text-sm font-extrabold leading-snug ${
                        isTaken
                          ? 'line-through text-slate-600 dark:text-slate-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {med.name}
                    </div>
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {med.dosage}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              playClickSound();
              onOpenHealthDiary();
            }}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-emerald-100/70 dark:hover:bg-slate-700 border border-emerald-300 dark:border-slate-700 text-emerald-900 dark:text-emerald-200 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>Расписание лекарств</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </div>
      </div>
    </section>
  );
};
