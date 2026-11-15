/**
 * The small 3D Vinni of the «section companion» card (instructions, scam protection, academy, family, news, profile,
 * settings, favourites, sign-in). The card already decides what the section wants to say (`getVinniSectionBehavior`);
 * this avatar only turns that into a look of the 3D character: a section mode, a registry emotion, and a celebration
 * or a kind word when something just happened. Loaded lazily; the card keeps its flat Vinni as the stand-in.
 */
import React, { useEffect, useRef, useState } from 'react';
import type { VinniAnimationState, VinniSectionContextId } from '../../utils/vinniAnimationEngine.ts';
import type { ClipId } from './VinniAnimationTypes.ts';
import { EMOTION } from './VinniInteractionController.ts';
import type { VinniRuntime } from './VinniRuntime.ts';
import { Vinni3D } from './Vinni3D';

/** The registry emotion that best matches a state of the old animation vocabulary. */
export const STATE_TO_EMOTION: Readonly<Partial<Record<VinniAnimationState, number>>> = {
  idle: 22, blink: 22, look_around: 10, greeting: 6, happy: 3, curious: 10, thinking: 14, excited: 2, sleeping: 41, listening: 29,
  speaking: 3, encouraging: 24, surprised: 12, celebration: 66, dance: 35, heart: 4, wave: 7, jump: 70, sit: 23, stand: 45, play: 38, scan: 15,
  hologram_interaction: 77,
};

/** The calm mode each section lives in. */
export const SECTION_MODE: Readonly<Partial<Record<VinniSectionContextId, ClipId>>> = {
  instructions: 'explaining',
  scenarios: 'explaining',
  news: 'idle',
  scam: 'idle',
  profile: 'idle',
  favorites: 'idle',
  family: 'comforting',
  settings: 'helping',
  auth: 'idle',
};

export interface SectionLook {
  mode: ClipId;
  emotion: number | null;
}

/** Pure: what the avatar shows for a section and the behaviour the card computed. */
export function sectionLook(section: VinniSectionContextId, recommended: VinniAnimationState, warning: boolean): SectionLook {
  if (warning) return { mode: 'warning', emotion: EMOTION.warning };
  return { mode: SECTION_MODE[section] ?? 'idle', emotion: STATE_TO_EMOTION[recommended] ?? null };
}

export const VinniSectionAvatar: React.FC<{
  section: VinniSectionContextId;
  recommendedState: VinniAnimationState;
  isWarningAlert: boolean;
  eventTriggerKey?: string | number;
  fallback: React.ReactNode;
}> = ({ section, recommendedState, isWarningAlert, eventTriggerKey = 0, fallback }) => {
  const [rt, setRt] = useState<VinniRuntime | null>(null);
  const first = useRef(true);
  const look = sectionLook(section, recommendedState, isWarningAlert);

  // something happened on the screen (a setting saved, a lesson answered…): a small reaction, not on the first render
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!rt) return;
    if (recommendedState === 'celebration') rt.ui({ type: 'congratulate' });
    else if (recommendedState === 'encouraging' || recommendedState === 'heart') rt.ui({ type: 'support' });
    else rt.ui({ type: 'emotion', code: STATE_TO_EMOTION[recommendedState] ?? EMOTION.smile, holdMs: 3500 });
    // `eventTriggerKey` is the trigger
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventTriggerKey]);

  return <Vinni3D size="xs" height={104} framing="bust" mode={look.mode} emotion={look.emotion} listenToBus fallback={fallback} onRuntime={setRt} label="Винни, помощник раздела" />;
};

export default VinniSectionAvatar;
