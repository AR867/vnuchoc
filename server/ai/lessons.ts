import { ALL_INSTRUCTIONS } from '../../src/data/instructions/index.ts';

/**
 * Learning mode. A lesson is an instruction from the app's own library (the same steps the person can read in the
 * «Инструкции» section), walked through one step at a time with Vinni. No new "lessons" are invented here, and
 * progress is never inferred: a step is done only when the person says so (PUT /api/ai/lessons/:id).
 */
const LESSON_CATEGORIES = new Set([
  'Смартфоны и цифровая грамотность',
  'Безопасность аккаунтов и смартфонов',
  'Безопасность аккаунтов',
  'Поиск, браузеры и электронная почта',
  'Госуслуги и государственные сервисы',
  'Социальные сети и общение',
  'Связь, документы и файлы',
  'Банки и платежи',
]);

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е');

export interface LessonSummary {
  id: string;
  title: string;
  goal: string;
  category: string;
  steps: number;
  minutes: number;
}

const summary = (i: (typeof ALL_INSTRUCTIONS)[number]): LessonSummary => ({
  id: i.id,
  title: i.title,
  goal: i.description,
  category: i.category,
  steps: i.steps.length,
  minutes: i.readTimeMinutes ?? Math.max(2, Math.ceil(i.steps.length * 1.5)),
});

export function lessonCatalog(query?: string, limit = 12): LessonSummary[] {
  const q = norm(query ?? '').trim();
  const pool = ALL_INSTRUCTIONS.filter((i) => i.steps.length >= 3 && LESSON_CATEGORIES.has(i.category));
  if (!q) return pool.slice(0, limit).map(summary);
  const words = q.split(/[^а-яa-z0-9]+/).filter((w) => w.length > 2);
  return pool
    .map((i) => {
      const hay = norm(`${i.title} ${i.description} ${(i.tags ?? []).join(' ')} ${i.serviceName ?? ''}`);
      let score = 0;
      for (const w of words) if (hay.includes(w.slice(0, Math.max(4, w.length - 2)))) score++;
      return { i, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => summary(x.i));
}

export function lessonExists(id: string): boolean {
  return ALL_INSTRUCTIONS.some((i) => i.id === id);
}

export function lessonDetail(id: string) {
  const i = ALL_INSTRUCTIONS.find((x) => x.id === id);
  if (!i) return null;
  return {
    ...summary(i),
    prerequisites: i.prerequisites,
    securityTips: i.securityTips ?? '',
    preparedAt: i.verifiedDate,
    stepList: i.steps.map((s) => ({ title: s.title, description: s.description, screen: s.screenVisual ?? '', tips: s.detailTips ?? [] })),
  };
}

/** What the model is told about the lesson and the step the person is on. Trusted app content. */
export function lessonContext(id: string, step: number): string {
  const i = ALL_INSTRUCTIONS.find((x) => x.id === id);
  if (!i) return '';
  const n = i.steps.length;
  const cur = Math.min(Math.max(0, step), n - 1);
  const lines = i.steps.map((s, k) => `${k + 1}. ${s.title} — ${s.description}${s.screenVisual ? ` (что видно на экране: ${s.screenVisual})` : ''}`);
  return [
    `УРОК: «${i.title}». Цель: ${i.description}`,
    `Нужно заранее: ${i.prerequisites}`,
    `Шаги урока (всего ${n}):`,
    ...lines,
    i.securityTips ? `Предупреждение по безопасности: ${i.securityTips}` : '',
    `Сейчас человек на шаге ${cur + 1} из ${n}. Веди его по одному шагу, начиная с этого. Дождись его слов «готово» / «не получилось». Интерфейс на его телефоне может отличаться — скажи об этом один раз.`,
  ]
    .filter(Boolean)
    .join('\n');
}
