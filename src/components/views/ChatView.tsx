import React, { useEffect, useMemo, useRef, useState } from 'react';
import { History, GraduationCap, Brain, Settings2, Star, PlusCircle, ArrowLeft, Sparkles, BellRing } from 'lucide-react';
import { useSettings } from '../../context/SettingsContext';
import { useAuth } from '../../context/AuthContext';
import { Vinnie3D } from '../../vinnie3d/Vinnie3D';
import { VinniMascot } from '../VinniMascot';
import { Notice, Button } from '../ui';
import { looksLikeHealthQuestion, EMERGENCY_NUMBERS_TEXT } from '../../utils/healthSafety';
import { useSpeechInput } from '../../hooks/useSpeechInput';
import { aiApi, type ClientAction, type LessonSummary, type Scenario } from '../../services/aiApi';
import { useAssistant, type UiMessage } from '../assistant/useAssistant';
import { Bubble, SMART_TEXT, type SmartAction } from '../assistant/Bubble';
import { Composer, type PendingImage } from '../assistant/Composer';
import { StartScreen, SCENARIO_LABEL, type StartChoice } from '../assistant/StartScreen';
import { HistoryPanel, MemoryPanel, SettingsPanel, LessonsPanel, SavedPanel } from '../assistant/Panels';
import { plainForSpeech } from '../assistant/RichText';

/**
 * The assistant screen (Vinni AI 2.0). The logic lives in components/assistant/useAssistant.ts; this file puts the
 * pieces together: Vinni, the conversation, the notices, the composer and the side panels.
 */
interface ChatViewProps {
  initialPrompt?: string;
  onClearInitialPrompt?: () => void;
  onOpenInstructionById?: (instructionId: string) => void;
  /** open a section of the app by its view name (only names from the server's allowlist reach this) */
  onNavigate?: (view: string) => void;
  autoStartVoice?: boolean;
  onClearAutoStartVoice?: () => void;
}

type Panel = null | 'history' | 'lessons' | 'memory' | 'settings' | 'saved';
const MIC_HIDDEN_KEY = 'vnuchok_mic_hidden_v1';
const PLACEHOLDER = 'Напишите свой вопрос простыми словами…';

