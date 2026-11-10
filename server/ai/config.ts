/**
 * Configuration of the AI assistant (Vinni AI 2.0). Everything is read from the environment on the SERVER; no key, model
 * name or limit is ever sent to a browser. Models are configuration, not code: they can be changed (or a different
 * provider selected) without touching the UI.
 *
 *   GEMINI_API_KEY            key of the provider (server only; without it the assistant answers `ai_unavailable`)
 *   AI_PROVIDER               'gemini' (default). The provider interface (provider.ts) allows others to be added.
 *   AI_MODEL_PRIMARY          default 'gemini-3.8-flash'
 *   AI_MODEL_FALLBACK         default 'gemini-3.1-flash-lite' (a second model tried when the first fails; '' = none)
 *   AI_REQUEST_TIMEOUT_MS     one model request, default 45000
 *   AI_RETRIES                extra attempts on the primary model for a transient failure, default 1
 *   AI_THINKING_LEVEL         'low' (default) | 'medium' | 'high' | 'off' — sent to the primary model only
 *   AI_MAX_OUTPUT_TOKENS      default 1200 (1800 for «подробно»)
 *   AI_MAX_TOOL_ROUNDS        how many times the model may call tools in one answer, default 4
 *   AI_WEB_SEARCH             'on' (default) | 'off' — the internet search tool
 *   AI_DAILY_TOKEN_BUDGET     tokens per day for the whole service, default 2 000 000 (0 = unlimited)
 *   AI_USER_DAILY_TOKEN_BUDGET tokens per day per signed-in person, default 150 000
 *   AI_PRICE_INPUT_PER_MTOK / AI_PRICE_OUTPUT_PER_MTOK   price per million tokens (optional; only for the cost estimate)
 */
export interface AiConfig {
  provider: string;
  apiKey: string | null;
  baseUrl: string | null;
  primaryModel: string;
  fallbackModel: string | null;
  requestTimeoutMs: number;
  retries: number;
  thinkingLevel: 'low' | 'medium' | 'high' | null;
  maxOutputTokens: number;
  maxToolRounds: number;
  webSearch: boolean;
  dailyTokenBudget: number;
  userDailyTokenBudget: number;
  priceInputPerMtok: number | null;
  priceOutputPerMtok: number | null;
}

function intEnv(env: NodeJS.ProcessEnv, name: string, fallback: number, min = 0): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= min ? n : fallback;
}
function priceEnv(env: NodeJS.ProcessEnv, name: string): number | null {
  const n = parseFloat(env[name] || '');
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function loadAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig {
  const key = (env.GEMINI_API_KEY || '').trim();
  const primary = (env.AI_MODEL_PRIMARY || '').trim() || 'gemini-3.8-flash';
  const fallbackRaw = env.AI_MODEL_FALLBACK === undefined ? 'gemini-3.1-flash-lite' : env.AI_MODEL_FALLBACK.trim();
  return {
    provider: (env.AI_PROVIDER || 'gemini').trim().toLowerCase(),
    apiKey: key || null,
    baseUrl: (env.GEMINI_API_BASE_URL || '').trim() || null,
    primaryModel: primary,
    fallbackModel: fallbackRaw && fallbackRaw !== primary ? fallbackRaw : null,
    requestTimeoutMs: intEnv(env, 'AI_REQUEST_TIMEOUT_MS', 45_000, 500),
    retries: intEnv(env, 'AI_RETRIES', 1, 0),
    thinkingLevel: ((): 'low' | 'medium' | 'high' | null => {
      const v = (env.AI_THINKING_LEVEL || 'low').toLowerCase();
      return v === 'off' ? null : v === 'medium' || v === 'high' ? v : 'low';
    })(),
    maxOutputTokens: intEnv(env, 'AI_MAX_OUTPUT_TOKENS', 1200, 128),
    maxToolRounds: intEnv(env, 'AI_MAX_TOOL_ROUNDS', 4, 0),
    webSearch: (env.AI_WEB_SEARCH || 'on').toLowerCase() !== 'off',
    dailyTokenBudget: intEnv(env, 'AI_DAILY_TOKEN_BUDGET', 2_000_000, 0),
    userDailyTokenBudget: intEnv(env, 'AI_USER_DAILY_TOKEN_BUDGET', 150_000, 0),
    priceInputPerMtok: priceEnv(env, 'AI_PRICE_INPUT_PER_MTOK'),
    priceOutputPerMtok: priceEnv(env, 'AI_PRICE_OUTPUT_PER_MTOK'),
  };
}
