import { AiProviderError, type AiEvent, type AiProvider, type AiRequest } from './provider.ts';
import type { AiConfig } from './config.ts';

/**
 * One model call with the resilience policy of the assistant:
 *   primary model (+ `retries` extra tries for a transient failure) → fallback model → AiProviderError.
 * A retry or a switch happens only while NOTHING has been delivered to the person yet. Once text or a tool call
 * was yielded, a failure is thrown as it is: re-sending would duplicate or contradict what was already shown.
 * The fallback is a second MODEL of the same provider — never canned text (the assistant does not pretend).
 */
export interface RunInfo {
  model: string;
  attempts: number;
  usedFallback: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function* runModel(
  provider: AiProvider,
  cfg: AiConfig,
  req: Omit<AiRequest, 'model'>,
  info: RunInfo,
): AsyncGenerator<AiEvent> {
  const plan: Array<{ model: string; fallback: boolean }> = [];
  for (let i = 0; i <= cfg.retries; i++) plan.push({ model: cfg.primaryModel, fallback: false });
  if (cfg.fallbackModel) plan.push({ model: cfg.fallbackModel, fallback: true });

  let last: AiProviderError | null = null;
  for (let i = 0; i < plan.length; i++) {
    const step = plan[i];
    if (req.signal?.aborted) throw new AiProviderError('aborted', 'Запрос отменён.', false);
    info.model = step.model;
    info.attempts++;
    info.usedFallback = step.fallback;
    let delivered = false;
    try {
      for await (const ev of provider.stream({ ...req, model: step.model })) {
        if (ev.type === 'text' || ev.type === 'tool_call') delivered = true;
        yield ev;
      }
      return;
    } catch (err) {
      const e = err instanceof AiProviderError ? err : new AiProviderError('server', 'Неожиданная ошибка при обращении к модели.', true);
      if (delivered || !e.retryable || e.code === 'aborted') throw e;
      last = e;
      // Authentication and bad requests do not get better on another model; quota / network / 5xx / timeout might.
      if (i < plan.length - 1) await sleep(Math.min(200 * (i + 1), 600));
    }
  }
  throw last ?? new AiProviderError('server', 'Модель недоступна.', true);
}
