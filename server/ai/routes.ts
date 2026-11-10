import type { Express, Request, Response, NextFunction } from 'express';
import { parseChatBody } from './input.ts';
import { detectEmergency } from '../assistantSafety.ts';
import { runTurn, ERROR_TEXT, type KnowledgeHit, type OrchestratorDeps, type TurnEvent, type TurnInput } from './orchestrator.ts';
import { openSse } from './sse.ts';
import type { ToolRegistry } from './tools.ts';
import type { AiConfig } from './config.ts';
import type { AiProvider } from './provider.ts';
import type { UsageTracker } from './usage.ts';

/**
 * HTTP surface of the assistant.
 *   POST /api/ai/chat   server-sent events (delta / status / sources / action / proposal / final / error / done)
 *   POST /api/chat      the same turn collected into one JSON answer (kept for older cached app versions and simple clients)
 *   POST /api/ai/confirm  the person confirms an action the assistant proposed (signed single-use token, signed-in only)
 *   GET  /api/ai/status   is the assistant available (no internals)
 */
export interface AiRouteDeps {
  app: Express;
  cfg: AiConfig;
  provider: AiProvider;
  registry: ToolRegistry;
  usage: UsageTracker;
  getUserId(req: Request): Promise<string | null>;
  clientIp(req: Request): string;
  sanitize(text: string, max: number): string;
  knowledge(message: string): KnowledgeHit;
  checkRate(key: string): { allowed: boolean; budgetExhausted?: boolean };
  recordCall(key: string): void;
  rateLimit(key: string, max: number, windowMs: number): boolean;
  scamHints?(text: string): string;
  lessonContext?(id: string, step: number): string;
  /** facts the person allowed to be remembered, when memory is on for them */
  loadMemory?(userId: string): Promise<string[]>;
  /** the saved on/off choice of web search for this person (default on) */
  loadWebSearchPref?(userId: string): Promise<boolean>;
  log(line: Record<string, unknown>): void;
}

const ah = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res, next).catch(next);
};

export const STATUS_FOR_CODE: Record<string, number> = {
  ai_unavailable: 503,
  rate_limited: 429,
  budget_exhausted: 429,
  timeout: 504,
  quota: 503,
  blocked: 422,
  network: 503,
  aborted: 499,
  server: 502,
};

/** At most this many answers are generated at once on one server: a flood of slow requests cannot exhaust it. */
export const MAX_CONCURRENT_TURNS = Number(process.env.AI_MAX_CONCURRENT_TURNS) > 0 ? Number(process.env.AI_MAX_CONCURRENT_TURNS) : 40;
let activeTurns = 0;

