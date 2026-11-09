export interface BloodPressureEntry {
  id: string;
  systolic: number;
  diastolic: number;
  pulse: number;
  dateLabel: string;
  timestamp: number;
  note?: string;
}

export interface MedicationReminder {
  id: string;
  name: string;
  dosage: string;
  time: string;
  scheduleNote: string;
  takenDates: string[]; // YYYY-MM-DD strings when taken
  createdAt: number;
}

export interface BPValidationResult {
  valid: boolean;
  error?: string;
  systolic?: number;
  diastolic?: number;
  pulse?: number;
}

export interface BPClassification {
  level: 'low' | 'normal' | 'elevated' | 'high' | 'critical';
  label: string;
  advice: string;
}

export interface ChartPoint {
  id: string;
  index: number;
  x: number;
  ySystolic: number;
  yDiastolic: number;
  yPulse: number;
  entry: BloodPressureEntry;
}

export interface ChartGeometry {
  width: number;
  height: number;
  minY: number;
  maxY: number;
  points: ChartPoint[];
  systolicPolyline: string;
  diastolicPolyline: string;
  pulsePolyline: string;
  yTicks: Array<{ value: number; y: number }>;
}

export function validateBloodPressureInput(
  systolicRaw: string | number,
  diastolicRaw: string | number,
  pulseRaw: string | number = '70'
): BPValidationResult {
  const sysStr = String(systolicRaw ?? '').trim();
  const diaStr = String(diastolicRaw ?? '').trim();
  const pulseStr = String(pulseRaw ?? '').trim();

  if (!sysStr || !diaStr) {
    return {
      valid: false,
      error: 'Пожалуйста, укажите верхнее и нижнее давление (например, 125 и 80).',
    };
  }

  const systolic = Number(sysStr);
  const diastolic = Number(diaStr);
  const pulse = pulseStr ? Number(pulseStr) : 70;

  if (!Number.isFinite(systolic) || !Number.isInteger(systolic) || systolic < 60 || systolic > 260) {
    return {
      valid: false,
      error: 'Верхнее давление должно быть целым числом от 60 до 260 мм рт. ст.',
    };
  }

  if (!Number.isFinite(diastolic) || !Number.isInteger(diastolic) || diastolic < 40 || diastolic > 160) {
    return {
      valid: false,
      error: 'Нижнее давление должно быть целым числом от 40 до 160 мм рт. ст.',
    };
  }

  if (systolic <= diastolic) {
    return {
      valid: false,
      error: 'Верхнее давление должно быть больше нижнего (например, 120 на 80).',
    };
  }

  if (!Number.isFinite(pulse) || !Number.isInteger(pulse) || pulse < 30 || pulse > 220) {
    return {
      valid: false,
      error: 'Пульс должен быть целым числом от 30 до 220 ударов в минуту.',
    };
  }

  return {
    valid: true,
    systolic,
    diastolic,
    pulse,
  };
}

export function classifyBloodPressure(systolic: number, diastolic: number): BPClassification {
  if (systolic >= 180 || diastolic >= 110) {
    return {
      level: 'critical',
      label: 'Сильно повышенное',
      advice:
        'При таком давлении сядьте удобно,примите назначенное врачом лекарство и при плохом самочувствии позвоните в скорую по номеру 103 или 112.',
    };
  }
  if (systolic >= 140 || diastolic >= 90) {
    return {
      level: 'high',
      label: 'Повышенное',
      advice:
        'Рекомендуется отдохнуть 15–20 минут, проверить, приняли ли вы плановые лекарства, и перемерить давление.',
    };
  }
  if (systolic >= 130 || diastolic >= 85) {
    return {
      level: 'elevated',
      label: 'Умеренное',
      advice: 'Показатели немного выше обычной нормы. Продолжайте спокойно наблюдать в дневнике.',
    };
  }
  if (systolic < 95 || diastolic < 60) {
    return {
      level: 'low',
      label: 'Пониженное',
      advice:
        'Если чувствуете слабость или головокружение, выпейте воды или тёплого чая и посидите спокойно.',
    };
  }
  return {
    level: 'normal',
    label: 'В норме',
    advice: 'Отличный показатель! Давление находится в комфортных пределах.',
  };
}

