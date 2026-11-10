import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChatMessage, Conversation } from '../../types';
import { api } from '../../services/api';
import {
  streamChat,
  aiApi,
  DEFAULT_AI_SETTINGS,
  type AiSettings,
  type AiSource,
  type AnswerMode,
  type ClientAction,
  type ErrorCode,
  type ExtractedDoc,
  type FinalEvent,
  type Proposal,
  type RelatedInstruction,
  type Scenario,
  type StreamEvent,
} from '../../services/aiApi';

/**
 * State and logic of the assistant screen, apart from how it looks.
 * One turn = one request. The answer grows while it streams; «Стоп» keeps what was already written; a failure never
 * turns into a made-up answer — it becomes a notice with «Повторить».
 */
export interface ProposalState {
  proposal: Proposal;
  status: 'pending' | 'working' | 'done' | 'failed' | 'dismissed';
  message?: string;
}
export interface UiMessage extends ChatMessage {
  streaming?: boolean;
  statusLabel?: string;
  actions?: ClientAction[];
  proposals?: ProposalState[];
}
export interface ServiceNotice {
  code: ErrorCode;
  message: string;
  retryable: boolean;
  related?: RelatedInstruction[];
}
export interface ActiveLesson {
  id: string;
  title: string;
  steps: number;
  step: number;
}

const GUEST_CONVERSATIONS_KEY = 'vnuchok_guest_conversations_v1';
const GUEST_SETTINGS_KEY = 'vnuchok_ai_settings_v1';
const GUEST_LESSONS_KEY = 'vnuchok_lessons_local_v1';

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the screen keeps working without saving */
  }
}

export const WELCOME: UiMessage = {
  id: 'msg-welcome',
  role: 'bot',
  text: 'Здравствуйте! Я Винни — ИИ-помощник «Внучка». Могу объяснить, как пользоваться телефоном и Госуслугами, разобрать письмо или документ, проверить подозрительное сообщение, найти свежие сведения в интернете или просто помочь подобрать слова.\n\nЯ программа, а не человек, и могу ошибаться — важные решения сверяйте с официальными источниками. Спросите о чём угодно.',
  timestamp: 0,
  emotion: 'happy',
};

const turnsOf = (messages: UiMessage[]) =>
  messages
    .filter((m) => m.id !== 'msg-welcome' && !m.streaming && m.text.trim() && !(m.role === 'bot' && m.interrupted && !m.text.trim()))
    .slice(-24)
    .map((m) => ({ role: m.role === 'user' ? ('user' as const) : ('model' as const), content: m.text.slice(0, 4000) }));

/** What is saved with a conversation: no transient flags, no pending confirmations. */
function persistable(m: UiMessage): ChatMessage {
  const { streaming: _s, statusLabel: _l, actions: _a, proposals: _p, imagePreview: _i, ...rest } = m;
  return rest;
}