export function mountAiRoutes(d: AiRouteDeps): { orchestrator: OrchestratorDeps } {
  const orchestrator: OrchestratorDeps = {
    provider: d.provider,
    cfg: d.cfg,
    registry: d.registry,
    usage: d.usage,
    checkRate: d.checkRate,
    recordCall: d.recordCall,
    knowledge: d.knowledge,
    log: (l) => d.log(l),
  };

  async function prepare(req: Request, res: Response): Promise<{ input: TurnInput; abort: AbortController } | null> {
    const parsed = parseChatBody(req.body, d.sanitize);
    if (!parsed.ok) {
      res.status(parsed.status).json({ error: parsed.error, message: parsed.message });
      return null;
    }
    const v = parsed.value;
    const userId = await d.getUserId(req);
    const abort = new AbortController();
    // The person pressed «Стоп» or closed the page: stop paying for the answer.
    res.on('close', () => {
      if (!res.writableFinished) abort.abort();
    });
    let memory: string[] | undefined;
    if (userId && v.useMemory && d.loadMemory) {
      try {
        memory = await d.loadMemory(userId);
      } catch {
        memory = undefined; // memory trouble never blocks an answer; the person is not told something false about it
      }
    }
    let webPref = true;
    if (userId && d.loadWebSearchPref) {
      try {
        webPref = await d.loadWebSearchPref(userId);
      } catch {
        webPref = true;
      }
    }
    const extraKnowledge = v.lesson && d.lessonContext ? d.lessonContext(v.lesson.id, v.lesson.step) : v.scenario === 'scam_check' && d.scamHints ? d.scamHints(v.message) : undefined;
    return {
      abort,
      input: {
        userId,
        rateKey: userId ? `u:${userId}` : `ip:${d.clientIp(req)}`,
        message: v.message,
        history: v.history,
        mode: v.mode,
        voice: v.voice,
        scenario: v.scenario,
        image: v.image,
        documents: v.documents,
        memory,
        webSearch: v.webSearch && webPref,
        extraKnowledge,
        signal: abort.signal,
      },
    };
  }

  d.app.post('/api/ai/chat', ah(async (req, res) => {
    const p = await prepare(req, res);
    if (!p) return;
    const sse = openSse(res);
    const emergencyFirst = detectEmergency(p.input.message); // an emergency is answered even when the server is busy
    if (!emergencyFirst && activeTurns >= MAX_CONCURRENT_TURNS) {
      sse.send({ type: 'error', code: 'rate_limited', message: 'Сейчас у Винни много вопросов. Подождите минуту и нажмите «Повторить».', retryable: true });
      return sse.close();
    }
    activeTurns++;
    try {
      for await (const ev of runTurn(orchestrator, p.input)) sse.send(ev);
    } catch (e) {
      d.log({ ev: 'turn_crashed' });
      sse.send({ type: 'error', code: 'server', message: ERROR_TEXT.server, retryable: true });
    } finally {
      activeTurns--;
      sse.close();
    }
  }));

  // Legacy JSON endpoint: same engine, one answer.
  d.app.post('/api/chat', ah(async (req, res) => {
    const p = await prepare(req, res);
    if (!p) return;
    let final: Extract<TurnEvent, { type: 'final' }> | null = null;
    let failure: Extract<TurnEvent, { type: 'error' }> | null = null;
    if (!detectEmergency(p.input.message) && activeTurns >= MAX_CONCURRENT_TURNS) {
      return res.status(429).json({ error: 'rate_limited', message: 'Сейчас у Винни много вопросов. Подождите минуту и повторите.', retryable: true });
    }
    activeTurns++;
    try {
      for await (const ev of runTurn(orchestrator, p.input)) {
        if (ev.type === 'final') final = ev;
        else if (ev.type === 'error') failure = ev;
      }
    } finally {
      activeTurns--;
    }
    if (final) {
      return res.json({
        answer: final.answer,
        relatedInstructions: final.related,
        quickPhones: final.quickPhones,
        followUpQuestions: final.followUps,
        sources: final.sources,
        source: final.source === 'safety' ? 'safety' : final.provider === 'gemini' ? 'gemini' : 'ai',
        ...(final.safety ? { safety: final.safety } : {}),
      });
    }
    const f = failure ?? { code: 'server' as const, message: ERROR_TEXT.server, retryable: true };
    return res.status(STATUS_FOR_CODE[f.code] ?? 502).json({
      error: f.code,
      message: f.message,
      retryable: f.retryable,
      relatedInstructions: (failure as any)?.related ?? [],
    });
  }));

  d.app.post('/api/ai/confirm', ah(async (req, res) => {
    const userId = await d.getUserId(req);
    if (!userId) return res.status(401).json({ error: 'unauthorized', message: 'Войдите в аккаунт, чтобы подтвердить действие.' });
    if (!d.rateLimit(`ai-confirm:${userId}`, 30, 60_000)) return res.status(429).json({ error: 'rate_limited', message: 'Слишком много подтверждений. Подождите минуту.' });
    const r = await d.registry.applyConfirmed(req.body?.token, userId, Date.now());
    return res.status(r.ok ? 200 : r.code === 'not_yours' ? 403 : 400).json(r);
  }));

  d.app.get('/api/ai/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ available: d.provider.isConfigured(), webSearch: d.provider.isConfigured() && d.cfg.webSearch });
  });

  return { orchestrator };
}
