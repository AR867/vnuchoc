/**
 * Helpers of the Vinni 3D Studio that need no browser: the transition check (runs the real animation engine through
 * every mode, gesture and a spread of emotions and reports the biggest single-frame movement of any channel) and the
 * grouping of the registry for the emotion browser.
 */
import { VINNI_EMOTION_GROUPS, VINNI_EMOTION_REGISTRY, type VinniEmotionDefinition, type VinniEmotionGroup } from '../../../utils/vinniEmotions100.ts';
import { CLIP_IDS, FRAME_KEYS, FRAME_LIMITS, type ClipId, type VinniFrame } from '../VinniAnimationTypes.ts';
import { CLIPS } from '../VinniAnimationRegistry.ts';
import { VinniAnimationController } from '../VinniAnimationController.ts';

export interface TransitionReport {
  /** frames simulated */
  frames: number;
  /** the largest one-frame step of any channel, as a share of the channel's range */
  worstStep: number;
  /** where it happened, e.g. «mode:sleeping · blinkL» */
  where: string;
  ok: boolean;
}

/** One-frame steps above this share of a channel's range count as a jump (a blink is exempt: it is quick by nature). */
export const JUMP_LIMIT = 0.2;

export function measureTransitions(seed = 1): TransitionReport {
  const a = new VinniAnimationController({ seed });
  const dt = 1 / 60;
  let prev = { ...a.frame } as VinniFrame;
  let frames = 0;
  let worst = 0;
  let where = '';
  const step = (label: string, n: number) => {
    for (let i = 0; i < n; i++) {
      const f = a.update(dt);
      frames++;
      for (const k of FRAME_KEYS) {
        if (k === 'blinkL' || k === 'blinkR') continue;
        const lim = FRAME_LIMITS[k] ?? [-3, 3];
        const d = Math.abs(f[k] - prev[k]) / (lim[1] - lim[0]);
        if (d > worst) {
          worst = d;
          where = `${label} · ${k}`;
        }
      }
      prev = { ...f };
    }
  };
  step('idle', 90);
  for (const id of CLIP_IDS) {
    if (CLIPS[id].kind === 'loop') {
      a.setMode(id);
      step(`mode:${id}`, 100);
    } else {
      a.playGesture({ id, force: true });
      step(`gesture:${id}`, Math.round((CLIPS[id].durationMs / 1000) * 60) + 30);
    }
  }
  a.setMode('idle');
  const codes = VINNI_EMOTION_REGISTRY.filter((_, i) => i % 7 === 0).map((e) => e.code);
  for (const c of codes) {
    a.setEmotion(c, { force: true, priority: 5 });
    step(`emotion:${c}`, 45);
  }
  a.clearEmotion();
  step('emotion:clear', 60);
  return { frames, worstStep: worst, where, ok: worst < JUMP_LIMIT };
}

export interface EmotionGroupView {
  id: VinniEmotionGroup;
  label: string;
  range: string;
  emotions: VinniEmotionDefinition[];
}

export function groupedEmotions(): EmotionGroupView[] {
  return VINNI_EMOTION_GROUPS.map((g) => ({ id: g.id, label: g.label, range: g.rangeLabel, emotions: VINNI_EMOTION_REGISTRY.filter((e) => e.group === g.id) }));
}

export const MODE_LABEL: Record<ClipId, string> = {
  idle: 'Покой',
  greeting: 'Приветствие',
  speaking: 'Говорит',
  listening: 'Слушает',
  thinking: 'Думает',
  explaining: 'Объясняет',
  celebrating: 'Празднует',
  helping: 'Помогает',
  warning: 'Предупреждает',
  comforting: 'Утешает',
  sleeping: 'Спит',
  reacting: 'Реагирует',
  waving: 'Машет',
  pointing: 'Показывает',
  dancing: 'Танцует',
  laughing: 'Смеётся',
};
