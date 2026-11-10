import crypto from 'node:crypto';
import { detectEmergency, emergencyReply, guardAnswer } from '../assistantSafety.ts';
import { looksLikeHealthQuestion } from '../../src/utils/healthSafety.ts';
import type { VinniDetailMode } from '../../src/utils/ecosystem6.ts';
import { AiProviderError, type AiMessage, type AiPart, type AiProvider, type AiSource } from './provider.ts';
import type { AiConfig } from './config.ts';
import { runModel, type RunInfo } from './modelRunner.ts';
import { buildContents } from './context.ts';
import { composeSystemPrompt, untrustedBlock, type Scenario } from './prompt.ts';
import type { ClientAction, Proposal, ToolRegistry } from './tools.ts';
import type { UsageTracker } from './usage.ts';

/**
 * One assistant turn: safety → limits → context → model (with tools, in rounds) → checked answer.
 *
 * It yields a stream of TurnEvents. The HTTP layer turns them into server-sent events (/api/ai/chat) or collects them
 * into one JSON (/api/chat). The order of the first steps is a contract with the tests:
 *   1. an emergency is answered with the fixed 112/103 text BEFORE anything else — no model, no limit, no budget;
 *   2. rate limits and budgets;
 *   3. if the provider is not available the person gets an honest error — never a canned reply dressed up as AI.
 */
export interface RelatedInstruction {
  id: string;
  title: string;
  serviceName?: string;
  icon?: string;
}
export interface KnowledgeHit {
  related: RelatedInstruction[];
  quickPhones: Array<{ name: string; number: string; badge?: string }>;
  followUps: string[];
  context: string;
}

export interface TurnInput {
  userId: string | null;
  rateKey: string;
  message: string;
  history: unknown;
  mode: VinniDetailMode;
  voice: boolean;
  scenario?: Scenario;
  image?: { mimeType: string; data: string } | null;
  documents?: Array<{ name: string; text: string; kind: 'document' | 'ocr' }>;
  memory?: string[];
  webSearch: boolean;
  /** extra trusted text added to the knowledge block (e.g. rule-based scam signals, the lesson being taught) */
  extraKnowledge?: string;
  signal?: AbortSignal;
}

