import type { Express, Request, Response, NextFunction } from 'express';
import { DocumentError, extractDocument, DOC_LIMITS } from './documents.ts';
import { lessonCatalog, lessonDetail } from './lessons.ts';
import type { AiConfig } from './config.ts';
import type { AiProvider } from './provider.ts';
import type { UsageTracker } from './usage.ts';

/**
 * POST /api/ai/documents/extract  {name, data(base64)}  → text of the document, how it was obtained, warnings.
 *   Nothing is stored. Open to everyone (with stricter limits for guests), because reading a letter is exactly what an
 *   elderly person needs help with; saving it to an account is a separate, explicit step (/api/ai/documents).
 * GET /api/ai/lessons[?q=]  and  GET /api/ai/lessons/:id  — the lesson catalogue.
 */
export interface DocumentRouteDeps {
  app: Express;
  cfg: AiConfig;
  provider: AiProvider;
  usage: UsageTracker;
  getUserId(req: Request): Promise<string | null>;
  clientIp(req: Request): string;
  rateLimit(key: string, max: number, windowMs: number): boolean;
  sanitize(text: string, max: number): string;
  log(line: Record<string, unknown>): void;
}

const ah = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res, next).catch(next);
};

export function mountDocumentRoutes(d: DocumentRouteDeps) {
  d.app.post('/api/ai/documents/extract', ah(async (req, res) => {
    const userId = await d.getUserId(req);
    const key = userId ? `u:${userId}` : `ip:${d.clientIp(req)}`;
    if (!d.rateLimit(`ai-doc:${key}`, userId ? 12 : 4, 60_000)) return res.status(429).json({ error: 'rate_limited', message: 'Слишком много документов за минуту. Подождите немного.' });
    const b64 = typeof req.body?.data === 'string' ? req.body.data.replace(/^data:[^;]+;base64,/, '').trim() : '';
    if (!b64) return res.status(400).json({ error: 'empty', message: 'Файл не получен.' });
    if (b64.length > Math.ceil((DOC_LIMITS.fileBytes * 4) / 3) + 8) return res.status(413).json({ error: 'too_big', message: `Файл слишком большой (максимум ${DOC_LIMITS.fileBytes / 1024 / 1024} МБ).` });
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return res.status(400).json({ error: 'bad_file', message: 'Файл повреждён при передаче. Попробуйте ещё раз.' });
    const budget = d.usage.check(key);
    if (!budget.ok) return res.status(429).json({ error: 'budget_exhausted', message: 'На сегодня лимит работы с документами исчерпан. Попробуйте завтра.' });

    const abort = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) abort.abort();
    });
    try {
      const doc = await extractDocument({ name: req.body?.name, data: Buffer.from(b64, 'base64') }, { provider: d.provider, cfg: d.cfg, signal: abort.signal });
      if (doc.usage) d.usage.record(key, { input: doc.usage.input, output: doc.usage.output });
      d.log({ ev: 'document', type: doc.type, method: doc.method, chars: doc.chars, truncated: doc.truncated, suspicious: doc.suspicious });
      const { usage: _u, ...out } = doc;
      res.setHeader('Cache-Control', 'no-store');
      return res.json(out);
    } catch (e) {
      if (e instanceof DocumentError) {
        d.log({ ev: 'document_refused', code: e.code });
        const status = e.code === 'too_big' ? 413 : e.code === 'ai_unavailable' || e.code === 'ocr_failed' ? 503 : 422;
        return res.status(status).json({ error: e.code, message: e.message });
      }
      throw e;
    }
  }));

  d.app.get('/api/ai/lessons', (req, res) => {
    const q = typeof req.query.q === 'string' ? d.sanitize(req.query.q, 100) : '';
    res.json({ lessons: lessonCatalog(q, 20) });
  });
  d.app.get('/api/ai/lessons/:id', (req, res) => {
    const l = lessonDetail(String(req.params.id).slice(0, 100));
    return l ? res.json({ lesson: l }) : res.status(404).json({ error: 'not_found', message: 'Такого урока нет.' });
  });
}
