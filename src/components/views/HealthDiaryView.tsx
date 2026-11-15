import React, { useState, useEffect, useMemo } from 'react';
import {
  HeartPulse,
  Plus,
  Trash2,
  Check,
  Clock,
  Volume2,
  VolumeX,
  Printer,
  MessageCircle,
  AlertTriangle,
  Pill,
  TrendingUp,
} from 'lucide-react';
import { useSettings } from '../../context/SettingsContext';
// A small calm 3D Vinni next to the title; nothing is shown where 3D is off or unavailable.
import { Vinni3D } from '../../features/vinni3d/Vinni3D';
import { useAuth } from '../../context/AuthContext';
import { HealthDiaryCloudBackup } from '../HealthDiaryCloudBackup';
import { GuestDiaryImport } from '../GuestDiaryImport';
import {
  dismissGuestImport,
  isGuestImportDismissed,
  loadDiary,
  mergeDiaries,
  readGuestRealDiary,
  removeGuestDiary,
  saveDiary,
} from '../../utils/healthDiaryStorage';
import {
  BloodPressureEntry,
  MedicationReminder,
  validateBloodPressureInput,
  classifyBloodPressure,
  calculateHealthSummary,
  computeLineChartGeometry,
  getInitialBloodPressureEntries,
  getInitialMedicationReminders,
  getTodayDateKey,
  formatRussianShortDate,
} from '../../utils/healthDiary';

interface HealthDiaryViewProps {
  onBack?: () => void;
  onAskVinni: (prompt: string) => void;
}

/**
 * The diary on the device belongs to one person: a signed-in person has their own (stored per account),
 * everybody else shares the device's guest diary. `key` re-creates the screen when the person changes,
 * so records of one person are never shown to, saved under, or uploaded for another (audit C3).
 */
export const HealthDiaryView: React.FC<HealthDiaryViewProps> = (props) => {
  const { user } = useAuth();
  return <HealthDiaryViewForOwner key={user?.id ?? 'guest'} ownerId={user?.id ?? null} {...props} />;
};

