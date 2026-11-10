/**
 * Client of the assistant's server API (Vinni AI 2.0). The browser never sees a key, a model name or a provider:
 * it sends the question and reads server-sent events. Errors are returned as data with a message that is safe to show.
 */
const TOKEN_STORAGE_KEY = 'vnuchok_auth_token';

function headers(json = true): Record<string, string> {
  const h: Record<string, string> = {};
  if (json) h['Content-Type'] = 'application/json';
  try {
    const t = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (t) h.Authorization = `Bearer ${t}`;
  } catch {
    /* private mode: guests only */
  }
  return h;
}

export type AnswerMode = 'simple' | 'step_by_step' | 'brief' | 'detailed';
export type Scenario = 'learning' | 'scam_check' | 'document' | 'family_helper' | 'compose' | 'explain';

export interface AiSource {
  url: string;
  title: string;
  domain: string;
}
export type ClientAction =
  | { kind: 'navigate'; section: string; label: string }
  | { kind: 'open_instruction'; instructionId: string; label: string }
  | { kind: 'open_site'; url: string; host: string; label: string }
  | { kind: 'start_lesson'; lessonId: string; label: string };
export interface Proposal {
  token: string;
  tool: string;
  summary: string;
  preview: Record<string, unknown>;
  expiresAt: number;
}
export interface RelatedInstruction {
  id: string;
  title: string;
  serviceName?: string;
  icon?: string;
}
export interface FinalEvent {
  type: 'final';
  answer: string;
  source: 'ai' | 'safety';
  provider?: string;
  model?: string;
  sources: AiSource[];
  related: RelatedInstruction[];
  quickPhones: Array<{ name: string; number: string; badge?: string }>;
  followUps: string[];
  safety?: { level: 'emergency'; kind: string } | { level: 'health'; replaced: boolean };
  context: { memoryItems: number; documents: number; web: boolean; knowledge: boolean };
}
export type ErrorCode = 'ai_unavailable' | 'rate_limited' | 'budget_exhausted' | 'timeout' | 'quota' | 'blocked' | 'network' | 'aborted' | 'server' | 'client_network' | 'invalid';
export type StreamEvent =
  | { type: 'status'; phase: 'thinking' | 'searching' | 'reading' | 'tool'; label: string }
  | { type: 'delta'; text: string }
  | { type: 'sources'; sources: AiSource[] }
  | { type: 'action'; action: ClientAction }
  | { type: 'proposal'; proposal: Proposal }
  | FinalEvent
  | { type: 'error'; code: ErrorCode; message: string; retryable: boolean; related?: RelatedInstruction[]; partial?: boolean }
  | { type: 'done'; usage: { inputTokens: number; outputTokens: number }; toolCalls: number; ms: number };

export interface ChatRequest {
  message: string;
  history: Array<{ role: 'user' | 'model'; content: string }>;
  mode: AnswerMode;
  voice: boolean;
  scenario?: Scenario;
  image?: { mimeType: string; data: string } | null;
  documents?: Array<{ name: string; text: string; kind: 'document' | 'ocr' }>;
  webSearch: boolean;
  useMemory: boolean;
  lesson?: { id: string; step: number };
}

/** Streams one answer. Never throws: failures arrive as an `error` event. */
export async function streamChat(req: ChatRequest, onEvent: (e: StreamEvent) => void, signal?: AbortSignal): Promise<void> {
  let res: Response;
  try {
    res = await fetch('/api/ai/chat', { method: 'POST', headers: headers(), body: JSON.stringify(req), signal });
  } catch (e: any) {
    if (signal?.aborted || e?.name === 'AbortError') return onEvent({ type: 'error', code: 'aborted', message: 'Ответ остановлен.', retryable: true });
    return onEvent({ type: 'error', code: 'client_network', message: 'Не удалось связаться с сервером. Проверьте интернет и нажмите «Повторить».', retryable: true });
  }
  const ct = res.headers.get('content-type') || '';
  if (!res.ok || !ct.includes('text/event-stream') || !res.body) {
    const data = await res.json().catch(() => ({}));
    return onEvent({ type: 'error', code: res.status === 400 ? 'invalid' : 'server', message: String(data?.message || 'Сервер не смог принять вопрос. Нажмите «Повторить».'), retryable: res.status !== 400 });
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let finished = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const line = block.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        try {
          const ev = JSON.parse(line.slice(6)) as StreamEvent;
          if (ev.type === 'done' || ev.type === 'error') finished = true;
          onEvent(ev);
        } catch {
          /* a damaged event is skipped, the stream continues */
        }
      }
    }
  } catch (e: any) {
    if (signal?.aborted || e?.name === 'AbortError') return onEvent({ type: 'error', code: 'aborted', message: 'Ответ остановлен.', retryable: true, partial: true });
    return onEvent({ type: 'error', code: 'client_network', message: 'Связь прервалась на полуслове. Нажмите «Повторить».', retryable: true, partial: true });
  }
  if (!finished) onEvent({ type: 'error', code: 'client_network', message: 'Связь прервалась на полуслове. Нажмите «Повторить».', retryable: true, partial: true });
}

