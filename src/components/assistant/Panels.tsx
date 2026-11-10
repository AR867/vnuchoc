import React, { useMemo, useState } from 'react';
import { Search, Trash2, Download, Pencil, Check, X, Brain, ShieldCheck, GraduationCap, Star } from 'lucide-react';
import type { Conversation } from '../../types';
import { aiApi, type AiSettings, type ProfileData, type LessonSummary } from '../../services/aiApi';
import { downloadFile } from './files';

const card = 'rounded-2xl border-2 border-sky-100 bg-white p-4 dark:border-slate-700 dark:bg-slate-800';
const btn = 'inline-flex min-h-[48px] items-center gap-2 rounded-xl border-2 border-sky-200 bg-white px-4 py-2 text-base font-bold text-slate-900 hover:bg-sky-50 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-white';
const primary = 'inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-sky-700 px-5 py-2 text-base font-extrabold text-white hover:bg-sky-800 disabled:opacity-50';
const danger = 'inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-red-700 px-5 py-2 text-base font-extrabold text-white hover:bg-red-800 disabled:opacity-50';
const input = 'min-h-[48px] w-full rounded-xl border-2 border-slate-400 bg-white px-3 text-lg text-slate-900 dark:border-slate-500 dark:bg-slate-900 dark:text-white';

const fmt = (t: number) => new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

