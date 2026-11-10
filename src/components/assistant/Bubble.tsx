import React, { useState } from 'react';
import { Copy, Check, Volume2, VolumeX, Star, RotateCcw, Pencil, PhoneCall, ExternalLink, BookOpen, Globe2, Brain, FileText, Library, ShieldAlert, Compass, GraduationCap } from 'lucide-react';
import { VinniFaceIcon } from '../VinniMascot';
import { LoadingDots } from '../ui';
import { RichText } from './RichText';
import { buildTelHref } from '../../utils/favoriteContacts';
import type { UiMessage } from './useAssistant';
import type { ClientAction } from '../../services/aiApi';

export type SmartAction = 'simpler' | 'more' | 'steps' | 'example' | 'short' | 'verify' | 'novice' | 'practice' | 'instruction';
export const SMART_TEXT: Record<SmartAction, string> = {
  simpler: 'Объясни проще, другими словами и с бытовым примером.',
  more: 'Расскажи подробнее.',
  steps: 'Расскажи по шагам: что нажимать и что я должен увидеть на экране.',
  example: 'Приведи простой пример из жизни.',
  short: 'Скажи коротко, в двух-трёх предложениях.',
  verify: 'Проверь эту информацию в интернете и покажи источники. Если подтвердить не удаётся — так и скажи.',
  novice: 'Объясни как совсем новичку, который никогда этого не делал и не знает слов.',
  practice: 'Покажи, как это применить на практике, на конкретном примере из жизни.',
  instruction: 'Составь из этого короткую пошаговую инструкцию, которую можно сохранить или распечатать.',
};
const SMART_LABEL: Record<SmartAction, string> = { simpler: 'Объясни проще', more: 'Подробнее', steps: 'По шагам', example: 'Пример', short: 'Коротко', verify: 'Проверить в интернете', novice: 'Как новичку', practice: 'На практике', instruction: 'Составь инструкцию' };
const PRIMARY_ACTIONS: SmartAction[] = ['simpler', 'more', 'steps', 'example', 'short', 'verify'];
const MORE_ACTIONS: SmartAction[] = ['novice', 'practice', 'instruction'];

export interface BubbleHandlers {
  onCopy(id: string, text: string): void;
  copiedId: string | null;
  onSpeak(id: string, text: string): void;
  speakingId: string | null;
  ttsAvailable: boolean;
  onSave(m: UiMessage): void;
  savedIds: Set<string>;
  onSmart(a: SmartAction): void;
  /** put text into the question field for the person to finish (compare, «check that I understood») */
  onPrefill(text: string): void;
  onAsk(text: string): void;
  onOpenInstruction(id: string): void;
  onAction(a: ClientAction): void;
  onRetry(): void;
  onEdit(id: string, text: string): void;
  onConfirm(messageId: string, token: string): void;
  onDismiss(messageId: string, token: string): void;
  busy: boolean;
  webSearchOn: boolean;
}

const btn = 'inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 border-sky-200 bg-white px-3.5 py-2 text-base font-bold text-slate-900 hover:bg-sky-50 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700';

function Chip({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-sm font-bold text-sky-950 dark:border-slate-600 dark:bg-slate-800 dark:text-sky-100">
      {icon}
      {children}
    </span>
  );
}

function actionIcon(a: ClientAction) {
  return a.kind === 'open_site' ? <ExternalLink className="h-5 w-5" /> : a.kind === 'start_lesson' ? <GraduationCap className="h-5 w-5" /> : a.kind === 'open_instruction' ? <BookOpen className="h-5 w-5" /> : <Compass className="h-5 w-5" />;
}

