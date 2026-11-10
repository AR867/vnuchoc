import crypto from 'node:crypto';
import type { ProfileWriter } from './tools.ts';

/**
 * The person's own data around the assistant: settings, personal memory (with consent), favourite answers, notes,
 * to-do lists, reminders, lesson progress and — only if they ask — saved document texts.
 *
 * One JSON document per person (like the health diary): it is isolated by the owner's id at the storage level, it is
 * returned only to its owner, it is deleted with the account, and — when AI_DATA_KEY is set — it is stored encrypted
 * (AES-256-GCM, bound to the owner's id, so a copied record does not decrypt for another account).
 *
 * Memory rules (the product promise, enforced here and covered by tests):
 *   - OFF until the person turns it on; turning it on records the consent (time + version of the text) on the server;
 *   - nothing is remembered silently: a fact is saved only after the person confirms a card («Запомнить?») or adds it
 *     themselves in the panel; every item can be read, corrected and deleted; memory can be switched off at any time;
 *   - sensitive things (passwords, codes, card/passport/SNILS numbers, diagnoses, medicines…) are refused.
 */
export const MEMORY_CONSENT_VERSION = '2026-11';
export const MEMORY_LIMITS = { items: 100, textChars: 300 } as const;
export const PROFILE_LIMITS = { favorites: 200, notes: 100, todos: 50, reminders: 50, documents: 10, docChars: 60_000, totalBytes: 1_500_000 } as const;

export interface AiSettings {
  answerMode: 'simple' | 'step_by_step' | 'brief' | 'detailed';
  voiceMode: boolean;
  autoSpeak: boolean;
  speechRate: 'slow' | 'normal' | 'fast';
  webSearch: boolean;
  /** save conversations in the account (the existing history feature) */
  history: boolean;
  /** allow saving the text of a document to «Мои документы» when the person presses the button */
  documents: boolean;
  /** allow reminders and lesson nudges from the assistant (never push; only while the app is open) */
  proactive: boolean;
}
export const DEFAULT_SETTINGS: AiSettings = { answerMode: 'step_by_step', voiceMode: false, autoSpeak: false, speechRate: 'normal', webSearch: true, history: true, documents: true, proactive: false };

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
  createdAt: number;
  done?: boolean;
}
export interface LessonProgress {
  /** steps the person confirmed themselves, 0-based indexes */
  doneSteps: number[];
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
}
export interface SavedDocument {
  id: string;
  name: string;
  text: string;
  kind: 'document' | 'ocr';
  createdAt: number;
  expiresAt: number;
}
export interface AiProfile {
  v: 1;
  settings: AiSettings;
  memory: { enabled: boolean; consent?: { at: number; version: string }; items: MemoryItem[] };
  favorites: Favorite[];
  notes: Note[];
  todos: TodoList[];
  reminders: Reminder[];
  lessons: Record<string, LessonProgress>;
  documents: SavedDocument[];
}

export function emptyProfile(): AiProfile {
  return { v: 1, settings: { ...DEFAULT_SETTINGS }, memory: { enabled: false, items: [] }, favorites: [], notes: [], todos: [], reminders: [], lessons: {}, documents: [] };
}

// ---------------------------------------------------------------------------------------------------------------------
// Sensitive-data guard for memory

const SENSITIVE: Array<{ re: RegExp; why: string }> = [
  { re: /(?<![а-яa-z0-9_])(пароль|парол[а-яё]*|пин[- ]?код|pin|cvv|cvc|код из (смс|sms|сообщения|приложения)|одноразов[а-яё]* код|секретн[а-яё]* (слово|код))(?![а-яa-z0-9_])/i, why: 'пароли и коды' },
  { re: /(?<!\d)(?:\d[ -]?){13,19}(?!\d)/, why: 'номер карты или счёта' },
  { re: /(?<!\d)\d{4}[ -]?\d{6}(?!\d)/, why: 'паспортные данные' },
  { re: /(?<!\d)\d{3}[- ]?\d{3}[- ]?\d{3}[- ]?\d{2}(?!\d)/, why: 'СНИЛС' },
  { re: /(паспорт|снилс|инн\b|полис|водительск[а-яё]* удостоверени)/i, why: 'документы' },
  { re: /(?<!\d)(?:\+7|8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?!\d)/, why: 'номер телефона' },
  { re: /(диагноз|болезн[а-яё]*|заболевани[а-яё]*|лекарств[а-яё]*|таблетк[а-яё]*|препарат[а-яё]*|диабет|гипертони[а-яё]*|онколог[а-яё]*|инфаркт|инсульт|аллерги[а-яё]*|давлени[а-яё]*|операци[а-яё]*|вич\b|депресси[а-яё]*)/i, why: 'здоровье' },
  { re: /(вероисповедани[а-яё]*|политическ[а-яё]* (взгляд|убеждени)[а-яё]*|сексуальн[а-яё]*)/i, why: 'убеждения и личная жизнь' },
  { re: /[\w.+-]+@[\w-]+\.[\w.-]+/, why: 'адрес почты' },
];