function readMicHidden() {
  try {
    return localStorage.getItem(MIC_HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

export const ChatView: React.FC<ChatViewProps> = ({ initialPrompt, onClearInitialPrompt, onOpenInstructionById, onNavigate, autoStartVoice, onClearAutoStartVoice }) => {
  const { playClickSound, speakText, stopSpeaking, isSpeaking, settings: device, updateSettings: updateDevice } = useSettings();
  const { user } = useAuth();
  const signedIn = Boolean(user);

  const [reaction, setReaction] = useState<{ type: 'success' | 'error'; nonce: number } | null>(null);
  const [input, setInput] = useState('');
  const [placeholder, setPlaceholder] = useState(PLACEHOLDER);
  const [image, setImage] = useState<PendingImage | null>(null);
  const [imageConsent, setImageConsent] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [flash, setFlash] = useState<string | null>(null);
  const [micVisible, setMicVisible] = useState(!readMicHidden());
  const [docPicker, setDocPicker] = useState(0);
  const [lessons, setLessons] = useState<LessonSummary[] | null>(null);
  const [lessonsError, setLessonsError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [hiddenReminders, setHiddenReminders] = useState<Set<string>>(new Set());
  const [resumeTitle, setResumeTitle] = useState<{ id: string; title: string } | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const processedPrompt = useRef('');
  const lastAutoSpoken = useRef('');

  const speak = (id: string | null, text: string) => {
    if (!device.ttsEnabled) return;
    stopSpeaking();
    setSpeakingId(id);
    speakText(plainForSpeech(text));
  };

  const A = useAssistant({
    signedIn,
    onReaction: (type) => setReaction({ type, nonce: Date.now() }),
    onFinalText: (text) => {
      if (A_settingsRef.current.autoSpeak || A_settingsRef.current.voiceMode) {
        lastAutoSpoken.current = text;
        speak(null, text);
      }
    },
  });
  const A_settingsRef = useRef(A.settings);
  A_settingsRef.current = A.settings;

  useEffect(() => {
    if (!isSpeaking) setSpeakingId(null);
  }, [isSpeaking]);

  const speech = useSpeechInput((t) => {
    if (A_settingsRef.current.voiceMode) A.send(t);
    else setInput((prev) => (prev ? `${prev} ${t}` : t));
  });

  // ---- messages, scrolling ----
  useEffect(() => {
    const el = logRef.current;
    if (!el) return;
    const onScroll = () => {
      stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [panel]);
  useEffect(() => {
    // Only the conversation box is scrolled (never scrollIntoView, which would move the keyboard's starting point), and not
    // before there is a conversation: the first Tab on the page must still reach «Перейти к содержимому».
    const el = logRef.current;
    if (el && stickRef.current && A.messages.length > 1) el.scrollTo({ top: el.scrollHeight, behavior: device.reduceMotion ? 'auto' : 'smooth' });
  }, [A.messages, device.reduceMotion]);

  // ---- entry points from the rest of the app ----
  useEffect(() => {
    if (initialPrompt && processedPrompt.current !== initialPrompt) {
      processedPrompt.current = initialPrompt;
      A.send(initialPrompt);
      onClearInitialPrompt?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt]);
  useEffect(() => {
    if (autoStartVoice) {
      if (micVisible && speech.supported) speech.start();
      onClearAutoStartVoice?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStartVoice]);

  // ---- reminders (only with the person's consent: «Напоминания от Винни») ----
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const dueReminders = useMemo(
    () => (A.settings.proactive && A.profile ? A.profile.reminders.filter((r) => !r.done && r.at <= now && !hiddenReminders.has(r.id)) : []),
    [A.settings.proactive, A.profile, now, hiddenReminders],
  );

  // ---- «continue the lesson» (only with consent) ----
  useEffect(() => {
    if (!A.settings.proactive || !signedIn || A.lesson) return setResumeTitle(null);
    const entry = Object.entries(A.lessonProgress).find(([, steps]) => steps.length > 0);
    if (!entry) return setResumeTitle(null);
    let alive = true;
    void aiApi.lesson(entry[0]).then((r) => {
      if (alive && r.ok && entry[1].length < r.data.lesson.steps) setResumeTitle({ id: entry[0], title: r.data.lesson.title });
      else if (alive) setResumeTitle(null);
    });
    return () => {
      alive = false;
    };
  }, [A.settings.proactive, signedIn, A.lesson, A.lessonProgress]);

  // ---- panels ----
  const openPanel = (p: Panel) => {
    setPanel(p);
    if (p === 'lessons' && lessons === null) void loadLessons('');
    if (p === 'memory' || p === 'saved') void A.refreshProfile();
    window.scrollTo({ top: 0, behavior: 'auto' });
  };
  const loadLessons = async (q: string) => {
    setLessonsError(null);
    const r = await aiApi.lessons(q);
    if (r.ok) setLessons(r.data.lessons);
    else setLessonsError(r.message);
  };

  const showFlash = (text: string) => {
    setFlash(text);
    window.setTimeout(() => setFlash((f) => (f === text ? null : f)), 5000);
  };

  // ---- sending ----
  const send = (text?: string) => {
    const t = (text ?? input).trim();
    if (A.loading) return;
    if (!t && !image && A.docs.length === 0) return;
    playClickSound();
    stopSpeaking();
    A.send(t, { image: image ? { mimeType: image.mimeType, data: image.data, preview: image.preview } : null, scenario: A.scenario });
    setInput('');
    setImage(null);
    setImageConsent(false);
    setPlaceholder(PLACEHOLDER);
    setPanel(null);
  };

  const pick = (c: StartChoice) => {
    A.setScenario(c.scenario);
    setPlaceholder(c.placeholder);
    if (c.action === 'lessons') return openPanel('lessons');
    if (c.prefill) setInput(c.prefill);
    if (c.action === 'document') setDocPicker((n) => n + 1);
    window.setTimeout(() => document.getElementById('vinni-question-input')?.focus(), 50);
  };

  const onSave = async (m: UiMessage) => {
    if (!signedIn) return showFlash('Чтобы сохранять ответы, войдите в аккаунт.');
    const idx = A.messages.findIndex((x) => x.id === m.id);
    const question = [...A.messages.slice(0, idx)].reverse().find((x) => x.role === 'user')?.text;
    const r = await aiApi.addFavorite(m.text, question);
    if (r.ok) {
      setSavedIds((s) => new Set(s).add(m.id));
      showFlash('Ответ сохранён в «Мои записи».');
      void A.refreshProfile();
    } else showFlash(r.message);
  };

  const onAction = (a: ClientAction) => {
    playClickSound();
    if (a.kind === 'navigate') onNavigate?.(a.section);
    else if (a.kind === 'open_instruction') onOpenInstructionById?.(a.instructionId);
    else if (a.kind === 'open_site') window.open(a.url, '_blank', 'noopener,noreferrer');
    else if (a.kind === 'start_lesson') void A.startLesson(a.lessonId).then((err) => err && showFlash(err));
  };

  const lastUserText = useMemo(() => [...A.messages].reverse().find((m) => m.role === 'user')?.text ?? '', [A.messages]);
  const healthTopic = looksLikeHealthQuestion(input) || looksLikeHealthQuestion(lastUserText);
  const onlyWelcome = A.messages.length === 1 && A.messages[0].id === 'msg-welcome';
  const lastIndex = A.messages.length - 1;

  const status = speech.listening ? 'listening' : isSpeaking ? 'speaking' : A.loading ? 'thinking' : 'idle';

  return (
    <div className="space-y-5">
      <section aria-label="Интерактивная сцена ИИ-помощника Винни" className="relative overflow-hidden rounded-3xl border border-sky-400/40 bg-gradient-to-br from-[#06132E] via-[#0A214C] to-[#0284C7] p-4 text-white shadow-xl sm:p-5">
        <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-sky-300/20 blur-3xl" />
        <div className="relative z-10 flex flex-col items-center gap-3 sm:flex-row sm:gap-5">
          <div className="flex shrink-0 items-center justify-center rounded-3xl border border-sky-300/30 bg-[#040D21]/60 px-2">
            <Vinnie3D
              height={132}
              mood={status === 'speaking' ? 'speaking' : status === 'thinking' ? 'thinking' : 'idle'}
              mode={status}
              reaction={reaction}
              listenToBus
              fallback={<VinniMascot size="md" sectionContext="chat" showMiniWorld={false} showStatusCard={false} isListening={speech.listening} isThinking={A.loading} isSpeakingOverride={isSpeaking} />}
            />
          </div>
          <div className="space-y-2 text-center sm:text-left">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-300/40 bg-sky-400/20 px-3 py-1 text-sm font-extrabold text-sky-50">
              <Sparkles className="h-4 w-4 text-sky-300" aria-hidden="true" /> ИИ-помощник Внучка
            </span>
            <h1 className="text-2xl font-black leading-tight sm:text-3xl">Спросите Винни о чём угодно</h1>
            <p className="text-base text-sky-50 sm:text-lg" role="status" aria-live="polite">
              {status === 'listening' ? 'Винни слушает вас — микрофон включён.' : status === 'speaking' ? 'Винни читает ответ вслух.' : status === 'thinking' ? 'Винни думает над ответом…' : 'Я программа, а не человек. Могу ошибаться — важное проверяйте.'}
            </p>
          </div>
        </div>
      </section>

      <nav aria-label="Разделы помощника" className="flex flex-wrap gap-2">
        {([
          ['new', 'Новый разговор', <PlusCircle key="n" className="h-5 w-5" aria-hidden="true" />],
          ['history', 'История', <History key="h" className="h-5 w-5" aria-hidden="true" />],
          ['lessons', 'Уроки', <GraduationCap key="l" className="h-5 w-5" aria-hidden="true" />],
          ['memory', 'Память', <Brain key="m" className="h-5 w-5" aria-hidden="true" />],
          ['saved', 'Мои записи', <Star key="s" className="h-5 w-5" aria-hidden="true" />],
          ['settings', 'Настройки', <Settings2 key="t" className="h-5 w-5" aria-hidden="true" />],
        ] as const).map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            aria-pressed={id !== 'new' ? panel === id : undefined}
            onClick={() => (id === 'new' ? (A.newChat(), setPanel(null), setInput(''), setImage(null)) : openPanel(panel === id ? null : (id as Panel)))}
            className={`inline-flex min-h-[48px] items-center gap-2 rounded-xl border-2 px-4 py-2 text-base font-bold ${panel === id ? 'border-sky-700 bg-sky-100 text-sky-950' : 'border-sky-200 bg-white text-slate-900 hover:bg-sky-50'} dark:border-slate-600 dark:bg-slate-800 dark:text-white`}
          >
            {icon}
            {label}
          </button>
        ))}
      </nav>

      {flash && (
        <p role="status" className="rounded-2xl border-2 border-emerald-700 bg-emerald-50 p-3 text-base font-bold text-emerald-950 dark:bg-emerald-950/50 dark:text-emerald-50">
          {flash}
        </p>
      )}

      {dueReminders.map((r) => (
        <div key={r.id} role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-amber-600 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950/50 dark:text-amber-50">
          <BellRing className="h-6 w-6 shrink-0" aria-hidden="true" />
          <p className="flex-1 text-lg font-extrabold">Напоминание: {r.title}</p>
          <button type="button" className="min-h-[48px] rounded-xl bg-emerald-700 px-4 text-base font-extrabold text-white" onClick={async () => { await aiApi.doneReminder(r.id, true); void A.refreshProfile(); }}>Сделано</button>
          <button type="button" className="min-h-[48px] rounded-xl border-2 border-amber-700 bg-white px-4 text-base font-bold text-amber-950" onClick={() => setHiddenReminders((s) => new Set(s).add(r.id))}>Скрыть</button>
        </div>
      ))}

      {panel ? (
        <div className="space-y-4">
          <button type="button" onClick={() => setPanel(null)} className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border-2 border-sky-200 bg-white px-4 text-base font-bold text-slate-900 dark:bg-slate-800 dark:text-white">
            <ArrowLeft className="h-5 w-5" aria-hidden="true" /> Назад к разговору
          </button>
          {panel === 'history' && (
            <HistoryPanel
              conversations={A.conversations}
              activeId={A.activeId}
              signedIn={signedIn}
              historyOn={A.settings.history}
              onOpen={(c) => { A.openConversation(c); setPanel(null); }}
              onRename={A.renameConversation}
              onDelete={A.deleteConversation}
              onClear={A.clearConversations}
            />
          )}
          {panel === 'lessons' && (
            <LessonsPanel
              lessons={lessons}
              progress={A.lessonProgress}
              loadError={lessonsError}
              onSearch={(q) => void loadLessons(q)}
              onStart={(id, from) => { setPanel(null); void A.startLesson(id, from).then((err) => err && showFlash(err)); }}
            />
          )}
          {panel === 'memory' && <MemoryPanel signedIn={signedIn} profile={A.profile} onChanged={() => void A.refreshProfile()} />}
          {panel === 'saved' && <SavedPanel signedIn={signedIn} profile={A.profile} onChanged={() => void A.refreshProfile()} onAsk={(t) => { setPanel(null); send(t); }} />}
          {panel === 'settings' && (
            <SettingsPanel
              settings={A.settings}
              onChange={A.updateSettings}
              signedIn={signedIn}
              device={{ ttsEnabled: device.ttsEnabled, ttsRate: device.ttsRate, fontSize: device.fontSize, micVisible }}
              onDevice={(patch) => updateDevice(patch)}
              onMicVisible={(v) => { setMicVisible(v); try { localStorage.setItem(MIC_HIDDEN_KEY, v ? '0' : '1'); } catch { /* ignore */ } if (!v) speech.cancel(); }}
              ttsAvailable={typeof window !== 'undefined' && 'speechSynthesis' in window && device.ttsEnabled}
            />
          )}
        </div>
      ) : (
        <>
          {A.lesson && (
            <section aria-label="Урок" className="space-y-3 rounded-2xl border-2 border-emerald-700 bg-emerald-50 p-4 text-emerald-950 dark:bg-emerald-950/50 dark:text-emerald-50">
              <p className="flex items-center gap-2 text-lg font-extrabold"><GraduationCap className="h-6 w-6" aria-hidden="true" /> Урок: {A.lesson.title} — шаг {A.lesson.step + 1} из {A.lesson.steps}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={A.loading} onClick={() => void A.lessonStepDone()} className="min-h-[52px] rounded-xl bg-emerald-700 px-5 text-lg font-extrabold text-white hover:bg-emerald-800 disabled:opacity-60">Готово, дальше</button>
                <button type="button" disabled={A.loading} onClick={A.lessonStuck} className="min-h-[52px] rounded-xl border-2 border-emerald-800 bg-white px-5 text-lg font-bold text-emerald-950 disabled:opacity-60">Не получилось</button>
                <button type="button" disabled={A.loading} onClick={A.lessonRepeat} className="min-h-[52px] rounded-xl border-2 border-emerald-800 bg-white px-5 text-lg font-bold text-emerald-950 disabled:opacity-60">Повторить шаг</button>
                <button type="button" onClick={A.lessonFinish} className="min-h-[52px] rounded-xl border-2 border-slate-500 bg-white px-5 text-lg font-bold text-slate-900">Закончить урок</button>
              </div>
              <p className="text-base">Шаг засчитывается только после вашего «Готово»{signedIn ? '; прогресс сохраняется в аккаунте' : '; прогресс хранится на этом устройстве'}.</p>
            </section>
          )}

          {onlyWelcome && !A.loading && <StartScreen onPick={pick} resume={resumeTitle ? { title: resumeTitle.title, onResume: () => void A.startLesson(resumeTitle.id) } : null} />}

          <div ref={logRef} role="log" aria-live="polite" aria-label="Разговор с Винни" className="max-h-[68vh] min-h-[200px] space-y-5 overflow-y-auto overscroll-contain pr-1" data-testid="assistant-log">
            {A.messages.map((m, i) => (
              <Bubble
                key={m.id}
                m={m}
                last={i === lastIndex}
                h={{
                  onCopy: (id, text) => { void navigator.clipboard?.writeText(text); setCopiedId(id); window.setTimeout(() => setCopiedId(null), 2500); },
                  copiedId,
                  onSpeak: (id, text) => (speakingId === id ? (stopSpeaking(), setSpeakingId(null)) : speak(id, text)),
                  speakingId,
                  ttsAvailable: typeof window !== 'undefined' && 'speechSynthesis' in window && device.ttsEnabled,
                  onSave,
                  savedIds,
                  onSmart: (a: SmartAction) => A.send(SMART_TEXT[a]),
                  onPrefill: (t) => {
                    setInput(t);
                    window.setTimeout(() => document.getElementById('vinni-question-input')?.focus(), 50);
                  },
                  onAsk: (t) => send(t),
                  onOpenInstruction: (id) => onOpenInstructionById?.(id),
                  onAction,
                  onRetry: A.retry,
                  onEdit: A.editAndResend,
                  onConfirm: (mid, token) => void A.confirmProposal(mid, token),
                  onDismiss: A.dismissProposal,
                  busy: A.loading,
                  webSearchOn: A.settings.webSearch,
                }}
              />
            ))}
          </div>

          <div className="space-y-3" data-testid="assistant-notices">
            {healthTopic ? (
              <Notice kind="warning" title="Вопрос о здоровье: Винни не врач">
                Винни даёт только общие сведения: он не ставит диагнозы и не назначает лечение. Если вам плохо (боль в груди, трудно дышать, сильная слабость, потеря сознания), сразу звоните {EMERGENCY_NUMBERS_TEXT}. По лекарствам и давлению спросите врача.
              </Notice>
            ) : (
              <Notice kind="info" title="Винни не врач">
                Винни помогает разобраться с телефоном, документами и сервисами. Он не ставит диагнозы и не заменяет врача. При плохом самочувствии звоните 112 или 103.
              </Notice>
            )}
            {A.notice && (
              <Notice
                kind="error"
                title={A.notice.code === 'client_network' ? 'Нет связи с сервером Винни' : A.notice.code === 'ai_unavailable' ? 'Помощник сейчас недоступен' : 'Ответ не получен'}
                action={A.notice.retryable ? <Button size="md" onClick={A.retry} disabled={A.loading || !A.lastQuestion()}>Повторить вопрос</Button> : undefined}
              >
                <p>{A.notice.message}</p>
                {A.notice.related && A.notice.related.length > 0 && (
                  <div className="mt-3 space-y-2">
                    <p className="font-bold">Готовые инструкции приложения по вашему вопросу (это не ответ ИИ):</p>
                    <div className="flex flex-wrap gap-2">
                      {A.notice.related.map((r) => (
                        <button key={r.id} type="button" onClick={() => onOpenInstructionById?.(r.id)} className="min-h-[44px] rounded-xl border-2 border-red-700 bg-white px-3 text-base font-bold text-red-950">
                          {r.title}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </Notice>
            )}
          </div>

          {image && (
            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border-2 border-sky-200 bg-white p-3 text-base font-bold text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
              <input type="checkbox" checked={imageConsent} onChange={(e) => setImageConsent(e.target.checked)} className="mt-0.5 h-6 w-6 shrink-0 accent-sky-700" />
              <span>Я согласен(на) на разовый разбор этого снимка помощником и подтверждаю, что на нём нет ПИН-кодов, кода с обратной стороны карты и одноразовых паролей из СМС.</span>
            </label>
          )}

          <Composer
            value={input}
            onChange={setInput}
            onSend={() => send()}
            onStop={A.stop}
            loading={A.loading}
            placeholder={placeholder}
            scenarioLabel={A.scenario && !A.lesson ? SCENARIO_LABEL[A.scenario as Scenario] : null}
            onClearScenario={() => { A.setScenario(undefined); setPlaceholder(PLACEHOLDER); }}
            image={image}
            onImage={(i) => { setImage(i); setImageConsent(false); }}
            docs={A.docs}
            onDocAdded={A.addDocument}
            onDocRemoved={A.removeDocument}
            speech={speech}
            micVisible={micVisible}
            voiceMode={A.settings.voiceMode}
            openDocPickerSignal={docPicker}
            sendBlocked={Boolean(image) && !imageConsent}
          />
          {image && !imageConsent && <p className="text-base font-bold text-amber-900 dark:text-amber-200" role="status">Отметьте согласие выше, чтобы отправить снимок.</p>}
        </>
      )}
    </div>
  );
};
