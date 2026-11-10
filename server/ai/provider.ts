/**
 * Provider abstraction of the assistant. The orchestrator (orchestrator.ts) talks only to this interface, so a second
 * provider (another cloud model, a local one) is one new file that implements `AiProvider`; no UI or route changes.
 */
export interface AiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
  functionCall?: { name: string; args: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
}
export interface AiMessage {
  role: 'user' | 'model';
  parts: AiPart[];
}
export interface AiToolDeclaration {
  name: string;
  description: string;
  /** JSON-schema subset: type/properties/required/enum/items/description */
  parameters: Record<string, unknown>;
}
export interface AiSource {
  url: string;
  title: string;
  domain: string;
}
export interface AiRequest {
  model: string;
  system: string;
  contents: AiMessage[];
  tools?: AiToolDeclaration[];
  /** tools stay declared (the history may contain tool calls) but the model may not call any more */
  toolsDisabled?: boolean;
  /** ask the provider to use ITS OWN web search (grounding). Used only by the search tool's isolated sub-call. */
  webSearch?: boolean;
  maxOutputTokens: number;
  temperature?: number;
  signal?: AbortSignal;
}
export type AiEvent =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; name: string; args: Record<string, unknown> }
  | { type: 'grounding'; sources: AiSource[]; queries: string[] }
  | { type: 'usage'; inputTokens: number; outputTokens: number }
  | { type: 'finish'; reason: string };

export type AiErrorCode =
  | 'not_configured' // no key / unknown provider
  | 'auth' // the provider rejected the key
  | 'quota' // provider quota / rate limit
  | 'network' // cannot reach the provider
  | 'timeout'
  | 'aborted' // cancelled by the person (stop button / closed page)
  | 'blocked' // the provider's own safety system refused
  | 'bad_request'
  | 'server';

export class AiProviderError extends Error {
  code: AiErrorCode;
  retryable: boolean;
  status: number;
  constructor(code: AiErrorCode, message: string, retryable: boolean, status = 0) {
    super(message);
    this.name = 'AiProviderError';
    this.code = code;
    this.retryable = retryable;
    this.status = status;
  }
}

export interface AiProvider {
  readonly name: string;
  isConfigured(): boolean;
  /** One model request as a stream of events. Throws AiProviderError (never a raw SDK error, never with a key in it). */
  stream(req: AiRequest): AsyncGenerator<AiEvent>;
}