export function sensitiveReason(text: string): string | null {
  for (const s of SENSITIVE) if (s.re.test(text)) return s.why;
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Storage envelope and encryption

export interface StoredAiProfile {
  data: unknown;
  updatedAt: number;
}
export interface AiProfileStore {
  getAiProfile(userId: string): Promise<StoredAiProfile | null>;
  /** compare-and-set: `expected` is the updatedAt that was read (null = must not exist yet) */
  putAiProfile(userId: string, record: StoredAiProfile, expected: number | null): Promise<'ok' | 'conflict' | 'no_user'>;
  deleteAiProfile(userId: string): Promise<void>;
}

export function parseDataKey(raw: string | undefined): Buffer | null {
  if (!raw) return null;
  const v = raw.trim();
  if (/^[0-9a-f]{64}$/i.test(v)) return Buffer.from(v, 'hex');
  const b = Buffer.from(v, 'base64');
  if (b.length === 32 && b.toString('base64').replace(/=+$/, '') === v.replace(/=+$/, '')) return b;
  throw new Error('AI_DATA_KEY: нужен ключ 32 байта — 64 шестнадцатеричных символа или base64 от 32 байт.');
}

function seal(key: Buffer, userId: string, profile: AiProfile): unknown {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(`vnuchok-ai-profile:${userId}`));
  const ct = Buffer.concat([c.update(JSON.stringify(profile), 'utf8'), c.final()]);
  return { enc: 'aes-256-gcm', iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}
function open(key: Buffer | null, userId: string, data: any): AiProfile {
  if (data && data.enc === 'aes-256-gcm') {
    if (!key) throw new ProfileError('key_missing', 'Данные помощника зашифрованы, а ключ AI_DATA_KEY не задан.');
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(data.iv, 'base64'));
      d.setAAD(Buffer.from(`vnuchok-ai-profile:${userId}`));
      d.setAuthTag(Buffer.from(data.tag, 'base64'));
      return normalize(JSON.parse(Buffer.concat([d.update(Buffer.from(data.ct, 'base64')), d.final()]).toString('utf8')));
    } catch {
      throw new ProfileError('decrypt_failed', 'Не удалось расшифровать данные помощника (неверный ключ или повреждённая запись).');
    }
  }
  return normalize(data?.plain ?? data);
}

export class ProfileError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function normalize(raw: any): AiProfile {
  const e = emptyProfile();
  if (!raw || typeof raw !== 'object') return e;
  const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return {
    v: 1,
    settings: { ...e.settings, ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}) },
    memory: { enabled: raw.memory?.enabled === true, ...(raw.memory?.consent ? { consent: raw.memory.consent } : {}), items: arr<MemoryItem>(raw.memory?.items) },
    favorites: arr<Favorite>(raw.favorites),
    notes: arr<Note>(raw.notes),
    todos: arr<TodoList>(raw.todos),
    reminders: arr<Reminder>(raw.reminders),
    lessons: raw.lessons && typeof raw.lessons === 'object' && !Array.isArray(raw.lessons) ? raw.lessons : {},
    documents: arr<SavedDocument>(raw.documents),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Service

export interface ProfileServiceOptions {
  store: AiProfileStore;
  key: Buffer | null;
  /** production without a key: memory and saved documents are refused (nothing sensitive is stored unprotected) */
  requireKeyForPersonalData: boolean;
  documentRetentionDays?: number;
  now?: () => number;
}

const newId = (prefix: string) => `${prefix}_${crypto.randomBytes(8).toString('base64url')}`;

export class ProfileService implements ProfileWriter {
  private store: AiProfileStore;
  private key: Buffer | null;
  private strict: boolean;
  private retentionMs: number;
  private clock: () => number;
  private locks = new Map<string, Promise<unknown>>();

  constructor(o: ProfileServiceOptions) {
    this.store = o.store;
    this.key = o.key;
    this.strict = o.requireKeyForPersonalData;
    this.retentionMs = (o.documentRetentionDays ?? 30) * 86_400_000;
    this.clock = o.now ?? Date.now;
  }

  /** Can this server keep personal memory / saved documents? */
  personalDataAllowed(): boolean {
    return !this.strict || this.key !== null;
  }
  encrypted(): boolean {
    return this.key !== null;
  }

  async get(userId: string): Promise<AiProfile> {
    const rec = await this.store.getAiProfile(userId);
    const p = rec ? open(this.key, userId, rec.data) : emptyProfile();
    return this.purgeExpired(p);
  }