/** One question, one answer (for screens that are not a conversation). Failure is data — never a made-up answer. */
export async function askOnce(
  message: string,
  opts: { image?: { mimeType: string; data: string } | null; scenario?: Scenario; mode?: AnswerMode; signal?: AbortSignal } = {},
): Promise<{ ok: true; answer: string; sources: AiSource[]; safety?: FinalEvent['safety'] } | { ok: false; code: ErrorCode; message: string; retryable: boolean }> {
  let final: FinalEvent | null = null;
  let failure: Extract<StreamEvent, { type: 'error' }> | null = null;
  await streamChat(
    { message, history: [], mode: opts.mode ?? 'simple', voice: false, scenario: opts.scenario, image: opts.image ?? null, webSearch: true, useMemory: false },
    (e) => {
      if (e.type === 'final') final = e;
      else if (e.type === 'error') failure = e;
    },
    opts.signal,
  );
  if (final) return { ok: true, answer: (final as FinalEvent).answer, sources: (final as FinalEvent).sources, safety: (final as FinalEvent).safety };
  const f = failure as Extract<StreamEvent, { type: 'error' }> | null;
  return { ok: false, code: f?.code ?? 'server', message: f?.message ?? 'Не удалось получить ответ. Попробуйте ещё раз.', retryable: f?.retryable ?? true };
}

// ---------------------------------------------------------------------------------------------------------------------
// Person's own data

export interface AiSettings {
  answerMode: AnswerMode;
  voiceMode: boolean;
  autoSpeak: boolean;
  speechRate: 'slow' | 'normal' | 'fast';
  webSearch: boolean;
  history: boolean;
  documents: boolean;
  proactive: boolean;
}
export const DEFAULT_AI_SETTINGS: AiSettings = { answerMode: 'step_by_step', voiceMode: false, autoSpeak: false, speechRate: 'normal', webSearch: true, history: true, documents: true, proactive: false };
export interface MemoryItem {
  id: string;
  text: string;
  category: string;
  createdAt: number;
  updatedAt: number;
}
export interface Favorite {
  id: string;
  text: string;
  question?: string;
  createdAt: number;
}
export interface Note {
  id: string;
  title: string;
  text: string;
  createdAt: number;
}
export interface TodoList {
  id: string;
  title: string;
  items: Array<{ text: string; done: boolean }>;
  createdAt: number;
}
export interface Reminder {
  id: string;
  title: string;
  at: number;
  repeat: 'none' | 'daily' | 'weekly';
  done?: boolean;
}
export interface LessonProgress {
  doneSteps: number[];
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
}
export interface ProfileData {
  settings: AiSettings;
  memory: { enabled: boolean; consent: { at: number; version: string } | null; items: MemoryItem[]; limits: { items: number; textChars: number }; consentText: string; consentVersion: string };
  favorites: Favorite[];
  notes: Note[];
  todos: TodoList[];
  reminders: Reminder[];
  lessons: Record<string, LessonProgress>;
  documents: Array<{ id: string; name: string; kind: string; createdAt: number; expiresAt: number; chars: number }>;
  capabilities: { personalDataAllowed: boolean; encrypted: boolean };
}
export interface LessonSummary {
  id: string;
  title: string;
  goal: string;
  category: string;
  steps: number;
  minutes: number;
}
export interface LessonDetail extends LessonSummary {
  prerequisites: string;
  securityTips: string;
  preparedAt: string;
  stepList: Array<{ title: string; description: string; screen: string; tips: string[] }>;
}
export interface ExtractedDoc {
  name: string;
  type: 'pdf' | 'docx' | 'txt' | 'image';
  kind: 'document' | 'ocr';
  method: string;
  text: string;
  chars: number;
  truncated: boolean;
  warnings: string[];
}