export function calculateHealthSummary(entries: BloodPressureEntry[], limit = 7) {
  if (!entries.length) {
    return {
      count: 0,
      latest: null as BloodPressureEntry | null,
      avgSystolic: 0,
      avgDiastolic: 0,
      avgPulse: 0,
      maxSystolic: 0,
      minDiastolic: 0,
    };
  }

  const sortedDesc = [...entries].sort((a, b) => b.timestamp - a.timestamp);
  const recent = sortedDesc.slice(0, limit);
  const sumSys = recent.reduce((acc, item) => acc + item.systolic, 0);
  const sumDia = recent.reduce((acc, item) => acc + item.diastolic, 0);
  const sumPulse = recent.reduce((acc, item) => acc + item.pulse, 0);

  return {
    count: entries.length,
    latest: sortedDesc[0],
    avgSystolic: Math.round(sumSys / recent.length),
    avgDiastolic: Math.round(sumDia / recent.length),
    avgPulse: Math.round(sumPulse / recent.length),
    maxSystolic: Math.max(...recent.map((e) => e.systolic)),
    minDiastolic: Math.min(...recent.map((e) => e.diastolic)),
  };
}

export function computeLineChartGeometry(
  entries: BloodPressureEntry[],
  limit = 7,
  width = 680,
  height = 260,
  pad = { top: 28, right: 32, bottom: 44, left: 48 }
): ChartGeometry {
  // Sort ascending chronologically for left-to-right chart
  const chronological = [...entries]
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-limit);

  if (chronological.length === 0) {
    return {
      width,
      height,
      minY: 50,
      maxY: 180,
      points: [],
      systolicPolyline: '',
      diastolicPolyline: '',
      pulsePolyline: '',
      yTicks: [],
    };
  }

  const allValues = chronological.flatMap((e) => [e.systolic, e.diastolic, e.pulse]);
  const rawMin = Math.min(...allValues, 60);
  const rawMax = Math.max(...allValues, 150);

  const minY = Math.max(40, Math.floor((rawMin - 10) / 10) * 10);
  const maxY = Math.min(260, Math.ceil((rawMax + 10) / 10) * 10);
  const rangeY = Math.max(20, maxY - minY);

  const plotW = Math.max(10, width - pad.left - pad.right);
  const plotH = Math.max(10, height - pad.top - pad.bottom);

  const valueToY = (val: number) => {
    const ratio = (val - minY) / rangeY;
    return Number((pad.top + plotH - ratio * plotH).toFixed(1));
  };

  const points: ChartPoint[] = chronological.map((entry, idx) => {
    const x =
      chronological.length === 1
        ? Number((pad.left + plotW / 2).toFixed(1))
        : Number((pad.left + (idx / (chronological.length - 1)) * plotW).toFixed(1));

    return {
      id: entry.id,
      index: idx,
      x,
      ySystolic: valueToY(entry.systolic),
      yDiastolic: valueToY(entry.diastolic),
      yPulse: valueToY(entry.pulse),
      entry,
    };
  });

  const systolicPolyline = points.map((p) => `${p.x},${p.ySystolic}`).join(' ');
  const diastolicPolyline = points.map((p) => `${p.x},${p.yDiastolic}`).join(' ');
  const pulsePolyline = points.map((p) => `${p.x},${p.yPulse}`).join(' ');

  const tickStep = rangeY > 120 ? 30 : 20;
  const yTicks: Array<{ value: number; y: number }> = [];
  for (let v = minY; v <= maxY; v += tickStep) {
    yTicks.push({ value: v, y: valueToY(v) });
  }

  return {
    width,
    height,
    minY,
    maxY,
    points,
    systolicPolyline,
    diastolicPolyline,
    pulsePolyline,
    yTicks,
  };
}

