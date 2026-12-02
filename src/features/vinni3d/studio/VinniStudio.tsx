/**
 * Vinni 3D Studio — an internal tool (administrators, and any build in development mode). It is not linked for
 * ordinary people and refuses them if they open the address. It shows the live 3D Vinni next to controls for every
 * mode, gesture, emotion of the registry and effect, with sliders for movement, speed, glow and effect strength, a
 * quality switch, the flat fallback, a check of the transitions and live diagnostics.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { VinniMascot } from '../../../components/VinniMascot';
import { CLIP_IDS, type ClipId } from '../VinniAnimationTypes.ts';
import { CLIPS } from '../VinniAnimationRegistry.ts';
import { EFFECT_KINDS } from '../VinniEffectSystem.ts';
import { expressionFor } from '../VinniEmotionController.ts';
import type { VinniQualityChoice } from '../VinniPerformanceManager.ts';
import type { VinniRuntime } from '../VinniRuntime.ts';
import { Vinni3D } from '../Vinni3D';
import { canOpenVinniStudio } from './studioAccess.ts';
import { groupedEmotions, measureTransitions, MODE_LABEL, type TransitionReport } from './studioTools.ts';

export { canOpenVinniStudio };

const btn = 'min-h-[40px] px-3 py-1.5 rounded-xl border text-sm font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-400';
const idle = 'bg-white border-slate-300 text-slate-800 hover:bg-sky-50';
const active = 'bg-sky-700 border-sky-800 text-white';

export const VinniStudio: React.FC<{ onNavigate?: (v: 'home') => void }> = ({ onNavigate }) => {
  const { user } = useAuth();
  const [rt, setRt] = useState<VinniRuntime | null>(null);
  const [quality, setQuality] = useState<VinniQualityChoice>('auto');
  const [flat, setFlat] = useState(false);
  const [group, setGroup] = useState(0);
  const [emotion, setEmotion] = useState<number | null>(null);
  const [intensity, setIntensity] = useState(1);
  const [speed, setSpeed] = useState(1);
  const [glow, setGlow] = useState(1);
  const [fxStrength, setFxStrength] = useState(0.7);
  const [still, setStill] = useState(false);
  const [report, setReport] = useState<TransitionReport | null>(null);
  const [tick, setTick] = useState(0);
  const groups = useMemo(groupedEmotions, []);

  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 500);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (!rt) return;
    rt.engine.setIntensity(intensity);
    rt.engine.setSpeed(speed);
    rt.engine.setGlow(glow);
    rt.poke();
  }, [rt, intensity, speed, glow]);
  useEffect(() => {
    rt?.setAnimated(!still);
  }, [rt, still]);

  if (!canOpenVinniStudio(user)) {
    return (
      <div className="max-w-xl mx-auto p-6 space-y-3" data-testid="vinni-studio-denied">
        <h1 className="text-2xl font-black text-slate-900">Раздел недоступен</h1>
        <p className="text-slate-600">Vinni 3D Studio — служебный инструмент для администратора.</p>
        {onNavigate && (
          <button type="button" className={`${btn} ${idle}`} onClick={() => onNavigate('home')}>
            На главную
          </button>
        )}
      </div>
    );
  }

  const info = rt ? rt.info() : null;
  const dbg = rt ? rt.engine.debug() : null;
  void tick;
  const lookup = (code: number | null) => (code ? groups.flatMap((g) => g.emotions).find((e) => e.code === code) : undefined);
  const chosen = lookup(emotion);

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-5" data-testid="vinni-studio">
      <header className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-black text-slate-900">Vinni 3D Studio</h1>
        <p className="text-sm text-slate-600">Служебный экран: просмотр всех режимов, жестов, 100 эмоций и эффектов, проверка переходов, запасного варианта и качества.</p>
      </header>

      <div className="grid lg:grid-cols-[minmax(320px,420px)_1fr] gap-5">
        {/* ---- stage */}
        <section aria-label="Сцена" className="space-y-3">
          <div className="rounded-3xl bg-gradient-to-b from-sky-50 to-sky-200 border border-sky-200 p-3 flex justify-center" data-testid="vinni-studio-stage">
            {flat ? <VinniMascot size="hero" showMiniWorld={false} showStatusCard={false} /> : <Vinni3D key={quality} size="hero" height={420} forceQuality={quality} onRuntime={setRt} mode="idle" label="Винни, студия" />}
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Качество">
            {(['auto', 'high', 'medium', 'low'] as VinniQualityChoice[]).map((q) => (
              <button key={q} type="button" aria-pressed={quality === q} className={`${btn} ${quality === q ? active : idle}`} onClick={() => setQuality(q)} data-testid={`studio-quality-${q}`}>
                {q === 'auto' ? 'Авто' : q === 'high' ? 'Высокое' : q === 'medium' ? 'Среднее' : 'Низкое'}
              </button>
            ))}
            <button type="button" aria-pressed={flat} className={`${btn} ${flat ? active : idle}`} onClick={() => setFlat((v) => !v)} data-testid="studio-flat">
              Запасной (плоский)
            </button>
            <button type="button" aria-pressed={still} className={`${btn} ${still ? active : idle}`} onClick={() => setStill((v) => !v)} data-testid="studio-still">
              Без движения
            </button>
          </div>
          <div className="rounded-2xl bg-slate-900 text-sky-100 p-3 text-xs font-mono space-y-0.5" data-testid="studio-diagnostics" aria-live="off">
            <div>уровень: {info?.tier ?? '—'} · цикл: {info ? (info.loopRunning ? 'работает' : 'стоит') : '—'} · {info ? Math.round(info.fps) : 0} кадр/с</div>
            <div>режим: {dbg?.mode ?? '—'} · жест: {dbg?.gesture ?? '—'} · очередь жестов: {dbg?.gestureQueue.join(', ') || '—'}</div>
            <div>эмоция: {dbg?.emotion ?? '—'} · очередь эмоций: {dbg?.emotionQueue.join(', ') || '—'}</div>
            <div>эффектов: {info?.effects ?? 0} · частиц: {info?.particles ?? 0}</div>
            <div>draw calls: {info?.resources.drawCalls ?? 0} · треугольников: {info?.resources.triangles ?? 0} · геометрий: {info?.resources.geometries ?? 0} · текстур: {info?.resources.textures ?? 0}</div>
            <div>
              модель: {rt ? `${rt.scene.model.report.triangles} треуг., ${Object.keys(rt.scene.model.bones).length} костей, ${rt.scene.model.report.missingMorphs.length === 0 ? 'все морфы на месте' : `нет морфов: ${rt.scene.model.report.missingMorphs.length}`}` : '—'}
            </div>
          </div>
        </section>

        {/* ---- controls */}
        <section aria-label="Управление" className="space-y-5">
          <div>
            <h2 className="font-black text-slate-900 mb-2">Режимы анимации</h2>
            <div className="flex flex-wrap gap-2">
              {CLIP_IDS.map((id: ClipId) => (
                <button
                  key={id}
                  type="button"
                  className={`${btn} ${dbg?.mode === id || dbg?.gesture === id ? active : idle}`}
                  data-testid={`studio-mode-${id}`}
                  onClick={() => {
                    if (!rt) return;
                    if (CLIPS[id].kind === 'oneshot') rt.engine.playGesture({ id, force: true });
                    else rt.engine.setMode(id);
                    rt.poke();
                  }}
                >
                  {MODE_LABEL[id]}
                </button>
              ))}
              <button type="button" className={`${btn} ${idle}`} onClick={() => rt?.engine.cancelGesture()}>
                Отменить жест
              </button>
              <button type="button" className={`${btn} ${idle}`} onClick={() => { rt?.engine.appear(); rt?.poke(); }} data-testid="studio-appear">
                Появление
              </button>
            </div>
          </div>

          <div>
            <h2 className="font-black text-slate-900 mb-2">Эмоции реестра (100)</h2>
            <div className="flex flex-wrap gap-1.5 mb-2" role="tablist" aria-label="Группы эмоций">
              {groups.map((g, i) => (
                <button
                  key={g.id}
                  id={`studio-tab-${g.id}`}
                  role="tab"
                  aria-selected={group === i}
                  aria-controls="studio-emotions"
                  tabIndex={group === i ? 0 : -1}
                  type="button"
                  className={`${btn} ${group === i ? active : idle}`}
                  onClick={() => setGroup(i)}
                  onKeyDown={(event) => {
                    let next: number;
                    switch (event.key) {
                      case 'Home': next = 0; break;
                      case 'End': next = groups.length - 1; break;
                      case 'ArrowLeft': next = (i + groups.length - 1) % groups.length; break;
                      case 'ArrowRight': next = (i + 1) % groups.length; break;
                      default: return;
                    }
                    event.preventDefault();
                    setGroup(next);
                    document.getElementById(`studio-tab-${groups[next].id}`)?.focus();
                  }}
                >
                  {g.range} · {g.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2" role="tabpanel" id="studio-emotions" aria-labelledby={`studio-tab-${groups[group].id}`}>
              {groups[group].emotions.map((e) => (
                <button
                  key={e.code}
                  type="button"
                  data-testid={`studio-emotion-${e.code}`}
                  className={`${btn} ${emotion === e.code ? active : idle}`}
                  onClick={() => {
                    setEmotion(e.code);
                    rt?.engine.setEmotion(e.code, { force: true, sticky: true, priority: 5 });
                    rt?.poke();
                  }}
                >
                  {e.code}. {e.nameRu}
                </button>
              ))}
              <button type="button" className={`${btn} ${idle}`} onClick={() => { setEmotion(null); rt?.engine.clearEmotion(); rt?.poke(); }}>
                Снять эмоцию
              </button>
            </div>
            {chosen && (
              <p className="mt-2 text-xs text-slate-600" data-testid="studio-emotion-details">
                глаза: {chosen.eyeVariant} · рот: {chosen.mouthVariant} · движение: {chosen.motionPattern} · поза: {chosen.baseState} · жест: {expressionFor(chosen).gesture ?? '—'} · эффект: {expressionFor(chosen).effects[0].kind} {chosen.particleSymbol} · приоритет {chosen.priority}, перезарядка {chosen.cooldownMs} мс
              </p>
            )}
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            {[
              ['Движение', intensity, setIntensity, 0.4, 1.4, 0.05],
              ['Скорость', speed, setSpeed, 0.5, 1.6, 0.05],
              ['Свечение', glow, setGlow, 0, 1.5, 0.05],
            ].map(([label, value, set, min, max, stepV]) => (
              <label key={label as string} className="text-sm font-bold text-slate-800 space-y-1 block">
                {label as string}: {(value as number).toFixed(2)}
                <input type="range" className="w-full" min={min as number} max={max as number} step={stepV as number} value={value as number} onChange={(e) => (set as (n: number) => void)(Number(e.target.value))} />
              </label>
            ))}
          </div>

          <div>
            <h2 className="font-black text-slate-900 mb-2">Эффекты</h2>
            <label className="text-sm font-bold text-slate-800 block mb-2">
              Сила: {fxStrength.toFixed(2)}
              <input type="range" className="w-full" min={0.1} max={1} step={0.05} value={fxStrength} onChange={(e) => setFxStrength(Number(e.target.value))} />
            </label>
            <div className="flex flex-wrap gap-2">
              {EFFECT_KINDS.map((k) => (
                <button key={k} type="button" className={`${btn} ${idle}`} data-testid={`studio-fx-${k}`} onClick={() => { rt?.fx.system.request({ kind: k, owner: 'studio', strength: fxStrength, durationMs: 4000 }); rt?.poke(); }}>
                  {k}
                </button>
              ))}
              <button type="button" className={`${btn} ${idle}`} onClick={() => rt?.fx.system.stop('studio')}>
                Остановить
              </button>
              <button type="button" className={`${btn} ${idle}`} onClick={() => rt?.fx.configure({ enabled: !(rt.fx.system.settings.enabled) })}>
                Эффекты: вкл/выкл
              </button>
              <button type="button" className={`${btn} ${idle}`} onClick={() => rt?.fx.configure({ reduceParticles: !(rt.fx.system.settings.reduceParticles) })}>
                Меньше частиц: вкл/выкл
              </button>
            </div>
          </div>

          <div>
            <h2 className="font-black text-slate-900 mb-2">Проверка переходов</h2>
            <button type="button" className={`${btn} ${idle}`} data-testid="studio-check-transitions" onClick={() => setReport(measureTransitions())}>
              Проверить переходы
            </button>
            {report && (
              <p className={`mt-2 text-sm font-bold ${report.ok ? 'text-emerald-700' : 'text-red-700'}`} role="status" data-testid="studio-transition-report">
                {report.ok ? 'Скачков нет' : 'Есть скачок'}: наибольший шаг за кадр {(report.worstStep * 100).toFixed(1)} % диапазона ({report.where}), кадров проверено {report.frames}.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

export default VinniStudio;
