/**
 * Startup policy and background reconciler for the deletion journal (audit H3, decision D-08).
 *
 * Production REFUSES to start without the journal. The only way around it is an explicit, loud, temporary
 * VNUCHOK_ALLOW_NO_DELETION_LEDGER=1 — never a silent default.
 */
import type { Store } from '../storage/types.ts';
import { DeletionJournal, loadDeletionJournal } from './journal.ts';
import { reconcileJournal, type ReconcileReport } from './lifecycle.ts';
import { mirrorJournal, type MirrorReport } from './maintenance.ts';
import { LocalDirectoryDestination, type BackupDestination } from '../backup/destinations.ts';
import type { LedgerCache } from '../backup/ledger.ts';

export class StartupRefused extends Error {}

export type JournalMode = 'enabled' | 'off_development' | 'off_explicit';

export interface JournalRuntime {
  mode: JournalMode;
  journal: DeletionJournal | null;
  /** Does the journal say this account was deleted? Always false without a journal; throws when the journal is unreadable. */
  isAccountDeleted(idHash: string): Promise<boolean>;
  /** Called after a deletion / withdrawal was recorded: refreshes the second copy of the journal, if one is configured. */
  afterEvent(): void;
  /** Runs one reconcile now (no-op without a journal). Runs never overlap. */
  reconcileNow(): Promise<ReconcileReport | null>;
  stop(): void;
  status(): {
    mode: JournalMode;
    lastReconcile: ReconcileReport | { ok: false; error: string; at: number } | null;
    mirror: { configured: boolean; last: (MirrorReport & { at: number }) | { ok: false; error: string; at: number } | null };
  };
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
    return { mode, journal: null, isAccountDeleted: async () => false, afterEvent() {}, reconcileNow: async () => null, stop() {}, status: () => ({ mode, lastReconcile: null, mirror: { configured: false, last: null } }) };
  }

  const journal = setup.journal;
  try {
    const probe = await journal.selfTest();
    log.info(`[deletion] Журнал удалений: ${journal.describe()} (объектов: ${probe.objects})`);
  } catch (err: any) {
    throw new StartupRefused(`Журнал удалений недоступен или повреждён: ${err?.code || ''} ${err?.message || err}`.trim());
  }

  // Optional second copy of the journal on another disk (disaster recovery). A wrong path is a configuration error and stops the
  // start; a failing copy later is reported (log + admin status) but never blocks deletions: the journal itself is the authority.
  let mirrorDest: BackupDestination | null = null;
  const mirrorCache: LedgerCache = new Map();
  let lastMirror: (MirrorReport & { at: number }) | { ok: false; error: string; at: number } | null = null;
  if ((env.DELETION_LEDGER_MIRROR_DIR || '').trim()) {
    try {
      mirrorDest = new LocalDirectoryDestination(env.DELETION_LEDGER_MIRROR_DIR!.trim(), {
        protectedDirs: [...(opts.protectedDirs || []), env.DELETION_LEDGER_DIR || ''].filter(Boolean),
        allowSameDisk: env.DELETION_LEDGER_ALLOW_SAME_DISK === '1' || env.BACKUP_ALLOW_SAME_DISK === '1',
      });
    } catch (err: any) {
      throw new StartupRefused(`Копия журнала удалений (DELETION_LEDGER_MIRROR_DIR) настроена неверно: ${err?.message || err}`);
    }
  }
  let mirroring: Promise<void> | null = null;
  let mirrorAgain = false;
  const mirrorNow = (): Promise<void> => {
    if (!mirrorDest) return Promise.resolve();
    if (mirroring) {
      mirrorAgain = true; // an event arrived while copying: copy once more afterwards
      return mirroring;
    }
    mirroring = (async () => {
      try {
        do {
          mirrorAgain = false;
          const r = await mirrorJournal(journal, mirrorDest!, mirrorCache);
          lastMirror = { ...r, at: Date.now() };
        } while (mirrorAgain);
      } catch (err: any) {
        lastMirror = { ok: false, error: String(err?.code || 'error'), at: Date.now() };
        log.error(`[deletion] Копия журнала удалений не обновлена: ${err?.code || ''} ${err?.message || err}`.trim());
      } finally {
        mirroring = null;
      }
    })();
    return mirroring;
  };

  const max = Math.max(0, parseInt(env.DELETION_RECONCILE_MAX || '20', 10) || 20);
  let last: ReconcileReport | { ok: false; error: string; at: number } | null = null;
  let running: Promise<ReconcileReport | null> | null = null;
  const reconcileNow = () => {
    if (running) return running;
    running = (async () => {
      try {
        const report = await reconcileJournal(opts.store, journal, { maxAccounts: max });
        last = report;
        void mirrorNow();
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
  return { mode: 'enabled', journal, isAccountDeleted: (h: string) => journal.isDeleted(h), afterEvent: () => void mirrorNow(), reconcileNow, stop: () => timer && clearInterval(timer), status: () => ({ mode: 'enabled', lastReconcile: last, mirror: { configured: mirrorDest !== null, last: lastMirror } }) };
}
