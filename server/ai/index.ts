import crypto from 'node:crypto';
import { loadAiConfig, type AiConfig } from './config.ts';
import { GeminiProvider } from './geminiProvider.ts';
import type { AiProvider } from './provider.ts';
import { UsageTracker } from './usage.ts';
import { ConfirmationService, ToolRegistry, buildTools, type ToolServices } from './tools.ts';
import { baseToolServices } from './services.ts';

/** Builds the assistant's parts from the environment. The only place that decides which provider is used. */
export interface Assistant {
  cfg: AiConfig;
  provider: AiProvider;
  usage: UsageTracker;
  registry: ToolRegistry;
}

export function createAssistant(opts: {
  env?: NodeJS.ProcessEnv;
  sessionSecret: string | null;
  services?: Partial<ToolServices>;
  log: (line: Record<string, unknown>) => void;
  provider?: AiProvider;
}): Assistant {
  const cfg = loadAiConfig(opts.env ?? process.env);
  let provider: AiProvider;
  if (opts.provider) provider = opts.provider;
  else if (cfg.provider === 'gemini') provider = new GeminiProvider(cfg);
  else {
    // An unknown provider name must not silently become Gemini.
    provider = { name: cfg.provider, isConfigured: () => false, stream: async function* () { throw new Error('unknown provider'); } };
    opts.log({ ev: 'unknown_provider', provider: cfg.provider });
  }
  const services: ToolServices = { ...baseToolServices, ...opts.services } as ToolServices;
  const secret = opts.sessionSecret ?? crypto.randomBytes(32).toString('hex'); // without SESSION_SECRET: tokens last until restart
  const registry = new ToolRegistry(buildTools(services, { webSearch: cfg.webSearch }), new ConfirmationService(secret), (e) => opts.log({ ev: 'tool', ...e }));
  return { cfg, provider, usage: new UsageTracker(cfg), registry };
}
