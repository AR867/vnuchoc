/**
 * Startup policy and background reconciler for the deletion journal (audit H3, decision D-08).
 *
 * Production REFUSES to start without the journal. The only way around it is an explicit, loud, temporary
 * VNUCHOK_ALLOW_NO_DELETION_LEDGER=1 — never a silent default.
 */
import type { Store } from '../storage/types.ts';
import { DeletionJournal, loadDeletionJournal } from './journal.ts';
import { reconcileJournal, type ReconcileReport } from './lifecycle.ts';

export class StartupRefused extends Error {}

export type JournalMode = 'enabled' | 'off_development' | 'off_explicit';

export interface JournalRuntime {
  mode: JournalMode;
  journal: DeletionJournal | null;
  /** Runs one reconcile now (no-op without a journal). Runs never overlap. */
  reconcileNow(): Promise<ReconcileReport | null>;
  stop(): void;
  status(): { mode: JournalMode; lastReconcile: ReconcileReport | { ok: false; error: string; at: number } | null };
}

export async function startDeletionJournal(opts: {
  env: NodeJS.ProcessEnv;
  isProd: boolean;
  store: Store;
  protectedDirs?: string[];
  log?: { info: (m: string) => void; warn: (m: string) => void; error: (m: string) => void };
}): Promise<JournalRuntime> {
  const log = opts.log ?? console;
  const env = opts.env;
  let setup;
  try {
    setup = loadDeletionJournal(env, { protectedDirs: opts.protectedDirs });
  } catch (err: any) {
    throw new StartupRefused(`Журнал удалений настроен неверно: ${err?.message || err}`);
  }

  if (setup.mode === 'disabled') {
    if (opts.isProd && setup.reason !== 'explicitly_allowed') {
      throw new StartupRefused(
        'Production не запускается без журнала удалений (аудит H3): иначе восстановление старой копии вернёт удалённые аккаунты и отозванные согласия. ' +
          'Задайте DELETION_LEDGER_KEY (отдельный от BACKUP_ENCRYPTION_KEY), DELETION_LEDGER_TARGET и DELETION_LEDGER_DIR / DELETION_LEDGER_S3_*. ' +
          'Только на короткое, осознанное время можно запуститься без него: VNUCHOK_ALLOW_NO_DELETION_LEDGER=1.'
      );
    }
    const mode: JournalMode = opts.isProd ? 'off_explicit' : 'off_development';
    if (mode === 'off_explicit') {
      log.warn('[deletion] ВНИМАНИЕ: production запущен БЕЗ журнала удалений (VNUCHOK_ALLOW_NO_DELETION_LEDGER=1). Удалённые аккаунты защищены только копией журнала при резервном копировании.');
    }
    return { mode, journal: null, reconcileNow: async () => null, stop() {}, status: () => ({ mode, lastReconcile: null }) };
  }

  const journal = setup.journal;
  try {
    const probe = await journal.selfTest();
    log.info(`[deletion] Журнал удалений: ${journal.describe()} (объектов: ${probe.objects})`);
  } catch (err: any) {
    throw new StartupRefused(`Журнал удалений недоступен или повреждён: ${err?.code || ''} ${err?.message || err}`.trim());
  }

  const max = Math.max(0, parseInt(env.DELETION_RECONCILE_MAX || '20', 10) || 20);
  let last: ReconcileReport | { ok: false; error: string; at: number } | null = null;
  let running: Promise<ReconcileReport | null> | null = null;
  const reconcileNow = () => {
    if (running) return running;
    running = (async () => {
      try {
        const report = await reconcileJournal(opts.store, journal, { maxAccounts: max });
        last = report;
        if (report.aborted) {
          log.error(
            `[deletion] ТРЕВОГА: по журналу ожидает удаления ${report.pendingAccounts} аккаунтов (предел ${max}). ` +
              'Автоматически ничего не удалено. Выясните причину (восстановление без журнала?) и запустите «npm run deletion-journal -- reconcile --max=N --confirm».'
          );
        } else if (report.accountsDeleted || report.consentsRevoked || report.diariesRemoved || report.leftoversRemoved) {
          log.warn(
            `[deletion] Завершены прерванные операции: аккаунтов ${report.accountsDeleted}, остатков ${report.leftoversRemoved}, согласий ${report.consentsRevoked}, дневников ${report.diariesRemoved}.`
          );
        }
        return report;
      } catch (err: any) {
        last = { ok: false, error: String(err?.code || 'error'), at: Date.now() };
        log.error(`[deletion] Не удалось сверить журнал удалений: ${err?.code || ''} ${err?.message || err}`.trim());
        return null;
      } finally {
        running = null;
      }
    })();
    return running;
  };

  // Before the first request is served: whatever a crash or an unlucky restore left behind is cleaned up.
  const first = await reconcileNow();
  if (opts.isProd && (first === null || first.aborted)) {
    throw new StartupRefused(
      first === null
        ? 'Журнал удалений не удалось применить при запуске (см. журнал выше).'
        : `По журналу ожидает удаления ${first.pendingAccounts} аккаунтов (> ${max}). Запуск остановлен: проверьте, не восстановлена ли база без журнала.`
    );
  }

  const minutes = parseFloat(env.DELETION_RECONCILE_MINUTES ?? '15');
  const timer =
    Number.isFinite(minutes) && minutes > 0 ? setInterval(() => void reconcileNow(), Math.max(1, minutes) * 60_000) : null;
  timer?.unref();
  return { mode: 'enabled', journal, reconcileNow, stop: () => timer && clearInterval(timer), status: () => ({ mode: 'enabled', lastReconcile: last }) };
}