function Switch({ id, checked, onChange, label, hint }: { id: string; checked: boolean; onChange(v: boolean): void; label: string; hint?: string }) {
  return (
    <div className="flex items-start gap-3">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-7 w-7 shrink-0 accent-sky-700" />
      <label htmlFor={id} className="text-lg">
        <span className="block font-extrabold text-slate-900 dark:text-white">{label}</span>
        {hint && <span className="block text-base text-slate-700 dark:text-slate-300">{hint}</span>}
      </label>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------

export function HistoryPanel(p: {
  conversations: Conversation[];
  activeId: string;
  signedIn: boolean;
  historyOn: boolean;
  onOpen(c: Conversation): void;
  onRename(id: string, title: string): void;
  onDelete(id: string): void;
  onClear(): void;
}) {
  const [q, setQ] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? p.conversations.filter((c) => c.title.toLowerCase().includes(t) || c.messages.some((m) => m.text.toLowerCase().includes(t))) : p.conversations;
  }, [p.conversations, q]);
  const exportOne = (c: Conversation) =>
    downloadFile(`${c.title.replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 40) || 'разговор'}.txt`, `${c.title}\n${fmt(c.updatedAt)}\n\n${c.messages.map((m) => `${m.role === 'user' ? 'Вы' : 'Винни'}: ${m.text}`).join('\n\n')}\n`);
  return (
    <section aria-label="История разговоров" className="space-y-4">
      <p className="text-base text-slate-800 dark:text-slate-200">
        {p.historyOn ? (p.signedIn ? 'Разговоры хранятся в вашем аккаунте и видны только вам.' : 'Разговоры хранятся только на этом устройстве. Войдите в аккаунт, чтобы они были и на других устройствах.') : 'Сохранение истории выключено в настройках помощника. Новые разговоры не сохраняются.'}
      </p>
      <div>
        <label htmlFor="history-search" className="mb-1 block text-lg font-extrabold">Поиск по разговорам</label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-600" aria-hidden="true" />
          <input id="history-search" value={q} onChange={(e) => setQ(e.target.value)} className={`${input} pl-10`} placeholder="Слово из разговора или заголовка" />
        </div>
      </div>
      {list.length === 0 ? (
        <p className={card}>{p.conversations.length === 0 ? 'Сохранённых разговоров пока нет.' : 'Ничего не найдено. Попробуйте другое слово.'}</p>
      ) : (
        <ul className="space-y-3">
          {list.map((c) => (
            <li key={c.id} className={`${card} ${c.id === p.activeId ? 'border-sky-600' : ''}`}>
              {renaming === c.id ? (
                <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); p.onRename(c.id, draft); setRenaming(null); }}>
                  <label className="sr-only" htmlFor={`rename-${c.id}`}>Новое название</label>
                  <input id={`rename-${c.id}`} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={50} className={`${input} flex-1`} />
                  <button type="submit" className={primary}><Check className="h-5 w-5" aria-hidden="true" /> Сохранить</button>
                  <button type="button" className={btn} onClick={() => setRenaming(null)}><X className="h-5 w-5" aria-hidden="true" /> Отмена</button>
                </form>
              ) : (
                <>
                  <p className="text-lg font-extrabold text-slate-900 dark:text-white">{c.title}</p>
                  <p className="text-base text-slate-700 dark:text-slate-300">{fmt(c.updatedAt)} · сообщений: {c.messages.length}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" className={primary} onClick={() => p.onOpen(c)}>Продолжить</button>
                    <button type="button" className={btn} onClick={() => { setDraft(c.title); setRenaming(c.id); }}><Pencil className="h-5 w-5" aria-hidden="true" /> Переименовать</button>
                    <button type="button" className={btn} onClick={() => exportOne(c)}><Download className="h-5 w-5" aria-hidden="true" /> Скачать</button>
                    {confirmDel === c.id ? (
                      <>
                        <button type="button" className={danger} onClick={() => { p.onDelete(c.id); setConfirmDel(null); }}>Да, удалить</button>
                        <button type="button" className={btn} onClick={() => setConfirmDel(null)}>Не удалять</button>
                      </>
                    ) : (
                      <button type="button" className={btn} onClick={() => setConfirmDel(c.id)}><Trash2 className="h-5 w-5" aria-hidden="true" /> Удалить</button>
                    )}
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {p.conversations.length > 0 && (
        <div className="space-y-2 border-t-2 border-sky-100 pt-4 dark:border-slate-700">
          <button type="button" className={btn} onClick={() => downloadFile('vinni-vse-razgovory.json', JSON.stringify(p.conversations, null, 2), 'application/json')}>
            <Download className="h-5 w-5" aria-hidden="true" /> Скачать все разговоры
          </button>
          {confirmClear ? (
            <div className="space-y-2">
              <p className="text-base font-bold">Удалить всю историю разговоров? Это нельзя отменить.</p>
              <button type="button" className={danger} onClick={() => { p.onClear(); setConfirmClear(false); }}>Да, удалить всё</button>{' '}
              <button type="button" className={btn} onClick={() => setConfirmClear(false)}>Не удалять</button>
            </div>
          ) : (
            <button type="button" className={btn} onClick={() => setConfirmClear(true)}><Trash2 className="h-5 w-5" aria-hidden="true" /> Очистить всю историю</button>
          )}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------------

export function MemoryPanel(p: { signedIn: boolean; profile: ProfileData | null; onChanged(): void }) {
  const [text, setText] = useState('');
  const [agree, setAgree] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [confirm, setConfirm] = useState<'clear' | 'wipe' | null>(null);
  const run = async (fn: () => Promise<{ ok: boolean; message?: string }>) => {
    setMsg(null);
    const r = await fn();
    if (!r.ok) setMsg(r.message || 'Не получилось.');
    p.onChanged();
    return r.ok;
  };
  if (!p.signedIn) {
    return (
      <section aria-label="Память Винни" className={card}>
        <p className="flex items-center gap-2 text-lg font-extrabold"><Brain className="h-6 w-6" aria-hidden="true" /> Личная память Винни</p>
        <p className="mt-2 text-lg">Память — это то, что Винни запомнит о вас по вашей просьбе (например, как зовут внука). Она доступна после входа в аккаунт: так записи видны только вам.</p>
        <p className="mt-2 text-base text-slate-700 dark:text-slate-300">Без входа Винни ничего о вас не запоминает.</p>
      </section>
    );
  }
  const pr = p.profile;
  if (!pr) return <p className={card} role="status">Загружаю…</p>;
  if (!pr.capabilities.personalDataAllowed) {
    return (
      <section aria-label="Память Винни" className={card}>
        <p className="text-lg font-extrabold">Личная память сейчас выключена на сервере</p>
        <p className="mt-2 text-base">Чтобы хранить ваши записи безопасно, администратору нужно включить шифрование. Пока этого нет, Винни ничего не запоминает — это сделано ради вашей безопасности. Остальные возможности работают как обычно.</p>
      </section>
    );
  }
  const mem = pr.memory;
  return (
    <section aria-label="Память Винни" className="space-y-4">
      <div className={card}>
        <p className="flex items-center gap-2 text-xl font-extrabold"><Brain className="h-6 w-6" aria-hidden="true" /> Личная память Винни</p>
        <p className="mt-2 text-lg">{mem.consentText}</p>
        <p className="mt-2 flex items-start gap-2 text-base text-slate-800 dark:text-slate-200"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /> {pr.capabilities.encrypted ? 'Записи хранятся в зашифрованном виде.' : 'Записи хранятся на сервере без дополнительного шифрования.'}</p>
        {!mem.enabled ? (
          <div className="mt-3 space-y-3">
            <Switch id="mem-agree" checked={agree} onChange={setAgree} label="Я прочитал(а) и согласен(на)" />
            <button type="button" className={primary} disabled={!agree} onClick={() => void run(async () => { const r = await aiApi.setMemoryEnabled(true, mem.consentVersion); return r.ok ? { ok: true } : { ok: false, message: r.message }; })}>
              Включить личную память
            </button>
          </div>
        ) : (
          <div className="mt-3 space-y-2">
            <p className="text-lg font-extrabold text-emerald-900 dark:text-emerald-200">Память включена{mem.consent ? ` (согласие от ${fmt(mem.consent.at)})` : ''}</p>
            <button type="button" className={btn} onClick={() => void run(async () => { const r = await aiApi.setMemoryEnabled(false); return r.ok ? { ok: true } : { ok: false, message: r.message }; })}>Выключить память</button>
            <p className="text-base text-slate-700 dark:text-slate-300">Пока память выключена, Винни не использует записи и не добавляет новые. Сами записи остаются, пока вы их не удалите.</p>
          </div>
        )}
        {msg && <p role="alert" className="mt-3 rounded-xl border-2 border-red-700 bg-red-50 p-3 text-base font-bold text-red-950">{msg}</p>}
      </div>

      <div className={card}>
        <h3 className="text-lg font-extrabold">Что Винни помнит ({mem.items.length})</h3>
        {mem.items.length === 0 ? (
          <p className="mt-2 text-base">Пока ничего. Можно сказать Винни «запомни, что…» и подтвердить кнопкой, или добавить запись здесь.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {mem.items.map((i) => (
              <li key={i.id} className="rounded-xl border-2 border-sky-100 p-3 dark:border-slate-600">
                {editing === i.id ? (
                  <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await aiApi.editMemory(i.id, draft); return r.ok ? { ok: true } : { ok: false, message: r.message }; }).then((ok) => ok && setEditing(null)); }}>
                    <label className="sr-only" htmlFor={`edit-mem-${i.id}`}>Исправить запись</label>
                    <input id={`edit-mem-${i.id}`} className={`${input} flex-1`} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={300} />
                    <button type="submit" className={primary}>Сохранить</button>
                    <button type="button" className={btn} onClick={() => setEditing(null)}>Отмена</button>
                  </form>
                ) : (
                  <>
                    <p className="text-lg">{i.text}</p>
                    <p className="text-sm text-slate-700 dark:text-slate-300">Запомнено {fmt(i.createdAt)}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className={btn} onClick={() => { setDraft(i.text); setEditing(i.id); }}><Pencil className="h-5 w-5" aria-hidden="true" /> Исправить</button>
                      <button type="button" className={btn} onClick={() => void run(async () => { const r = await aiApi.deleteMemory(i.id); return r.ok ? { ok: true } : { ok: false, message: r.message }; })}><Trash2 className="h-5 w-5" aria-hidden="true" /> Забыть</button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {mem.enabled && (
          <form className="mt-4 space-y-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await aiApi.addMemory(text); return r.ok ? { ok: true } : { ok: false, message: r.message }; }).then((ok) => ok && setText('')); }}>
            <label htmlFor="mem-new" className="block text-lg font-extrabold">Добавить запись</label>
            <input id="mem-new" className={input} value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="Например: внука зовут Миша" />
            <button type="submit" className={primary} disabled={text.trim().length < 3}>Запомнить</button>
          </form>
        )}
      </div>

      <div className={`${card} space-y-3`}>
        <h3 className="text-lg font-extrabold">Управление данными</h3>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} onClick={async () => { const r = await aiApi.exportAll(); if (r.ok) downloadFile('vinni-moi-dannye.json', JSON.stringify(r.data, null, 2), 'application/json'); else setMsg(r.message); }}>
            <Download className="h-5 w-5" aria-hidden="true" /> Скачать мои данные
          </button>
          {mem.items.length > 0 && <button type="button" className={btn} onClick={() => setConfirm('clear')}><Trash2 className="h-5 w-5" aria-hidden="true" /> Забыть всё</button>}
          <button type="button" className={btn} onClick={() => setConfirm('wipe')}><Trash2 className="h-5 w-5" aria-hidden="true" /> Удалить все данные помощника</button>
        </div>
        {confirm && (
          <div role="alertdialog" aria-label="Подтверждение" className="space-y-2 rounded-xl border-2 border-red-700 bg-red-50 p-3 text-red-950 dark:bg-red-950/60 dark:text-red-50">
            <p className="text-base font-bold">{confirm === 'clear' ? 'Забыть все записи памяти? Это нельзя отменить.' : 'Удалить всё: память, избранное, заметки, дела, напоминания, прогресс уроков и сохранённые документы? Аккаунт останется. Это нельзя отменить.'}</p>
            <button type="button" className={danger} onClick={() => void run(async () => { const r = confirm === 'clear' ? await aiApi.clearMemory() : await aiApi.wipe(); setConfirm(null); return r.ok ? { ok: true } : { ok: false, message: r.message }; })}>Да, удалить</button>{' '}
            <button type="button" className={btn} onClick={() => setConfirm(null)}>Не удалять</button>
          </div>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------------

export function SettingsPanel(p: {
  settings: AiSettings;
  onChange(patch: Partial<AiSettings>): Promise<string | null>;
  signedIn: boolean;
  device: { ttsEnabled: boolean; ttsRate: number; fontSize: 'normal' | 'large' | 'xl' | 'xxl'; micVisible: boolean };
  onDevice(patch: Partial<{ ttsEnabled: boolean; ttsRate: number; fontSize: 'normal' | 'large' | 'xl' | 'xxl' }>): void;
  onMicVisible(v: boolean): void;
  ttsAvailable: boolean;
}) {
  const [err, setErr] = useState<string | null>(null);
  const set = async (patch: Partial<AiSettings>) => setErr(await p.onChange(patch));
  const modes: Array<[AiSettings['answerMode'], string, string]> = [
    ['brief', 'Кратко', 'Две-три фразы по сути'],
    ['step_by_step', 'Пошагово', 'Что нажимать и что увидите'],
    ['simple', 'Простыми словами', 'Без сложных слов, с примерами'],
    ['detailed', 'Подробно', 'С пояснениями и советами'],
  ];
  const sizes: Array<['normal' | 'large' | 'xl' | 'xxl', string]> = [['normal', 'Обычный'], ['large', 'Крупный'], ['xl', 'Очень крупный'], ['xxl', 'Самый крупный']];
  return (
    <section aria-label="Настройки Винни" className="space-y-4">
      {err && <p role="alert" className="rounded-xl border-2 border-red-700 bg-red-50 p-3 text-base font-bold text-red-950">{err}</p>}
      <fieldset className={card}>
        <legend className="px-1 text-xl font-extrabold">Как отвечать</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {modes.map(([id, label, hint]) => (
            <label key={id} className={`flex min-h-[64px] cursor-pointer items-center gap-3 rounded-xl border-2 p-3 ${p.settings.answerMode === id ? 'border-sky-700 bg-sky-50 dark:bg-slate-700' : 'border-sky-100 dark:border-slate-600'}`}>
              <input type="radio" name="answer-mode" checked={p.settings.answerMode === id} onChange={() => void set({ answerMode: id })} className="h-6 w-6 accent-sky-700" />
              <span><span className="block text-lg font-extrabold">{label}</span><span className="block text-base text-slate-700 dark:text-slate-300">{hint}</span></span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className={`${card} space-y-4`}>
        <legend className="px-1 text-xl font-extrabold">Голос</legend>
        <Switch id="s-voicemode" checked={p.settings.voiceMode} onChange={(v) => void set({ voiceMode: v, ...(v ? { autoSpeak: true } : {}) })} label="Голосовой режим" hint="Вопрос — голосом, ответ — коротко и вслух. Звук не нужно включать каждый раз." />
        <Switch id="s-autospeak" checked={p.settings.autoSpeak} onChange={(v) => void set({ autoSpeak: v })} label="Читать ответы вслух сами" hint={p.ttsAvailable ? 'Ответ будет озвучен сразу после появления. Остановить можно кнопкой.' : 'На этом устройстве озвучивание недоступно.'} />
        <Switch id="s-mic" checked={p.device.micVisible} onChange={p.onMicVisible} label="Показывать кнопку «Сказать голосом»" hint="Выключите, если голосовой ввод не нужен: микрофон тогда не используется совсем." />
        <div>
          <p className="text-lg font-extrabold">Скорость речи</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {([[0.8, 'Медленно'], [1, 'Обычно'], [1.25, 'Быстро']] as const).map(([v, l]) => (
              <button key={v} type="button" aria-pressed={p.device.ttsRate === v} className={`${btn} ${p.device.ttsRate === v ? 'border-sky-700 bg-sky-50 dark:bg-slate-700' : ''}`} onClick={() => p.onDevice({ ttsRate: v })}>{l}</button>
            ))}
          </div>
        </div>
      </fieldset>

      <fieldset className={card}>
        <legend className="px-1 text-xl font-extrabold">Размер текста</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {sizes.map(([v, l]) => (
            <button key={v} type="button" aria-pressed={p.device.fontSize === v} className={`${btn} ${p.device.fontSize === v ? 'border-sky-700 bg-sky-50 dark:bg-slate-700' : ''}`} onClick={() => p.onDevice({ fontSize: v })}>{l}</button>
          ))}
        </div>
      </fieldset>

      <fieldset className={`${card} space-y-4`}>
        <legend className="px-1 text-xl font-extrabold">Что Винни может использовать</legend>
        <Switch id="s-web" checked={p.settings.webSearch} onChange={(v) => void set({ webSearch: v })} label="Искать в интернете" hint="Для свежих сведений: новости, цены, правила. Вопрос уходит поисковому сервису; ваши имя и память в поиск не передаются." />
        <Switch id="s-history" checked={p.settings.history} onChange={(v) => void set({ history: v })} label="Сохранять историю разговоров" hint={p.signedIn ? 'В вашем аккаунте.' : 'На этом устройстве.'} />
        <Switch id="s-docs" checked={p.settings.documents} onChange={(v) => void set({ documents: v })} label="Разрешить сохранять документы по кнопке" hint="Документ сохраняется только если вы сами нажмёте «Сохранить» и хранится ограниченное время." />
        <Switch id="s-proactive" checked={p.settings.proactive} onChange={(v) => void set({ proactive: v })} label="Напоминания от Винни" hint="Напоминания и подсказка «продолжить урок» показываются, пока приложение открыто. Уведомлений на телефон нет, никто не будет вам писать сам." />
      </fieldset>

      <div className={card}>
        <p className="flex items-start gap-2 text-base"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /> Винни — программа, а не человек, и может ошибаться. Ваши вопросы обрабатывает ИИ-сервис; пароли, коды и номера карт ему не нужны — не вводите их.</p>
        {!p.signedIn && <p className="mt-2 text-base">Вы не вошли в аккаунт: настройки хранятся только на этом устройстве.</p>}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------------

export function LessonsPanel(p: { lessons: LessonSummary[] | null; progress: Record<string, number[]>; onStart(id: string, from?: number): void; onSearch(q: string): void; loadError: string | null }) {
  const [q, setQ] = useState('');
  return (
    <section aria-label="Уроки с Винни" className="space-y-4">
      <p className="text-base text-slate-800 dark:text-slate-200">Урок — это инструкция, которую Винни проводит с вами по одному шагу. Шаг считается пройденным, только когда вы сами сказали «Готово». Интерфейс на вашем телефоне может немного отличаться.</p>
      <form onSubmit={(e) => { e.preventDefault(); p.onSearch(q); }} className="flex flex-wrap gap-2">
        <label htmlFor="lesson-search" className="sr-only">Найти урок</label>
        <input id="lesson-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Например: Госуслуги, фото, мошенники" className={`${input} flex-1`} />
        <button type="submit" className={primary}><Search className="h-5 w-5" aria-hidden="true" /> Найти</button>
      </form>
      {p.loadError ? (
        <p role="alert" className="rounded-xl border-2 border-red-700 bg-red-50 p-3 text-base font-bold text-red-950">{p.loadError}</p>
      ) : p.lessons === null ? (
        <p role="status" className={card}>Загружаю уроки…</p>
      ) : p.lessons.length === 0 ? (
        <p className={card}>Подходящих уроков не нашлось. Попробуйте другое слово.</p>
      ) : (
        <ul className="space-y-3">
          {p.lessons.map((l) => {
            const done = (p.progress[l.id] ?? []).length;
            return (
              <li key={l.id} className={card}>
                <p className="flex items-start gap-2 text-lg font-extrabold text-slate-900 dark:text-white"><GraduationCap className="mt-1 h-6 w-6 shrink-0 text-sky-700" aria-hidden="true" /> {l.title}</p>
                <p className="mt-1 text-base text-slate-700 dark:text-slate-300">{l.goal.slice(0, 160)}{l.goal.length > 160 ? '…' : ''}</p>
                <p className="mt-1 text-base font-bold">{l.steps} шагов · около {l.minutes} мин{done > 0 ? ` · пройдено ${Math.min(done, l.steps)} из ${l.steps}` : ''}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className={primary} onClick={() => p.onStart(l.id)}>{done > 0 && done < l.steps ? 'Продолжить урок' : 'Начать урок'}</button>
                  {done > 0 && <button type="button" className={btn} onClick={() => p.onStart(l.id, 0)}>Сначала</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------------

export function SavedPanel(p: { signedIn: boolean; profile: ProfileData | null; onChanged(): void; onAsk(text: string): void }) {
  const [tab, setTab] = useState<'fav' | 'notes' | 'todos' | 'rem' | 'docs'>('fav');
  const [msg, setMsg] = useState<string | null>(null);
  if (!p.signedIn) return <p className={card}>«Мои записи» — сохранённые ответы, заметки, списки дел и напоминания — доступны после входа в аккаунт.</p>;
  const pr = p.profile;
  if (!pr) return <p className={card} role="status">Загружаю…</p>;
  const del = async (fn: () => Promise<{ ok: boolean; message?: string }>) => {
    const r = await fn();
    if (!r.ok) setMsg(r.message || 'Не получилось.');
    p.onChanged();
  };
  const tabs: Array<[typeof tab, string, number]> = [['fav', 'Ответы', pr.favorites.length], ['notes', 'Заметки', pr.notes.length], ['todos', 'Списки дел', pr.todos.length], ['rem', 'Напоминания', pr.reminders.length], ['docs', 'Документы', pr.documents.length]];
  return (
    <section aria-label="Мои записи" className="space-y-4">
      <div role="tablist" aria-label="Разделы записей" className="flex flex-wrap gap-2">
        {tabs.map(([id, label, n]) => (
          <button key={id} role="tab" aria-selected={tab === id} type="button" onClick={() => setTab(id)} className={`${btn} ${tab === id ? 'border-sky-700 bg-sky-50 dark:bg-slate-700' : ''}`}>
            {label} ({n})
          </button>
        ))}
      </div>
      {msg && <p role="alert" className="rounded-xl border-2 border-red-700 bg-red-50 p-3 text-base font-bold text-red-950">{msg}</p>}
      <div role="tabpanel" className="space-y-3">
        {tab === 'fav' && (pr.favorites.length === 0 ? <p className={card}>Нажмите «Сохранить» под ответом Винни — он появится здесь.</p> : pr.favorites.map((f) => (
          <article key={f.id} className={card}>
            {f.question && <p className="text-base font-bold text-slate-700 dark:text-slate-300">Вопрос: {f.question}</p>}
            <p className="mt-1 whitespace-pre-wrap text-lg">{f.text}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={btn} onClick={() => p.onAsk(`Вот мой сохранённый ответ:\n${f.text.slice(0, 1500)}\n\nОбъясни его ещё проще.`)}><Star className="h-5 w-5" aria-hidden="true" /> Обсудить</button>
              <button type="button" className={btn} onClick={() => void del(() => aiApi.deleteFavorite(f.id).then((r) => (r.ok ? { ok: true } : { ok: false, message: r.message })))}><Trash2 className="h-5 w-5" aria-hidden="true" /> Удалить</button>
            </div>
          </article>
        )))}
        {tab === 'notes' && (pr.notes.length === 0 ? <p className={card}>Попросите Винни: «Сохрани это в заметки» — и подтвердите кнопкой.</p> : pr.notes.map((n) => (
          <article key={n.id} className={card}>
            <h3 className="text-lg font-extrabold">{n.title}</h3>
            <p className="mt-1 whitespace-pre-wrap text-lg">{n.text}</p>
            <button type="button" className={`${btn} mt-3`} onClick={() => void del(() => aiApi.deleteNote(n.id).then((r) => (r.ok ? { ok: true } : { ok: false, message: r.message })))}><Trash2 className="h-5 w-5" aria-hidden="true" /> Удалить</button>
          </article>
        )))}
        {tab === 'todos' && (pr.todos.length === 0 ? <p className={card}>Попросите Винни: «Составь список дел» — и подтвердите кнопкой.</p> : pr.todos.map((t) => (
          <article key={t.id} className={card}>
            <h3 className="text-lg font-extrabold">{t.title}</h3>
            <ul className="mt-2 space-y-2">
              {t.items.map((it, i) => (
                <li key={i} className="flex items-start gap-3">
                  <input id={`todo-${t.id}-${i}`} type="checkbox" checked={it.done} onChange={(e) => void del(() => aiApi.toggleTodo(t.id, i, e.target.checked).then((r) => (r.ok ? { ok: true } : { ok: false, message: r.message })))} className="mt-1 h-6 w-6 accent-sky-700" />
                  <label htmlFor={`todo-${t.id}-${i}`} className={`text-lg ${it.done ? 'line-through opacity-70' : ''}`}>{it.text}</label>
                </li>
              ))}
            </ul>
            <button type="button" className={`${btn} mt-3`} onClick={() => void del(() => aiApi.deleteTodo(t.id).then((r) => (r.ok ? { ok: true } : { ok: false, message: r.message })))}><Trash2 className="h-5 w-5" aria-hidden="true" /> Удалить список</button>
          </article>
        )))}
        {tab === 'rem' && (pr.reminders.length === 0 ? <p className={card}>Напоминаний нет. {pr.settings.proactive ? 'Попросите Винни: «Напомни мне…».' : 'Чтобы Винни мог создавать напоминания, включите «Напоминания от Винни» в настройках.'}</p> : pr.reminders.map((r) => (
          <article key={r.id} className={card}>
            <p className={`text-lg font-extrabold ${r.done ? 'line-through opacity-70' : ''}`}>{r.title}</p>
            <p className="text-base">{fmt(r.at)}{r.repeat !== 'none' ? ` · повторять: ${r.repeat === 'daily' ? 'каждый день' : 'каждую неделю'}` : ''}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={btn} onClick={() => void del(() => aiApi.doneReminder(r.id, !r.done).then((x) => (x.ok ? { ok: true } : { ok: false, message: x.message })))}>{r.done ? 'Вернуть' : 'Сделано'}</button>
              <button type="button" className={btn} onClick={() => void del(() => aiApi.deleteReminder(r.id).then((x) => (x.ok ? { ok: true } : { ok: false, message: x.message })))}><Trash2 className="h-5 w-5" aria-hidden="true" /> Удалить</button>
            </div>
          </article>
        )))}
        {tab === 'docs' && (pr.documents.length === 0 ? <p className={card}>Сохранённых документов нет. Документ сохраняется только если вы сами нажмёте «Сохранить», и хранится ограниченное время.</p> : pr.documents.map((d) => (
          <article key={d.id} className={card}>
            <p className="text-lg font-extrabold">{d.name}</p>
            <p className="text-base">Сохранён {fmt(d.createdAt)} · будет удалён {fmt(d.expiresAt)} · {d.chars.toLocaleString('ru-RU')} знаков</p>
            <button type="button" className={`${btn} mt-3`} onClick={() => void del(() => aiApi.deleteDocument(d.id).then((x) => (x.ok ? { ok: true } : { ok: false, message: x.message })))}><Trash2 className="h-5 w-5" aria-hidden="true" /> Удалить сейчас</button>
          </article>
        )))}
      </div>
    </section>
  );
}