  private purgeExpired(p: AiProfile): AiProfile {
    const now = this.clock();
    if (p.documents.some((d) => d.expiresAt <= now)) p.documents = p.documents.filter((d) => d.expiresAt > now);
    return p;
  }

  /** Read-modify-write under a per-person lock with optimistic retry (safe with several server instances). */
  async mutate<T>(userId: string, fn: (p: AiProfile) => T | Promise<T>): Promise<T> {
    const prev = this.locks.get(userId) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(async () => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const rec = await this.store.getAiProfile(userId);
        const p = this.purgeExpired(rec ? open(this.key, userId, rec.data) : emptyProfile());
        const result = await fn(p);
        if (Buffer.byteLength(JSON.stringify(p)) > PROFILE_LIMITS.totalBytes) throw new ProfileError('too_large', 'Слишком много сохранённых данных. Удалите что-нибудь ненужное.');
        const data = this.key ? seal(this.key, userId, p) : { plain: p };
        const res = await this.store.putAiProfile(userId, { data, updatedAt: this.clock() }, rec ? rec.updatedAt : null);
        if (res === 'ok') return result;
        if (res === 'no_user') throw new ProfileError('no_user', 'Аккаунт не найден.');
      }
      throw new ProfileError('conflict', 'Данные изменились одновременно. Повторите действие.');
    });
    const tail = run.then(() => undefined, () => undefined); // the queue never carries a rejection
    this.locks.set(userId, tail);
    void tail.then(() => {
      if (this.locks.get(userId) === tail) this.locks.delete(userId);
    });
    return run;
  }

  async deleteAll(userId: string): Promise<void> {
    await this.store.deleteAiProfile(userId);
  }

  // ---- memory ----
  async setMemoryEnabled(userId: string, enabled: boolean, consentVersion?: string): Promise<{ ok: boolean; reason?: string }> {
    if (enabled && !this.personalDataAllowed()) return { ok: false, reason: 'Личная память выключена на этом сервере: не задан ключ шифрования (AI_DATA_KEY).' };
    if (enabled && consentVersion !== MEMORY_CONSENT_VERSION) return { ok: false, reason: 'Нужно подтвердить согласие на сохранение сведений.' };
    return this.mutate(userId, (p) => {
      if (enabled) {
        p.memory.enabled = true;
        p.memory.consent = { at: this.clock(), version: MEMORY_CONSENT_VERSION };
      } else {
        p.memory.enabled = false;
      }
      return { ok: true };
    });
  }
  async activeMemoryTexts(userId: string): Promise<string[]> {
    const p = await this.get(userId);
    return p.memory.enabled ? p.memory.items.map((m) => m.text) : [];
  }
  async addMemory(userId: string, id: string, m: { text: string; category: string }): Promise<{ ok: boolean; reason?: string }> {
    const text = m.text.replace(/\s+/g, ' ').trim();
    if (text.length < 3 || text.length > MEMORY_LIMITS.textChars) return { ok: false, reason: 'Запись слишком короткая или слишком длинная.' };
    const bad = sensitiveReason(text);
    if (bad) return { ok: false, reason: `Такие сведения я не запоминаю (${bad}). Если нужно, сохраните их сами в надёжном месте.` };
    return this.mutate(userId, (p) => {
      if (!p.memory.enabled) return { ok: false, reason: 'Личная память выключена. Включите её в разделе «Память Винни», и я смогу запоминать.' };
      if (p.memory.items.some((i) => i.id === id)) return { ok: true }; // the same confirmation applied twice
      if (p.memory.items.length >= MEMORY_LIMITS.items) return { ok: false, reason: 'Память заполнена. Удалите ненужные записи.' };
      const now = this.clock();
      p.memory.items.push({ id, text, category: m.category, createdAt: now, updatedAt: now });
      return { ok: true };
    });
  }
  async editMemory(userId: string, id: string, text: string): Promise<{ ok: boolean; reason?: string }> {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (clean.length < 3 || clean.length > MEMORY_LIMITS.textChars) return { ok: false, reason: 'Запись слишком короткая или слишком длинная.' };
    const bad = sensitiveReason(clean);
    if (bad) return { ok: false, reason: `Такие сведения я не запоминаю (${bad}).` };
    return this.mutate(userId, (p) => {
      const it = p.memory.items.find((i) => i.id === id);
      if (!it) return { ok: false, reason: 'Такой записи нет.' };
      it.text = clean;
      it.updatedAt = this.clock();
      return { ok: true };
    });
  }
  async deleteMemory(userId: string, id: string): Promise<boolean> {
    return this.mutate(userId, (p) => {
      const n = p.memory.items.length;
      p.memory.items = p.memory.items.filter((i) => i.id !== id);
      return p.memory.items.length < n;
    });
  }
  async clearMemory(userId: string): Promise<number> {
    return this.mutate(userId, (p) => {
      const n = p.memory.items.length;
      p.memory.items = [];
      return n;
    });
  }
  /** user-initiated add from the panel (no card needed: the person typed it themselves) */
  async addMemoryManually(userId: string, text: string): Promise<{ ok: boolean; reason?: string; id?: string }> {
    const id = newId('mem');
    const r = await this.addMemory(userId, id, { text, category: 'other' });
    return r.ok ? { ...r, id } : r;
  }

  // ---- ProfileWriter (applied only after the person confirms) ----
  async addNote(userId: string, id: string, n: { title: string; text: string }) {
    await this.mutate(userId, (p) => {
      if (p.notes.some((x) => x.id === id)) return;
      if (p.notes.length >= PROFILE_LIMITS.notes) throw new ProfileError('limit', 'Заметок слишком много. Удалите ненужные.');
      p.notes.push({ id, title: n.title, text: n.text, createdAt: this.clock() });
    });
  }
  async addTodoList(userId: string, id: string, l: { title: string; items: string[] }) {
    await this.mutate(userId, (p) => {
      if (p.todos.some((x) => x.id === id)) return;
      if (p.todos.length >= PROFILE_LIMITS.todos) throw new ProfileError('limit', 'Списков слишком много. Удалите ненужные.');
      p.todos.push({ id, title: l.title, items: l.items.map((text) => ({ text, done: false })), createdAt: this.clock() });
    });
  }
  async addReminder(userId: string, id: string, r: { title: string; at: number; repeat: 'none' | 'daily' | 'weekly' }) {
    return this.mutate(userId, (p) => {
      if (!p.settings.proactive) return { ok: false, reason: 'Напоминания выключены. Включите «Напоминания от Винни» в настройках помощника.' };
      if (p.reminders.some((x) => x.id === id)) return { ok: true };
      if (p.reminders.length >= PROFILE_LIMITS.reminders) return { ok: false, reason: 'Напоминаний слишком много.' };
      p.reminders.push({ id, title: r.title, at: r.at, repeat: r.repeat, createdAt: this.clock() });
      return { ok: true };
    });
  }
  async addFavorite(userId: string, id: string, f: { text: string; question?: string }) {
    await this.mutate(userId, (p) => {
      if (p.favorites.some((x) => x.id === id)) return;
      if (p.favorites.length >= PROFILE_LIMITS.favorites) throw new ProfileError('limit', 'Избранное заполнено. Удалите ненужное.');
      p.favorites.push({ id, text: f.text, ...(f.question ? { question: f.question } : {}), createdAt: this.clock() });
    });
  }
  async setSetting(userId: string, key: string, value: string | boolean) {
    await this.mutate(userId, (p) => {
      (p.settings as any)[key] = value;
    });
  }

  // ---- saved documents (only on the person's explicit request) ----
  async saveDocument(userId: string, d: { name: string; text: string; kind: 'document' | 'ocr' }): Promise<{ ok: boolean; reason?: string; id?: string }> {
    if (!this.personalDataAllowed()) return { ok: false, reason: 'Сохранение документов выключено на этом сервере: не задан ключ шифрования (AI_DATA_KEY).' };
    return this.mutate(userId, (p) => {
      if (!p.settings.documents) return { ok: false, reason: 'Сохранение документов выключено в настройках помощника.' };
      if (p.documents.length >= PROFILE_LIMITS.documents) return { ok: false, reason: 'Можно хранить не больше 10 документов. Удалите ненужные.' };
      const now = this.clock();
      const id = newId('doc');
      p.documents.push({ id, name: d.name.slice(0, 120), text: d.text.slice(0, PROFILE_LIMITS.docChars), kind: d.kind, createdAt: now, expiresAt: now + this.retentionMs });
      return { ok: true, id };
    });
  }
  async deleteDocument(userId: string, id: string): Promise<boolean> {
    return this.mutate(userId, (p) => {
      const n = p.documents.length;
      p.documents = p.documents.filter((d) => d.id !== id);
      return p.documents.length < n;
    });
  }
}

/** The text the person agrees to when turning personal memory on. Its version is recorded with the consent. */
export const MEMORY_CONSENT_TEXT =
  'Если вы включите личную память, Винни будет запоминать только то, что вы сами попросите или подтвердите («Запомнить?»): например, что внука зовут Миша или что вы любите короткие ответы. ' +
  'Эти записи видны только вам, вы можете их прочитать, исправить, удалить по одной или все сразу и выключить память в любой момент. ' +
  'Пароли, коды, номера карт и документов, телефоны и сведения о здоровье Винни не запоминает. ' +
  'Записи передаются ИИ-сервису вместе с вашим вопросом, чтобы ответы были точнее.';
