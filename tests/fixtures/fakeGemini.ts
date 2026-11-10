/**
 * A test double of the Gemini REST endpoint (synthetic, no network).
 *
 * It speaks the protocol the official SDK uses — `POST /v1beta/models/<model>:generateContent` and
 * `:streamGenerateContent?alt=sse` — so the real provider code, the real SDK and the real HTTP stack are exercised;
 * only the model's *answers* are scripted by the test. Everything it received is kept in `requests`, so tests can
 * assert what was (and what was never) sent to the model: system instruction, history, memory, documents, tools.
 *
 * This proves the plumbing — it does NOT prove the quality of answers of a real model. See the AI report.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeFunctionCall {
  name: string;
  args: Record<string, unknown>;
}

export interface FakeScript {
  /** HTTP status; anything but 200 returns a Gemini-style error body. */
  status?: number;
  /** Text delivered in streaming chunks (in order). */
  chunks?: string[];
  /** Single text (split in two chunks when streaming). */
  text?: string;
  functionCalls?: FakeFunctionCall[];
  /** Web results attached as grounding metadata (what the googleSearch tool returns). */
  grounding?: { queries?: string[]; sources: Array<{ uri: string; title: string }> };
  usage?: { prompt: number; output: number };
  /** Wait before answering (ms) — timeouts and cancellation. */
  delayMs?: number;
  /** Pause between streamed chunks (ms) — a slow stream the person can stop. */
  chunkDelayMs?: number;
  /** Deliver the chunks, then break the connection (a stream that dies halfway). */
  dieAfterChunks?: boolean;
  /** Never finish the response (hangs until the client gives up). */
  hang?: boolean;
  finishReason?: string;
}

export interface FakeRequest {
  model: string;
  stream: boolean;
  body: any;
  /** true when the request carried the googleSearch tool (a search sub-call) */
  isSearch: boolean;
  apiKeyHeader: string | undefined;
}

export interface FakeGemini {
  baseUrl: string;
  requests: FakeRequest[];
  /** Scripts are consumed in order; when the queue is empty `fallback` answers. */
  enqueue(...scripts: FakeScript[]): void;
  /** Decide per request instead of a queue. Return undefined to use the queue. */
  onRequest(fn: ((r: FakeRequest) => FakeScript | undefined) | null): void;
  reset(): void;
  stop(): Promise<void>;
}

function candidate(script: FakeScript, parts: any[], last: boolean) {
  const c: any = { content: { role: 'model', parts }, index: 0 };
  if (last) c.finishReason = script.finishReason || 'STOP';
  if (last && script.grounding) {
    c.groundingMetadata = {
      webSearchQueries: script.grounding.queries ?? [],
      groundingChunks: script.grounding.sources.map((s) => ({ web: { uri: s.uri, title: s.title } })),
    };
  }
  return c;
}

export async function startFakeGemini(): Promise<FakeGemini> {
  const queue: FakeScript[] = [];
  const requests: FakeRequest[] = [];
  let decide: ((r: FakeRequest) => FakeScript | undefined) | null = null;
  const sockets = new Set<import('node:net').Socket>();

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      let body: any = null;
      try {
        body = JSON.parse(raw);
      } catch {
        /* keep null */
      }
      const m = /\/models\/([^/:]+):(generateContent|streamGenerateContent)/.exec(req.url || '');
      const model = m?.[1] ?? '';
      const stream = m?.[2] === 'streamGenerateContent';
      const isSearch = Array.isArray(body?.tools) && body.tools.some((t: any) => t && ('googleSearch' in t || 'google_search' in t));
      const fr: FakeRequest = { model, stream, body, isSearch, apiKeyHeader: req.headers['x-goog-api-key'] as string | undefined };
      requests.push(fr);
      const script = (decide ? decide(fr) : undefined) ?? queue.shift() ?? { text: 'Хорошо.' };

      if (script.delayMs) await new Promise((r) => setTimeout(r, script.delayMs));
      if (script.hang) return; // the client must time out or abort
      if (script.status && script.status !== 200) {
        res.statusCode = script.status;
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ error: { code: script.status, message: 'scripted failure', status: script.status === 429 ? 'RESOURCE_EXHAUSTED' : 'UNAVAILABLE' } }));
      }

      const chunks = script.chunks ?? (script.text ? [script.text.slice(0, Math.ceil(script.text.length / 2)), script.text.slice(Math.ceil(script.text.length / 2))].filter(Boolean) : []);
      const calls = (script.functionCalls ?? []).map((fc) => ({ functionCall: { name: fc.name, args: fc.args } }));
      const usage = script.usage ? { promptTokenCount: script.usage.prompt, candidatesTokenCount: script.usage.output, totalTokenCount: script.usage.prompt + script.usage.output } : undefined;

      if (!stream) {
        res.setHeader('Content-Type', 'application/json');
        const parts: any[] = [...(chunks.length ? [{ text: chunks.join('') }] : []), ...calls];
        return res.end(JSON.stringify({ candidates: [candidate(script, parts.length ? parts : [{ text: '' }], true)], ...(usage ? { usageMetadata: usage } : {}) }));
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      const send = (obj: unknown) => res.write(`data: ${JSON.stringify(obj)}\r\n\r\n`);
      const pieces: any[][] = chunks.map((t) => [{ text: t }]);
      if (calls.length) pieces.push(calls);
      if (pieces.length === 0) pieces.push([{ text: '' }]);
      for (let i = 0; i < pieces.length; i++) {
        const last = i === pieces.length - 1 && !script.dieAfterChunks;
        const payload: any = { candidates: [candidate(script, pieces[i], last)] };
        if (last && usage) payload.usageMetadata = usage;
        send(payload);
        if (i < pieces.length - 1) await new Promise((r) => setTimeout(r, script.chunkDelayMs ?? (script.delayMs ? 15 : 0)));
      }
      if (script.dieAfterChunks) {
        // let the delivered chunks leave the socket, then cut it (a stream that dies halfway)
        setTimeout(() => res.socket?.destroy(), 60);
        return;
      }
      res.end();
    });
  });
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    baseUrl,
    requests,
    enqueue: (...s) => void queue.push(...s),
    onRequest: (fn) => {
      decide = fn;
    },
    reset: () => {
      queue.length = 0;
      requests.length = 0;
      decide = null;
    },
    stop: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}
