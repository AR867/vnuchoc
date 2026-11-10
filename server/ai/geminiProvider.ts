import { FunctionCallingConfigMode, GoogleGenAI, ThinkingLevel } from '@google/genai';
import { AiProviderError, type AiEvent, type AiProvider, type AiRequest, type AiSource } from './provider.ts';
import type { AiConfig } from './config.ts';

/**
 * Gemini implementation of AiProvider (official @google/genai SDK).
 *
 * - The key lives only here, on the server. It travels in a header to the provider and never into a message, a log
 *   line or an error text: every SDK error is turned into an AiProviderError with a fixed, key-free message.
 * - Timeout is an IDLE timeout: the request may run long as long as the model keeps producing; silence for
 *   `requestTimeoutMs` aborts it.
 */
export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function classifySdkError(err: any, aborted: 'user' | 'timeout' | null): AiProviderError {
  if (aborted === 'user') return new AiProviderError('aborted', 'Запрос отменён.', false);
  if (aborted === 'timeout') return new AiProviderError('timeout', 'Модель не ответила вовремя.', true);
  const status = Number(err?.status ?? err?.statusCode ?? err?.code) || 0;
  const msg = String(err?.message ?? '').toLowerCase();
  if (status === 401 || status === 403 || msg.includes('api key') || msg.includes('unauthenticated') || msg.includes('permission_denied')) {
    return new AiProviderError('auth', 'Провайдер отклонил ключ доступа.', false, status);
  }
  if (status === 429 || msg.includes('resource_exhausted') || msg.includes('quota')) {
    return new AiProviderError('quota', 'Исчерпан лимит запросов к модели.', true, 429);
  }
  if (status === 400 && (msg.includes('safety') || msg.includes('blocked'))) {
    return new AiProviderError('blocked', 'Модель отказалась отвечать на этот запрос.', false, 400);
  }
  if (status >= 400 && status < 500) return new AiProviderError('bad_request', 'Провайдер не принял запрос.', false, status);
  if (status >= 500) return new AiProviderError('server', 'Сервер модели временно недоступен.', true, status);
  if (err?.name === 'AbortError') return new AiProviderError('timeout', 'Модель не ответила вовремя.', true);
  if (msg.includes('fetch failed') || msg.includes('econn') || msg.includes('enotfound') || msg.includes('network') || msg.includes('socket') || msg.includes('terminated')) {
    return new AiProviderError('network', 'Нет соединения с сервером модели.', true);
  }
  return new AiProviderError('server', 'Неожиданная ошибка при обращении к модели.', true);
}

export class GeminiProvider implements AiProvider {
  readonly name = 'gemini';
  private cfg: AiConfig;
  private client: GoogleGenAI | null;

  constructor(cfg: AiConfig) {
    this.cfg = cfg;
    this.client = cfg.apiKey
      ? new GoogleGenAI({
          apiKey: cfg.apiKey,
          httpOptions: {
            // GEMINI_API_BASE_URL: a staging / test double of the endpoint. Never set it in production (server.ts refuses).
            ...(cfg.baseUrl ? { baseUrl: cfg.baseUrl } : {}),
            headers: { 'User-Agent': 'vnuchok-assistant' },
          },
        })
      : null;
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  async *stream(req: AiRequest): AsyncGenerator<AiEvent> {
    if (!this.client) throw new AiProviderError('not_configured', 'Ключ провайдера не задан.', false);
    const ctl = new AbortController();
    let aborted: 'user' | 'timeout' | null = null;
    let timer: NodeJS.Timeout | null = null;
    const arm = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        aborted = 'timeout';
        ctl.abort();
      }, this.cfg.requestTimeoutMs);
    };
    const onUserAbort = () => {
      aborted = 'user';
      ctl.abort();
    };
    if (req.signal) {
      if (req.signal.aborted) onUserAbort();
      else req.signal.addEventListener('abort', onUserAbort, { once: true });
    }
    arm();

    const tools: any[] = [];
    if (req.webSearch) tools.push({ googleSearch: {} });
    else if (req.tools?.length) tools.push({ functionDeclarations: req.tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) });

    const level =
      this.cfg.thinkingLevel && req.model === this.cfg.primaryModel
        ? { low: ThinkingLevel.LOW, medium: ThinkingLevel.MEDIUM, high: ThinkingLevel.HIGH }[this.cfg.thinkingLevel]
        : undefined;

    try {
      const resp = await this.client.models.generateContentStream({
        model: req.model,
        contents: req.contents as any,
        config: {
          systemInstruction: req.system,
          maxOutputTokens: req.maxOutputTokens,
          ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
          ...(tools.length ? { tools } : {}),
          ...(req.toolsDisabled && tools.length ? { toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.NONE } } } : {}),
          ...(level ? { thinkingConfig: { thinkingLevel: level } } : {}),
          abortSignal: ctl.signal,
        },
      });
      const seen = new Map<string, AiSource>();
      const queries = new Set<string>();
      let usage: { i: number; o: number } | null = null;
      let finish = 'STOP';
      for await (const chunk of resp) {
        arm();
        const cand = chunk.candidates?.[0];
        for (const part of cand?.content?.parts ?? []) {
          if ((part as any).thought) continue; // never forward the model's reasoning
          if (typeof part.text === 'string' && part.text) yield { type: 'text', text: part.text };
          if (part.functionCall?.name) yield { type: 'tool_call', name: part.functionCall.name, args: (part.functionCall.args as Record<string, unknown>) ?? {} };
        }
        const gm = cand?.groundingMetadata;
        for (const q of gm?.webSearchQueries ?? []) queries.add(q);
        for (const c of gm?.groundingChunks ?? []) {
          const uri = c.web?.uri;
          if (uri && !seen.has(uri)) seen.set(uri, { url: uri, title: (c.web?.title || c.web?.domain || domainOf(uri)).slice(0, 200), domain: c.web?.domain || domainOf(uri) });
        }
        if (chunk.usageMetadata) {
          usage = { i: chunk.usageMetadata.promptTokenCount ?? 0, o: (chunk.usageMetadata.candidatesTokenCount ?? 0) + (chunk.usageMetadata.thoughtsTokenCount ?? 0) };
        }
        if (cand?.finishReason) finish = String(cand.finishReason);
      }
      if (seen.size || queries.size) yield { type: 'grounding', sources: [...seen.values()], queries: [...queries] };
      if (usage) yield { type: 'usage', inputTokens: usage.i, outputTokens: usage.o };
      if (/SAFETY|PROHIBITED|BLOCKLIST|RECITATION|SPII/i.test(finish)) throw new AiProviderError('blocked', 'Модель отказалась отвечать на этот запрос.', false);
      yield { type: 'finish', reason: finish };
    } catch (err) {
      if (err instanceof AiProviderError) throw err;
      throw classifySdkError(err, aborted);
    } finally {
      if (timer) clearTimeout(timer);
      req.signal?.removeEventListener('abort', onUserAbort);
    }
  }
}