export function useAssistant(opts: { signedIn: boolean; onReaction: (r: 'success' | 'error') => void; onFinalText?: (text: string, userAsked: string) => void }) {
  const { signedIn } = opts;
  const [messages, setMessages] = useState<UiMessage[]>([{ ...WELCOME, timestamp: Date.now() }]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<ServiceNotice | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState(() => `c_${Date.now()}`);
  const [settings, setSettings] = useState<AiSettings>(() => ({ ...DEFAULT_AI_SETTINGS, ...readLocal<Partial<AiSettings>>(GUEST_SETTINGS_KEY, {}) }));
  const [profile, setProfile] = useState<Awaited<ReturnType<typeof aiApi.profile>> | null>(null);
  const [docs, setDocs] = useState<ExtractedDoc[]>([]);
  const [lesson, setLesson] = useState<ActiveLesson | null>(null);
  const [scenario, setScenario] = useState<Scenario | undefined>(undefined);
  const abortRef = useRef<AbortController | null>(null);
  const persistAfterRender = useRef(false);
  const lastRef = useRef<{ text: string; image?: { mimeType: string; data: string } | null; scenario?: Scenario; lesson?: { id: string; step: number }; directive?: boolean } | null>(null);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const docsRef = useRef(docs);
  docsRef.current = docs;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;

  // ---- profile and settings ----
  const refreshProfile = useCallback(async () => {
    if (!signedIn) return setProfile(null);
    const r = await aiApi.profile();
    if (r.ok) {
      setProfile(r);
      setSettings({ ...DEFAULT_AI_SETTINGS, ...r.data.settings });
    }
  }, [signedIn]);
  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  const updateSettings = useCallback(
    async (patch: Partial<AiSettings>) => {
      const next = { ...settingsRef.current, ...patch };
      setSettings(next);
      if (signedIn) {
        const r = await aiApi.saveSettings(patch);
        if (!r.ok) {
          setSettings(settingsRef.current);
          return r.message;
        }
        setSettings({ ...DEFAULT_AI_SETTINGS, ...r.data.settings });
      } else writeLocal(GUEST_SETTINGS_KEY, next);
      return null;
    },
    [signedIn],
  );

  // ---- conversations ----
  useEffect(() => {
    if (signedIn) void api.getConversations().then(setConversations);
    else setConversations(readLocal<Conversation[]>(GUEST_CONVERSATIONS_KEY, []));
  }, [signedIn]);

  const persist = useCallback(
    async (list: UiMessage[], title?: string) => {
      const real = list.filter((m) => m.id !== 'msg-welcome' && !m.streaming);
      if (!real.length || settingsRef.current.history === false) return;
      const first = real.find((m) => m.role === 'user')?.text ?? 'Разговор с Винни';
      const existing = (id: string, convs: Conversation[]) => convs.find((c) => c.id === id);
      const id = activeIdRef.current;
      const messagesToSave = real.slice(-50).map(persistable);
      setConversations((prev) => {
        const t = title ?? existing(id, prev)?.title ?? first.slice(0, 50);
        const rest = prev.filter((c) => c.id !== id);
        const next = [{ id, title: t, messages: messagesToSave, updatedAt: Date.now() }, ...rest].slice(0, 50);
        if (!signedIn) writeLocal(GUEST_CONVERSATIONS_KEY, next);
        return next;
      });
      if (signedIn) {
        const t = title ?? existing(id, conversationsRef.current)?.title ?? first.slice(0, 50);
        await api.saveConversation({ id, title: t, messages: messagesToSave });
      }
    },
    [signedIn],
  );
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  const newChat = useCallback(() => {
    abortRef.current?.abort();
    setMessages([{ ...WELCOME, timestamp: Date.now() }]);
    setActiveId(`c_${Date.now()}`);
    setNotice(null);
    setLoading(false);
    setDocs([]);
    setLesson(null);
    setScenario(undefined);
    lastRef.current = null;
  }, []);
  const openConversation = useCallback((c: Conversation) => {
    abortRef.current?.abort();
    setLoading(false);
    setNotice(null);
    setActiveId(c.id);
    setMessages([{ ...WELCOME, timestamp: c.updatedAt }, ...(c.messages as UiMessage[])]);
    setDocs([]);
    setLesson(null);
  }, []);
  const renameConversation = useCallback(
    async (id: string, title: string) => {
      const clean = title.trim().slice(0, 50);
      if (!clean) return;
      const c = conversationsRef.current.find((x) => x.id === id);
      if (!c) return;
      setConversations((prev) => {
        const next = prev.map((x) => (x.id === id ? { ...x, title: clean } : x));
        if (!signedIn) writeLocal(GUEST_CONVERSATIONS_KEY, next);
        return next;
      });
      if (signedIn) await api.saveConversation({ id, title: clean, messages: c.messages });
    },
    [signedIn],
  );
  const deleteConversation = useCallback(
    async (id: string) => {
      setConversations((prev) => {
        const next = prev.filter((x) => x.id !== id);
        if (!signedIn) writeLocal(GUEST_CONVERSATIONS_KEY, next);
        return next;
      });
      if (signedIn) await api.deleteConversation(id);
      if (id === activeIdRef.current) newChat();
    },
    [signedIn, newChat],
  );
  const clearConversations = useCallback(async () => {
    setConversations([]);
    if (signedIn) await api.clearConversations();
    else writeLocal(GUEST_CONVERSATIONS_KEY, []);
    newChat();
  }, [signedIn, newChat]);

  // ---- one turn ----
  const patchLast = useCallback((fn: (m: UiMessage) => UiMessage) => {
    setMessages((prev) => {
      const i = prev.length - 1;
      if (i < 0 || prev[i].role !== 'bot') return prev;
      const copy = prev.slice();
      copy[i] = fn(copy[i]);
      return copy;
    });
  }, []);

  const run = useCallback(
    async (req: { text: string; image?: { mimeType: string; data: string; preview?: string } | null; scenario?: Scenario; lesson?: { id: string; step: number }; hideUser?: boolean; history?: UiMessage[] }) => {
      const text = req.text.trim();
      if (!text && !req.image && !docsRef.current.length) return;
      abortRef.current?.abort();
      const ctl = new AbortController();
      abortRef.current = ctl;
      setNotice(null);
      setLoading(true);
      lastRef.current = { text, image: req.image ?? null, scenario: req.scenario, lesson: req.lesson, directive: req.hideUser };
      const base = req.history ?? messagesRef.current;
      const userMsg: UiMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        text: text || (req.image ? 'Посмотри на этот снимок.' : 'Объясни этот документ.'),
        timestamp: Date.now(),
        ...(req.image?.preview ? { imagePreview: req.image.preview } : {}),
        ...(docsRef.current.length ? { attachmentNames: docsRef.current.map((d) => d.name) } : {}),
      };
      const botMsg: UiMessage = { id: `b_${Date.now()}`, role: 'bot', text: '', timestamp: Date.now(), streaming: true, statusLabel: 'Думаю…' };
      const history = turnsOf(base);
      setMessages([...base, userMsg, botMsg]);

      const s = settingsRef.current;
      let gotText = false;
      let final: FinalEvent | null = null;
      let failed = false;
      const apply = (ev: StreamEvent) => {
        switch (ev.type) {
          case 'status':
            patchLast((m) => ({ ...m, statusLabel: ev.label }));
            break;
          case 'delta':
            gotText = true;
            patchLast((m) => ({ ...m, text: m.text + ev.text, statusLabel: undefined }));
            break;
          case 'sources':
            patchLast((m) => ({ ...m, sources: ev.sources }));
            break;
          case 'action':
            patchLast((m) => ({ ...m, actions: [...(m.actions ?? []), ev.action] }));
            break;
          case 'proposal':
            patchLast((m) => ({ ...m, proposals: [...(m.proposals ?? []), { proposal: ev.proposal, status: 'pending' }] }));
            break;
          case 'final':
            final = ev;
            patchLast((m) => ({
              ...m,
              text: ev.answer,
              streaming: false,
              statusLabel: undefined,
              source: ev.source === 'safety' ? 'safety' : 'ai',
              sources: ev.sources.length ? ev.sources : m.sources,
              relatedInstructions: ev.related.map((r) => ({ id: r.id, title: r.title, serviceName: r.serviceName ?? '', icon: r.icon ?? '📘' })),
              quickPhones: ev.quickPhones,
              followUpQuestions: ev.followUps,
              context: ev.context,
              ...(ev.safety ? { safetyLevel: ev.safety.level } : {}),
            }));
            break;
          case 'error': {
            failed = true;
            if (ev.code === 'aborted' || (ev.partial && gotText)) {
              patchLast((m) => ({ ...m, streaming: false, statusLabel: undefined, interrupted: true }));
              if (ev.code !== 'aborted') setNotice({ code: ev.code, message: ev.message, retryable: ev.retryable });
            } else {
              setMessages((prev) => (prev.length && prev[prev.length - 1].streaming ? prev.slice(0, -1) : prev));
              setNotice({ code: ev.code, message: ev.message, retryable: ev.retryable, related: ev.related });
              opts.onReaction('error');
            }
            break;
          }
          default:
            break;
        }
      };

      await streamChat(
        {
          message: text || (req.image ? 'Посмотри на этот снимок.' : 'Объясни этот документ.'),
          history,
          mode: s.answerMode,
          voice: s.voiceMode,
          scenario: req.scenario,
          image: req.image ? { mimeType: req.image.mimeType, data: req.image.data } : null,
          documents: docsRef.current.map((d) => ({ name: d.name, text: d.text, kind: d.kind })),
          webSearch: s.webSearch,
          useMemory: true,
          lesson: req.lesson,
        },
        apply,
        ctl.signal,
      );
      if (abortRef.current === ctl) {
        setLoading(false);
        abortRef.current = null;
      }
      if (final) {
        opts.onReaction('success');
        opts.onFinalText?.((final as FinalEvent).answer, text);
      }
      // saved from the state that already holds the finished answer (see the effect below)
      if (final || (failed && gotText)) persistAfterRender.current = true;
    },
    [opts, patchLast],
  );

  const send = useCallback(
    (text: string, extra?: { image?: { mimeType: string; data: string; preview?: string } | null; scenario?: Scenario }) => {
      if (loading) return;
      void run({ text, image: extra?.image, scenario: extra?.scenario ?? scenario, lesson: lesson ? { id: lesson.id, step: lesson.step } : undefined });
    },
    [loading, run, scenario, lesson],
  );
  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);
  const retry = useCallback(() => {
    const last = lastRef.current;
    if (!last || loading) return;
    // drop the failed/interrupted exchange, then ask again
    const base = messagesRef.current.slice();
    while (base.length && (base[base.length - 1].role === 'bot' || base[base.length - 1].id === 'msg-welcome')) {
      if (base[base.length - 1].id === 'msg-welcome') break;
      base.pop();
    }
    if (base.length && base[base.length - 1].role === 'user' && base[base.length - 1].text === last.text) base.pop();
    void run({ text: last.text, image: last.image, scenario: last.scenario, lesson: last.lesson, history: base });
  }, [loading, run]);
  /** Change a question you already asked: the conversation continues from that point. */
  const editAndResend = useCallback(
    (messageId: string, newText: string) => {
      if (loading) return;
      const i = messagesRef.current.findIndex((m) => m.id === messageId);
      if (i < 0) return;
      void run({ text: newText, history: messagesRef.current.slice(0, i), scenario, lesson: lesson ? { id: lesson.id, step: lesson.step } : undefined });
    },
    [loading, run, scenario, lesson],
  );

  const updateMessage = useCallback((id: string, fn: (m: UiMessage) => UiMessage) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? fn(m) : m)));
  }, []);

  // ---- confirmations of actions proposed by the assistant ----
  const confirmProposal = useCallback(
    async (messageId: string, token: string) => {
      updateMessage(messageId, (m) => ({ ...m, proposals: m.proposals?.map((p) => (p.proposal.token === token ? { ...p, status: 'working' } : p)) }));
      const r = await aiApi.confirm(token);
      const ok = r.ok && r.data.ok;
      const msg = r.ok ? r.data.message : r.message;
      updateMessage(messageId, (m) => ({ ...m, proposals: m.proposals?.map((p) => (p.proposal.token === token ? { ...p, status: ok ? 'done' : 'failed', message: msg } : p)) }));
      if (ok) void refreshProfile();
      return ok;
    },
    [updateMessage, refreshProfile],
  );
  const dismissProposal = useCallback(
    (messageId: string, token: string) => updateMessage(messageId, (m) => ({ ...m, proposals: m.proposals?.map((p) => (p.proposal.token === token ? { ...p, status: 'dismissed' } : p)) })),
    [updateMessage],
  );

  // ---- documents ----
  const addDocument = useCallback((d: ExtractedDoc) => setDocs((prev) => [...prev.filter((x) => x.name !== d.name), d].slice(-3)), []);
  const removeDocument = useCallback((name: string) => setDocs((prev) => prev.filter((d) => d.name !== name)), []);

  // ---- lessons ----
  const localProgress = () => readLocal<Record<string, number[]>>(GUEST_LESSONS_KEY, {});
  const startLesson = useCallback(
    async (id: string, fromStep?: number) => {
      const r = await aiApi.lesson(id);
      if (!r.ok) return r.message;
      const L = r.data.lesson;
      const done = signedIn ? (profile && profile.ok ? profile.data.lessons[id]?.doneSteps ?? [] : []) : localProgress()[id] ?? [];
      const step = fromStep ?? Math.min(done.length, L.steps - 1);
      setLesson({ id, title: L.title, steps: L.steps, step });
      setScenario('learning');
      void run({ text: fromStep === undefined && done.length ? `Продолжим урок «${L.title}» с шага ${step + 1}.` : `Начнём урок «${L.title}».`, scenario: 'learning', lesson: { id, step } });
      return null;
    },
    [run, signedIn, profile],
  );
  const lessonStepDone = useCallback(
    async () => {
      if (!lesson) return;
      if (signedIn) {
        const r = await aiApi.lessonStep(lesson.id, lesson.step, lesson.steps, true);
        if (r.ok) void refreshProfile();
      } else {
        const all = localProgress();
        all[lesson.id] = [...new Set([...(all[lesson.id] ?? []), lesson.step])];
        writeLocal(GUEST_LESSONS_KEY, all);
      }
      if (lesson.step + 1 >= lesson.steps) {
        setLesson(null);
        setScenario(undefined);
        void run({ text: 'Я прошёл все шаги урока.', scenario: 'learning', lesson: { id: lesson.id, step: lesson.steps - 1 } });
        return;
      }
      const next = { ...lesson, step: lesson.step + 1 };
      setLesson(next);
      void run({ text: 'Готово, что дальше?', scenario: 'learning', lesson: { id: next.id, step: next.step } });
    },
    [lesson, signedIn, run, refreshProfile],
  );
  const lessonStuck = useCallback(() => lesson && void run({ text: 'Не получилось. Объясни этот шаг по-другому и спроси, что я вижу на экране.', scenario: 'learning', lesson: { id: lesson.id, step: lesson.step } }), [lesson, run]);
  const lessonRepeat = useCallback(() => lesson && void run({ text: 'Повтори этот шаг ещё раз, проще.', scenario: 'learning', lesson: { id: lesson.id, step: lesson.step } }), [lesson, run]);
  const lessonFinish = useCallback(() => {
    setLesson(null);
    setScenario(undefined);
  }, []);
  const lessonProgress = useMemo(() => {
    if (signedIn && profile && profile.ok) return Object.fromEntries(Object.entries(profile.data.lessons).map(([k, v]) => [k, v.doneSteps]));
    return localProgress();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, profile, lesson]);

  useEffect(() => {
    if (!loading && persistAfterRender.current) {
      persistAfterRender.current = false;
      void persist(messages);
    }
  }, [loading, messages, persist]);

  useEffect(() => () => abortRef.current?.abort(), []);

  return {
    messages,
    loading,
    notice,
    dismissNotice: () => setNotice(null),
    send,
    stop,
    retry,
    editAndResend,
    conversations,
    activeId,
    newChat,
    openConversation,
    renameConversation,
    deleteConversation,
    clearConversations,
    settings,
    updateSettings,
    profile: profile && profile.ok ? profile.data : null,
    refreshProfile,
    docs,
    addDocument,
    removeDocument,
    scenario,
    setScenario,
    lesson,
    startLesson,
    lessonStepDone,
    lessonStuck,
    lessonRepeat,
    lessonFinish,
    lessonProgress,
    confirmProposal,
    dismissProposal,
    updateMessage,
    lastQuestion: () => lastRef.current?.text ?? '',
  };
}

export type { AnswerMode, AiSource };
