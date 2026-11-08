import React, { useState } from 'react';
import { Download, Smartphone, CheckCircle, X, HelpCircle, Share2, PlusSquare } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { useSettings } from '../../context/SettingsContext';

interface PWAInstallButtonProps {
  variant?: 'header' | 'banner' | 'settings' | 'compact';
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  className = '',
}) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const { playClickSound } = useSettings();
  const [showManualModal, setShowManualModal] = useState(false);
  const [installedSuccess, setInstalledSuccess] = useState(false);

  // If already installed and running standalone
  if (isInstalled && variant !== 'settings') {
    return null;
  }

  if (isInstalled && variant === 'settings') {
    return (
      <div className="flex items-center gap-3 p-4 rounded-2xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-200">
        <CheckCircle className="w-5 h-5 text-teal-600 flex-shrink-0" />
        <div className="text-sm">
          <p className="font-bold">«Внучок» уже установлен как приложение</p>
          <p className="text-xs text-teal-700 dark:text-teal-300">
            Значок сервиса находится на главном экране вашего телефона.
          </p>
        </div>
      </div>
    );
  }

  const handleInstallClick = async () => {
    playClickSound();
    if (isInstallable) {
      const outcome = await install();
      if (outcome) {
        setInstalledSuccess(true);
        setTimeout(() => setInstalledSuccess(false), 5000);
      }
    } else {
      setShowManualModal(true);
    }
  };

  // Banner variant for home view
  if (variant === 'banner') {
    return (
      <>
        <div className={`p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-teal-600 to-cyan-600 text-white shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${className}`}>
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center flex-shrink-0 text-2xl">
              📱
            </div>
            <div>
              <h3 className="font-black text-base sm:text-lg leading-tight">
                Установите «Внучок» на телефон
              </h3>
              <p className="text-xs sm:text-sm text-teal-100 mt-0.5 leading-snug">
                Работает как обычное приложение: отдельный значок на экране, крупный шрифт и быстрый доступ.
              </p>
            </div>
          </div>
          <button
            onClick={handleInstallClick}
            type="button"
            className="flex-shrink-0 px-5 py-3 rounded-2xl bg-white hover:bg-slate-100 text-teal-900 font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 shadow-md transition-all active:scale-95"
          >
            <Download className="w-5 h-5 text-teal-700" />
            <span>Установить на экран</span>
          </button>
        </div>

        {showManualModal && renderModal()}
      </>
    );
  }

  // Header compact variant
  return (
    <>
      <button
        onClick={handleInstallClick}
        type="button"
        title="Установить приложение «Внучок» на домашний экран"
        aria-label="Установить приложение Внучок"
        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 dark:hover:bg-teal-900/60 text-teal-700 dark:text-teal-300 font-bold text-xs sm:text-sm border border-teal-200 dark:border-teal-800 transition-all ${className}`}
      >
        <Smartphone className="w-4 h-4 text-teal-600 dark:text-teal-400" />
        <span className="hidden sm:inline">Установить</span>
        <span className="sm:hidden">На экран</span>
      </button>

      {showManualModal && renderModal()}
    </>
  );

  function renderModal() {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pwa-install-title"
      >
        <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl">📱</span>
              <h3 id="pwa-install-title" className="text-lg font-black text-slate-900 dark:text-slate-100">
                Как установить «Внучок»
              </h3>
            </div>
            <button
              onClick={() => setShowManualModal(false)}
              className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label="Закрыть подсказку"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            «Внучок» можно установить прямо из вашего браузера без скачивания лишних файлов — на экране появится удобный значок с роботом Винни.
          </p>

          {isIOS ? (
            <div className="p-4 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 space-y-3 text-sm text-slate-800 dark:text-slate-200">
              <p className="font-bold text-sky-900 dark:text-sky-300">
                Инструкция для iPhone и iPad:
              </p>
              <ol className="space-y-2 list-decimal list-inside text-xs sm:text-sm">
                <li>
                  Внизу браузера Safari нажмите кнопку <strong>«Поделиться»</strong> (значок квадрата со стрелкой вверх <Share2 className="w-3.5 h-3.5 inline text-sky-600" />).
                </li>
                <li>
                  Пролистайте список меню вниз и выберите <strong>«На экран Домой»</strong> (<PlusSquare className="w-3.5 h-3.5 inline text-sky-600" />).
                </li>
                <li>
                  В правом верхнем углу нажмите <strong>«Добавить»</strong>.
                </li>
              </ol>
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 space-y-3 text-sm text-slate-800 dark:text-slate-200">
              <p className="font-bold text-teal-900 dark:text-teal-300">
                Инструкция для Android (Chrome, Яндекс Браузер, Samsung):
              </p>
              <ol className="space-y-2 list-decimal list-inside text-xs sm:text-sm">
                <li>
                  Нажмите на <strong>три точки (меню)</strong> в правом верхнем углу браузера.
                </li>
                <li>
                  Выберите пункт <strong>«Установить приложение»</strong> или <strong>«Добавить на главный экран»</strong>.
                </li>
                <li>
                  Подтвердите установку — значок «Внучок» появится на рабочем столе телефона.
                </li>
              </ol>
            </div>
          )}

          <div className="pt-2">
            <button
              onClick={() => setShowManualModal(false)}
              className="w-full py-3 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold text-sm transition-colors"
            >
              Понятно, спасибо!
            </button>
          </div>
        </div>
      </div>
    );
  }
};
