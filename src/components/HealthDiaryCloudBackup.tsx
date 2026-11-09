import React, { useEffect, useRef, useState } from 'react';
import { CloudUpload, ShieldCheck, RotateCcw, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { api } from '../services/api';
import type { BloodPressureEntry, MedicationReminder } from '../utils/healthDiary';
import { countRealRecords, mergeDiaries, withoutDemoRecords } from '../utils/healthDiaryStorage';

/**
 * «Копия дневника в аккаунте» — opt-in, consent recorded ON THE SERVER.
 *
 * - The diary stays on the device by default. A copy is sent only after the person confirms the consent
 *   text; the server records the time and version of the consent and refuses any write without it.
 * - The source of truth for «is the copy switched on» is the server, not a flag on this device: if the
 *   consent was withdrawn on another device, this device finds out on its next write and stops.
 * - Only the records of the signed-in person's own diary are sent (the diary on the device is kept per
 *   account), and demo records are never sent.
 * - Restoring from the account MERGES with what is on this device — nothing is overwritten.
 */
interface Props {
  entries: BloodPressureEntry[];
  medications: MedicationReminder[];
  onRestore: (entries: BloodPressureEntry[], medications: MedicationReminder[]) => void;
}

export const HealthDiaryCloudBackup: React.FC<Props> = ({ entries, medications, onRestore }) => {
  const { user } = useAuth();
  const { playClickSound } = useSettings();
  const [loaded, setLoaded] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [remote, setRemote] = useState<{ count: number } | null>(null);
  const [status, setStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const skipNextPush = useRef(true);

  const realCount = countRealRecords(entries, medications);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    api.getHealthDiary().then((r) => {
      if (cancelled) return;
      setLoaded(true);
      setEnabled(Boolean(r?.consent));
      setRemote(r?.stored && r.data ? { count: (r.data.bloodPressure?.length || 0) + (r.data.medications?.length || 0) } : null);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // While the consent exists, every change on this device is saved to the account (debounced).
  useEffect(() => {
    if (!user || !enabled) return;
    if (skipNextPush.current) {
      skipNextPush.current = false;
      return;
    }
    const t = window.setTimeout(async () => {
      const r = await api.saveHealthDiary(withoutDemoRecords(entries), withoutDemoRecords(medications));
      if (r.ok) {
        setRemote({ count: countRealRecords(entries, medications) });
      } else if (r.error === 'consent_required') {
        // Withdrawn on another device: stop immediately, keep everything on this device.
        setEnabled(false);
        setRemote(null);
        setStatus({
          type: 'err',
          text: 'Копия дневника в аккаунте выключена (возможно, на другом устройстве). Записи остались на этом устройстве.',
        });
      } else {
        setStatus({ type: 'err', text: 'Не удалось сохранить копию дневника. Записи остались на этом устройстве.' });
      }
    }, 1500);
    return () => window.clearTimeout(t);
  }, [entries, medications, enabled, user?.id]);

  if (!user) {
    return (
      <section className="rounded-3xl p-5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base text-slate-700 dark:text-slate-200 print:hidden">
        Записи дневника хранятся только на этом устройстве и доступны всем, кто им пользуется. Войдите в аккаунт, если
        хотите вести личный дневник и хранить его копию, чтобы восстановить на другом телефоне или компьютере.
      </section>
    );
  }

  const turnOn = async () => {
    playClickSound();
    const granted = await api.grantHealthDiaryConsent();
    if (!granted) {
      setStatus({ type: 'err', text: 'Не удалось включить копию. Проверьте интернет и попробуйте ещё раз.' });
      return;
    }
    const r = await api.saveHealthDiary(withoutDemoRecords(entries), withoutDemoRecords(medications));
    if (!r.ok) {
      setStatus({ type: 'err', text: 'Согласие записано, но копию сохранить не удалось. Повторим при следующем изменении.' });
    } else {
      setRemote({ count: realCount });
      setStatus({ type: 'ok', text: 'Копия дневника сохранена в вашем аккаунте. Её видите только вы.' });
    }
    skipNextPush.current = true;
    setEnabled(true);
    setConfirming(false);
  };

  const turnOff = async () => {
    playClickSound();
    const ok = await api.deleteHealthDiary();
    if (!ok) {
      setStatus({ type: 'err', text: 'Не удалось удалить копию. Попробуйте ещё раз.' });
      return;
    }
    setEnabled(false);
    setRemote(null);
    setStatus({ type: 'ok', text: 'Согласие отозвано, копия удалена с сервера. Записи остались только на этом устройстве.' });
  };

  const restore = async () => {
    playClickSound();
    const r = await api.getHealthDiary();
    if (!r?.stored || !r.data) {
      setStatus({ type: 'err', text: 'В аккаунте нет сохранённой копии дневника.' });
      return;
    }
    // Merge by record id: records that exist only on this device are kept.
    const merged = mergeDiaries(
      { entries, medications },
      { entries: r.data.bloodPressure as BloodPressureEntry[], medications: r.data.medications as MedicationReminder[] }
    );
    skipNextPush.current = true;
    onRestore(merged.entries, merged.medications);
    setStatus({
      type: 'ok',
      text:
        merged.addedEntries + merged.addedMedications === 0
          ? 'Всё из копии в аккаунте уже есть на этом устройстве. Ничего не изменилось.'
          : `Добавлено из аккаунта: измерений давления — ${merged.addedEntries}, лекарств — ${merged.addedMedications}. Записи на этом устройстве сохранены.`,
    });
  };

  return (
    <section className="rounded-3xl p-5 sm:p-6 border border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30 space-y-3 print:hidden">
      <div className="flex items-start gap-3">
        <CloudUpload className="w-7 h-7 text-sky-700 dark:text-sky-300 shrink-0" />
        <div className="space-y-1">
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">Копия дневника в аккаунте</h2>
          <p className="text-base text-slate-700 dark:text-slate-200 leading-relaxed">
            {enabled
              ? 'Включено: записи сохраняются в вашем аккаунте и восстановятся на новом устройстве. Их видите только вы.'
              : 'Сейчас записи хранятся только на этом устройстве. Можно сохранять копию в аккаунте — это данные о здоровье, поэтому копия включается только с вашего согласия.'}
          </p>
        </div>
      </div>

      {status && (
        <div role="status" className={`p-3 rounded-xl text-sm font-bold ${status.type === 'ok' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200' : 'bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200'}`}>
          {status.text}
        </div>
      )}

      {!enabled && confirming && (
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-800 space-y-3">
          <p className="text-base text-slate-800 dark:text-slate-100 leading-relaxed">
            Будет сохранено в аккаунте «{user.username}»: ваших записей в дневнике — <strong>{realCount}</strong>
            {realCount === 0 ? ' (пока пусто, копия начнётся с новых записей)' : ''}. Демонстрационные примеры не сохраняются.
            Я согласен(на) хранить записи давления и приёма лекарств в моём аккаунте «Внучок». Согласие можно отозвать в
            любой момент этой же кнопкой — копия сразу удаляется с сервера (в зашифрованных резервных копиях она может
            оставаться до их автоматического удаления). При удалении аккаунта копия удаляется автоматически.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <button type="button" onClick={turnOn} className="flex-1 min-h-[52px] px-4 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-black text-base inline-flex items-center justify-center gap-2 cursor-pointer">
              <ShieldCheck className="w-5 h-5" /> Согласен(на), сохранять копию
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="min-h-[52px] px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-base cursor-pointer">
              Отмена
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row flex-wrap gap-2">
        {loaded && !enabled && !confirming && (
          <button type="button" onClick={() => setConfirming(true)} className="min-h-[52px] px-4 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-black text-base inline-flex items-center justify-center gap-2 cursor-pointer">
            <CloudUpload className="w-5 h-5" /> Сохранять копию в аккаунте
          </button>
        )}
        {enabled && remote && (
          <button type="button" onClick={restore} className="min-h-[52px] px-4 rounded-2xl bg-white dark:bg-slate-800 border border-sky-300 dark:border-sky-800 text-sky-800 dark:text-sky-200 font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer">
            <RotateCcw className="w-5 h-5" /> Восстановить из аккаунта ({remote.count})
          </button>
        )}
        {enabled && (
          <button type="button" onClick={turnOff} className="min-h-[52px] px-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer">
            <Trash2 className="w-5 h-5" /> Отозвать согласие и удалить копию
          </button>
        )}
      </div>
    </section>
  );
};
