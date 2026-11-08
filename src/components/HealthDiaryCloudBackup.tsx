import React, { useEffect, useRef, useState } from 'react';
import { CloudUpload, ShieldCheck, RotateCcw, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { api } from '../services/api';
import type { BloodPressureEntry, MedicationReminder } from '../utils/healthDiary';

/**
 * «Копия дневника в аккаунте» — opt-in.
 * By default the health diary stays only on this device. A copy is sent to the server only after
 * the person turns this on (explicit consent), is visible only to them, and can be removed at any
 * time. On a new device the copy can be restored with one button.
 */
const CONSENT_KEY = 'vnuchok_health_cloud_copy_v1';

function readConsent(username: string): boolean {
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    const map = raw ? JSON.parse(raw) : {};
    return map && typeof map === 'object' && map[username] === true;
  } catch {
    return false;
  }
}

function writeConsent(username: string, on: boolean) {
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    const map = raw ? JSON.parse(raw) : {};
    if (on) map[username] = true;
    else delete map[username];
    localStorage.setItem(CONSENT_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

interface Props {
  entries: BloodPressureEntry[];
  medications: MedicationReminder[];
  onRestore: (entries: BloodPressureEntry[], medications: MedicationReminder[]) => void;
}

export const HealthDiaryCloudBackup: React.FC<Props> = ({ entries, medications, onRestore }) => {
  const { user } = useAuth();
  const { playClickSound } = useSettings();
  const [enabled, setEnabled] = useState(false);
  const [remote, setRemote] = useState<{ count: number; updatedAt: number | null } | null>(null);
  const [status, setStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const skipNextPush = useRef(true);

  useEffect(() => {
    if (!user) return;
    setEnabled(readConsent(user.username));
    api.getHealthDiary().then((r) => {
      if (r?.stored && r.data) {
        setRemote({ count: (r.data.bloodPressure?.length || 0) + (r.data.medications?.length || 0), updatedAt: r.updatedAt });
      } else {
        setRemote(null);
      }
    });
  }, [user?.username]);

  // While the copy is on, every change on this device is saved to the account (debounced).
  useEffect(() => {
    if (!user || !enabled) return;
    if (skipNextPush.current) {
      skipNextPush.current = false;
      return;
    }
    const t = window.setTimeout(async () => {
      const r = await api.saveHealthDiary(entries, medications);
      if (r.ok) setRemote({ count: entries.length + medications.length, updatedAt: Date.now() });
      else setStatus({ type: 'err', text: 'Не удалось сохранить копию дневника. Записи остались на этом устройстве.' });
    }, 1500);
    return () => window.clearTimeout(t);
  }, [entries, medications, enabled, user?.username]);

  if (!user) {
    return (
      <section className="rounded-3xl p-5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base text-slate-700 dark:text-slate-200 print:hidden">
        Записи дневника хранятся только на этом устройстве. Войдите в аккаунт, если хотите хранить копию и
        восстановить её на другом телефоне или компьютере.
      </section>
    );
  }

  const turnOn = async () => {
    playClickSound();
    const r = await api.saveHealthDiary(entries, medications);
    if (!r.ok) {
      setStatus({ type: 'err', text: 'Не удалось включить копию. Проверьте интернет и попробуйте ещё раз.' });
      return;
    }
    writeConsent(user.username, true);
    skipNextPush.current = true;
    setEnabled(true);
    setConfirming(false);
    setRemote({ count: entries.length + medications.length, updatedAt: Date.now() });
    setStatus({ type: 'ok', text: 'Копия дневника сохранена в вашем аккаунте. Её видите только вы.' });
  };

  const turnOff = async () => {
    playClickSound();
    const ok = await api.deleteHealthDiary();
    if (!ok) {
      setStatus({ type: 'err', text: 'Не удалось удалить копию. Попробуйте ещё раз.' });
      return;
    }
    writeConsent(user.username, false);
    setEnabled(false);
    setRemote(null);
    setStatus({ type: 'ok', text: 'Копия удалена с сервера. Записи остались только на этом устройстве.' });
  };

  const restore = async () => {
    playClickSound();
    const r = await api.getHealthDiary();
    if (!r?.stored || !r.data) {
      setStatus({ type: 'err', text: 'В аккаунте нет сохранённой копии дневника.' });
      return;
    }
    skipNextPush.current = true;
    onRestore(r.data.bloodPressure as BloodPressureEntry[], r.data.medications as MedicationReminder[]);
    setStatus({ type: 'ok', text: 'Дневник восстановлен из копии в аккаунте.' });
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
            Я согласен(на) хранить записи давления и приёма лекарств в моём аккаунте «Внучок». Копию можно удалить в
            любой момент этой же кнопкой; при удалении аккаунта она удаляется автоматически.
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
        {!enabled && !confirming && (
          <button type="button" onClick={() => setConfirming(true)} className="min-h-[52px] px-4 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-black text-base inline-flex items-center justify-center gap-2 cursor-pointer">
            <CloudUpload className="w-5 h-5" /> Сохранять копию в аккаунте
          </button>
        )}
        {remote && (
          <button type="button" onClick={restore} className="min-h-[52px] px-4 rounded-2xl bg-white dark:bg-slate-800 border border-sky-300 dark:border-sky-800 text-sky-800 dark:text-sky-200 font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer">
            <RotateCcw className="w-5 h-5" /> Восстановить из аккаунта ({remote.count})
          </button>
        )}
        {(enabled || remote) && (
          <button type="button" onClick={turnOff} className="min-h-[52px] px-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer">
            <Trash2 className="w-5 h-5" /> Удалить копию из аккаунта
          </button>
        )}
      </div>
    </section>
  );
};
