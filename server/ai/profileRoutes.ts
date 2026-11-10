import type { Express, Request, Response, NextFunction } from 'express';
import { validateAgainst, type Schema } from './schema.ts';
import { ProfileError, ProfileService, DEFAULT_SETTINGS, MEMORY_CONSENT_TEXT, MEMORY_CONSENT_VERSION, PROFILE_LIMITS, MEMORY_LIMITS } from './profile.ts';

/**
 * Routes of the person's own assistant data. Every route needs a signed-in person and touches only THAT person's
 * record (the id comes from the session, never from the request). Reads never include other people; writes are
 * bounded and validated; there is no route that takes a user id.
 */
export interface ProfileRouteDeps {
  app: Express;
  profile: ProfileService;
  getUserId(req: Request): Promise<string | null>;
  rateLimit(key: string, max: number, windowMs: number): boolean;
  sanitize(text: string, max: number): string;
}

const SETTINGS_SCHEMA: Schema = {
  type: 'object',
  properties: {
    answerMode: { type: 'string', enum: ['simple', 'step_by_step', 'brief', 'detailed'] },
    voiceMode: { type: 'boolean' },
    autoSpeak: { type: 'boolean' },
    speechRate: { type: 'string', enum: ['slow', 'normal', 'fast'] },
    webSearch: { type: 'boolean' },
    history: { type: 'boolean' },
    documents: { type: 'boolean' },
    proactive: { type: 'boolean' },
  },
};

const ah = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res, next).catch((e) => {
    if (e instanceof ProfileError) {
      const status = e.code === 'conflict' ? 409 : e.code === 'no_user' ? 404 : e.code === 'key_missing' || e.code === 'decrypt_failed' ? 503 : 400;
      return res.status(status).json({ error: e.code, message: e.message });
    }
    next(e);
  });
};

