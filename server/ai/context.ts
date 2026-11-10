import type { AiMessage, AiPart } from './provider.ts';

/**
 * Conversation context for one model request.
 *
 * The conversation is sent by the client (the server keeps no per-chat session, so every instance can answer), so it
 * is untrusted input: only text turns of the two known roles are accepted, each turn and the whole window are
 * bounded, and anything else is dropped. An earlier part of a long conversation is not silently lost: the model is
 * told how much was left out.
 */
export const CONTEXT_MAX_TURNS = 24;
export const CONTEXT_TURN_CHARS = 4000;
export const CONTEXT_TOTAL_CHARS = 28_000;

export interface HistoryTurn {
  role: 'user' | 'model';
  text: string;
}

export function normalizeHistory(raw: unknown): { turns: HistoryTurn[]; omitted: number } {
  if (!Array.isArray(raw)) return { turns: [], omitted: 0 };
  const tail = raw.slice(-CONTEXT_MAX_TURNS * 3);
  const turns: HistoryTurn[] = [];
  for (const t of tail) {
    if (!t || typeof t !== 'object') continue;
    const role = (t as any).role;
    const text = (t as any).content ?? (t as any).text;
    if (typeof text !== 'string') continue;
    const clean = text.replace(/\u0000/g, '').trim().slice(0, CONTEXT_TURN_CHARS);
    if (!clean) continue;
    turns.push({ role: role === 'user' ? 'user' : 'model', text: clean });
  }
  let omitted = Math.max(0, raw.length - turns.length);
  // keep the newest turns that fit the budget
  const kept: HistoryTurn[] = [];
  let total = 0;
  for (let i = turns.length - 1; i >= 0 && kept.length < CONTEXT_MAX_TURNS; i--) {
    if (total + turns[i].text.length > CONTEXT_TOTAL_CHARS) break;
    total += turns[i].text.length;
    kept.unshift(turns[i]);
  }
  omitted += turns.length - kept.length;
  while (kept.length && kept[0].role !== 'user') {
    kept.shift(); // the conversation the model sees starts with the person's question
    omitted++;
  }
  return { turns: kept, omitted };
}

export function buildContents(opts: { history: unknown; message: string; extraUserParts?: AiPart[]; lastTurnAlreadyInHistory?: boolean }): { contents: AiMessage[]; omitted: number } {
  const { turns, omitted } = normalizeHistory(opts.history);
  // the client may already include the new question as the last user turn
  if (turns.length && turns[turns.length - 1].role === 'user' && turns[turns.length - 1].text === opts.message.trim()) turns.pop();
  const out: AiMessage[] = [];
  const push = (role: 'user' | 'model', parts: AiPart[]) => {
    const last = out[out.length - 1];
    if (last && last.role === role) last.parts.push(...parts);
    else out.push({ role, parts: [...parts] });
  };
  for (const t of turns) push(t.role, [{ text: t.text }]);
  const latest: AiPart[] = [...(opts.extraUserParts ?? []), { text: opts.message.trim() }];
  push('user', latest);
  while (out.length && out[0].role !== 'user') out.shift();
  return { contents: out, omitted };
}