export function getTodayDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatRussianShortDate(date = new Date()): string {
  const months = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const d = date.getDate();
  const m = months[date.getMonth()] || '';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${d} ${m}, ${hh}:${mm}`;
}

export function getInitialBloodPressureEntries(): BloodPressureEntry[] {
  const baseTime = 1760436000000; // Deterministic baseline timestamp
  const dayMs = 24 * 60 * 60 * 1000;
  return [
    {
      id: 'bp-seed-1',
      systolic: 132,
      diastolic: 84,
      pulse: 72,
      dateLabel: '12 окт, 08:30',
      timestamp: baseTime - 5 * dayMs,
      note: 'Утром до завтрака',
    },
    {
      id: 'bp-seed-2',
      systolic: 128,
      diastolic: 80,
      pulse: 68,
      dateLabel: '13 окт, 09:00',
      timestamp: baseTime - 4 * dayMs,
      note: 'Хорошее самочувствие',
    },
    {
      id: 'bp-seed-3',
      systolic: 138,
      diastolic: 86,
      pulse: 75,
      dateLabel: '14 окт, 19:15',
      timestamp: baseTime - 3 * dayMs,
      note: 'Вечером после прогулки',
    },
    {
      id: 'bp-seed-4',
      systolic: 125,
      diastolic: 78,
      pulse: 69,
      dateLabel: '15 окт, 08:45',
      timestamp: baseTime - 2 * dayMs,
      note: 'После приёма утренней таблетки',
    },
    {
      id: 'bp-seed-5',
      systolic: 124,
      diastolic: 79,
      pulse: 70,
      dateLabel: '16 окт, 08:30',
      timestamp: baseTime - 1 * dayMs,
      note: 'Утреннее измерение',
    },
    {
      id: 'bp-seed-6',
      systolic: 126,
      diastolic: 80,
      pulse: 71,
      dateLabel: '17 окт, 08:20',
      timestamp: baseTime,
      note: 'Спокойное утро',
    },
  ];
}

export function getInitialMedicationReminders(): MedicationReminder[] {
  const today = getTodayDateKey();
  return [
    {
      id: 'med-seed-1',
      name: 'Таблетка от давления (утренняя)',
      dosage: '1 таблетка',
      time: '08:30',
      scheduleNote: 'Утром после завтрака, запить водой',
      takenDates: [today],
      createdAt: 1760430000000,
    },
    {
      id: 'med-seed-2',
      name: 'Витамин D3 / Кальций',
      dosage: '1 капсула',
      time: '14:00',
      scheduleNote: 'Днём во время обеда',
      takenDates: [],
      createdAt: 1760430100000,
    },
    {
      id: 'med-seed-3',
      name: 'Вечернее лекарство для сердца',
      dosage: '1 таблетка',
      time: '20:00',
      scheduleNote: 'Вечером после ужина',
      takenDates: [],
      createdAt: 1760430200000,
    },
  ];
}

/**
 * Version of the text the person agrees to when switching on the copy of the diary in the account.
 * The server stores it together with the time of consent (the consent itself is recorded on the server,
 * never trusted from the client). Change it when the consent text changes.
 */
export const HEALTH_DIARY_CONSENT_VERSION = 'health-diary-v1';

export const BP_STORAGE_KEY = 'vnuchok_health_bp_entries_v1';
export const MED_STORAGE_KEY = 'vnuchok_health_med_reminders_v1';

export function parseStoredBloodPressureEntries(raw: string | null | undefined): BloodPressureEntry[] {
  if (!raw) return getInitialBloodPressureEntries();
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return getInitialBloodPressureEntries();
    }
    const valid = parsed.filter(
      (item): item is BloodPressureEntry =>
        item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.systolic === 'number' &&
        typeof item.diastolic === 'number' &&
        typeof item.pulse === 'number' &&
        typeof item.timestamp === 'number'
    );
    return valid.length > 0 ? valid : getInitialBloodPressureEntries();
  } catch {
    return getInitialBloodPressureEntries();
  }
}

export function parseStoredMedicationReminders(raw: string | null | undefined): MedicationReminder[] {
  if (!raw) return getInitialMedicationReminders();
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return getInitialMedicationReminders();
    }
    return parsed.filter(
      (item): item is MedicationReminder =>
        item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        typeof item.time === 'string' &&
        Array.isArray(item.takenDates)
    );
  } catch {
    return getInitialMedicationReminders();
  }
}

export function getNextPendingMedication(
  medications: MedicationReminder[],
  todayKey = getTodayDateKey()
): MedicationReminder | null {
  if (!medications.length) return null;
  const sorted = [...medications].sort((a, b) => a.time.localeCompare(b.time));
  return sorted.find((med) => !med.takenDates.includes(todayKey)) || null;
}

export function computeBloodPressureDelta(entries: BloodPressureEntry[]): {
  hasPrevious: boolean;
  systolicDiff: number;
  diastolicDiff: number;
  pulseDiff: number;
} {
  if (entries.length < 2) {
    return { hasPrevious: false, systolicDiff: 0, diastolicDiff: 0, pulseDiff: 0 };
  }
  const sortedDesc = [...entries].sort((a, b) => b.timestamp - a.timestamp);
  const latest = sortedDesc[0];
  const prev = sortedDesc[1];
  return {
    hasPrevious: true,
    systolicDiff: latest.systolic - prev.systolic,
    diastolicDiff: latest.diastolic - prev.diastolic,
    pulseDiff: latest.pulse - prev.pulse,
  };
}