export function mountProfileRoutes(d: ProfileRouteDeps) {
  const guard = (name: string, max = 60) =>
    async (req: Request, res: Response, next: NextFunction) => {
      const id = await d.getUserId(req).catch(() => null);
      if (!id) return res.status(401).json({ error: 'unauthorized', message: 'Войдите в аккаунт, чтобы пользоваться личными данными помощника.' });
      if (!d.rateLimit(`ai-profile:${name}:${id}`, max, 60_000)) return res.status(429).json({ error: 'rate_limited', message: 'Слишком много обращений. Подождите минуту.' });
      (req as any).aiUserId = id;
      next();
    };
  const uid = (req: Request) => (req as any).aiUserId as string;
  const idParam = (req: Request) => String(req.params.id || '').slice(0, 80);
  const text = (v: unknown, max: number) => (typeof v === 'string' ? d.sanitize(v, max) : '');

  d.app.get('/api/ai/profile', guard('get'), ah(async (req, res) => {
    const p = await d.profile.get(uid(req));
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      settings: p.settings,
      defaults: DEFAULT_SETTINGS,
      memory: { enabled: p.memory.enabled, consent: p.memory.consent ?? null, items: p.memory.items, limits: MEMORY_LIMITS, consentText: MEMORY_CONSENT_TEXT, consentVersion: MEMORY_CONSENT_VERSION },
      favorites: p.favorites,
      notes: p.notes,
      todos: p.todos,
      reminders: p.reminders,
      lessons: p.lessons,
      documents: p.documents.map(({ text: t, ...meta }) => ({ ...meta, chars: t.length })),
      capabilities: { personalDataAllowed: d.profile.personalDataAllowed(), encrypted: d.profile.encrypted(), limits: PROFILE_LIMITS },
    });
  }));

  d.app.put('/api/ai/settings', guard('settings'), ah(async (req, res) => {
    const v = validateAgainst<Record<string, string | boolean>>(SETTINGS_SCHEMA, req.body);
    if (!v.ok || Object.keys(v.value).length === 0) return res.status(400).json({ error: 'invalid_settings', message: 'Не удалось сохранить настройки.' });
    for (const [k, val] of Object.entries(v.value)) await d.profile.setSetting(uid(req), k, val);
    return res.json({ settings: (await d.profile.get(uid(req))).settings });
  }));

  // ---- memory ----
  d.app.put('/api/ai/memory/enabled', guard('mem-enabled', 20), ah(async (req, res) => {
    const enabled = req.body?.enabled === true;
    const r = await d.profile.setMemoryEnabled(uid(req), enabled, typeof req.body?.consentVersion === 'string' ? req.body.consentVersion : undefined);
    if (!r.ok) return res.status(400).json({ error: 'refused', message: r.reason });
    const p = await d.profile.get(uid(req));
    return res.json({ enabled: p.memory.enabled, consent: p.memory.consent ?? null });
  }));
  d.app.post('/api/ai/memory', guard('mem-add', 30), ah(async (req, res) => {
    const r = await d.profile.addMemoryManually(uid(req), text(req.body?.text, 400));
    return r.ok ? res.json({ id: r.id }) : res.status(400).json({ error: 'refused', message: r.reason });
  }));
  d.app.patch('/api/ai/memory/:id', guard('mem-edit', 30), ah(async (req, res) => {
    const r = await d.profile.editMemory(uid(req), idParam(req), text(req.body?.text, 400));
    return r.ok ? res.json({ status: 'ok' }) : res.status(400).json({ error: 'refused', message: r.reason });
  }));
  d.app.delete('/api/ai/memory/:id', guard('mem-del', 60), ah(async (req, res) => {
    return (await d.profile.deleteMemory(uid(req), idParam(req))) ? res.json({ status: 'deleted' }) : res.status(404).json({ error: 'not_found', message: 'Такой записи нет.' });
  }));
  d.app.delete('/api/ai/memory', guard('mem-clear', 10), ah(async (req, res) => {
    return res.json({ status: 'cleared', removed: await d.profile.clearMemory(uid(req)) });
  }));

  // ---- favourites, notes, to-do lists, reminders: the person's own actions in the interface ----
  d.app.post('/api/ai/favorites', guard('fav-add', 60), ah(async (req, res) => {
    const t = text(req.body?.text, 8000);
    if (!t) return res.status(400).json({ error: 'empty', message: 'Нечего сохранять.' });
    const id = `fav_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    await d.profile.addFavorite(uid(req), id, { text: t, question: text(req.body?.question, 500) || undefined });
    return res.json({ id });
  }));
  const removeFrom = (route: string, key: 'favorites' | 'notes' | 'todos' | 'reminders') =>
    d.app.delete(route, guard(`del-${key}`, 60), ah(async (req, res) => {
      const ok = await d.profile.mutate(uid(req), (p) => {
        const list = p[key] as Array<{ id: string }>;
        const n = list.length;
        (p[key] as Array<{ id: string }>) = list.filter((x) => x.id !== idParam(req));
        return (p[key] as unknown[]).length < n;
      });
      return ok ? res.json({ status: 'deleted' }) : res.status(404).json({ error: 'not_found', message: 'Такой записи нет.' });
    }));
  removeFrom('/api/ai/favorites/:id', 'favorites');
  removeFrom('/api/ai/notes/:id', 'notes');
  removeFrom('/api/ai/todos/:id', 'todos');
  removeFrom('/api/ai/reminders/:id', 'reminders');

  d.app.patch('/api/ai/todos/:id', guard('todo-edit', 120), ah(async (req, res) => {
    const index = Number(req.body?.index);
    const done = req.body?.done === true;
    const ok = await d.profile.mutate(uid(req), (p) => {
      const list = p.todos.find((x) => x.id === idParam(req));
      if (!list || !Number.isInteger(index) || index < 0 || index >= list.items.length) return false;
      list.items[index].done = done;
      return true;
    });
    return ok ? res.json({ status: 'ok' }) : res.status(404).json({ error: 'not_found', message: 'Такого пункта нет.' });
  }));
  d.app.patch('/api/ai/reminders/:id', guard('rem-edit', 60), ah(async (req, res) => {
    const done = req.body?.done === true;
    const ok = await d.profile.mutate(uid(req), (p) => {
      const r = p.reminders.find((x) => x.id === idParam(req));
      if (!r) return false;
      r.done = done;
      return true;
    });
    return ok ? res.json({ status: 'ok' }) : res.status(404).json({ error: 'not_found', message: 'Такого напоминания нет.' });
  }));

  // ---- lessons: progress is only what the person confirms ----
  d.app.put('/api/ai/lessons/:id', guard('lesson', 120), ah(async (req, res) => {
    const step = Number(req.body?.step);
    const done = req.body?.done !== false;
    const total = Number(req.body?.totalSteps);
    if (!Number.isInteger(step) || step < 0 || step > 200 || !Number.isInteger(total) || total < 1 || total > 200) return res.status(400).json({ error: 'invalid', message: 'Не удалось сохранить прогресс.' });
    const lessonId = idParam(req);
    const out = await d.profile.mutate(uid(req), (p) => {
      const now = Date.now();
      const lp = (p.lessons[lessonId] ||= { doneSteps: [], startedAt: now, updatedAt: now });
      const set = new Set(lp.doneSteps);
      if (done) set.add(step);
      else set.delete(step);
      lp.doneSteps = [...set].sort((a, b) => a - b).slice(0, 200);
      lp.updatedAt = now;
      if (lp.doneSteps.length >= total) lp.finishedAt = lp.finishedAt ?? now;
      else delete lp.finishedAt;
      return lp;
    });
    return res.json({ progress: out });
  }));
  d.app.delete('/api/ai/lessons/:id', guard('lesson-reset', 30), ah(async (req, res) => {
    await d.profile.mutate(uid(req), (p) => void delete p.lessons[idParam(req)]);
    return res.json({ status: 'reset' });
  }));

  // ---- saved documents (only on the person's request) ----
  d.app.post('/api/ai/documents', guard('doc-save', 20), ah(async (req, res) => {
    const t = typeof req.body?.text === 'string' ? req.body.text.replace(/\u0000/g, '').slice(0, PROFILE_LIMITS.docChars) : '';
    if (!t.trim()) return res.status(400).json({ error: 'empty', message: 'В документе нет текста.' });
    const r = await d.profile.saveDocument(uid(req), { name: text(req.body?.name, 120) || 'Документ', text: t, kind: req.body?.kind === 'ocr' ? 'ocr' : 'document' });
    return r.ok ? res.json({ id: r.id }) : res.status(400).json({ error: 'refused', message: r.reason });
  }));
  d.app.get('/api/ai/documents/:id', guard('doc-get', 60), ah(async (req, res) => {
    const p = await d.profile.get(uid(req));
    const doc = p.documents.find((x) => x.id === idParam(req));
    res.setHeader('Cache-Control', 'no-store');
    return doc ? res.json({ document: doc }) : res.status(404).json({ error: 'not_found', message: 'Документ не найден или срок хранения истёк.' });
  }));
  d.app.delete('/api/ai/documents/:id', guard('doc-del', 60), ah(async (req, res) => {
    return (await d.profile.deleteDocument(uid(req), idParam(req))) ? res.json({ status: 'deleted' }) : res.status(404).json({ error: 'not_found', message: 'Документ не найден.' });
  }));

  // ---- everything, at once ----
  d.app.get('/api/ai/export', guard('export', 10), ah(async (req, res) => {
    const p = await d.profile.get(uid(req));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', 'attachment; filename="vinni-moi-dannye.json"');
    return res.json({ exportedAt: new Date().toISOString(), data: p });
  }));
  d.app.delete('/api/ai/profile', guard('wipe', 5), ah(async (req, res) => {
    await d.profile.deleteAll(uid(req));
    return res.json({ status: 'deleted' });
  }));
}
