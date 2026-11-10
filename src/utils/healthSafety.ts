/**
 * Health-question safety reminder (UI only).
 *
 * Vinnie must not diagnose, prescribe or replace a doctor. This helper only decides WHEN to show a visible
 * reminder (with emergency numbers) next to the assistant; it does not change what the assistant answers.
 * The server-side guard (policy layer) is a separate, approved piece of work — see VNUCHOK_AI_ASSISTANT_DESIGN.md.
 */

/**
 * Long, unambiguous word stems (matched on the beginning of a word).
 * Short roots are deliberately NOT here: «боль» would also match «больше» and «большой», «рак» — «ракета».
 */
const LONG_STEMS = [
  'давлен', 'пульс', 'сердц', 'головокруж', 'тошн', 'температур', 'кашл', 'одышк', 'задыха', 'слабост', 'обморок',
  'сознан', 'инсульт', 'инфаркт', 'диабет', 'сахар', 'лекарств', 'таблетк', 'препарат', 'антибиот', 'болезн',
  'диагноз', 'лечени', 'лечить', 'симптом', 'скорая', 'поликлиник', 'аллерг', 'травм', 'перелом', 'онколог',
];

/** Short or ambiguous roots: only these exact word forms count. */
const EXACT_WORDS = new Set([
  'боль', 'боли', 'болью', 'болей', 'болит', 'болят', 'болеть', 'болею', 'болен', 'больно', 'больна', 'больной',
  'врач', 'врача', 'врачу', 'врачом', 'враче', 'врачи', 'врачей',
  'доза', 'дозу', 'дозы', 'дозе', 'дозировка', 'дозировку', 'дозировки',
  'рак', 'рака', 'раку', 'раке', 'раком',
  'укол', 'укола', 'уколы', 'жар', 'голова', 'головы', 'голове', 'голову', 'головой', 'кружится',
]);

const WORD_RE = /[а-яёa-z0-9]+/gi;

export function looksLikeHealthQuestion(text: string | null | undefined): boolean {
  if (!text) return false;
  const words = text.toLowerCase().replace(/ё/g, 'е').match(WORD_RE) ?? [];
  return words.some((w) => EXACT_WORDS.has(w) || LONG_STEMS.some((stem) => w.startsWith(stem)));
}

export const EMERGENCY_NUMBERS_TEXT = '112 (единый номер) или 103 (скорая помощь)';
