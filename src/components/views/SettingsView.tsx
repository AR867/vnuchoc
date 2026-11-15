import React from 'react';
import {
  Type,
  Sun,
  Moon,
  Sparkles,
  Volume2,
  Contrast,
  RotateCcw,
  Smartphone,
  LayoutGrid,
  SlidersHorizontal,
} from 'lucide-react';
import { useSettings } from '../../context/SettingsContext';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { VinniMascot, VinniSectionCompanion } from '../VinniMascot';
import { Vinni3DSettingsPanel } from '../../features/vinni3d/Vinni3DSettingsPanel';

interface SettingsViewProps {
  onReturnHome: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ onReturnHome }) => {
  const { settings, updateSettings, playClickSound, speakText } = useSettings();
  const [settingsSaved, setSettingsSaved] = React.useState(false);
  const [eventTriggerKey, setEventTriggerKey] = React.useState(0);

  const handleUpdateSettingsWithReaction = (patch: Partial<typeof settings>) => {
    updateSettings(patch);
    setSettingsSaved(true);
    setEventTriggerKey((k) => k + 1);
  };

  const handleReset = () => {
    playClickSound();
    handleUpdateSettingsWithReaction({
      fontSize: 'normal',
      theme: 'light',
      contrast: false,
      reduceMotion: false,
      soundEnabled: true,
      ttsEnabled: true,
      ttsAutoRead: false,
      ttsRate: 1,
      simplifiedMode: false,
      holidayTheme: true,
      vinniAutoAnimations: true,
      vinniIntensity: 'normal',
      vinniExtraAnimations: true,
      vinniBehaviorMode: 'active',
      vinniSize: 'normal',
      vinniVisualIntensity: 'full',
      vinniInteractive: true,
    });
  };

  const isAutoAnimEnabled =
    settings.vinniAutoAnimations !== undefined
      ? settings.vinniAutoAnimations
      : settings.vinniExtraAnimations !== false;

  const currentIntensity: 'calm' | 'normal' =
    settings.vinniIntensity ||
    (settings.vinniBehaviorMode === 'calm' ? 'calm' : 'normal');

  return (
    <div className="max-w-3xl mx-auto space-y-6 animate-in fade-in pb-12">
      <div>
        <div className="text-xs font-extrabold uppercase tracking-wider text-sky-600 dark:text-sky-400">
          Комфорт и доступность
        </div>
        <h1 className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-white tracking-tight mt-0.5">
          Персональные настройки сервиса
        </h1>
        <p className="text-base text-slate-600 dark:text-slate-300 mt-1">
          Настройте удобный размер шрифта, тему оформления, озвучивание и поведение виртуального помощника Винни.
        </p>
      </div>

      {/* Contextual Vinni 8.0 Companion in Settings */}
      <VinniSectionCompanion
        section="settings"
        settingsSaved={settingsSaved}
        eventTriggerKey={eventTriggerKey}
      />

      {/* ===================================================================== */}
      {/* ЧАСТЬ 4: УПРОЩЁННЫЕ НАСТРОЙКИ ВИННИ (4 основные опции)                 */}
      {/* ===================================================================== */}
      <section
        aria-label="Настройки виртуального помощника Винни"
        className="p-5 sm:p-7 rounded-3xl bg-gradient-to-br from-[#06132E] via-[#0B224E] to-[#0E367C] text-white border border-sky-400/35 shadow-xl space-y-5"
      >
        <div className="flex flex-col sm:flex-row items-center gap-4 pb-4 border-b border-sky-300/20">
          <div className="w-28 h-28 rounded-2xl bg-[#050E24]/70 border border-sky-400/35 flex items-center justify-center shrink-0 overflow-hidden">
            <VinniMascot size="md" showMiniWorld={false} showStatusCard={false} />
          </div>
          <div className="text-center sm:text-left space-y-1">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-sky-400/15 border border-sky-300/30 text-xs font-extrabold uppercase tracking-wider text-sky-200">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Настройки помощника</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-white">
              Поведение Винни 💙
            </h2>
            <p className="text-xs sm:text-sm font-medium text-sky-100/90 leading-relaxed">
              Винни меняет анимации автоматически каждые 15 секунд и адаптируется к разделам сайта. Здесь вы можете настроить комфортный для вас режим.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {/* 1. Автоматические анимации: включены / выключены */}
          <div className="p-4 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-between gap-3">
            <div>
              <div className="font-extrabold text-sm sm:text-base text-white">
                Автоматические анимации
              </div>
              <div className="text-xs text-sky-200/85 mt-0.5">
                {isAutoAnimEnabled ? 'Включены (смена каждые 15 сек)' : 'Выключены'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                const next = !isAutoAnimEnabled;
                updateSettings({
                  vinniAutoAnimations: next,
                  vinniExtraAnimations: next,
                });
              }}
              className={`w-14 h-8 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                isAutoAnimEnabled ? 'bg-sky-400' : 'bg-slate-600'
              }`}
              aria-label="Переключить автоматические анимации Винни"
            >
              <span
                className={`absolute top-1 w-6 h-6 rounded-full bg-[#06132E] transition-transform ${
                  isAutoAnimEnabled ? 'left-7' : 'left-1'
                }`}
              />
            </button>
          </div>

          {/* 2. Интенсивность: спокойная / обычная */}
          <div className="p-4 rounded-2xl bg-white/10 border border-white/15 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-sm sm:text-base text-white">
                Интенсивность
              </span>
              <span className="text-xs font-bold text-sky-200">
                {currentIntensity === 'calm' ? 'Спокойная' : 'Обычная'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'calm', label: 'Спокойная' },
                { id: 'normal', label: 'Обычная' },
              ].map((opt) => {
                const active = currentIntensity === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      playClickSound();
                      updateSettings({
                        vinniIntensity: opt.id as 'calm' | 'normal',
                        vinniBehaviorMode: opt.id === 'calm' ? 'calm' : 'active',
                      });
                    }}
                    className={`py-2 px-3 rounded-xl font-extrabold text-xs sm:text-sm border transition-all cursor-pointer ${
                      active
                        ? 'bg-sky-400 border-sky-300 text-[#06132E] shadow-xs'
                        : 'bg-white/10 hover:bg-white/15 border-white/15 text-sky-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Звуковые эффекты: включены / выключены */}
          <div className="p-4 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-between gap-3">
            <div>
              <div className="font-extrabold text-sm sm:text-base text-white">
                Звуковые эффекты
              </div>
              <div className="text-xs text-sky-200/85 mt-0.5">
                {settings.soundEnabled ? 'Включены (мягкий отклик)' : 'Выключены'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                updateSettings({ soundEnabled: !settings.soundEnabled });
              }}
              className={`w-14 h-8 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                settings.soundEnabled ? 'bg-sky-400' : 'bg-slate-600'
              }`}
              aria-label="Переключить звуковые эффекты"
            >
              <span
                className={`absolute top-1 w-6 h-6 rounded-full bg-[#06132E] transition-transform ${
                  settings.soundEnabled ? 'left-7' : 'left-1'
                }`}
              />
            </button>
          </div>

          {/* 4. Уменьшение движения: включено / выключено */}
          <div className="p-4 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-between gap-3">
            <div>
              <div className="font-extrabold text-sm sm:text-base text-white">
                Уменьшение движения
              </div>
              <div className="text-xs text-sky-200/85 mt-0.5">
                {settings.reduceMotion ? 'Включено (статичный режим)' : 'Выключено'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                updateSettings({ reduceMotion: !settings.reduceMotion });
              }}
              className={`w-14 h-8 rounded-full transition-colors relative shrink-0 cursor-pointer ${
                settings.reduceMotion ? 'bg-sky-400' : 'bg-slate-600'
              }`}
              aria-label="Переключить уменьшение движения"
            >
              <span
                className={`absolute top-1 w-6 h-6 rounded-full bg-[#06132E] transition-transform ${
                  settings.reduceMotion ? 'left-7' : 'left-1'
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      <Vinni3DSettingsPanel />

      <div className="space-y-4">
        {/* 0. Simplified Mode (Упрощённый режим) */}
        <div className="p-5 sm:p-6 bg-white dark:bg-[#0B1936] rounded-3xl border border-sky-200/80 dark:border-sky-800/60 shadow-xs flex items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-black text-lg sm:text-xl text-slate-900 dark:text-white">
              <LayoutGrid className="w-6 h-6 text-sky-600 dark:text-sky-400 flex-shrink-0" />
              <span>Упрощённый режим («Только главное»)</span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Скрывает второстепенные карточки и оставляет крупные кнопки первой необходимости в один столбец.
            </p>
          </div>
          <button
            onClick={() => {
              playClickSound();
              updateSettings({ simplifiedMode: !settings.simplifiedMode });
            }}
            className={`w-16 h-9 rounded-full transition-colors relative flex-shrink-0 cursor-pointer ${
              settings.simplifiedMode ? 'bg-sky-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
            aria-label="Переключить упрощённый режим"
          >
            <span
              className={`absolute top-1.5 w-6 h-6 rounded-full bg-white shadow-md transition-transform ${
                settings.simplifiedMode ? 'left-8' : 'left-1.5'
              }`}
            />
          </button>
        </div>

        {/* 0b. Holiday New Year Layer Toggle */}
        <div className="p-5 sm:p-6 bg-white dark:bg-[#0B1936] rounded-3xl border border-sky-200/80 dark:border-sky-800/60 shadow-xs flex items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-black text-lg sm:text-xl text-slate-900 dark:text-white">
              <span className="text-2xl flex-shrink-0">🎄</span>
              <span>Праздничное (новогоднее) оформление</span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Праздничный колпачок Винни и зимнее поздравление на главном экране. Можно отключить в любой момент.
            </p>
          </div>
          <button
            onClick={() => {
              playClickSound();
              updateSettings({ holidayTheme: settings.holidayTheme === false ? true : false });
            }}
            className={`w-16 h-9 rounded-full transition-colors relative flex-shrink-0 cursor-pointer ${
              settings.holidayTheme !== false ? 'bg-sky-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
            aria-label="Переключить новогоднее оформление"
          >
            <span
              className={`absolute top-1.5 w-6 h-6 rounded-full bg-white shadow-md transition-transform ${
                settings.holidayTheme !== false ? 'left-8' : 'left-1.5'
              }`}
            />
          </button>
        </div>

        {/* 1. Font Size */}
        <div className="p-5 sm:p-6 bg-white dark:bg-[#0B1936] rounded-3xl border border-sky-200/80 dark:border-sky-800/60 shadow-xs space-y-3">
          <div className="flex items-center gap-2.5 font-extrabold text-base sm:text-lg text-slate-900 dark:text-white">
            <Type className="w-5 h-5 text-sky-600 dark:text-sky-400" />
            <span>Размер шрифта</span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { id: 'normal', label: 'Обычный' },
              { id: 'large', label: 'Крупный' },
              { id: 'xl', label: 'Очень крупный' },
            ].map((opt) => (
              <button
                key={opt.id}
                onClick={() => {
                  playClickSound();
                  updateSettings({ fontSize: opt.id as any });
                }}
                className={`py-3 px-2 rounded-2xl font-extrabold text-sm sm:text-base border transition-all cursor-pointer ${
                  settings.fontSize === opt.id
                    ? 'bg-[#0B224E] dark:bg-sky-500 border-[#0B224E] dark:border-sky-400 text-white dark:text-slate-950 shadow-xs'
                    : 'bg-[#F4F8FD] dark:bg-[#071229] border-sky-200/80 dark:border-sky-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* 2. Theme */}
        <div className="p-5 sm:p-6 bg-white dark:bg-[#0B1936] rounded-3xl border border-sky-200/80 dark:border-sky-800/60 shadow-xs space-y-3">
          <div className="flex items-center gap-2.5 font-extrabold text-base sm:text-lg text-slate-900 dark:text-white">
            <Sun className="w-5 h-5 text-sky-600 dark:text-sky-400" />
            <span>Тема оформления</span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { id: 'light', label: 'Светлая', icon: <Sun className="w-4 h-4" /> },
              { id: 'dark', label: 'Тёмная', icon: <Moon className="w-4 h-4" /> },
              { id: 'system', label: 'Системная', icon: <Sparkles className="w-4 h-4" /> },
            ].map((opt) => (
              <button
                key={opt.id}
                onClick={() => {
                  playClickSound();
                  updateSettings({ theme: opt.id as any });
                }}
                className={`py-3 px-2 rounded-2xl font-extrabold text-sm sm:text-base border flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  settings.theme === opt.id
                    ? 'bg-[#0B224E] dark:bg-sky-500 border-[#0B224E] dark:border-sky-400 text-white dark:text-slate-950 shadow-xs'
                    : 'bg-[#F4F8FD] dark:bg-[#071229] border-sky-200/80 dark:border-sky-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {opt.icon}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 3. High Contrast Switch */}
        <div className="p-5 sm:p-6 bg-white dark:bg-[#0B1936] rounded-3xl border border-sky-200/80 dark:border-sky-800/60 shadow-xs flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 font-bold text-base sm:text-lg text-slate-900 dark:text-white">
              <Contrast className="w-5 h-5 text-sky-600 dark:text-sky-400" />
              <span>Повышенный контраст</span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Чёткие контрастные рамки и максимальная разборчивость текста для удобства чтения.
            </p>
          </div>
          <button
            onClick={() => {
              playClickSound();
              updateSettings({ contrast: !settings.contrast });
            }}
            className={`w-14 h-8 rounded-full transition-colors relative flex-shrink-0 cursor-pointer ${
              settings.contrast ? 'bg-sky-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
            aria-label="Переключить высокий контраст"
          >
            <span
              className={`absolute top-1 w-6 h-6 rounded-full bg-white shadow-md transition-transform ${
                settings.contrast ? 'left-7' : 'left-1'
              }`}
            />
          </button>
        </div>

        {/* 4. Text to speech auto-read */}
        <div className="p-5 sm:p-6 bg-white dark:bg-[#0B1936] rounded-3xl border border-sky-200/80 dark:border-sky-800/60 shadow-xs flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 font-bold text-base sm:text-lg text-slate-900 dark:text-white">
              <Volume2 className="w-5 h-5 text-sky-600 dark:text-sky-400" />
              <span>Озвучивать ответы Винни автоматически</span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Помощник будет читать вслух каждый свой ответ сразу после его появления.
            </p>
          </div>
          <button
            onClick={() => {
              playClickSound();
              updateSettings({ ttsAutoRead: !settings.ttsAutoRead });
            }}
            className={`w-14 h-8 rounded-full transition-colors relative flex-shrink-0 cursor-pointer ${
              settings.ttsAutoRead ? 'bg-sky-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
            aria-label="Автоматическое озвучивание"
          >
            <span
              className={`absolute top-1 w-6 h-6 rounded-full bg-white shadow-md transition-transform ${
                settings.ttsAutoRead ? 'left-7' : 'left-1'
              }`}
            />
          </button>
        </div>

        {/* 5. TTS Speed */}
        <div className="p-5 sm:p-6 bg-white dark:bg-[#0B1936] rounded-3xl border border-sky-200/80 dark:border-sky-800/60 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-base sm:text-lg text-slate-900 dark:text-white block">
              Скорость голоса помощника
            </span>
            <button
              onClick={() => {
                playClickSound();
                speakText('Здравствуйте! Я Винни, ваш добрый помощник. Сейчас включена комфортная для вас скорость речи.');
              }}
              className="px-3.5 py-1.5 rounded-xl bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 text-xs font-extrabold hover:bg-sky-200 transition-colors cursor-pointer"
            >
              🔊 Проверить голос
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { val: 0.8, label: 'Медленно (0.8x)' },
              { val: 1.0, label: 'Обычно (1.0x)' },
              { val: 1.25, label: 'Быстро (1.25x)' },
            ].map((r) => (
              <button
                key={r.val}
                onClick={() => {
                  playClickSound();
                  updateSettings({ ttsRate: r.val });
                }}
                className={`py-3 px-2 rounded-2xl font-extrabold text-sm border transition-all cursor-pointer ${
                  settings.ttsRate === r.val
                    ? 'bg-[#0B224E] dark:bg-sky-500 border-[#0B224E] dark:border-sky-400 text-white dark:text-slate-950 shadow-xs'
                    : 'bg-[#F4F8FD] dark:bg-[#071229] border-sky-200/80 dark:border-sky-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {/* 6. PWA App Installation Status */}
        <div className="p-5 sm:p-6 bg-white dark:bg-[#0B1936] rounded-3xl border border-sky-200/80 dark:border-sky-800/60 shadow-xs space-y-3">
          <div className="flex items-center gap-2.5 font-bold text-base sm:text-lg text-slate-900 dark:text-white">
            <Smartphone className="w-5 h-5 text-sky-600 dark:text-sky-400" />
            <span>Установка на домашний экран (PWA)</span>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            Установите «Внучок» как отдельное мобильное приложение на свой телефон или планшет для быстрого входа без браузерных вкладок.
          </p>
          <PWAInstallButton variant="settings" />
        </div>

        {/* Reset settings & Return Home buttons */}
        <div className="pt-2 flex flex-col sm:flex-row gap-3">
          <button
            onClick={handleReset}
            className="flex-1 py-3.5 px-4 rounded-2xl border border-sky-200 dark:border-sky-800 bg-white dark:bg-[#0B1936] hover:bg-sky-50 dark:hover:bg-[#10254F] text-slate-700 dark:text-slate-200 font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Сбросить настройки по умолчанию</span>
          </button>

          <button
            onClick={() => {
              playClickSound();
              onReturnHome();
            }}
            className="flex-1 py-3.5 px-4 rounded-2xl bg-sky-600 hover:bg-sky-500 text-white font-extrabold text-sm shadow-sm text-center cursor-pointer transition-colors"
          >
            Вернуться на главную
          </button>
        </div>
      </div>
    </div>
  );
};