export type TurnEvent =
  | { type: 'status'; phase: 'thinking' | 'searching' | 'reading' | 'tool'; label: string }
  | { type: 'delta'; text: string }
  | { type: 'sources'; sources: AiSource[] }
  | { type: 'action'; action: ClientAction }
  | { type: 'proposal'; proposal: Proposal }
  | {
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
  | { type: 'error'; code: AiTurnErrorCode; message: string; retryable: boolean; related?: RelatedInstruction[]; partial?: boolean }
  | { type: 'done'; usage: { inputTokens: number; outputTokens: number }; model?: string; toolCalls: number; ms: number };

export type AiTurnErrorCode = 'ai_unavailable' | 'rate_limited' | 'budget_exhausted' | 'timeout' | 'quota' | 'blocked' | 'network' | 'aborted' | 'server';

export const ERROR_TEXT: Record<AiTurnErrorCode, string> = {
  ai_unavailable: 'Умный помощник сейчас недоступен. Это не ошибка вашего телефона. Подождите немного и спросите снова — а пока можно открыть готовые инструкции в приложении.',
  rate_limited: 'Слишком много вопросов за минуту. Подождите немного и спросите снова.',
  budget_exhausted: 'На сегодня лимит вопросов к помощнику исчерпан. Попробуйте завтра — готовые инструкции в приложении работают всегда.',
  timeout: 'Помощник слишком долго не отвечал. Нажмите «Повторить».',
  quota: 'Сервис помощника сейчас перегружен. Подождите минуту и нажмите «Повторить».',
  blocked: 'На этот запрос я не могу ответить. Попробуйте спросить иначе.',
  network: 'Нет связи с сервисом помощника. Нажмите «Повторить» чуть позже.',
  aborted: 'Ответ остановлен.',
  server: 'Помощник сейчас не смог ответить. Нажмите «Повторить».',
};

export function mapProviderError(e: AiProviderError): AiTurnErrorCode {
  switch (e.code) {
    case 'not_configured':
    case 'auth':
      return 'ai_unavailable';
    case 'quota':
      return 'quota';
    case 'timeout':
      return 'timeout';
    case 'blocked':
      return 'blocked';
    case 'network':
      return 'network';
    case 'aborted':
      return 'aborted';
    default:
      return 'server';
  }
}

export interface OrchestratorDeps {
  provider: AiProvider;
  cfg: AiConfig;
  registry: ToolRegistry;
  usage: UsageTracker;
  /** per-minute / per-day request limiter keyed by person or address */
  checkRate(key: string): { allowed: boolean; budgetExhausted?: boolean };
  /** one model-backed turn is about to start (daily call counters) */
  recordCall?(key: string): void;
  knowledge(message: string): KnowledgeHit;
  log(line: Record<string, unknown>): void;
  now?(): number;
}

const MAX_SOURCES = 10;
const TOOL_STATUS: Record<string, { phase: 'searching' | 'reading' | 'tool'; label: string }> = {
  search_web: { phase: 'searching', label: 'Ищу в интернете…' },
  read_page: { phase: 'reading', label: 'Читаю страницу…' },
};

export async function* runTurn(deps: OrchestratorDeps, input: TurnInput): AsyncGenerator<TurnEvent> {
  const { cfg } = deps;
  const now = deps.now?.() ?? Date.now();
  const t0 = Date.now();
  const turnId = crypto.randomBytes(6).toString('hex');

  // 1. Emergency: fixed answer first. No model, no limits, no budget.
  const emergency = detectEmergency(input.message);
  if (emergency) {
    const fixed = emergencyReply(emergency);
    deps.log({ ev: 'emergency_answer', kind: emergency });
    yield { type: 'delta', text: fixed.answer };
    yield {
      type: 'final',
      answer: fixed.answer,
      source: 'safety',
      sources: [],
      related: [],
      quickPhones: fixed.quickPhones,
      followUps: [],
      safety: { level: 'emergency', kind: emergency },
      context: { memoryItems: 0, documents: 0, web: false, knowledge: false },
    };
    yield { type: 'done', usage: { inputTokens: 0, outputTokens: 0 }, toolCalls: 0, ms: Date.now() - t0 };
    return;
  }

  const knowledge = deps.knowledge(input.message);

  // 2. Limits.
  const rate = deps.checkRate(input.rateKey);
  if (!rate.allowed) {
    yield { type: 'error', code: 'rate_limited', message: ERROR_TEXT.rate_limited, retryable: true };
    return;
  }
  const budget = deps.usage.check(input.rateKey, now);
  if (!budget.ok || rate.budgetExhausted) {
    yield { type: 'error', code: 'budget_exhausted', message: ERROR_TEXT.budget_exhausted, retryable: false, related: knowledge.related };
    return;
  }

  // 3. Is there a provider at all?
  if (!deps.provider.isConfigured()) {
    deps.log({ ev: 'ai_unavailable', why: 'not_configured' });
    yield { type: 'error', code: 'ai_unavailable', message: ERROR_TEXT.ai_unavailable, retryable: true, related: knowledge.related };
    return;
  }

  deps.recordCall?.(input.rateKey);

  // 4. Context.
  const history = input.history;
  const historyText = Array.isArray(history) ? history.map((h: any) => (typeof h?.content === 'string' ? h.content : typeof h?.text === 'string' ? h.text : '')).join('\n').slice(-20_000) : '';
  const isHealth =
    looksLikeHealthQuestion(input.message) ||
    (Array.isArray(history) ? history.filter((h: any) => h?.role === 'user').slice(-2).some((h: any) => looksLikeHealthQuestion(String(h?.content ?? h?.text ?? ''))) : false);

  const extraParts: AiPart[] = [];
  const docs = input.documents ?? [];
  for (const d of docs) extraParts.push({ text: untrustedBlock(d.kind === 'ocr' ? 'ocr' : 'document', d.name, d.text, 30_000) });
  if (input.image?.data) extraParts.push({ inlineData: { mimeType: input.image.mimeType, data: input.image.data } });

  const { contents, omitted } = buildContents({ history, message: input.message, extraUserParts: extraParts });
  const webAllowed = input.webSearch && cfg.webSearch;
  const registry = deps.registry;
  const declarations = registry.declarations(input.userId !== null).filter((t) => webAllowed || (t.name !== 'search_web' && t.name !== 'read_page'));
  const knowledgeText = [input.extraKnowledge, knowledge.context].filter(Boolean).join('\n\n'); // the scenario's own material comes first: it must not be cut off
  const system = composeSystemPrompt({
    now: new Date(now),
    mode: input.mode,
    voice: input.voice,
    scenario: input.scenario,
    memory: input.memory,
    knowledge: knowledgeText,
    webSearchAvailable: webAllowed && declarations.some((t) => t.name === 'search_web'),
    hasToolsAvailable: declarations.length > 0,
    omittedTurns: omitted,
  });

  const maxOut = input.mode === 'detailed' ? Math.max(cfg.maxOutputTokens, 1800) : cfg.maxOutputTokens;
  const ctx = { userId: input.userId, turnId, now, signal: input.signal, readableUrls: new Set<string>() };
  for (const m of input.message.match(/https?:\/\/[^\s<>"')]+/gi) ?? []) ctx.readableUrls.add(m.replace(/[.,;:!?]+$/, ''));

  const sources = new Map<string, AiSource>();
  const addSources = (list: AiSource[]) => {
    for (const s of list) if (sources.size < MAX_SOURCES && !sources.has(s.url)) sources.set(s.url, s);
  };
  const toolFacts: string[] = [];
  let inTok = 0;
  let outTok = 0;
  let toolCalls = 0;
  let usedWeb = false;
  let answer = '';
  let finalText = '';
  const info: RunInfo = { model: cfg.primaryModel, attempts: 0, usedFallback: false };
  const convo: AiMessage[] = [...contents];

  yield { type: 'status', phase: 'thinking', label: 'Думаю…' };

  try {
    for (let round = 0; ; round++) {
      const useTools = declarations.length > 0 && round < cfg.maxToolRounds;
      let roundText = '';
      const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
      const stream = runModel(
        deps.provider,
        cfg,
        { system, contents: convo, tools: declarations.length ? declarations : undefined, toolsDisabled: !useTools, maxOutputTokens: maxOut, signal: input.signal },
        info,
      );
      for await (const ev of stream) {
        if (ev.type === 'text') {
          roundText += ev.text;
          answer += ev.text; // kept as it arrives: if the stream dies, we know a partial answer was shown
          // A health answer is checked as a whole before anybody sees it, so it is not streamed.
          if (!isHealth) yield { type: 'delta', text: ev.text };
        } else if (ev.type === 'tool_call') calls.push({ name: ev.name, args: ev.args });
        else if (ev.type === 'grounding') addSources(ev.sources);
        else if (ev.type === 'usage') {
          inTok += ev.inputTokens;
          outTok += ev.outputTokens;
        }
      }
      // On the last round no tool may be called: whatever a misbehaving model still asks for is ignored, so the loop always ends.
      if (calls.length === 0 || !useTools) {
        finalText = roundText;
        break;
      }

      // The model asked for tools: run them, hand the results back, ask again.
      const modelParts: AiPart[] = [];
      if (roundText) modelParts.push({ text: roundText });
      for (const c of calls) modelParts.push({ functionCall: { name: c.name, args: c.args } });
      convo.push({ role: 'model', parts: modelParts });

      const responseParts: AiPart[] = [];
      for (const c of calls) {
        const st = TOOL_STATUS[c.name];
        yield { type: 'status', phase: st?.phase ?? 'tool', label: st?.label ?? 'Выполняю действие…' };
        const out = await registry.execute(c.name, c.args, ctx, toolCalls);
        toolCalls++;
        let response: Record<string, unknown>;
        if (out.status === 'ok') {
          response = { status: 'ok', ...out.data };
          if (out.sources?.length) {
            addSources(out.sources);
            yield { type: 'sources', sources: [...sources.values()] };
          }
          if (c.name === 'search_web' || c.name === 'read_page') usedWeb = true;
          if (out.usage) {
            inTok += out.usage.input;
            outTok += out.usage.output;
          }
          if (out.untrustedText) {
            toolFacts.push(out.untrustedText.text);
            response.content = untrustedBlock(out.untrustedText.kind, out.untrustedText.label, out.untrustedText.text, 14_000);
          }
          if (out.action) {
            yield { type: 'action', action: out.action };
            response.note = 'Человеку показана кнопка. Действие произойдёт, только если он сам нажмёт её.';
          }
          toolFacts.push(JSON.stringify(out.data));
        } else if (out.status === 'needs_confirmation') {
          response = { status: 'needs_confirmation', ...out.data };
          yield { type: 'proposal', proposal: out.proposal };
        } else {
          response = { status: 'error', code: out.code, message: out.message };
        }
        responseParts.push({ functionResponse: { name: c.name, response } });
      }
      convo.push({ role: 'user', parts: responseParts });
    }
  } catch (e) {
    const err = e instanceof AiProviderError ? e : new AiProviderError('server', 'Неожиданная ошибка при обращении к модели.', true);
    const code = mapProviderError(err);
    deps.usage.record(input.rateKey, { input: inTok, output: outTok, fallback: info.usedFallback, error: err.code !== 'aborted', tools: toolCalls }, now);
    deps.log({ ev: 'provider_error', code: err.code, model: info.model, attempts: info.attempts, partial: answer.length > 0 });
    yield {
      type: 'error',
      code,
      message: ERROR_TEXT[code],
      retryable: err.code !== 'blocked',
      partial: answer.length > 0,
      related: code === 'ai_unavailable' ? knowledge.related : undefined,
    };
    return;
  }

  answer = (finalText || answer).trim();
  if (!answer) {
    deps.usage.record(input.rateKey, { input: inTok, output: outTok, fallback: info.usedFallback, error: true, tools: toolCalls }, now);
    yield { type: 'error', code: 'server', message: 'Помощник не смог составить ответ. Нажмите «Повторить» или перефразируйте вопрос.', retryable: true };
    return;
  }

  // 5. The checked answer: health wording, invented links and phone numbers.
  const known = [input.message, historyText, knowledgeText, JSON.stringify(knowledge.quickPhones), ...docs.map((d) => d.text.slice(0, 30_000)), ...toolFacts, ...[...sources.keys()]].join('\n');
  const g = guardAnswer(answer, { isHealth, known });
  if (g.replaced || g.linksRemoved || g.phonesRemoved) {
    deps.log({ ev: 'answer_changed', replaced: g.replaced, violations: g.violations, links: g.linksRemoved, phones: g.phonesRemoved });
  }
  deps.usage.record(
    input.rateKey,
    { input: inTok, output: outTok, fallback: info.usedFallback, searches: usedWeb ? 1 : 0, tools: toolCalls },
    now,
  );
  const finalSources = g.replaced ? [] : [...sources.values()];
  yield {
    type: 'final',
    answer: g.answer,
    source: g.replaced ? 'safety' : 'ai',
    provider: deps.provider.name,
    model: info.model,
    sources: finalSources,
    related: g.replaced ? [] : knowledge.related,
    quickPhones: g.quickPhones ?? knowledge.quickPhones,
    followUps: g.replaced ? [] : knowledge.followUps,
    ...(isHealth ? { safety: { level: 'health' as const, replaced: g.replaced } } : {}),
    context: { memoryItems: input.memory?.length ?? 0, documents: docs.length + (input.image?.data ? 1 : 0), web: usedWeb, knowledge: Boolean(knowledgeText.trim()) },
  };
  yield { type: 'done', usage: { inputTokens: inTok, outputTokens: outTok }, model: info.model, toolCalls, ms: Date.now() - t0 };
}