export type Result<T> = { ok: true; data: T } | { ok: false; message: string; status: number };

async function call<T>(method: string, path: string, body?: unknown): Promise<Result<T>> {
  try {
    const res = await fetch(path, { method, headers: headers(body !== undefined), body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, status: res.status, message: String(data?.message || (res.status === 401 ? 'Войдите в аккаунт.' : 'Не получилось. Попробуйте ещё раз.')) };
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, status: 0, message: 'Нет связи с сервером.' };
  }
}

export const aiApi = {
  profile: () => call<ProfileData>('GET', '/api/ai/profile'),
  saveSettings: (s: Partial<AiSettings>) => call<{ settings: AiSettings }>('PUT', '/api/ai/settings', s),
  setMemoryEnabled: (enabled: boolean, consentVersion?: string) => call<{ enabled: boolean }>('PUT', '/api/ai/memory/enabled', { enabled, consentVersion }),
  addMemory: (text: string) => call<{ id: string }>('POST', '/api/ai/memory', { text }),
  editMemory: (id: string, text: string) => call<{ status: string }>('PATCH', `/api/ai/memory/${encodeURIComponent(id)}`, { text }),
  deleteMemory: (id: string) => call<{ status: string }>('DELETE', `/api/ai/memory/${encodeURIComponent(id)}`),
  clearMemory: () => call<{ removed: number }>('DELETE', '/api/ai/memory'),
  addFavorite: (text: string, question?: string) => call<{ id: string }>('POST', '/api/ai/favorites', { text, question }),
  deleteFavorite: (id: string) => call<{ status: string }>('DELETE', `/api/ai/favorites/${encodeURIComponent(id)}`),
  deleteNote: (id: string) => call<{ status: string }>('DELETE', `/api/ai/notes/${encodeURIComponent(id)}`),
  deleteTodo: (id: string) => call<{ status: string }>('DELETE', `/api/ai/todos/${encodeURIComponent(id)}`),
  toggleTodo: (id: string, index: number, done: boolean) => call<{ status: string }>('PATCH', `/api/ai/todos/${encodeURIComponent(id)}`, { index, done }),
  deleteReminder: (id: string) => call<{ status: string }>('DELETE', `/api/ai/reminders/${encodeURIComponent(id)}`),
  doneReminder: (id: string, done: boolean) => call<{ status: string }>('PATCH', `/api/ai/reminders/${encodeURIComponent(id)}`, { done }),
  saveDocument: (name: string, text: string, kind: string) => call<{ id: string }>('POST', '/api/ai/documents', { name, text, kind }),
  deleteDocument: (id: string) => call<{ status: string }>('DELETE', `/api/ai/documents/${encodeURIComponent(id)}`),
  exportAll: () => call<{ exportedAt: string; data: unknown }>('GET', '/api/ai/export'),
  wipe: () => call<{ status: string }>('DELETE', '/api/ai/profile'),
  confirm: (token: string) => call<{ ok: boolean; message: string; code?: string }>('POST', '/api/ai/confirm', { token }),
  status: () => call<{ available: boolean; webSearch: boolean }>('GET', '/api/ai/status'),
  lessons: (q = '') => call<{ lessons: LessonSummary[] }>('GET', `/api/ai/lessons${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  lesson: (id: string) => call<{ lesson: LessonDetail }>('GET', `/api/ai/lessons/${encodeURIComponent(id)}`),
  lessonStep: (id: string, step: number, totalSteps: number, done = true) => call<{ progress: LessonProgress }>('PUT', `/api/ai/lessons/${encodeURIComponent(id)}`, { step, totalSteps, done }),
  resetLesson: (id: string) => call<{ status: string }>('DELETE', `/api/ai/lessons/${encodeURIComponent(id)}`),
  extractDocument: (name: string, base64: string) => call<ExtractedDoc>('POST', '/api/ai/documents/extract', { name, data: base64 }),
};