const HealthDiaryViewForOwner: React.FC<HealthDiaryViewProps & { ownerId: string | null }> = ({ ownerId, onAskVinni }) => {
  const { playClickSound, speakText, stopSpeaking, isSpeaking } = useSettings();

  const [entries, setEntries] = useState<BloodPressureEntry[]>(() => {
    try {
      return loadDiary(localStorage, ownerId).entries;
    } catch {
      return getInitialBloodPressureEntries();
    }
  });

  const [medications, setMedications] = useState<MedicationReminder[]>(() => {
    try {
      return loadDiary(localStorage, ownerId).medications;
    } catch {
      return getInitialMedicationReminders();
    }
  });

  // Records made on this device before signing in: offered for an explicit hand-over, never moved silently.
  const [guestDiary, setGuestDiary] = useState(() => {
    try {
      if (!ownerId || isGuestImportDismissed(localStorage, ownerId)) return null;
      const g = readGuestRealDiary(localStorage);
      return g.entries.length + g.medications.length > 0 ? g : null;
    } catch {
      return null;
    }
  });

  // Blood pressure form state
  const [systolicInput, setSystolicInput] = useState('');
  const [diastolicInput, setDiastolicInput] = useState('');
  const [pulseInput, setPulseInput] = useState('70');
  const [noteInput, setNoteInput] = useState('');
  const [bpError, setBpError] = useState<string | null>(null);
  const [bpSuccess, setBpSuccess] = useState<string | null>(null);

  // Chart controls
  const [chartLimit, setChartLimit] = useState<7 | 14 | 30>(7);
  const [showPulseLine, setShowPulseLine] = useState(true);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);

  // Medication form state
  const [medName, setMedName] = useState('');
  const [medDosage, setMedDosage] = useState('1 таблетка');
  const [medTime, setMedTime] = useState('09:00');
  const [medNote, setMedNote] = useState('После еды, запить водой');
  const [medError, setMedError] = useState<string | null>(null);

  useEffect(() => {
    saveDiary(localStorage, ownerId, entries, medications);
  }, [entries, medications, ownerId]);

  const todayKey = getTodayDateKey();

  const summary = useMemo(() => calculateHealthSummary(entries, chartLimit), [entries, chartLimit]);
  const chart = useMemo(
    () => computeLineChartGeometry(entries, chartLimit, 680, 260),
    [entries, chartLimit]
  );

  const selectedPoint = useMemo(() => {
    if (!chart.points.length) return null;
    if (selectedPointId) {
      const found = chart.points.find((p) => p.id === selectedPointId);
      if (found) return found;
    }
    return chart.points[chart.points.length - 1];
  }, [chart.points, selectedPointId]);

  const latestClassification = useMemo(() => {
    if (!summary.latest) return null;
    return classifyBloodPressure(summary.latest.systolic, summary.latest.diastolic);
  }, [summary.latest]);

  const takenCountToday = useMemo(
    () => medications.filter((m) => m.takenDates.includes(todayKey)).length,
    [medications, todayKey]
  );

  const handleAddBloodPressure = (e: React.FormEvent) => {
    e.preventDefault();
    playClickSound();
    setBpError(null);
    setBpSuccess(null);

    const validation = validateBloodPressureInput(systolicInput, diastolicInput, pulseInput);
    if (!validation.valid || !validation.systolic || !validation.diastolic || !validation.pulse) {
      setBpError(validation.error || 'Проверьте введённые значения.');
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
      note: noteInput.trim() || 'Запись в дневнике',
    };

    setEntries((prev) => [...prev, newEntry]);
    setSelectedPointId(newEntry.id);
    setSystolicInput('');
    setDiastolicInput('');
    setPulseInput('70');
    setNoteInput('');
    const status = classifyBloodPressure(newEntry.systolic, newEntry.diastolic);
    setBpSuccess(
      `Записано: ${newEntry.systolic}/${newEntry.diastolic}, пульс ${newEntry.pulse}. Оценка: ${status.label}.`
    );
  };

  const handleDeleteEntry = (id: string) => {
    playClickSound();
    setEntries((prev) => prev.filter((item) => item.id !== id));
  };

  const handleAddMedication = (e: React.FormEvent) => {
    e.preventDefault();
    playClickSound();
    setMedError(null);

    const cleanName = medName.trim();
    if (!cleanName) {
      setMedError('Пожалуйста, напишите название лекарства или витамина.');
      return;
    }

    const newMed: MedicationReminder = {
      id: `med-${Date.now()}`,
      name: cleanName,
      dosage: medDosage.trim() || '1 таблетка',
      time: medTime || '09:00',
      scheduleNote: medNote.trim() || 'По назначению врача',
      takenDates: [],
      createdAt: Date.now(),
    };

    setMedications((prev) => [...prev, newMed]);
    setMedName('');
  };

  const handleToggleMedicationToday = (id: string) => {
    playClickSound();
    setMedications((prev) =>
      prev.map((med) => {
        if (med.id !== id) return med;
        const alreadyTaken = med.takenDates.includes(todayKey);
        const nextDates = alreadyTaken
          ? med.takenDates.filter((d) => d !== todayKey)
          : [...med.takenDates, todayKey];
        return { ...med, takenDates: nextDates };
      })
    );
  };

  const handleDeleteMedication = (id: string) => {
    playClickSound();
    setMedications((prev) => prev.filter((m) => m.id !== id));
  };

  const handleSpeakSummary = () => {
    playClickSound();
    if (isSpeaking) {
      stopSpeaking();
      return;
    }
    const latestText = summary.latest
      ? `Последнее измерение давления: ${summary.latest.systolic} на ${summary.latest.diastolic}, пульс ${summary.latest.pulse}. ${
          latestClassification ? latestClassification.label + '. ' + latestClassification.advice : ''
        }`
      : 'В дневнике пока нет записей давления.';
    const medText = `Сегодня принято лекарств: ${takenCountToday} из ${medications.length}.`;
    speakText(`Дневник здоровья. ${latestText} Среднее давление: ${summary.avgSystolic} на ${summary.avgDiastolic}. ${medText}`);
  };

  const sortedEntriesDesc = useMemo(
    () => [...entries].sort((a, b) => b.timestamp - a.timestamp),
    [entries]
  );

  const sortedMedications = useMemo(
    () => [...medications].sort((a, b) => a.time.localeCompare(b.time)),
    [medications]
  );

  return (
    <div className="space-y-6 pb-8">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
        <button
          onClick={handleSpeakSummary}
          className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-2xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 font-bold text-teal-800 dark:text-teal-200 hover:bg-teal-100 transition-colors whitespace-nowrap shrink-0"
        >
          {isSpeaking ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          {isSpeaking ? 'Остановить озвучку' : 'Озвучить сводку'}
        </button>

        <button
          onClick={() => {
            playClickSound();
            window.print();
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Printer className="w-5 h-5 text-slate-600 dark:text-slate-300" />
          Распечатать для врача
        </button>
      </div>

      {ownerId && guestDiary && (
        <GuestDiaryImport
          guest={guestDiary}
          onImport={() => {
            const merged = mergeDiaries({ entries, medications }, guestDiary);
            setEntries(merged.entries);
            setMedications(merged.medications);
            removeGuestDiary(localStorage);
            setGuestDiary(null);
          }}
          onDismiss={() => {
            dismissGuestImport(localStorage, ownerId);
            setGuestDiary(null);
          }}
        />
      )}

      {/* Opt-in copy of the diary in the account (default: device only) */}
      <HealthDiaryCloudBackup
        entries={entries}
        medications={medications}
        onRestore={(bp, meds) => {
          setEntries(bp);
          setMedications(meds);
        }}
      />

      {/* Header Banner */}
      <section className="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-teal-700 dark:text-teal-300">
              <HeartPulse className="w-5 h-5" />
              <span>Самочувствие под спокойным контролем</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Дневник здоровья: давление и приём лекарств
            </h1>
            <p className="text-slate-600 dark:text-slate-300 text-base leading-relaxed">
              Записывайте утреннее и вечернее давление, следите за наглядным линейным графиком и отмечайте вовремя принятые лекарства. Все записи сохраняются на вашем устройстве.
            </p>
          </div>

          <div className="hidden md:block shrink-0 print:hidden">
            <Vinni3D size="sm" framing="bust" emotion={22} mode="idle" fallback={<span />} label="Винни рядом, спокойный" />
          </div>

          <button
            onClick={() => {
              playClickSound();
              const latestInfo = summary.latest
                ? `Моё последнее давление ${summary.latest.systolic} на ${summary.latest.diastolic}, пульс ${summary.latest.pulse}. `
                : '';
              onAskVinni(
                `${latestInfo}Подскажи простыми словами, как правильно вести дневник давления для терапевта?`
              );
            }}
            className="inline-flex items-center justify-center gap-2 px-5 py-3.5 min-h-[48px] rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-bold shadow-sm transition-colors whitespace-nowrap shrink-0 print:hidden"
          >
            <MessageCircle className="w-5 h-5" />
            Спросить Винни
          </button>
        </div>

        {/* 3 Summary KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6 pt-6 border-t border-slate-100 dark:border-slate-700">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Последнее измерение
            </div>
            {summary.latest ? (
              <>
                <div className="mt-1 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {summary.latest.systolic} / {summary.latest.diastolic}{' '}
                  <span className="text-sm font-semibold text-slate-500">мм рт. ст.</span>
                </div>
                <div className="mt-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                  Пульс {summary.latest.pulse} уд/мин · {summary.latest.dateLabel} ·{' '}
                  <span className="font-bold text-teal-700 dark:text-teal-300">
                    {latestClassification?.label}
                  </span>
                </div>
              </>
            ) : (
              <div className="mt-2 text-sm text-slate-500">Нет записей</div>
            )}
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Среднее за {Math.min(entries.length, chartLimit)} изм.
            </div>
            <div className="mt-1 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {summary.avgSystolic ? `${summary.avgSystolic} / ${summary.avgDiastolic}` : '—'}{' '}
              <span className="text-sm font-semibold text-slate-500">мм рт. ст.</span>
            </div>
            <div className="mt-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              Средний пульс: {summary.avgPulse || '—'} уд/мин · Всего записей: {summary.count}
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Лекарства на сегодня
            </div>
            <div className="mt-1 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {takenCountToday} из {medications.length}
            </div>
            <div className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              {medications.length === 0
                ? 'Добавьте напоминание ниже'
                : takenCountToday === medications.length
                ? 'Все лекарства на сегодня приняты ✓'
                : 'Отметьте приём после еды'}
            </div>
          </div>
        </div>

        {/* High / Low BP Calm Advisory Banner */}
        {latestClassification &&
          (latestClassification.level === 'high' ||
            latestClassification.level === 'critical' ||
            latestClassification.level === 'low') && (
            <div className="mt-4 p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-sm text-amber-950 dark:text-amber-100">
                <span className="font-bold">Обратите внимание ({latestClassification.label}): </span>
                {latestClassification.advice}
              </div>
            </div>
          )}
      </section>

      {/* Simple Linear Chart Section */}
      <section
        aria-label="График истории давления"
        className="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-sm"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-6 h-6 text-teal-600" />
              График истории давления
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
              Сплошная синяя линия — верхнее давление, бирюзовая — нижнее давление. Нажмите на любую точку на графике для подробностей.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <div
              role="group"
              aria-label="Количество записей на графике"
              className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            >
              {([7, 14, 30] as const).map((lim) => (
                <button
                  key={lim}
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setChartLimit(lim);
                  }}
                  className={`px-3 py-1.5 min-h-[38px] text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    chartLimit === lim
                      ? 'bg-white dark:bg-slate-800 text-teal-700 dark:text-teal-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  {lim === 30 ? 'Все (до 30)' : `${lim} записей`}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                playClickSound();
                setShowPulseLine((prev) => !prev);
              }}
              className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold border transition-colors whitespace-nowrap shrink-0 ${
                showPulseLine
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {showPulseLine ? 'Пульс: показан' : 'Показать пульс'}
            </button>
          </div>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-6 mb-4 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300">
          <div className="flex items-center gap-2">
            <span className="inline-block w-5 h-1 rounded-full bg-sky-600" />
            <span>Верхнее (систолическое)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block w-5 h-1 rounded-full bg-teal-600" />
            <span>Нижнее (диастолическое)</span>
          </div>
          {showPulseLine && (
            <div className="flex items-center gap-2">
              <span className="inline-block w-5 h-0.5 border-b-2 border-dashed border-rose-500" />
              <span>Пульс (уд/мин)</span>
            </div>
          )}
        </div>

        {chart.points.length === 0 ? (
          <div className="p-8 text-center rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 text-slate-500">
            Добавьте хотя бы одно измерение давления в форме ниже, чтобы увидеть линейный график.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="w-full overflow-x-auto rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700 p-3 sm:p-4">
              <svg
                data-testid="bp-line-chart"
                viewBox={`0 0 ${chart.width} ${chart.height}`}
                className="w-full min-w-[500px] h-64 select-none"
                role="img"
                aria-label="Линейный график верхнего и нижнего артериального давления"
              >
                {/* Horizontal grid lines & Y-axis labels */}
                {chart.yTicks.map((tick) => (
                  <g key={tick.value}>
                    <line
                      x1={48}
                      y1={tick.y}
                      x2={chart.width - 24}
                      y2={tick.y}
                      stroke="currentColor"
                      className="text-slate-200 dark:text-slate-700"
                      strokeDasharray={tick.value === 120 || tick.value === 80 ? 'none' : '4 4'}
                      strokeWidth={tick.value === 120 || tick.value === 80 ? 1.5 : 1}
                    />
                    <text
                      x={40}
                      y={tick.y + 4}
                      textAnchor="end"
                      className="fill-slate-500 dark:fill-slate-400 text-xs font-mono tabular-nums"
                    >
                      {tick.value}
                    </text>
                  </g>
                ))}

                {/* Systolic Line */}
                {chart.points.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#0284c7"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={chart.systolicPolyline}
                  />
                )}

                {/* Diastolic Line */}
                {chart.points.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#0d9488"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={chart.diastolicPolyline}
                  />
                )}

                {/* Pulse Line (optional) */}
                {showPulseLine && chart.points.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#f43f5e"
                    strokeWidth="2"
                    strokeDasharray="6 4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={chart.pulsePolyline}
                  />
                )}

                {/* Interactive Points & Value Labels */}
                {chart.points.map((pt) => {
                  const isSelected = selectedPoint?.id === pt.id;
                  return (
                    <g
                      key={pt.id}
                      onClick={() => {
                        playClickSound();
                        setSelectedPointId(pt.id);
                      }}
                      className="cursor-pointer"
                    >
                      {/* Vertical guide when selected */}
                      {isSelected && (
                        <line
                          x1={pt.x}
                          y1={24}
                          x2={pt.x}
                          y2={chart.height - 40}
                          stroke="#0d9488"
                          strokeWidth="1.5"
                          strokeDasharray="3 3"
                        />
                      )}

                      {/* Systolic Node + Label */}
                      <circle
                        cx={pt.x}
                        cy={pt.ySystolic}
                        r={isSelected ? 7 : 5.5}
                        fill="#0284c7"
                        stroke="#ffffff"
                        strokeWidth="2"
                      />
                      <text
                        x={pt.x}
                        y={pt.ySystolic - 10}
                        textAnchor="middle"
                        className="fill-sky-800 dark:fill-sky-300 text-xs font-bold font-mono tabular-nums"
                      >
                        {pt.entry.systolic}
                      </text>

                      {/* Diastolic Node + Label */}
                      <circle
                        cx={pt.x}
                        cy={pt.yDiastolic}
                        r={isSelected ? 7 : 5.5}
                        fill="#0d9488"
                        stroke="#ffffff"
                        strokeWidth="2"
                      />
                      <text
                        x={pt.x}
                        y={pt.yDiastolic - 10}
                        textAnchor="middle"
                        className="fill-teal-800 dark:fill-teal-300 text-xs font-bold font-mono tabular-nums"
                      >
                        {pt.entry.diastolic}
                      </text>

                      {/* Pulse Node */}
                      {showPulseLine && (
                        <circle
                          cx={pt.x}
                          cy={pt.yPulse}
                          r={4}
                          fill="#f43f5e"
                          stroke="#ffffff"
                          strokeWidth="1.5"
                        />
                      )}

                      {/* Date X-axis label */}
                      <text
                        x={pt.x}
                        y={chart.height - 14}
                        textAnchor="middle"
                        className={`text-xs font-medium ${
                          isSelected
                            ? 'fill-slate-900 dark:fill-white font-bold'
                            : 'fill-slate-500 dark:fill-slate-400'
                        }`}
                      >
                        {pt.entry.dateLabel.split(',')[0]}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Selected Point Inspector Bar */}
            {selectedPoint && (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700 text-sm">
                <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-200 tabular-nums">
                  <span className="font-bold">Выбранная точка:</span>
                  <span>{selectedPoint.entry.dateLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-extrabold text-sky-700 dark:text-sky-300">
                    {selectedPoint.entry.systolic} / {selectedPoint.entry.diastolic} мм рт. ст.
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Пульс {selectedPoint.entry.pulse} уд/мин</span>
                  {selectedPoint.entry.note && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {selectedPoint.entry.note}
                      </span>
                    </>
                  )}
                </div>
                <div className="text-xs font-bold text-teal-700 dark:text-teal-300">
                  {classifyBloodPressure(
                    selectedPoint.entry.systolic,
                    selectedPoint.entry.diastolic
                  ).label}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Main 2-Column Grid: Left = Blood Pressure Form & History, Right = Medication Reminders */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Record BP + History List */}
        <div className="lg:col-span-6 space-y-6">
          <section className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 shadow-sm print:hidden">
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white mb-1">
              Записать новое измерение давления
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 mb-5">
              Введите показания с экрана вашего тонометра и нажмите «Записать давление».
            </p>

            <form onSubmit={handleAddBloodPressure} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label
                    htmlFor="bp-systolic"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 whitespace-nowrap"
                  >
                    Верхнее (систол.)
                  </label>
                  <input
                    id="bp-systolic"
                    type="number"
                    inputMode="numeric"
                    placeholder="125"
                    value={systolicInput}
                    onChange={(e) => setSystolicInput(e.target.value)}
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-lg font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="bp-diastolic"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 whitespace-nowrap"
                  >
                    Нижнее (диастол.)
                  </label>
                  <input
                    id="bp-diastolic"
                    type="number"
                    inputMode="numeric"
                    placeholder="80"
                    value={diastolicInput}
                    onChange={(e) => setDiastolicInput(e.target.value)}
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-lg font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="bp-pulse"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 whitespace-nowrap"
                  >
                    Пульс (уд/мин)
                  </label>
                  <input
                    id="bp-pulse"
                    type="number"
                    inputMode="numeric"
                    placeholder="70"
                    value={pulseInput}
                    onChange={(e) => setPulseInput(e.target.value)}
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-lg font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="bp-note"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Заметка о самочувствии (необязательно)
                </label>
                <input
                  id="bp-note"
                  type="text"
                  placeholder="Например: Утром до завтрака"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  className="w-full min-h-[46px] px-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {['Утром до еды', 'Вечером', 'После прогулки', 'После таблетки'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        playClickSound();
                        setNoteInput(preset);
                      }}
                      className="px-3 py-1.5 min-h-[36px] rounded-lg bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 transition-colors whitespace-nowrap shrink-0"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {bpError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-sm font-semibold text-rose-800 dark:text-rose-200"
                >
                  {bpError}
                </div>
              )}

              {bpSuccess && (
                <div
                  role="status"
                  className="p-3.5 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-sm font-semibold text-teal-800 dark:text-teal-200"
                >
                  {bpSuccess}
                </div>
              )}

              <button
                type="submit"
                className="w-full min-h-[50px] px-5 py-3 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-base flex items-center justify-center gap-2 shadow-sm transition-colors"
              >
                <Plus className="w-5 h-5" />
                Записать давление
              </button>
            </form>
          </section>

          {/* Blood Pressure History List */}
          <section className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                История измерений ({entries.length})
              </h2>
            </div>

            {sortedEntriesDesc.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">Записей пока нет.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-700">
                {sortedEntriesDesc.map((item) => {
                  const status = classifyBloodPressure(item.systolic, item.diastolic);
                  return (
                    <div
                      key={item.id}
                      className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
                            {item.systolic} / {item.diastolic}
                          </span>
                          <span className="text-xs text-slate-500 tabular-nums">
                            мм рт. ст. · Пульс {item.pulse}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="text-xs font-bold text-teal-700 dark:text-teal-300">
                            {status.label}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          <span>{item.dateLabel}</span>
                          {item.note && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span>{item.note}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDeleteEntry(item.id)}
                        aria-label={`Удалить запись ${item.systolic} на ${item.diastolic} от ${item.dateLabel}`}
                        className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors shrink-0 print:hidden"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Medication Reminders */}
        <div className="lg:col-span-6 space-y-6">
          <section className="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 shadow-sm">
            <div className="flex items-center gap-2 mb-1">
              <Pill className="w-5 h-5 text-teal-600" />
              <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
                Напоминания о приёме лекарств
              </h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 mb-5">
              Отмечайте принятые сегодня таблетки одним нажатием, чтобы не забыть и не принять повторно.
            </p>

            {/* Active Medications Checklist */}
            <div className="space-y-3 mb-6">
              {sortedMedications.length === 0 ? (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/50 text-sm text-slate-500 text-center">
                  Список лекарств пока пуст. Добавьте лекарство в форме ниже.
                </div>
              ) : (
                sortedMedications.map((med) => {
                  const isTaken = med.takenDates.includes(todayKey);
                  return (
                    <div
                      key={med.id}
                      className={`p-4 rounded-2xl border transition-colors ${
                        isTaken
                          ? 'bg-teal-50/70 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800'
                          : 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-teal-700 dark:text-teal-300 tabular-nums">
                            <Clock className="w-3.5 h-3.5" />
                            <span>{med.time}</span>
                            <span aria-hidden="true">·</span>
                            <span>{med.dosage}</span>
                          </div>
                          <div className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                            {med.name}
                          </div>
                          <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                            {med.scheduleNote}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDeleteMedication(med.id)}
                          aria-label={`Удалить лекарство ${med.name}`}
                          className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors shrink-0 print:hidden"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="mt-3 pt-3 border-t border-slate-200/70 dark:border-slate-700 flex items-center justify-between gap-2 print:hidden">
                        <button
                          type="button"
                          onClick={() => handleToggleMedicationToday(med.id)}
                          className={`w-full min-h-[44px] px-4 py-2 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-colors ${
                            isTaken
                              ? 'bg-teal-600 text-white hover:bg-teal-700'
                              : 'bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 hover:bg-teal-50'
                          }`}
                        >
                          <Check className="w-4 h-4" />
                          {isTaken ? 'Принято сегодня' : 'Отметить приём сегодня'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Add New Medication Form */}
            <form
              onSubmit={handleAddMedication}
              className="pt-5 border-t border-slate-200 dark:border-slate-700 space-y-4 print:hidden"
            >
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                Добавить напоминание о лекарстве
              </h3>

              <div>
                <label
                  htmlFor="med-name"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Название лекарства или витамина
                </label>
                <input
                  id="med-name"
                  type="text"
                  placeholder="Например: Лозартан 50 мг"
                  value={medName}
                  onChange={(e) => setMedName(e.target.value)}
                  className="w-full min-h-[46px] px-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="med-time"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Время приёма
                  </label>
                  <input
                    id="med-time"
                    type="time"
                    value={medTime}
                    onChange={(e) => setMedTime(e.target.value)}
                    className="w-full min-h-[46px] px-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {[
                      { t: '08:00', label: '08:00 Утро' },
                      { t: '14:00', label: '14:00 День' },
                      { t: '20:00', label: '20:00 Вечер' },
                    ].map((preset) => (
                      <button
                        key={preset.t}
                        type="button"
                        onClick={() => {
                          playClickSound();
                          setMedTime(preset.t);
                        }}
                        className="px-2.5 py-1 min-h-[34px] rounded-lg bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="med-dosage"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Дозировка
                  </label>
                  <input
                    id="med-dosage"
                    type="text"
                    placeholder="1 таблетка"
                    value={medDosage}
                    onChange={(e) => setMedDosage(e.target.value)}
                    className="w-full min-h-[46px] px-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="med-note"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Как принимать (памятка)
                </label>
                <input
                  id="med-note"
                  type="text"
                  placeholder="После еды, запить водой"
                  value={medNote}
                  onChange={(e) => setMedNote(e.target.value)}
                  className="w-full min-h-[46px] px-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              {medError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-sm font-semibold text-rose-800 dark:text-rose-200"
                >
                  {medError}
                </div>
              )}

              <button
                type="submit"
                className="w-full min-h-[48px] px-5 py-3 rounded-2xl bg-slate-900 dark:bg-teal-600 hover:bg-slate-800 dark:hover:bg-teal-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <Plus className="w-5 h-5" />
                Добавить лекарство
              </button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
};