export function Bubble({ m, last, h }: { m: UiMessage; last: boolean; h: BubbleHandlers }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(m.text);
  const [more, setMore] = useState(false);

  if (m.role === 'user') {
    return (
      <div className="flex justify-end" data-msg-role="user">
        <div className="max-w-[92%] space-y-2 sm:max-w-[80%]">
          <div className="rounded-3xl rounded-br-lg bg-sky-700 px-4 py-3 text-lg text-white shadow-sm">
            {m.imagePreview && <img src={m.imagePreview} alt="Приложенный снимок" className="mb-2 max-h-52 rounded-2xl border-2 border-white/60" />}
            {m.attachmentNames?.length ? (
              <p className="mb-2 flex flex-wrap items-center gap-2 text-base font-bold">
                <FileText className="h-5 w-5" aria-hidden="true" />
                {m.attachmentNames.join(', ')}
              </p>
            ) : null}
            {editing ? (
              <div className="space-y-2">
                <label className="sr-only" htmlFor={`edit-${m.id}`}>Изменить вопрос</label>
                <textarea id={`edit-${m.id}`} value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} maxLength={2500} className="w-full rounded-xl border-2 border-sky-300 bg-white p-3 text-lg text-slate-900" />
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="min-h-[44px] rounded-xl bg-white px-4 text-base font-extrabold text-sky-900" onClick={() => { setEditing(false); h.onEdit(m.id, draft); }} disabled={!draft.trim() || h.busy}>
                    Отправить заново
                  </button>
                  <button type="button" className="min-h-[44px] rounded-xl border-2 border-white px-4 text-base font-bold text-white" onClick={() => { setEditing(false); setDraft(m.text); }}>
                    Отмена
                  </button>
                </div>
              </div>
            ) : (
              <p className="whitespace-pre-wrap break-words">{m.text}</p>
            )}
          </div>
          {last && !editing && !h.busy && (
            <div className="flex justify-end">
              <button type="button" className={btn} onClick={() => { setDraft(m.text); setEditing(true); }}>
                <Pencil className="h-5 w-5" aria-hidden="true" />
                Изменить вопрос
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const emergency = m.safetyLevel === 'emergency';
  const waiting = m.streaming && !m.text;
  const finished = !m.streaming && m.text.trim().length > 0;
  const isWelcome = m.id === 'msg-welcome';
  return (
    <div className="flex gap-3" data-msg-role="bot">
      <div className="mt-1 hidden h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sky-100 sm:flex dark:bg-slate-700">
        <VinniFaceIcon size={32} />
      </div>
      <div className="min-w-0 flex-1 space-y-3">
        <div
          className={`rounded-3xl rounded-bl-lg border-2 px-4 py-4 text-lg shadow-sm ${emergency ? 'border-red-700 bg-red-50 text-red-950 dark:bg-red-950/60 dark:text-red-50' : 'border-sky-100 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50'}`}
          aria-busy={m.streaming ? true : undefined}
        >
          {emergency && (
            <p className="mb-2 flex items-center gap-2 text-xl font-black">
              <ShieldAlert className="h-7 w-7" aria-hidden="true" /> Срочно: звоните прямо сейчас
            </p>
          )}
          {waiting ? <LoadingDots label={m.statusLabel === 'Думаю…' ? 'Винни внимательно изучает вопрос и готовит понятный ответ...' : m.statusLabel || 'Винни думает…'} /> : <RichText text={m.text} plainLinks={m.streaming} />}
          {m.streaming && !waiting && m.statusLabel && <p className="mt-2 text-base font-bold text-sky-800 dark:text-sky-200">{m.statusLabel}</p>}
          {m.interrupted && (
            <p className="mt-3 rounded-xl bg-amber-50 p-3 text-base font-bold text-amber-950 dark:bg-amber-950/50 dark:text-amber-50">
              Ответ остановлен или оборвался — это не весь ответ.{' '}
              <button type="button" onClick={h.onRetry} className="underline underline-offset-2">Повторить</button>
            </p>
          )}
        </div>

        {m.quickPhones && m.quickPhones.length > 0 && (
          <div className="flex flex-wrap gap-2" aria-label="Телефоны">
            {m.quickPhones.map((p) => (
              <a key={`${p.number}-${p.name}`} href={buildTelHref(p.number)} className={`${emergency ? 'bg-red-700 text-white hover:bg-red-800' : 'bg-emerald-700 text-white hover:bg-emerald-800'} inline-flex min-h-[52px] items-center gap-2 rounded-2xl px-4 py-2 text-lg font-extrabold`}>
                <PhoneCall className="h-6 w-6" aria-hidden="true" />
                {p.name}: {p.number}
              </a>
            ))}
          </div>
        )}

        {m.sources && m.sources.length > 0 && !m.streaming && (
          <section aria-label="Источники" className="rounded-2xl border-2 border-sky-100 bg-sky-50 p-3 dark:border-slate-700 dark:bg-slate-800">
            <p className="mb-1 flex items-center gap-2 text-base font-extrabold text-sky-950 dark:text-sky-100"><Globe2 className="h-5 w-5" aria-hidden="true" /> Источники в интернете</p>
            <ul className="space-y-1">
              {m.sources.map((s) => (
                <li key={s.url} className="text-base">
                  <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="font-bold text-sky-800 underline underline-offset-2 break-words dark:text-sky-300">
                    {s.title || s.domain}
                  </a>{' '}
                  <span className="text-slate-700 dark:text-slate-300">({s.domain})</span>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">Ссылки найдены поиском. Прежде чем вводить где-то данные, проверьте адрес сайта.</p>
          </section>
        )}

        {m.context && !m.streaming && (m.context.memoryItems > 0 || m.context.documents > 0 || m.context.web || m.context.knowledge) && (
          <div className="flex flex-wrap gap-2" aria-label="На чём основан ответ">
            {m.context.memoryItems > 0 && <Chip icon={<Brain className="h-4 w-4" aria-hidden="true" />}>Учтена ваша память ({m.context.memoryItems})</Chip>}
            {m.context.documents > 0 && <Chip icon={<FileText className="h-4 w-4" aria-hidden="true" />}>По вашему документу</Chip>}
            {m.context.web && <Chip icon={<Globe2 className="h-4 w-4" aria-hidden="true" />}>Данные из интернета</Chip>}
            {m.context.knowledge && <Chip icon={<Library className="h-4 w-4" aria-hidden="true" />}>Материалы приложения</Chip>}
          </div>
        )}

        {m.actions && m.actions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {m.actions.map((a, i) => (
              <button key={i} type="button" className="inline-flex min-h-[52px] items-center gap-2 rounded-2xl bg-sky-700 px-4 py-2 text-lg font-extrabold text-white hover:bg-sky-800" onClick={() => h.onAction(a)}>
                {actionIcon(a)}
                {a.label}
                {a.kind === 'open_site' && <span className="text-sm font-bold opacity-90">({a.host})</span>}
              </button>
            ))}
          </div>
        )}

        {m.proposals?.map((p) => (
          <div key={p.proposal.token} className="rounded-2xl border-2 border-amber-600 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950/50 dark:text-amber-50" role="group" aria-label="Подтверждение действия">
            <p className="text-lg font-extrabold">Винни предлагает: {p.proposal.summary}</p>
            {typeof p.proposal.preview.text === 'string' && <p className="mt-1 text-base opacity-90">{String(p.proposal.preview.text).slice(0, 200)}</p>}
            {p.status === 'pending' && (
              <>
                <p className="mt-1 text-base">Пока вы не нажмёте «Подтвердить», ничего не будет сохранено.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="min-h-[48px] rounded-xl bg-emerald-700 px-5 text-lg font-extrabold text-white hover:bg-emerald-800" onClick={() => h.onConfirm(m.id, p.proposal.token)}>Подтвердить</button>
                  <button type="button" className="min-h-[48px] rounded-xl border-2 border-amber-700 bg-white px-5 text-lg font-bold text-amber-950" onClick={() => h.onDismiss(m.id, p.proposal.token)}>Не нужно</button>
                </div>
              </>
            )}
            {p.status === 'working' && <p className="mt-2 text-base font-bold" role="status">Выполняю…</p>}
            {p.status === 'done' && <p className="mt-2 flex items-center gap-2 text-base font-extrabold text-emerald-900 dark:text-emerald-200" role="status"><Check className="h-5 w-5" aria-hidden="true" /> {p.message || 'Готово.'}</p>}
            {p.status === 'failed' && <p className="mt-2 text-base font-extrabold text-red-900 dark:text-red-200" role="alert">Не выполнено: {p.message}</p>}
            {p.status === 'dismissed' && <p className="mt-2 text-base font-bold">Отменено. Ничего не сохранено.</p>}
          </div>
        ))}

        {m.relatedInstructions && m.relatedInstructions.length > 0 && !m.streaming && (
          <div className="space-y-2">
            <p className="text-base font-extrabold text-slate-800 dark:text-slate-100">Подробные инструкции в приложении:</p>
            <div className="flex flex-wrap gap-2">
              {m.relatedInstructions.map((r) => (
                <button key={r.id} type="button" className={btn} onClick={() => h.onOpenInstruction(r.id)}>
                  <BookOpen className="h-5 w-5" aria-hidden="true" /> {r.title}
                </button>
              ))}
            </div>
          </div>
        )}

        {finished && !isWelcome && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Что сделать с ответом">
            {PRIMARY_ACTIONS.filter((a) => a !== 'verify' || h.webSearchOn).map((a) => (
              <button key={a} type="button" className={btn} onClick={() => h.onSmart(a)} disabled={h.busy || !last}>
                {SMART_LABEL[a]}
              </button>
            ))}
            <button type="button" className={btn} aria-expanded={more} onClick={() => setMore((v) => !v)}>
              {more ? 'Меньше' : 'Ещё…'}
            </button>
            {more && (
              <>
                {MORE_ACTIONS.map((a) => (
                  <button key={a} type="button" className={btn} onClick={() => h.onSmart(a)} disabled={h.busy || !last}>
                    {SMART_LABEL[a]}
                  </button>
                ))}
                <button type="button" className={btn} onClick={() => h.onPrefill('Сравни: ')} disabled={h.busy}>Сравни…</button>
                <button type="button" className={btn} onClick={() => h.onPrefill('Проверь, правильно ли я понял: я понял так — ')} disabled={h.busy}>Проверь, правильно ли я понял</button>
              </>
            )}
            <button type="button" className={btn} onClick={() => h.onSave(m)} disabled={h.savedIds.has(m.id)}>
              <Star className="h-5 w-5" aria-hidden="true" /> {h.savedIds.has(m.id) ? 'Сохранено' : 'Сохранить'}
            </button>
            {h.ttsAvailable && (
              <button type="button" className={btn} onClick={() => h.onSpeak(m.id, m.text)}>
                {h.speakingId === m.id ? <VolumeX className="h-5 w-5" aria-hidden="true" /> : <Volume2 className="h-5 w-5" aria-hidden="true" />}
                {h.speakingId === m.id ? 'Остановить' : 'Озвучить'}
              </button>
            )}
            <button type="button" className={btn} onClick={() => h.onCopy(m.id, m.text)}>
              {h.copiedId === m.id ? <Check className="h-5 w-5" aria-hidden="true" /> : <Copy className="h-5 w-5" aria-hidden="true" />}
              {h.copiedId === m.id ? 'Скопировано' : 'Копировать'}
            </button>
            {last && (
              <button type="button" className={btn} onClick={h.onRetry} disabled={h.busy}>
                <RotateCcw className="h-5 w-5" aria-hidden="true" /> Ответить заново
              </button>
            )}
          </div>
        )}

        {m.followUpQuestions && m.followUpQuestions.length > 0 && !m.streaming && last && (
          <div className="flex flex-wrap gap-2" aria-label="Что можно спросить дальше">
            {m.followUpQuestions.slice(0, 4).map((q) => (
              <button key={q} type="button" className="min-h-[44px] rounded-full border-2 border-sky-300 bg-sky-50 px-4 py-2 text-base font-bold text-sky-950 hover:bg-sky-100 dark:bg-slate-800 dark:text-sky-100" onClick={() => h.onAsk(q)} disabled={h.busy}>
                {q}
              </button>
            ))}
          </div>
        )}
        {finished && !isWelcome && m.source !== 'safety' && <p className="text-sm text-slate-700 dark:text-slate-300">Ответ подготовил ИИ-помощник и он может ошибаться. Важное сверяйте с официальными источниками.</p>}
      </div>
    </div>
  );
}
