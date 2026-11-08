import React from 'react';
import { AlertTriangle, PhoneCall, ShieldCheck, X, Ban, FileText } from 'lucide-react';
import { useSettings } from '../context/SettingsContext';

interface EmergencyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenScamSection: () => void;
}

export const EmergencyModal: React.FC<EmergencyModalProps> = ({ isOpen, onClose, onOpenScamSection }) => {
  const { playClickSound } = useSettings();

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="emergency-title"
    >
      <div className="relative w-full max-w-xl bg-white dark:bg-slate-900 border-2 border-red-500 rounded-3xl p-6 sm:p-8 shadow-2xl text-slate-900 dark:text-slate-100 max-h-[92vh] overflow-y-auto">
        <button
          onClick={() => {
            playClickSound();
            onClose();
          }}
          className="absolute top-5 right-5 p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
          aria-label="Закрыть памятку"
        >
          <X className="w-7 h-7" />
        </button>

        <div className="flex items-center gap-3 text-red-600 dark:text-red-400 mb-4">
          <div className="p-3 bg-red-100 dark:bg-red-950/60 rounded-2xl">
            <AlertTriangle className="w-8 h-8" />
          </div>
          <div>
            <h2 id="emergency-title" className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Спокойствие! Вас не накажут
            </h2>
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-400">
              Пошаговый план, если вам звонят или пишут незнакомцы
            </p>
          </div>
        </div>

        <div className="space-y-4 my-6">
          <div className="flex items-start gap-3.5 p-4 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/40 rounded-2xl">
            <span className="flex-shrink-0 w-8 h-8 bg-red-600 text-white font-black rounded-full flex items-center justify-center text-lg">
              1
            </span>
            <div>
              <p className="font-bold text-lg text-red-900 dark:text-red-200">
                Прекратите разговор или переписку прямо сейчас!
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-300 mt-0.5">
                Нажмите красную кнопку сброса на телефоне. Не бойтесь показаться невежливым — мошенники специально не дают времени подумать.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5 p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 rounded-2xl">
            <span className="flex-shrink-0 w-8 h-8 bg-amber-600 text-white font-black rounded-full flex items-center justify-center text-lg">
              2
            </span>
            <div>
              <p className="font-bold text-lg text-amber-900 dark:text-amber-200">
                Никому не называйте коды и пароли
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-300 mt-0.5">
                Не сообщайте цифры из СМС, трехзначный код с оборота карты (CVV) и не устанавливайте никаких программ (AnyDesk, HopToDesk).
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5 p-4 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/40 rounded-2xl">
            <span className="flex-shrink-0 w-8 h-8 bg-blue-600 text-white font-black rounded-full flex items-center justify-center text-lg">
              3
            </span>
            <div>
              <p className="font-bold text-lg text-blue-900 dark:text-blue-200">
                Позвоните в свой банк сами
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-300 mt-0.5">
                Наберите номер с обратной стороны карты или короткий номер (Сбер — 900, ВТБ — 1000). Спросите оператора о состоянии счетов.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5 p-4 bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl">
            <span className="flex-shrink-0 w-8 h-8 bg-slate-700 dark:bg-slate-300 text-white dark:text-slate-900 font-black rounded-full flex items-center justify-center text-lg">
              4
            </span>
            <div>
              <p className="font-bold text-base text-slate-900 dark:text-slate-100">
                Сохраните доказательства и позвоните в полицию (102 или 112)
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
                Не удаляйте номер звонившего, СМС и чеки перевода. Они понадобятся сотрудникам полиции и банку.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <a
            href="tel:112"
            onClick={playClickSound}
            className="flex-1 inline-flex items-center justify-center gap-2 px-6 py-4 bg-red-600 hover:bg-red-700 text-white font-bold rounded-2xl shadow-lg transition-transform active:scale-95 text-center text-lg"
          >
            <PhoneCall className="w-5 h-5" /> Позвонить 112
          </a>
          <button
            onClick={() => {
              playClickSound();
              onClose();
              onOpenScamSection();
            }}
            className="flex-1 inline-flex items-center justify-center gap-2 px-6 py-4 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 font-bold rounded-2xl transition-transform active:scale-95 text-center text-base"
          >
            <ShieldCheck className="w-5 h-5" /> Все 20 схем защиты
          </button>
        </div>
      </div>
    </div>
  );
};
