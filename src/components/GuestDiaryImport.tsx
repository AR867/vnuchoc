import React from 'react';
import { ArrowDownToLine } from 'lucide-react';
import { useSettings } from '../context/SettingsContext';
import type { Diary } from '../utils/healthDiaryStorage';

/**
 * Explicit, reviewed hand-over of the diary that was kept on this device before the person signed in.
 * Nothing moves automatically: the diary of a signed-in person is separate from the device's guest
 * diary, so records of someone else who used the device never land in this account by themselves.
 */
interface Props {
  guest: Diary;
  onImport: () => void;
  onDismiss: () => void;
}

export const GuestDiaryImport: React.FC<Props> = ({ guest, onImport, onDismiss }) => {
  const { playClickSound } = useSettings();
  return (
    <section
      role="region"
      aria-label="Записи, сохранённые на этом устройстве до входа"
      className="rounded-3xl p-5 sm:p-6 border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 space-y-3 print:hidden"
    >
      <div className="flex items-start gap-3">
        <ArrowDownToLine className="w-7 h-7 text-amber-700 dark:text-amber-300 shrink-0" />
        <div className="space-y-1">
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
            На этом устройстве есть записи, сделанные без входа
          </h2>
          <p className="text-base text-slate-800 dark:text-slate-100 leading-relaxed">
            Измерений давления: <strong>{guest.entries.length}</strong>, лекарств: <strong>{guest.medications.length}</strong>.
            Они хранятся отдельно от вашего личного дневника. Если это ваши записи, добавьте их в свой дневник — они
            перенесутся и больше не будут видны тем, кто пользуется устройством без входа. Если это записи другого
            человека, нажмите «Не добавлять».
          </p>
        </div>
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <button
          type="button"
          onClick={() => {
            playClickSound();
            onImport();
          }}
          className="flex-1 min-h-[52px] px-4 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-black text-base cursor-pointer"
        >
          Это мои записи — добавить в мой дневник
        </button>
        <button
          type="button"
          onClick={() => {
            playClickSound();
            onDismiss();
          }}
          className="min-h-[52px] px-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-bold text-base cursor-pointer"
        >
          Не добавлять
        </button>
      </div>
    </section>
  );
};
