import type { VinniDetailMode } from '../../src/utils/ecosystem6.ts';
import { SCENARIOS, type Scenario } from './prompt.ts';

/**
 * Validation of the body of a chat request. The browser is not trusted: everything is checked, bounded and
 * normalised here, and a clear Russian message is returned for the person when something is wrong.
 */
export const MAX_MESSAGE_CHARS = 2500;
export const MAX_DOCUMENTS = 3;
export const MAX_DOC_NAME = 120;
export const MAX_DOC_CHARS = 30_000;
export const MAX_DOCS_TOTAL_CHARS = 60_000;
export const MAX_IMAGE_BASE64 = 6_000_000;

const MODES: VinniDetailMode[] = ['simple', 'step_by_step', 'brief', 'detailed'];

export interface ParsedChat {
  message: string;
  history: unknown;
  mode: VinniDetailMode;
  voice: boolean;
  scenario?: Scenario;
  image: { mimeType: string; data: string } | null;
  documents: Array<{ name: string; text: string; kind: 'document' | 'ocr' }>;
  webSearch: boolean;
  useMemory: boolean;
  lesson?: { id: string; step: number };
}
export type ParseResult = { ok: true; value: ParsedChat } | { ok: false; status: number; error: string; message: string };

/** Detects the real image type from the first bytes: the declared type is only a hint. */
export function sniffImage(base64: string): 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | null {
  let head: Buffer;
  try {
    head = Buffer.from(base64.slice(0, 64), 'base64');
  } catch {
    return null;
  }
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.length >= 12 && head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (head.length >= 6 && /^GIF8[79]a$/.test(head.subarray(0, 6).toString('latin1'))) return 'image/gif';
  return null;
}

export function parseChatBody(body: any, sanitize: (s: string, max: number) => string): ParseResult {
  const b = body && typeof body === 'object' ? body : {};
  const message = typeof b.message === 'string' ? sanitize(b.message, MAX_MESSAGE_CHARS + 200) : '';
  let image: ParsedChat['image'] = null;
  if (b.image && typeof b.image === 'object' && typeof b.image.data === 'string' && b.image.data.trim()) {
    const data = b.image.data.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
    if (data.length > MAX_IMAGE_BASE64) {
      return { ok: false, status: 400, error: 'image_too_large', message: 'Снимок слишком большой (максимум 4 МБ). Выберите изображение поменьше.' };
    }
    const real = sniffImage(data);
    if (!real) return { ok: false, status: 400, error: 'bad_image', message: 'Не удалось распознать изображение. Подойдут фотографии и снимки экрана в форматах JPG, PNG, WebP или GIF.' };
    image = { mimeType: real, data };
  }
  const documents: ParsedChat['documents'] = [];
  if (b.documents !== undefined) {
    if (!Array.isArray(b.documents) || b.documents.length > MAX_DOCUMENTS) {
      return { ok: false, status: 400, error: 'too_many_documents', message: `К одному вопросу можно приложить не больше ${MAX_DOCUMENTS} документов.` };
    }
    let total = 0;
    for (const d of b.documents) {
      if (!d || typeof d !== 'object' || typeof d.text !== 'string') continue;
      const text = d.text.replace(/\u0000/g, '').slice(0, MAX_DOC_CHARS);
      if (!text.trim()) continue;
      total += text.length;
      if (total > MAX_DOCS_TOTAL_CHARS) return { ok: false, status: 400, error: 'documents_too_long', message: 'Приложенные документы слишком длинные. Выберите нужные страницы.' };
      documents.push({ name: sanitize(typeof d.name === 'string' ? d.name : 'документ', MAX_DOC_NAME) || 'документ', text, kind: d.kind === 'ocr' ? 'ocr' : 'document' });
    }
  }
  const text = message || (image ? 'Пожалуйста, посмотри на этот снимок и объясни простыми словами, что здесь, безопасно ли это и что делать дальше.' : documents.length ? 'Объясни простыми словами, что в этом документе и что мне нужно сделать.' : '');
  if (!text) return { ok: false, status: 400, error: 'empty', message: 'Вопрос не может быть пустым.' };
  if (text.length > MAX_MESSAGE_CHARS) {
    return { ok: false, status: 400, error: 'too_long', message: `Сообщение слишком длинное (максимум ${MAX_MESSAGE_CHARS} знаков). Задайте вопрос короче.` };
  }
  const mode = MODES.includes(b.mode) ? b.mode : MODES.includes(b.detailMode) ? b.detailMode : 'step_by_step';
  const scenario = SCENARIOS.includes(b.scenario) ? (b.scenario as Scenario) : undefined;
  const lesson = b.lesson && typeof b.lesson === 'object' && typeof b.lesson.id === 'string' && b.lesson.id.length <= 100 && Number.isInteger(b.lesson.step) && b.lesson.step >= 0 && b.lesson.step <= 200 ? { id: b.lesson.id, step: b.lesson.step } : undefined;
  return {
    ok: true,
    value: {
      message: text,
      history: b.history,
      mode,
      voice: b.voice === true,
      scenario: lesson ? 'learning' : (scenario ?? (documents.length ? 'document' : undefined)),
      image,
      documents,
      webSearch: b.webSearch !== false,
      useMemory: b.useMemory !== false,
      ...(lesson ? { lesson } : {}),
    },
  };
}
