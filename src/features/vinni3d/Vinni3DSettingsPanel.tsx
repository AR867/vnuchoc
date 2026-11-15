/**
 * Settings of the 3D Vinni: on / off, lightweight Vinni, effects, fewer particles, less movement, the welcome
 * animation and the quality. Every switch is a real `switch` with a name and a state, large enough to press; changes
 * apply at once (the scene is rebuilt only when the quality or the 3D/flat choice changes).
 */
import React, { useMemo } from 'react';
import { useSettings } from '../../context/SettingsContext';
import { readEnvironment } from '../../vinnie3d/capability.ts';
import { planVinni, type VinniQualityChoice } from './VinniPerformanceManager.ts';
import { settingsToVinniInput } from './Vinni3D';

interface Row {
  key: 'vinni3d' | 'vinniLite' | 'vinniEffects' | 'vinniReduceParticles' | 'vinniReduceMovement' | 'vinniWelcomeAnimation';
  title: string;
  hint: string;
  /** value when the setting was never touched */
  fallback: boolean;
}

const ROWS: Row[] = [
  { key: 'vinni3d', title: '3D-Винни', hint: 'Объёмный Винни с живой мимикой и жестами. Если выключить — останется плоская картинка.', fallback: true },
  { key: 'vinniLite', title: 'Лёгкий Винни', hint: 'Плоская картинка вместо 3D: меньше нагрузки на телефон и заряд батареи.', fallback: false },
  { key: 'vinniEffects', title: 'Эффекты', hint: 'Мягкий свет, искры, сердечки, конфетти. Выключите, если они отвлекают.', fallback: true },
  { key: 'vinniReduceParticles', title: 'Меньше частиц', hint: 'Оставляет совсем немного искр и сердечек.', fallback: false },
  { key: 'vinniReduceMovement', title: 'Меньше движения Винни', hint: 'Винни не двигается сам по себе и показывает спокойные неподвижные позы.', fallback: false },
  { key: 'vinniWelcomeAnimation', title: 'Появление при первом запуске', hint: 'Винни выходит из мягкого света и машет рукой.', fallback: true },
];

const QUALITY: Array<{ id: VinniQualityChoice; label: string }> = [
  { id: 'auto', label: 'Авто' },
  { id: 'high', label: 'Высокое' },
  { id: 'medium', label: 'Среднее' },
  { id: 'low', label: 'Низкое' },
];

const TIER_LABEL = { high: 'высокое', medium: 'среднее', low: 'низкое' } as const;

export const Vinni3DSettingsPanel: React.FC = () => {
  const { settings, updateSettings, playClickSound } = useSettings();
  const plan = useMemo(() => planVinni(readEnvironment(), settingsToVinniInput(settings as unknown as Record<string, unknown>)), [settings]);
  const quality: VinniQualityChoice = settings.vinniQuality ?? 'auto';
  const status =
    plan.mode === 'fallback'
      ? plan.reason === 'disabled-by-user' || plan.reason === 'lite-by-user'
        ? 'Сейчас показывается плоский Винни (по вашему выбору).'
        : 'На этом устройстве 3D недоступен — показывается плоский Винни.'
      : `Сейчас: 3D-Винни, качество ${TIER_LABEL[plan.tier]}${quality === 'auto' ? ' (подобрано по устройству)' : ''}${plan.animated ? '' : ', без движения'}.`;

  return (
    <section aria-labelledby="vinni3d-settings-title" className="rounded-3xl bg-gradient-to-br from-[#0B1F4D] to-[#143A7B] p-5 sm:p-6 text-white space-y-4" data-testid="vinni3d-settings">
      <div className="space-y-1">
        <h2 id="vinni3d-settings-title" className="text-xl sm:text-2xl font-black">
          3D-Винни
        </h2>
        <p className="text-xs sm:text-sm text-sky-100/90 leading-relaxed">Здесь можно сделать Винни спокойнее или легче для вашего телефона. Изменения действуют сразу.</p>
        <p className="text-xs sm:text-sm font-bold text-sky-200" role="status" data-testid="vinni3d-status">
          {status}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {ROWS.map((row) => {
          const on = settings[row.key] ?? row.fallback;
          return (
            <div key={row.key} className="p-4 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-between gap-3">
              <div>
                <div className="font-extrabold text-sm sm:text-base">{row.title}</div>
                <div className="text-xs text-sky-200/85 mt-0.5 leading-snug">{row.hint}</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={row.title}
                data-testid={`vinni3d-switch-${row.key}`}
                onClick={() => {
                  playClickSound();
                  updateSettings({ [row.key]: !on } as Partial<typeof settings>);
                }}
                className={`w-14 h-8 rounded-full transition-colors relative shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-300 ${on ? 'bg-sky-400' : 'bg-slate-600'}`}
              >
                <span className={`absolute top-1 w-6 h-6 rounded-full bg-[#06132E] transition-transform ${on ? 'left-7' : 'left-1'}`} />
              </button>
            </div>
          );
        })}
      </div>

      <div className="p-4 rounded-2xl bg-white/10 border border-white/15 space-y-2" role="radiogroup" aria-label="Качество 3D-Винни">
        <div className="font-extrabold text-sm sm:text-base">Качество 3D</div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {QUALITY.map((q) => {
            const active = quality === q.id;
            return (
              <button
                key={q.id}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`vinni3d-quality-${q.id}`}
                onClick={() => {
                  playClickSound();
                  updateSettings({ vinniQuality: q.id });
                }}
                className={`min-h-[44px] py-2 px-3 rounded-xl font-extrabold text-xs sm:text-sm border transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-300 ${
                  active ? 'bg-sky-400 border-sky-300 text-[#06132E]' : 'bg-white/10 hover:bg-white/15 border-white/15 text-sky-100'
                }`}
              >
                {q.label}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-sky-200/85 leading-snug">«Авто» подбирает качество по устройству и само снижает его, если картинка идёт рывками.</p>
      </div>
    </section>
  );
};

export default Vinni3DSettingsPanel;
