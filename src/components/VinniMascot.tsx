import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useSettings } from '../context/SettingsContext';
import { Sparkles, Heart, MessageSquare, ShieldAlert, CheckCircle2 } from 'lucide-react';
import {
  VinniAnimationState,
  LegacyVinniEmotion,
  VinniHologramProp,
  VinniSectionContextId,
  VINNI_STATE_METADATA,
  AUTONOMOUS_CYCLE_INTERVAL_MS,
  pickNextAutonomousAnimation,
  pickNextClickAnimation,
  resolveActiveVinniState,
  computePointerTracking,
  getVinniSectionBehavior,
} from '../utils/vinniAnimationEngine';

import { VINNI_EMOTION_BY_CODE, VINNI_EMOTION_REGISTRY } from '../utils/vinniEmotions100';
const VinniModel = React.lazy(() => import('./VinniModel'));

export const VINNI_WISHES: string[] = [
  'С наступающим Новым годом! Крепкого вам здоровья, тепла и семейного уюта! 🎄💙',
  'Желаю вам крепкого здоровья, бодрости и душевного спокойствия! 💙',
  'Пусть в вашем доме всегда царят мир, уют, тепло и достаток! ✨',
  'Доброго вам дня, ясной погоды и прекрасного настроения! ☀️',
  'Пусть родные и близкие радуют вас звонками и заботой каждый день! 🤗',
  'Не спешите и не волнуйтесь — у вас всё обязательно получится! 🌟',
  'Желаю вам долгих, счастливых и радостных лет жизни! 🌸',
  'Пусть каждое ваше утро начинается с улыбки и ароматного чая! ☕',
  'Берегите себя! Вы очень нужны и дороги своим близким! 💖',
  'Пусть сердце бьётся ровно и радостно, а тревоги обходят стороной! 🕊️',
  'Желаю тепла в душе, только добрых вестей и хороших людей рядом! 🌺',
  'Вы — мудрость, доброта и опора всей семьи! Спасибо, что вы есть! 🙏',
  'Один спокойный шаг — это уже победа! Я всегда рядом и помогу! 💙✨',
];

export interface VinniMascotProps {
  emotionCode?: number;
  emotion?: LegacyVinniEmotion;
  animationState?: VinniAnimationState;
  sectionContext?: VinniSectionContextId;
  isListening?: boolean;
  isThinking?: boolean;
  isSpeakingOverride?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'hero';
  showBubble?: boolean;
  bubbleText?: string;
  showStateControls?: boolean;
  showStatusCard?: boolean;
  showMiniWorld?: boolean;
  hologramProp?: VinniHologramProp;
  warningAlert?: boolean;
  autoGreetOnMount?: boolean;
  initialGreetingState?: VinniAnimationState;
  eventTriggerKey?: string | number;
  onClick?: (triggeredState?: VinniAnimationState, replyText?: string) => void;
  onTalkRequest?: () => void;
  interactive?: boolean;
}

const CONFETTI_ITEMS = [
  { dx: -115, dy: -95, char: '🎉', delay: '0s' },
  { dx: 115, dy: -90, char: '✨', delay: '0.12s' },
  { dx: -130, dy: -20, char: '🌟', delay: '0.24s' },
  { dx: 130, dy: -15, char: '💙', delay: '0.16s' },
  { dx: -85, dy: 70, char: '🎊', delay: '0.3s' },
  { dx: 90, dy: 65, char: '💖', delay: '0.2s' },
  { dx: 0, dy: -125, char: '⭐', delay: '0.08s' },
];

export const VinniMascot: React.FC<VinniMascotProps> = ({
  emotion = 'happy',
  emotionCode,
  animationState: externalState,
  sectionContext = 'home',
  isListening = false,
  isThinking = false,
  isSpeakingOverride,
  size = 'md',
  showBubble = false,
  bubbleText,
  showStateControls = false,
  showStatusCard = size === 'hero' || showStateControls,
  showMiniWorld = size === 'hero',
  hologramProp = 'none',
  warningAlert = false,
  autoGreetOnMount = false,
  initialGreetingState = 'greeting',
  eventTriggerKey,
  onClick,
  interactive = true,
}) => {
  const { settings, playClickSound, isSpeaking: contextIsSpeaking } = useSettings();
  const effectiveSpeaking = isSpeakingOverride ?? contextIsSpeaking;

  // Resolve simplified 4-item Vinni settings (with backwards compatibility)
  const autoAnimationsEnabled =
    settings.vinniAutoAnimations !== undefined
      ? settings.vinniAutoAnimations
      : settings.vinniExtraAnimations !== false;

  const resolvedIntensity: 'calm' | 'normal' =
    settings.vinniIntensity ||
    (settings.vinniBehaviorMode === 'calm' ? 'calm' : 'normal');

  const isInteractiveEnabled = interactive && settings.vinniInteractive !== false;
  const visualIntensity = settings.vinniVisualIntensity || 'full';
  const companionSizeSetting = settings.vinniSize || 'normal';

  const [triggeredState, setTriggeredState] = useState<VinniAnimationState | null>(
    autoGreetOnMount ? initialGreetingState : null
  );
  const [ambientState, setAmbientState] = useState<VinniAnimationState>('idle');
  const [lastClickIdx, setLastClickIdx] = useState<number>(0);
  const [isSpinning3D, setIsSpinning3D] = useState<boolean>(false);
  const [worldOffsetX, setWorldOffsetX] = useState<number>(0);
  const [lookAroundOffset, setLookAroundOffset] = useState<number>(0);

  const [isBlinking, setIsBlinking] = useState(false);
  const [wishIndex, setWishIndex] = useState(0);
  const [tracking, setTracking] = useState({ pupilX: 0, pupilY: 0, tiltX: 0, tiltY: 0 });
  const [bursts, setBursts] = useState<Array<{ id: number; char: string; dx: number; dy: number }>>([]);
  const [isTabVisible, setIsTabVisible] = useState<boolean>(() =>
    typeof document !== 'undefined' ? !document.hidden : true
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const stateTimeoutRef = useRef<number | null>(null);
  const moveOffsetTimeoutRef = useRef<number | null>(null);
  const recentHistoryRef = useRef<VinniAnimationState[]>(['idle']);

  const prefersReducedMotion = useMemo(() => {
    if (settings.reduceMotion) return true;
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    return false;
  }, [settings.reduceMotion]);

  // Track Page Visibility API to pause autonomous timers when browser tab is inactive
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibilityChange = () => {
      setIsTabVisible(!document.hidden);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Resolve the active state using our 4-tier priority engine
  const activeState: VinniAnimationState = useMemo(() => {
    if (externalState) return externalState;
    return resolveActiveVinniState({
      isSpeaking: effectiveSpeaking,
      isThinking,
      isListening,
      triggeredState,
      ambientState,
      legacyEmotion: emotion,
    });
  }, [externalState, effectiveSpeaking, isThinking, isListening, triggeredState, ambientState, emotion]);

  const stateMeta = VINNI_STATE_METADATA[activeState] || VINNI_STATE_METADATA.idle;
  const pose = stateMeta.pose;
  const [modelReady,setModelReady] = useState(false);
  const [yaw,setYaw] = useState(0.14);
  const expression = (emotionCode && VINNI_EMOTION_BY_CODE[emotionCode]) || VINNI_EMOTION_REGISTRY.find(item => item.baseState === activeState) || VINNI_EMOTION_BY_CODE[1];

  // Move horizontally on the mini-world platform and return smoothly
  const moveOnPlatform = (targetOffsetX: number, returnAfterMs = 4200) => {
    if (prefersReducedMotion) return;
    if (moveOffsetTimeoutRef.current) {
      window.clearTimeout(moveOffsetTimeoutRef.current);
    }
    setWorldOffsetX(targetOffsetX);
    if (returnAfterMs > 0) {
      moveOffsetTimeoutRef.current = window.setTimeout(() => {
        setWorldOffsetX(0);
      }, returnAfterMs);
    }
  };

  // Schedule return from temporary triggered state back to calm idle
  const triggerTemporaryState = (next: VinniAnimationState, customDurationMs?: number) => {
    if (stateTimeoutRef.current) {
      window.clearTimeout(stateTimeoutRef.current);
      stateTimeoutRef.current = null;
    }

    setAmbientState('idle');
    setTriggeredState(next);

    if (next === 'excited' && !prefersReducedMotion) {
      setIsSpinning3D(false);
      window.setTimeout(() => setIsSpinning3D(true), 20);
      window.setTimeout(() => setIsSpinning3D(false), 1100);
    }

    const duration = customDurationMs ?? VINNI_STATE_METADATA[next]?.defaultDurationMs ?? 4500;
    if (duration) {
      stateTimeoutRef.current = window.setTimeout(() => {
        setTriggeredState(null);
      }, duration);
    }
  };

  // Smooth eye gaze sweep when in `look_around` state
  useEffect(() => {
    if (activeState !== 'look_around' || prefersReducedMotion) {
      setLookAroundOffset(0);
      return;
    }
    setLookAroundOffset(-5.5);
    const t1 = window.setTimeout(() => setLookAroundOffset(5.5), 1400);
    const t2 = window.setTimeout(() => setLookAroundOffset(-3.5), 2900);
    const t3 = window.setTimeout(() => setLookAroundOffset(0), 4100);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [activeState, prefersReducedMotion]);

  // Auto-greeting or section event reaction when opening page or performing action
  useEffect(() => {
    if (autoGreetOnMount && initialGreetingState !== 'idle') {
      recentHistoryRef.current = ['idle', initialGreetingState];
      triggerTemporaryState(initialGreetingState, 4400);
      if (
        eventTriggerKey &&
        (initialGreetingState === 'celebration' ||
          initialGreetingState === 'heart' ||
          initialGreetingState === 'happy')
      ) {
        spawnBurstParticles(initialGreetingState);
      }
    }
    return () => {
      if (stateTimeoutRef.current) window.clearTimeout(stateTimeoutRef.current);
      if (moveOffsetTimeoutRef.current) window.clearTimeout(moveOffsetTimeoutRef.current);
    };
  }, [autoGreetOnMount, initialGreetingState, eventTriggerKey]);

  // =========================================================================
  // UNIFIED 15-SECOND AUTONOMOUS ANIMATION CONTROLLER
  // =========================================================================
  useEffect(() => {
    // Only run autonomous cycle when enabled, motion is allowed, tab is visible,
    // and no high-priority assistant action (speaking/thinking/listening) is active
    if (
      prefersReducedMotion ||
      !autoAnimationsEnabled ||
      !isTabVisible ||
      effectiveSpeaking ||
      isThinking ||
      isListening ||
      size === 'sm'
    ) {
      return;
    }

    const autonomousTimer = window.setInterval(() => {
      if (document.hidden || effectiveSpeaking || isThinking || isListening) {
        return;
      }

      const { nextState, updatedHistory, platformOffsetX, durationMs } =
        pickNextAutonomousAnimation({
          section: sectionContext,
          recentHistory: recentHistoryRef.current,
          intensity: resolvedIntensity,
        });

      recentHistoryRef.current = updatedHistory;

      if (size === 'hero' && platformOffsetX !== 0) {
        moveOnPlatform(platformOffsetX, durationMs);
      }

      triggerTemporaryState(nextState, durationMs);
    }, AUTONOMOUS_CYCLE_INTERVAL_MS);

    return () => {
      window.clearInterval(autonomousTimer);
    };
  }, [
    prefersReducedMotion,
    autoAnimationsEnabled,
    isTabVisible,
    effectiveSpeaking,
    isThinking,
    isListening,
    sectionContext,
    resolvedIntensity,
    size,
  ]);

  // Natural frequent eye blinking (single & double blinks, plus extra blink in `blink` state)
  useEffect(() => {
    if (prefersReducedMotion) return;
    if (activeState === 'blink') {
      setIsBlinking(true);
      const b1 = window.setTimeout(() => setIsBlinking(false), 180);
      const b2 = window.setTimeout(() => setIsBlinking(true), 420);
      const b3 = window.setTimeout(() => setIsBlinking(false), 600);
      return () => {
        window.clearTimeout(b1);
        window.clearTimeout(b2);
        window.clearTimeout(b3);
      };
    }

    const blinkInterval = window.setInterval(() => {
      if (document.hidden) return;
      setIsBlinking(true);
      window.setTimeout(() => setIsBlinking(false), 160);
      if (Math.random() > 0.48) {
        window.setTimeout(() => setIsBlinking(true), 300);
        window.setTimeout(() => setIsBlinking(false), 450);
      }
    }, 3200);

    return () => window.clearInterval(blinkInterval);
  }, [prefersReducedMotion, activeState]);

  // Automatic cycling of good wishes when speech bubble is visible
  useEffect(() => {
    if (!showBubble || !isTabVisible) return;
    const wishTimer = window.setInterval(() => {
      setWishIndex((prev) => (prev + 1) % VINNI_WISHES.length);
    }, 6500);
    return () => window.clearInterval(wishTimer);
  }, [showBubble, isTabVisible]);

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isInteractiveEnabled || !containerRef.current || prefersReducedMotion) return;
    const rect = containerRef.current.getBoundingClientRect();
    const nextTrack = computePointerTracking(e.clientX, e.clientY, rect);
    setTracking(nextTrack);
  };

  const handlePointerLeave = () => {
    setTracking({ pupilX: 0, pupilY: 0, tiltX: 0, tiltY: 0 });
  };

  const spawnBurstParticles = (stateForParticles: VinniAnimationState) => {
    if (prefersReducedMotion || visualIntensity === 'minimal') return;
    const chars =
      stateForParticles === 'celebration' || stateForParticles === 'dance'
        ? ['🎉', '🎊', '✨', '🌟', '💙', '💖', '⭐', '🎶']
        : stateForParticles === 'heart'
        ? ['💖', '💗', '💙', '✨', '🌸', '💝']
        : stateForParticles === 'encouraging'
        ? ['👍', '🌟', '💙', '✨', '👏', '💫']
        : ['💙', '✨', '🌟', '💖', '✨', '💙'];
    const newBursts = chars.map((char, i) => {
      const ang = ((Math.PI * 2) / chars.length) * i;
      return {
        id: Date.now() + i,
        char,
        dx: Math.round(Math.cos(ang) * (95 + (i % 2) * 32)),
        dy: Math.round(Math.sin(ang) * (78 + (i % 2) * 24) - 20),
      };
    });
    setBursts(newBursts);
    window.setTimeout(() => setBursts([]), 1000);
  };

  const handleCharacterClick = () => {
    if (!isInteractiveEnabled) return;
    playClickSound();
    setWishIndex((prev) => (prev + 1) % VINNI_WISHES.length);

    if (activeState === 'sleeping' || activeState === 'sit') {
      triggerTemporaryState('stand', 3200);
      if (onClick) onClick('stand', 'Я всегда рядом и готов помочь вам разобраться! 💙');
      return;
    }

    const { nextState, nextIndex } = pickNextClickAnimation(activeState, lastClickIdx);
    setLastClickIdx(nextIndex);
    recentHistoryRef.current = [...recentHistoryRef.current.slice(-5), nextState];
    triggerTemporaryState(nextState);
    spawnBurstParticles(nextState);

    if (onClick) onClick(nextState, VINNI_STATE_METADATA[nextState]?.statusLine);
  };

  const sizeScaleMultiplier =
    size === 'hero'
      ? companionSizeSetting === 'compact'
        ? 0.88
        : companionSizeSetting === 'large'
        ? 1.08
        : 1
      : 1;

  let widthClass = 'w-24 h-24';
  if (size === 'sm') widthClass = 'w-14 h-14';
  if (size === 'md') widthClass = 'w-28 h-28';
  if (size === 'lg') widthClass = 'w-44 h-44';
  if (size === 'hero') widthClass = 'w-[124px] sm:w-[250px] md:w-[285px] aspect-[320/360]';

  const displayedWish = bubbleText || VINNI_WISHES[wishIndex] || VINNI_WISHES[0];

  // Articulated Left Arm SVG
  const renderLeftArm = () => {
    switch (pose.leftArmPose) {
      case 'wave':
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-wave-l' : ''}>
            <path
              d="M94 252 Q46 226 44 168"
              stroke="url(#vArmGrad)"
              strokeWidth="25"
              strokeLinecap="round"
              fill="none"
            />
            <ellipse cx="44" cy="170" rx="12" ry="9" fill="#14275E" />
            <circle cx="43" cy="154" r="15" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1.5" />
            <circle cx="57" cy="152" r="6" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1" />
            {!prefersReducedMotion && (
              <g stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" opacity="0.85">
                <path d="M24 140 Q14 152 22 166" fill="none" />
              </g>
            )}
          </g>
        );
      case 'dance':
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-dance-l' : ''}>
            <path
              d="M94 252 Q44 220 42 174"
              stroke="url(#vArmGrad)"
              strokeWidth="25"
              strokeLinecap="round"
              fill="none"
            />
            <ellipse cx="42" cy="174" rx="11" ry="9" fill="#14275E" />
            <circle cx="40" cy="160" r="14" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1.5" />
          </g>
        );
      case 'play_orb':
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-wave-l' : ''}>
            <path
              d="M94 252 Q58 262 112 256"
              stroke="url(#vArmGrad)"
              strokeWidth="24"
              strokeLinecap="round"
              fill="none"
            />
            <circle cx="114" cy="256" r="13" fill="#FFFFFF" stroke="#38BDF8" strokeWidth="2" />
          </g>
        );
      case 'sit_lap':
        return (
          <g>
            <path
              d="M94 256 Q72 292 112 316"
              stroke="url(#vArmGrad)"
              strokeWidth="25"
              strokeLinecap="round"
              fill="none"
            />
            <circle cx="115" cy="318" r="13" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1.5" />
          </g>
        );
      case 'raised':
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-raised-l' : ''}>
            <path
              d="M94 252 Q52 215 48 164"
              stroke="url(#vArmGrad)"
              strokeWidth="25"
              strokeLinecap="round"
              fill="none"
            />
            <ellipse cx="48" cy="162" rx="11" ry="9" fill="#14275E" />
            <circle cx="46" cy="150" r="14" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1.5" />
            <circle cx="36" cy="144" r="5.5" fill="#FFFFFF" />
          </g>
        );
      case 'spread':
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-spread-l' : ''}>
            <path
              d="M94 252 Q46 258 34 232"
              stroke="url(#vArmGrad)"
              strokeWidth="25"
              strokeLinecap="round"
              fill="none"
            />
            <circle cx="32" cy="228" r="14" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1.5" />
          </g>
        );
      case 'rest':
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-rest-l' : ''}>
            <path
              d="M94 252 Q62 280 74 316"
              stroke="url(#vArmGrad)"
              strokeWidth="25"
              strokeLinecap="round"
              fill="none"
            />
            <ellipse cx="74" cy="312" rx="11" ry="8" fill="#14275E" />
            <circle cx="76" cy="322" r="13" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1.5" />
          </g>
        );
      case 'heart':
      default:
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-heart-l' : ''}>
            <path
              d="M94 252 Q48 268 72 288 Q94 302 122 270"
              stroke="url(#vArmGrad)"
              strokeWidth="26"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
            <ellipse cx="121" cy="270" rx="11" ry="13" transform="rotate(-32 121 270)" fill="#14275E" />
            <path
              d="M118 266 C114 246 136 232 158 248"
              stroke="#FFFFFF"
              strokeWidth="15"
              strokeLinecap="round"
              fill="none"
            />
            <path
              d="M122 272 C132 284 145 292 158 296"
              stroke="#FFFFFF"
              strokeWidth="13"
              strokeLinecap="round"
              fill="none"
            />
            <circle cx="122" cy="268" r="11" fill="#F8FAFF" stroke="#B7C8F0" strokeWidth="1.5" />
          </g>
        );
    }
  };

  // Articulated Right Arm SVG
  const renderRightArm = () => {
    switch (pose.rightArmPose) {
      case 'wave':
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-wave-r' : ''}>
            <path
              d="M226 252 Q274 226 276 168"
              stroke="url(#vArmGrad)"
              strokeWidth="25"
              strokeLinecap="round"
              fill="none"
            />
            <ellipse cx="276" cy="170" rx="12" ry="9" fill="#14275E" />
            <circle cx="277" cy="154" r="15" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1.5" />
            <circle cx="263" cy="152" r="6" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1" />
            {!prefersReducedMotion && (
              <g stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" opacity="0.85">
                <path d="M296 140 Q306 152 298 166" fill="none" />
                <path d="M304 134 Q317 152 306 172" fill="none" opacity="0.55" />
              </g>
            )}
          </g>
        );
      case 'dance':
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-dance-r' : ''}>
            <path
              d="M226 252 Q276 220 278 174"
              stroke="url(#vArmGrad)"
              strokeWidth="25"
              strokeLinecap="round"
              fill="none"
            />
            <ellipse cx="278" cy="174" rx="11" ry="9" fill="#14275E" />
            <circle cx="280" cy="160" r="14" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1.5" />
          </g>
        );
      case 'play_orb':
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-wave-r' : ''}>
            <path
              d="M226 252 Q262 262 208 256"
              stroke="url(#vArmGrad)"
              strokeWidth="24"
              strokeLinecap="round"
              fill="none"
            />
            <circle cx="206" cy="256" r="13" fill="#FFFFFF" stroke="#38BDF8" strokeWidth="2" />
          </g>
        );
      case 'sit_lap':
        return (
          <g>
            <path
              d="M226 256 Q248 292 208 316"
              stroke="url(#vArmGrad)"
              strokeWidth="25"
              strokeLinecap="round"
              fill="none"
            />
            <circle cx="205" cy="318" r="13" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1.5" />
          </g>
        );
      case 'pointer':
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-thumb-r' : ''}>
            <path
              d="M226 252 Q266 244 268 198"
              stroke="url(#vArmGrad)"
              strokeWidth="24"
              strokeLinecap="round"
              fill="none"
            />
            <circle cx="268" cy="194" r="13" fill="#FFFFFF" stroke="#38BDF8" strokeWidth="2" />
            <line
              x1="268"
              y1="190"
              x2="298"
              y2="146"
              stroke="#22D3EE"
              strokeWidth="4.5"
              strokeLinecap="round"
            />
            <circle cx="298" cy="146" r="6" fill="#FDE047" filter="url(#vGlowFilter)" />
          </g>
        );
      case 'raised':
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-raised-r' : ''}>
            <path
              d="M226 252 Q268 215 272 164"
              stroke="url(#vArmGrad)"
              strokeWidth="25"
              strokeLinecap="round"
              fill="none"
            />
            <ellipse cx="272" cy="162" rx="11" ry="9" fill="#14275E" />
            <circle cx="274" cy="150" r="14" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1.5" />
            <circle cx="284" cy="144" r="5.5" fill="#FFFFFF" />
          </g>
        );
      case 'chin':
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-chin-r' : ''}>
            <path
              d="M226 252 Q262 246 214 205"
              stroke="url(#vArmGrad)"
              strokeWidth="24"
              strokeLinecap="round"
              fill="none"
            />
            <ellipse cx="215" cy="207" rx="10" ry="9" fill="#14275E" />
            <circle cx="198" cy="198" r="13" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1.5" />
            <path d="M188 195 Q176 192 172 197" stroke="#FFFFFF" strokeWidth="9" strokeLinecap="round" />
          </g>
        );
      case 'thumb':
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-thumb-r' : ''}>
            <path
              d="M226 252 Q268 242 262 204"
              stroke="url(#vArmGrad)"
              strokeWidth="25"
              strokeLinecap="round"
              fill="none"
            />
            <ellipse cx="262" cy="206" rx="11" ry="9" fill="#14275E" />
            <rect x="247" y="182" width="28" height="22" rx="11" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1.5" />
            <path
              d="M256 184 L256 164 Q256 156 263 156 Q270 156 270 164 L270 184"
              fill="#FFFFFF"
              stroke="#B7C8F0"
              strokeWidth="1.5"
            />
            <path d="M263 142 l3 6 l6 3 l-6 3 l-3 6 l-3 -6 l-6 -3 l6 -3 Z" fill="#FDE047" />
          </g>
        );
      case 'spread':
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-spread-r' : ''}>
            <path
              d="M226 252 Q274 258 286 232"
              stroke="url(#vArmGrad)"
              strokeWidth="25"
              strokeLinecap="round"
              fill="none"
            />
            <circle cx="288" cy="228" r="14" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1.5" />
          </g>
        );
      case 'rest':
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-rest-r' : ''}>
            <path
              d="M226 252 Q258 280 246 316"
              stroke="url(#vArmGrad)"
              strokeWidth="25"
              strokeLinecap="round"
              fill="none"
            />
            <ellipse cx="246" cy="312" rx="11" ry="8" fill="#14275E" />
            <circle cx="244" cy="322" r="13" fill="#FFFFFF" stroke="#B7C8F0" strokeWidth="1.5" />
          </g>
        );
      case 'heart':
      default:
        return (
          <g className={!prefersReducedMotion ? 'vinni-arm-heart-r' : ''}>
            <path
              d="M226 252 Q272 268 248 288 Q226 302 198 270"
              stroke="url(#vArmGrad)"
              strokeWidth="26"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
            <ellipse cx="199" cy="270" rx="11" ry="13" transform="rotate(32 199 270)" fill="#14275E" />
            <path
              d="M202 266 C206 246 184 232 162 248"
              stroke="#FFFFFF"
              strokeWidth="15"
              strokeLinecap="round"
              fill="none"
            />
            <path
              d="M198 272 C188 284 175 292 162 296"
              stroke="#FFFFFF"
              strokeWidth="13"
              strokeLinecap="round"
              fill="none"
            />
            <circle cx="198" cy="268" r="11" fill="#F8FAFF" stroke="#B7C8F0" strokeWidth="1.5" />
          </g>
        );
    }
  };

  // RenderGlowingChestCore: Visible luminous core on Vinni's chest with 4 dynamic modes
  const renderGlowingChestCore = () => {
    const coreMode = pose.chestCoreMode;
    const coreAnimClass = !prefersReducedMotion
      ? coreMode === 'joy_burst'
        ? 'vinni-core-joy'
        : coreMode === 'pulse_comm'
        ? 'vinni-core-comm'
        : coreMode === 'think_modulate'
        ? 'vinni-core-think'
        : 'vinni-core-calm'
      : '';

    const corePrimaryColor = warningAlert
      ? '#EF4444'
      : coreMode === 'joy_burst'
      ? '#F472B6'
      : coreMode === 'think_modulate'
      ? '#38BDF8'
      : coreMode === 'pulse_comm'
      ? '#22D3EE'
      : '#38BDF8';

    return (
      <g transform="translate(160, 271)">
        <circle cx="0" cy="0" r="24" fill="#0B1536" stroke="#38BDF8" strokeWidth="2.2" />
        <circle
          cx="0"
          cy="0"
          r="19"
          fill="none"
          stroke={corePrimaryColor}
          strokeWidth="2.2"
          strokeDasharray="6 4"
          className={coreAnimClass}
        />
        <circle
          cx="0"
          cy="0"
          r="12"
          fill={corePrimaryColor}
          opacity="0.88"
          filter="url(#vGlowFilter)"
          className={coreAnimClass}
        />
        <path
          d="M0 6 C-9 -1 -7 -8 -2.5 -8 C-0.8 -8 0 -6.5 0 -5 C0 -6.5 0.8 -8 2.5 -8 C7 -8 9 -1 0 6 Z"
          fill="#FFFFFF"
        />
      </g>
    );
  };

  // Render Eyes inside the visor for all states including look_around & blink
  const renderVisorEyes = () => {
    if (pose.eyeStyle === 'sleeping') {
      return (
        <g>
          <path d="M118 126 Q136 138 154 126" stroke="#67E8F9" strokeWidth="6.5" strokeLinecap="round" opacity="0.85" />
          <path d="M166 126 Q184 138 202 126" stroke="#67E8F9" strokeWidth="6.5" strokeLinecap="round" opacity="0.85" />
        </g>
      );
    }

    if (pose.eyeStyle === 'arc_happy') {
      return (
        <g>
          <path d="M118 128 Q136 98 154 128" stroke="#67E8F9" strokeWidth="8.5" strokeLinecap="round" />
          <path d="M166 128 Q184 98 202 128" stroke="#67E8F9" strokeWidth="8.5" strokeLinecap="round" />
        </g>
      );
    }

    if (pose.eyeStyle === 'love_eyes') {
      return (
        <g style={{ transform: `translate(${tracking.pupilX * 0.6}px, ${tracking.pupilY * 0.6}px)` }}>
          <ellipse cx="136" cy="122" rx="16" ry="18" fill="url(#vEyeCyanGrad)" />
          <path
            d="M136 130 C124 121 127 111 132.5 111 C134.5 111 136 113 136 115 C136 113 137.5 111 139.5 111 C145 111 148 121 136 130 Z"
            fill="#FF3B7F"
          />
          <circle cx="131" cy="115" r="3.5" fill="#FFFFFF" />

          <ellipse cx="184" cy="122" rx="16" ry="18" fill="url(#vEyeCyanGrad)" />
          <path
            d="M184 130 C172 121 175 111 180.5 111 C182.5 111 184 113 184 115 C184 113 185.5 111 187.5 111 C193 111 196 121 184 130 Z"
            fill="#FF3B7F"
          />
          <circle cx="179" cy="115" r="3.5" fill="#FFFFFF" />
        </g>
      );
    }

    if (pose.eyeStyle === 'scan_hud') {
      return (
        <g style={{ transform: `translate(${tracking.pupilX * 0.6}px, ${tracking.pupilY * 0.6}px)` }}>
          <circle cx="136" cy="120" r="17" stroke="#22D3EE" strokeWidth="2.5" strokeDasharray="6 3" fill="#083344" />
          <circle cx="136" cy="120" r="9" stroke="#67E8F9" strokeWidth="2" fill="none" />
          <circle cx="136" cy="120" r="3.5" fill="#FDE047" />

          <circle cx="184" cy="120" r="17" stroke="#22D3EE" strokeWidth="2.5" strokeDasharray="6 3" fill="#083344" />
          <circle cx="184" cy="120" r="9" stroke="#67E8F9" strokeWidth="2" fill="none" />
          <circle cx="184" cy="120" r="3.5" fill="#FDE047" />
        </g>
      );
    }

    if (pose.eyeStyle === 'wink_thumb') {
      return (
        <g style={{ transform: `translate(${tracking.pupilX * 0.5}px, ${tracking.pupilY * 0.5}px)` }}>
          <ellipse cx="136" cy="122" rx="15.5" ry="17.5" fill="url(#vEyeCyanGrad)" />
          <ellipse cx="136" cy="123" rx="8.5" ry="10" fill="#071026" />
          <circle cx="131" cy="116" r="4.8" fill="#FFFFFF" />
          <path d="M166 124 Q184 104 202 124" stroke="#67E8F9" strokeWidth="8.5" strokeLinecap="round" />
        </g>
      );
    }

    if (pose.eyeStyle === 'wide_surprised') {
      return (
        <g style={{ transform: `translate(${tracking.pupilX}px, ${tracking.pupilY}px)` }}>
          <path d="M118 92 Q136 82 152 92" stroke="#67E8F9" strokeWidth="4" strokeLinecap="round" />
          <path d="M168 92 Q184 82 202 92" stroke="#67E8F9" strokeWidth="4" strokeLinecap="round" />
          <circle cx="136" cy="120" r="18" fill="url(#vEyeCyanGrad)" />
          <circle cx="136" cy="120" r="7.5" fill="#071026" />
          <circle cx="131" cy="113" r="5" fill="#FFFFFF" />
          <circle cx="184" cy="120" r="18" fill="url(#vEyeCyanGrad)" />
          <circle cx="184" cy="120" r="7.5" fill="#071026" />
          <circle cx="179" cy="113" r="5" fill="#FFFFFF" />
        </g>
      );
    }

    if (pose.eyeStyle === 'curious') {
      return (
        <g style={{ transform: `translate(${tracking.pupilX + 3}px, ${tracking.pupilY - 1}px)` }}>
          <path d="M120 100 Q136 96 148 100" stroke="#67E8F9" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M170 91 Q184 82 200 91" stroke="#67E8F9" strokeWidth="4" strokeLinecap="round" />
          <ellipse cx="136" cy="123" rx="14" ry="14.5" fill="url(#vEyeCyanGrad)" />
          <ellipse cx="138" cy="123" rx="7.5" ry="8.5" fill="#071026" />
          <circle cx="134" cy="117" r="4.2" fill="#FFFFFF" />
          <ellipse cx="184" cy="120" rx="16.5" ry="18.5" fill="url(#vEyeCyanGrad)" />
          <ellipse cx="186" cy="120" rx="8.5" ry="10" fill="#071026" />
          <circle cx="181" cy="113" r="4.8" fill="#FFFFFF" />
        </g>
      );
    }

    if (pose.eyeStyle === 'thinking') {
      return (
        <g style={{ transform: `translate(${tracking.pupilX * 0.4}px, -4px)` }}>
          <path d="M120 94 Q136 88 150 94" stroke="#7DD3FC" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M170 92 Q184 86 200 92" stroke="#7DD3FC" strokeWidth="3.5" strokeLinecap="round" />
          <ellipse cx="136" cy="118" rx="15" ry="16.5" fill="url(#vEyeCyanGrad)" />
          <ellipse cx="136" cy="114" rx="8" ry="9" fill="#071026" />
          <circle cx="132" cy="109" r="4.5" fill="#FFFFFF" />
          <ellipse cx="184" cy="118" rx="15" ry="16.5" fill="url(#vEyeCyanGrad)" />
          <ellipse cx="184" cy="114" rx="8" ry="9" fill="#071026" />
          <circle cx="180" cy="109" r="4.5" fill="#FFFFFF" />
        </g>
      );
    }

    const isListeningGlow = pose.eyeStyle === 'listening';
    const pupilShiftX = tracking.pupilX + lookAroundOffset;

    return (
      <>
        <path
          d="M122 98 Q136 92 148 97"
          stroke={isListeningGlow ? '#A5F3FC' : '#67E8F9'}
          strokeWidth="3.5"
          strokeLinecap="round"
          opacity="0.9"
        />
        <path
          d="M172 97 Q184 92 198 98"
          stroke={isListeningGlow ? '#A5F3FC' : '#67E8F9'}
          strokeWidth="3.5"
          strokeLinecap="round"
          opacity="0.9"
        />
        {isBlinking ? (
          <g>
            <path d="M118 124 Q136 132 154 124" stroke="#67E8F9" strokeWidth="7.5" strokeLinecap="round" />
            <path d="M166 124 Q184 132 202 124" stroke="#67E8F9" strokeWidth="7.5" strokeLinecap="round" />
          </g>
        ) : (
          <g
            style={{
              transform: `translate(${pupilShiftX}px, ${tracking.pupilY}px)`,
              transition: 'transform 0.35s ease-out',
            }}
          >
            <ellipse
              cx="136"
              cy="122"
              rx={isListeningGlow ? 16.5 : 15.5}
              ry={isListeningGlow ? 18.5 : 17.5}
              fill="url(#vEyeCyanGrad)"
            />
            <ellipse cx="136" cy="123" rx="8.5" ry="10" fill="#071026" />
            <circle cx="131" cy="116" r="4.8" fill="#FFFFFF" />
            <circle cx="141" cy="127" r="2.3" fill="#FFFFFF" />

            <ellipse
              cx="184"
              cy="122"
              rx={isListeningGlow ? 16.5 : 15.5}
              ry={isListeningGlow ? 18.5 : 17.5}
              fill="url(#vEyeCyanGrad)"
            />
            <ellipse cx="184" cy="123" rx="8.5" ry="10" fill="#071026" />
            <circle cx="179" cy="116" r="4.8" fill="#FFFFFF" />
            <circle cx="189" cy="127" r="2.3" fill="#FFFFFF" />
          </g>
        )}
      </>
    );
  };

  // Render Mouth / Voice Equalizer inside the visor
  const renderVisorMouth = () => {
    switch (pose.mouthStyle) {
      case 'speaking_eq':
        return (
          <g transform="translate(132, 146)">
            {[0, 1, 2, 3, 4, 5, 6].map((barIdx) => (
              <rect
                key={barIdx}
                x={barIdx * 8.5}
                y={2}
                width="5.5"
                height="16"
                rx="2.75"
                fill="#34D399"
                className={!prefersReducedMotion ? `vinni-eq-bar-${(barIdx % 3) + 1}` : ''}
              />
            ))}
          </g>
        );
      case 'big_smile':
        return (
          <path
            d="M138 150 Q160 174 182 150 Z"
            fill="#38BDF8"
            stroke="#67E8F9"
            strokeWidth="4"
            strokeLinejoin="round"
          />
        );
      case 'curious_o':
        return <ellipse cx="163" cy="156" rx="7" ry="6" fill="none" stroke="#67E8F9" strokeWidth="4.5" />;
      case 'thinking_hmm':
        return (
          <path
            d="M145 156 Q155 151 165 156 Q173 160 178 154"
            stroke="#7DD3FC"
            strokeWidth="5"
            strokeLinecap="round"
            fill="none"
          />
        );
      case 'sleeping_calm':
        return (
          <path
            d="M148 156 Q160 162 172 156"
            stroke="#67E8F9"
            strokeWidth="4"
            strokeLinecap="round"
            opacity="0.75"
          />
        );
      case 'surprised_o':
        return <ellipse cx="160" cy="156" rx="9" ry="11" fill="#071026" stroke="#67E8F9" strokeWidth="5" />;
      case 'smile':
      default:
        return (
          <path
            d="M140 152 Q160 170 180 152"
            stroke="#67E8F9"
            strokeWidth="6.5"
            strokeLinecap="round"
          />
        );
    }
  };

  // Render Section Holographic Props (Virtual Tablet, Newspaper, Teacher Board, Scam Scanner)
  const renderContextualHologramProp = () => {
    if (visualIntensity === 'minimal') return null;

    if (hologramProp === 'tablet_pointer' || activeState === 'hologram_interaction') {
      return (
        <g transform="translate(242, 198)" className={!prefersReducedMotion ? 'vinni-hologram-float' : ''}>
          <rect
            x="0"
            y="0"
            width="58"
            height="72"
            rx="10"
            fill="#0284C7"
            fillOpacity="0.3"
            stroke="#38BDF8"
            strokeWidth="2"
          />
          <line x1="10" y1="16" x2="48" y2="16" stroke="#BAE6FD" strokeWidth="3" strokeLinecap="round" />
          <line x1="10" y1="28" x2="42" y2="28" stroke="#7DD3FC" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="10" y1="40" x2="46" y2="40" stroke="#7DD3FC" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="15" cy="55" r="5" fill="#34D399" />
          <line x1="25" y1="55" x2="46" y2="55" stroke="#A7F3D0" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      );
    }

    if (hologramProp === 'newspaper') {
      return (
        <g transform="translate(236, 195)" className={!prefersReducedMotion ? 'vinni-hologram-float' : ''}>
          <rect
            x="0"
            y="0"
            width="66"
            height="56"
            rx="8"
            fill="#0C4A6E"
            fillOpacity="0.45"
            stroke="#38BDF8"
            strokeWidth="2"
          />
          <rect x="8" y="8" width="50" height="10" rx="3" fill="#38BDF8" opacity="0.65" />
          <rect x="8" y="24" width="22" height="22" rx="3" fill="#60A5FA" opacity="0.5" />
          <line x1="35" y1="27" x2="56" y2="27" stroke="#E0F2FE" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="35" y1="35" x2="54" y2="35" stroke="#BAE6FD" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="35" y1="43" x2="50" y2="43" stroke="#BAE6FD" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      );
    }

    if (hologramProp === 'teacher_pointer') {
      return (
        <g transform="translate(18, 185)" className={!prefersReducedMotion ? 'vinni-hologram-float' : ''}>
          <rect
            x="0"
            y="0"
            width="64"
            height="52"
            rx="9"
            fill="#065F46"
            fillOpacity="0.35"
            stroke="#34D399"
            strokeWidth="2"
          />
          <text x="12" y="22" fill="#A7F3D0" fontSize="12" fontWeight="900">
            АКАДЕМИЯ
          </text>
          <path d="M14 36 L24 44 L48 26" stroke="#FDE047" strokeWidth="3.5" strokeLinecap="round" fill="none" />
        </g>
      );
    }

    if (hologramProp === 'scam_scanner' || pose.effectType === 'scan_laser') {
      const scanColor = warningAlert ? '#EF4444' : '#22D3EE';
      return (
        <g>
          <g className={!prefersReducedMotion ? 'vinni-scan-beam' : ''}>
            <line
              x1="48"
              y1="160"
              x2="272"
              y2="160"
              stroke={scanColor}
              strokeWidth="3.5"
              strokeLinecap="round"
              filter="url(#vGlowFilter)"
            />
            <rect x="56" y="152" width="208" height="16" fill={scanColor} opacity="0.16" rx="6" />
          </g>
          <g transform="translate(22, 182)" className={!prefersReducedMotion ? 'vinni-hologram-float' : ''}>
            <path
              d="M28 4 L52 14 V30 C52 46 41 56 28 62 C15 56 4 46 4 30 V14 Z"
              fill={warningAlert ? '#7F1D1D' : '#083344'}
              fillOpacity="0.55"
              stroke={scanColor}
              strokeWidth="2.5"
            />
            {warningAlert ? (
              <text x="22" y="42" fill="#FCA5A5" fontSize="24" fontWeight="900">
                !
              </text>
            ) : (
              <path d="M18 33 L26 41 L39 24" stroke="#34D399" strokeWidth="3.5" strokeLinecap="round" fill="none" />
            )}
          </g>
        </g>
      );
    }

    return null;
  };

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`relative flex flex-col items-center justify-center select-none ${
        size === 'hero' ? 'mx-auto w-full' : 'inline-flex'
      }`}
    >
      {/* Optional Good Wish Speech Bubble */}
      {showBubble && (
        <div className="relative z-20 w-full flex flex-col items-center mb-3 px-2">
          <div
            key={wishIndex}
            className="relative px-4 py-3 sm:px-5 sm:py-3.5 bg-[#0A1938]/95 backdrop-blur-md text-white rounded-2xl shadow-lg border border-sky-400/40 text-center max-w-[94vw] sm:max-w-md transition-all duration-300"
            role="status"
          >
            <div className="flex items-center justify-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-sky-300 mb-1">
              <Sparkles className="w-3.5 h-3.5 text-sky-300" />
              <span>
                {stateMeta.badgeIcon} {stateMeta.label}
              </span>
              <Heart className="w-3.5 h-3.5 text-sky-400 fill-sky-400" />
            </div>
            <p className="text-sm sm:text-base font-bold text-sky-50 leading-snug">
              «{displayedWish}»
            </p>
            <div className="absolute left-1/2 -bottom-2 -translate-x-1/2 w-3.5 h-3.5 bg-[#0A1938] rotate-45 border-r border-b border-sky-400/40" />
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* VOLUMETRIC DIGITAL STAGE FOR VINNI                                    */}
      {/* ===================================================================== */}
      <div
        className={`relative flex flex-col items-center justify-center ${
          showMiniWorld
            ? 'w-full max-w-[380px] rounded-2xl sm:rounded-3xl p-1.5 sm:p-4 bg-gradient-to-b from-sky-400/15 via-sky-500/5 to-white/5 border border-sky-300/25 backdrop-blur-sm overflow-hidden'
            : ''
        }`}
      >
        {/* Subtle Soft Futuristic Spatial Grid & Light Glow */}
        {showMiniWorld && visualIntensity !== 'minimal' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-40"
            style={{
              backgroundImage:
                'radial-gradient(circle at 50% 35%, rgba(56, 189, 248, 0.35), transparent 72%), linear-gradient(to right, rgba(186, 230, 253, 0.1) 1px, transparent 1px), linear-gradient(to bottom, rgba(186, 230, 253, 0.1) 1px, transparent 1px)',
              backgroundSize: '100% 100%, 28px 28px, 28px 28px',
            }}
          />
        )}

        {/* 3D Perspective Stage Container */}
        <div
          onClick={isInteractiveEnabled ? handleCharacterClick : undefined}
          role={isInteractiveEnabled ? 'button' : 'img'}
          aria-label={`Винни — ваш виртуальный помощник (сейчас: ${stateMeta.label})`}
          tabIndex={isInteractiveEnabled ? 0 : undefined}
          onKeyDown={(e) => {
            if (isInteractiveEnabled && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              handleCharacterClick();
            }
          }}
          className={`relative flex items-center justify-center ${
            isInteractiveEnabled
              ? 'cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-sky-400 rounded-3xl'
              : ''
          }`}
          style={{ perspective: '950px' }}
        >
          {/* Click Burst Particles */}
          {bursts.map((b) => (
            <span
              key={b.id}
              className="absolute z-30 pointer-events-none font-bold text-xl sm:text-2xl drop-shadow-[0_0_10px_rgba(56,189,248,0.9)] animate-out fade-out zoom-out"
              style={
                {
                  transform: `translate(${b.dx}px, ${b.dy}px) scale(1.25)`,
                  transition: 'all 0.9s cubic-bezier(0.16, 1, 0.3, 1)',
                } as React.CSSProperties
              }
            >
              {b.char}
            </span>
          ))}

          {/* Celebration Confetti Stream */}
          {!prefersReducedMotion &&
            visualIntensity !== 'minimal' &&
            (pose.effectType === 'confetti' || pose.effectType === 'dance_notes') && (
              <div className="absolute inset-0 pointer-events-none z-30 flex items-center justify-center">
                {CONFETTI_ITEMS.map((item, idx) => (
                  <span
                    key={idx}
                    className="absolute text-xl sm:text-2xl select-none vinni-confetti-pop"
                    style={
                      {
                        '--tx': `${item.dx}px`,
                        '--ty': `${item.dy}px`,
                        animationDelay: item.delay,
                      } as React.CSSProperties
                    }
                  >
                    {pose.effectType === 'dance_notes' && idx % 2 === 0 ? '🎶' : item.char}
                  </span>
                ))}
              </div>
            )}

          {/* 3D Tilt, Platform Horizontal Glide & State-Animated Character Rig */}
          <div
            className={`relative flex items-center justify-center ${
              !modelReady && isSpinning3D ? 'vinni-spin-3d' : ''
            }`}
            style={{
              transformStyle: 'preserve-3d',
              transform: prefersReducedMotion || modelReady
                ? `scale(${sizeScaleMultiplier})`
                : `translateX(${worldOffsetX}px) rotateX(${tracking.tiltX}deg) rotateY(${
                    pose.bodyRotateY === 360 ? 0 : pose.bodyRotateY + tracking.tiltY
                  }deg) translateY(${pose.bodyTranslateY}px) scale(${
                    pose.bodyScale * sizeScaleMultiplier
                  })`,
              transition: 'transform 0.48s cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <React.Suspense fallback={null}><VinniModel studio={size === 'hero' || size === 'lg'} greeting={activeState === 'greeting' || activeState === 'wave'} expression={expression} calm={prefersReducedMotion || !autoAnimationsEnabled} blink={isBlinking} speak={effectiveSpeaking} yaw={yaw + (isSpinning3D ? Math.PI : 0)} onReady={setModelReady} /></React.Suspense>
            <svg style={modelReady ? {visibility:'hidden'} : undefined}
              className={`${widthClass} overflow-visible`}
              viewBox="0 0 320 360"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <linearGradient id="vBodyGrad" x1="0.15" y1="0.05" x2="0.85" y2="0.95">
                  <stop offset="0%" stopColor="#FFFFFF" />
                  <stop offset="52%" stopColor="#EBF2FF" />
                  <stop offset="85%" stopColor="#C3D4F7" />
                  <stop offset="100%" stopColor="#9AB5EC" />
                </linearGradient>
                <linearGradient id="vArmGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#FFFFFF" />
                  <stop offset="65%" stopColor="#EBF2FF" />
                  <stop offset="100%" stopColor="#B8CCF4" />
                </linearGradient>
                <radialGradient id="vVisorGrad" cx="48%" cy="35%" r="72%">
                  <stop offset="0%" stopColor="#1D3570" />
                  <stop offset="65%" stopColor="#0B1536" />
                  <stop offset="100%" stopColor="#040814" />
                </radialGradient>
                <linearGradient id="vHandHeartGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#FF6B9D" />
                  <stop offset="50%" stopColor="#FF3B7F" />
                  <stop offset="100%" stopColor="#E11D48" />
                </linearGradient>
                <linearGradient id="vEyeCyanGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#CFFAFE" />
                  <stop offset="50%" stopColor="#22D3EE" />
                  <stop offset="100%" stopColor="#0284C7" />
                </linearGradient>
                <radialGradient id="vAuraGrad" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor={pose.auraColor} stopOpacity="0.48" />
                  <stop offset="55%" stopColor="#38BDF8" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#1E3A8A" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="vPlatformGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#0284C7" stopOpacity="0.2" />
                  <stop offset="50%" stopColor="#38BDF8" stopOpacity="0.65" />
                  <stop offset="100%" stopColor="#0284C7" stopOpacity="0.2" />
                </linearGradient>
                <filter id="vGlowFilter" x="-40%" y="-40%" width="180%" height="180%">
                  <feGaussianBlur stdDeviation="4" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
                <filter id="vStrongHeartGlow" x="-60%" y="-60%" width="220%" height="220%">
                  <feGaussianBlur stdDeviation="6.5" result="blur1" />
                  <feGaussianBlur stdDeviation="2.5" result="blur2" />
                  <feMerge>
                    <feMergeNode in="blur1" />
                    <feMergeNode in="blur2" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
                <filter id="vDropShadow3D" x="-20%" y="-20%" width="140%" height="150%">
                  <feDropShadow dx="0" dy="10" stdDeviation="8" floodColor="#091538" floodOpacity="0.38" />
                </filter>
              </defs>

              {/* Background Volumetric Aura & Soft Holographic Rings */}
              {visualIntensity !== 'minimal' && (
                <>
                  <circle
                    cx="160"
                    cy="190"
                    r="148"
                    fill="url(#vAuraGrad)"
                    className={!prefersReducedMotion ? 'vinni-aura-pulse' : ''}
                  />
                  <ellipse
                    cx="160"
                    cy="210"
                    rx="132"
                    ry="42"
                    stroke={pose.auraColor}
                    strokeWidth="1.2"
                    strokeDasharray="8 6"
                    opacity="0.32"
                    fill="none"
                  />
                </>
              )}

              {/* Floating Holographic Mini-World Platform under Vinni */}
              <g transform="translate(0, 0)">
                <ellipse
                  cx="160"
                  cy="346"
                  rx="108"
                  ry="16"
                  fill="url(#vPlatformGrad)"
                  stroke="#7DD3FC"
                  strokeWidth="1.5"
                  className={!prefersReducedMotion ? 'vinni-platform-ring' : ''}
                />
                <ellipse
                  cx="160"
                  cy="346"
                  rx="76"
                  ry="9"
                  fill="none"
                  stroke="#E0F2FE"
                  strokeWidth="1.5"
                  strokeDasharray="10 6"
                  opacity="0.75"
                />
                <ellipse
                  cx={160 + tracking.pupilX * 1.1}
                  cy="344"
                  rx={activeState === 'jump' || activeState === 'happy' || activeState === 'excited' ? 54 : 68}
                  ry={activeState === 'jump' || activeState === 'happy' || activeState === 'excited' ? 6 : 9}
                  fill="#091538"
                  opacity="0.42"
                />
              </g>

              {/* Floating Miniature Holographic HUD Panels in Full Visual Intensity */}
              {visualIntensity === 'full' && showMiniWorld && (
                <g opacity="0.82" className={!prefersReducedMotion ? 'vinni-hologram-float' : ''}>
                  <rect
                    x="14"
                    y="92"
                    width="46"
                    height="30"
                    rx="6"
                    fill="#0C4A6E"
                    fillOpacity="0.45"
                    stroke="#38BDF8"
                    strokeWidth="1.2"
                  />
                  <line x1="20" y1="102" x2="48" y2="102" stroke="#7DD3FC" strokeWidth="2" strokeLinecap="round" />
                  <line x1="20" y1="110" x2="40" y2="110" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />
                  <circle
                    cx="288"
                    cy="112"
                    r="14"
                    fill="#0C4A6E"
                    fillOpacity="0.4"
                    stroke="#38BDF8"
                    strokeWidth="1.2"
                    strokeDasharray="4 3"
                  />
                  <circle cx="288" cy="112" r="4" fill="#67E8F9" />
                </g>
              )}

              {/* 1. Thinking / Hologram Interaction Overlay above Vinni's Head */}
              {pose.effectType === 'hologram' && (
                <g filter="url(#vGlowFilter)" className={!prefersReducedMotion ? 'vinni-hologram-float' : ''}>
                  <polygon points="160,16 122,-28 198,-28" fill="#38BDF8" opacity="0.22" />
                  <g transform="translate(160, -28)">
                    <circle cx="0" cy="0" r="24" stroke="#7DD3FC" strokeWidth="2" strokeDasharray="5 4" fill="#0C4A6E" fillOpacity="0.35" />
                    <ellipse cx="0" cy="0" rx="24" ry="9" stroke="#38BDF8" strokeWidth="2" fill="none" />
                    <ellipse cx="0" cy="0" rx="9" ry="24" stroke="#0EA5E9" strokeWidth="2" fill="none" />
                    <circle cx="0" cy="0" r="5" fill="#BAE6FD" />
                    <circle cx="-30" cy="-8" r="3" fill="#38BDF8" />
                    <circle cx="30" cy="6" r="3" fill="#FDE047" />
                  </g>
                </g>
              )}

              {/* 2. Sleeping Floating Zzz Symbols */}
              {pose.effectType === 'zzz' && (
                <g fill="#93C5FD" fontWeight="900" fontFamily="Inter, sans-serif">
                  <text x="225" y="45" fontSize="18" className={!prefersReducedMotion ? 'vinni-zzz-1' : ''}>
                    Z
                  </text>
                  <text x="245" y="25" fontSize="24" className={!prefersReducedMotion ? 'vinni-zzz-2' : ''}>
                    z
                  </text>
                  <text x="265" y="5" fontSize="16" className={!prefersReducedMotion ? 'vinni-zzz-3' : ''}>
                    z
                  </text>
                </g>
              )}

              {/* 3. Listening / Speaking Acoustic Sonar Rings around Ears */}
              {pose.effectType === 'sonar' && !prefersReducedMotion && (
                <g stroke="#22D3EE" strokeWidth="2.5" fill="none">
                  <circle cx="67" cy="134" r="32" className="sec-wave-1" />
                  <circle cx="67" cy="134" r="44" className="sec-wave-2" />
                  <circle cx="253" cy="134" r="32" className="sec-wave-1" />
                  <circle cx="253" cy="134" r="44" className="sec-wave-2" />
                </g>
              )}

              {/* 4. Ambient & Happy Floating Light Particles */}
              {!prefersReducedMotion && visualIntensity !== 'minimal' && pose.effectType !== 'zzz' && (
                <g className="vinni-ambient-stars">
                  <path d="M36 96 l4 8 l8 4 l-8 4 l-4 8 l-4 -8 l-8 -4 l8 -4 Z" fill="#7DD3FC" opacity="0.9" />
                  <path d="M284 88 l3.5 7 l7 3.5 l-7 3.5 l-3.5 7 l-3.5 -7 l-7 -3.5 l7 -3.5 Z" fill="#38BDF8" opacity="0.9" />
                  <circle cx="38" cy="176" r="4.5" fill="#67E8F9" opacity="0.75" />
                  <circle cx="288" cy="168" r="5" fill="#38BDF8" opacity="0.75" />
                </g>
              )}

              {/* ===================================================================== */}
              {/* MAIN FLOATING ROBOT BODY GROUP                                        */}
              {/* ===================================================================== */}
              <g
                filter="url(#vDropShadow3D)"
                className={
                  !prefersReducedMotion
                    ? activeState === 'dance'
                      ? 'vinni-body-dance'
                      : activeState === 'jump'
                      ? 'vinni-body-jump'
                      : 'vinni-float'
                    : ''
                }
              >
                {activeState === 'sit' && (
                  <ellipse
                    cx="160"
                    cy="332"
                    rx="74"
                    ry="14"
                    fill="#0284C7"
                    fillOpacity="0.55"
                    stroke="#38BDF8"
                    strokeWidth="2.5"
                  />
                )}

                {/* Torso with 3D Specular Rim */}
                <path
                  d="M98 242 Q98 222 124 220 L196 220 Q222 222 222 242 L232 336 Q232 344 222 344 L98 344 Q88 344 88 336 Z"
                  fill="url(#vBodyGrad)"
                  stroke="#C5D4F5"
                  strokeWidth="1.5"
                />
                <path
                  d="M104 238 L97 328"
                  stroke="#FFFFFF"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  opacity="0.75"
                />

                {/* Chest Core Reactor Plate */}
                <rect
                  x="120"
                  y="234"
                  width="80"
                  height="74"
                  rx="32"
                  fill="#E2ECFF"
                  stroke="#B7C8F0"
                  strokeWidth="1.5"
                />

                {renderGlowingChestCore()}

                {/* Neck Joint */}
                <rect x="142" y="208" width="36" height="20" rx="9" fill="#14275E" />
                <rect x="148" y="213" width="24" height="4" rx="2" fill="#38BDF8" opacity="0.6" />

                {/* Shoulder Ball-Joint Sockets */}
                <circle cx="96" cy="252" r="18" fill="#14275E" />
                <circle cx="96" cy="252" r="9" fill="#2563EB" />
                <circle cx="224" cy="252" r="18" fill="#14275E" />
                <circle cx="224" cy="252" r="9" fill="#2563EB" />

                {/* ARTICULATED HEAD, ANTENNA, EARS & EXPRESSIVE VISOR */}
                <g
                  style={{
                    transformOrigin: '160px 208px',
                    transform: prefersReducedMotion
                      ? 'none'
                      : `translateY(${pose.headTranslateY + tracking.pupilY * 0.35}px) rotate(${
                          pose.headRotateZ + tracking.pupilX * 0.45 + lookAroundOffset * 0.8
                        }deg) scale(${pose.headScale})`,
                    transition: 'transform 0.38s cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                >
                  <line
                    x1="160"
                    y1="42"
                    x2="160"
                    y2={activeState === 'surprised' ? 12 : 20}
                    stroke="#1E3A8A"
                    strokeWidth="6"
                    strokeLinecap="round"
                  />
                  <circle
                    cx="160"
                    cy={activeState === 'surprised' ? 9 : 16}
                    r="8.5"
                    fill={warningAlert ? '#EF4444' : pose.auraColor}
                    filter="url(#vGlowFilter)"
                    className={!prefersReducedMotion ? 'vinni-ear-pulse' : ''}
                  />
                  <circle cx="157" cy={activeState === 'surprised' ? 6 : 13} r="2.8" fill="#FFFFFF" />

                  <ellipse cx="74" cy="134" rx="25" ry="42" fill="#1E3A8A" />
                  <ellipse
                    cx="67"
                    cy="134"
                    rx="14"
                    ry="27"
                    fill={warningAlert ? '#EF4444' : pose.auraColor}
                    filter="url(#vGlowFilter)"
                    className={!prefersReducedMotion ? 'vinni-ear-pulse' : ''}
                  />
                  <ellipse cx="246" cy="134" rx="25" ry="42" fill="#1E3A8A" />
                  <ellipse
                    cx="253"
                    cy="134"
                    rx="14"
                    ry="27"
                    fill={warningAlert ? '#EF4444' : pose.auraColor}
                    filter="url(#vGlowFilter)"
                    className={!prefersReducedMotion ? 'vinni-ear-pulse' : ''}
                  />

                  <path
                    d="M160 38 C222 38 244 86 244 136 C244 188 218 216 160 216 C102 216 76 188 76 136 C76 86 98 38 160 38 Z"
                    fill="url(#vBodyGrad)"
                    stroke="#C7D6F6"
                    strokeWidth="1.5"
                  />
                  <path
                    d="M106 58 Q132 42 162 42"
                    stroke="#FFFFFF"
                    strokeWidth="7"
                    strokeLinecap="round"
                    opacity="0.92"
                  />

                  {/* Removable Festive New Year Cap Layer */}
                  {settings.holidayTheme !== false && (
                    <g className="vinni-holiday-cap" aria-hidden="true">
                      <path
                        d="M104 60 C118 14 196 10 226 48 C236 60 246 76 254 88 C232 82 214 66 196 58 Z"
                        fill="#E11D48"
                        stroke="#BE123C"
                        strokeWidth="1.5"
                      />
                      <path d="M96 62 Q160 44 224 62" stroke="#FFFFFF" strokeWidth="15" strokeLinecap="round" />
                      <path
                        d="M96 62 Q160 44 224 62"
                        stroke="#E2E8F0"
                        strokeWidth="15"
                        strokeLinecap="round"
                        strokeDasharray="2 18"
                      />
                      <circle cx="254" cy="88" r="12" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1.5" />
                      <circle cx="250" cy="84" r="4" fill="#F8FAFC" />
                    </g>
                  )}

                  {/* Dark Curved 3D Visor Screen */}
                  <g
                    style={{
                      transform: `translate(${tracking.pupilX * 0.35}px, ${tracking.pupilY * 0.25}px)`,
                      transition: 'transform 0.08s ease-out',
                    }}
                  >
                    <rect
                      x="96"
                      y="70"
                      width="128"
                      height="112"
                      rx="50"
                      fill="url(#vVisorGrad)"
                      stroke={warningAlert ? '#EF4444' : '#3B5FBF'}
                      strokeOpacity="0.8"
                      strokeWidth="2.4"
                    />
                    <path
                      d="M114 90 Q122 78 146 75"
                      stroke="#FFFFFF"
                      strokeOpacity="0.3"
                      strokeWidth="5"
                      strokeLinecap="round"
                    />

                    <ellipse
                      cx="114"
                      cy="148"
                      rx="10.5"
                      ry="5.5"
                      fill="#F472B6"
                      opacity={activeState === 'sleeping' ? 0.3 : 0.65}
                      filter="url(#vGlowFilter)"
                      className={!prefersReducedMotion ? 'vinni-cheek-glow' : ''}
                    />
                    <ellipse
                      cx="206"
                      cy="148"
                      rx="10.5"
                      ry="5.5"
                      fill="#F472B6"
                      opacity={activeState === 'sleeping' ? 0.3 : 0.65}
                      filter="url(#vGlowFilter)"
                      className={!prefersReducedMotion ? 'vinni-cheek-glow' : ''}
                    />

                    <g filter="url(#vGlowFilter)">
                      {renderVisorEyes()}
                      {renderVisorMouth()}
                    </g>
                  </g>
                </g>

                {renderLeftArm()}
                {renderRightArm()}

                {(pose.effectType === 'energy_orb' || activeState === 'play') && (
                  <g className={!prefersReducedMotion ? 'vinni-orb-bounce' : ''}>
                    <circle
                      cx="160"
                      cy="248"
                      r="20"
                      fill="#22D3EE"
                      opacity="0.35"
                      filter="url(#vGlowFilter)"
                    />
                    <circle
                      cx="160"
                      cy="248"
                      r="13"
                      fill="#67E8F9"
                      stroke="#FFFFFF"
                      strokeWidth="2.5"
                    />
                    <circle cx="155" cy="243" r="4" fill="#FFFFFF" />
                  </g>
                )}

                {pose.leftArmPose === 'heart' && pose.rightArmPose === 'heart' && (
                  <>
                    <g
                      transform={`translate(160 ${activeState === 'heart' ? 262 : 270}) scale(${
                        activeState === 'heart' ? 1.18 : 1
                      })`}
                      className={!prefersReducedMotion ? 'vinni-hand-heart-core' : ''}
                    >
                      <path
                        d="M0 24 C-34 -2 -26 -28 -9 -28 C-3 -28 0 -23 0 -18 C0 -23 3 -28 9 -28 C26 -28 34 -2 0 24 Z"
                        fill="url(#vHandHeartGrad)"
                        filter="url(#vStrongHeartGlow)"
                      />
                      <path
                        d="M0 17 C-24 -1 -18 -20 -6.5 -20 C-2 -20 0 -16 0 -13 C0 -16 2 -20 6.5 -20 C18 -20 24 -1 0 17 Z"
                        fill="#FF85B3"
                        opacity="0.75"
                      />
                      <ellipse
                        cx="-10"
                        cy="-15"
                        rx="5.5"
                        ry="3"
                        fill="#FFFFFF"
                        opacity="0.85"
                        transform="rotate(-28 -10 -15)"
                      />
                    </g>

                    {!prefersReducedMotion && visualIntensity !== 'minimal' && (
                      <g>
                        <path
                          d="M160 232 C152 225 154 216 158.5 216 C160 216 161 217 161.5 218.5 C162 217 163 216 164.5 216 C169 216 171 225 161.5 232 Z"
                          fill="#FF6B9D"
                          className="vinni-rising-heart-1"
                        />
                        <path
                          d="M138 224 C132 218 133 211 137 211 C138.2 211 139 212 139.5 213 C140 212 140.8 211 142 211 C146 211 147 218 139.5 224 Z"
                          fill="#38BDF8"
                          className="vinni-rising-heart-2"
                        />
                        <path
                          d="M182 224 C176 218 177 211 181 211 C182.2 211 183 212 183.5 213 C184 212 184.8 211 186 211 C190 211 191 218 183.5 224 Z"
                          fill="#FDE047"
                          className="vinni-rising-heart-3"
                        />
                      </g>
                    )}
                  </>
                )}

                {renderContextualHologramProp()}
              </g>
            </svg>
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* КАРТОЧКА СОСТОЯНИЯ ВИННИ (Sleek Autonomous Status Card)                */}
      {/* ===================================================================== */}
      {modelReady && size === 'hero' && isInteractiveEnabled && (
        <button type="button" className="vinni-rotate" onClick={()=>setYaw(angle=>angle+Math.PI/4)}>Повернуть Винни</button>
      )}
      {showStatusCard && (
        <div
          className="mt-3 w-full max-w-[380px] z-20"
          role="status"
          aria-live="polite"
          aria-label="Карточка текущего состояния Винни"
        >
          <div className="px-4 py-3 rounded-2xl bg-white/10 backdrop-blur-md border border-sky-300/30 shadow-sm flex items-center gap-3 text-left transition-all duration-300">
            <div className="w-10 h-10 rounded-xl bg-sky-400/20 border border-sky-300/35 flex items-center justify-center text-lg shrink-0">
              <span>{stateMeta.badgeIcon}</span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <span className="text-xs font-extrabold uppercase tracking-wider text-sky-200 truncate">
                  Состояние Винни • {stateMeta.label}
                </span>
              </div>
              <p className="text-xs sm:text-sm font-semibold text-white/95 leading-snug mt-0.5">
                {stateMeta.statusLine}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export interface VinniSectionCompanionProps {
  section: VinniSectionContextId;
  scamRiskLevel?: 'low' | 'medium' | 'high' | 'critical';
  academyCompletedCount?: number;
  academyJustSucceeded?: boolean;
  academyAction?: 'idle' | 'correct' | 'mistake' | 'course_completed';
  instructionSelectedTitle?: string | null;
  instructionJustCompleted?: boolean;
  instructionStepNumber?: number;
  newsCount?: number;
  newsAction?: 'idle' | 'opened' | 'refreshed';
  plannerAction?: 'idle' | 'added' | 'completed' | 'important';
  plannerImportantCount?: number;
  familyAction?: 'idle' | 'invite_created' | 'invite_accepted' | 'item_shared';
  familyLinksCount?: number;
  settingsSaved?: boolean;
  username?: string | null;
  eventTriggerKey?: string | number;
  onAskVinni?: (prompt: string) => void;
}

/**
 * Contextual Section Companion Card for Instructions, News, Academy, Anti-Scam, Planner, Family Circle, Settings, Auth, and Profile.
 * Adapts Vinni's holographic prop, autonomous animation pool, and message to the real section state.
 */
export const VinniSectionCompanion: React.FC<VinniSectionCompanionProps> = ({
  section,
  scamRiskLevel,
  academyCompletedCount,
  academyJustSucceeded,
  academyAction,
  instructionSelectedTitle,
  instructionJustCompleted,
  instructionStepNumber,
  newsCount,
  newsAction,
  plannerAction,
  plannerImportantCount,
  familyAction,
  familyLinksCount,
  settingsSaved,
  username,
  eventTriggerKey,
  onAskVinni,
}) => {
  const { playClickSound } = useSettings();
  const behavior = useMemo(
    () =>
      getVinniSectionBehavior({
        section,
        scamRiskLevel,
        academyCompletedCount,
        academyJustSucceeded,
        academyAction,
        instructionSelectedTitle,
        instructionJustCompleted,
        instructionStepNumber,
        newsCount,
        newsAction,
        plannerAction,
        plannerImportantCount,
        familyAction,
        familyLinksCount,
        settingsSaved,
        username,
      }),
    [
      section,
      scamRiskLevel,
      academyCompletedCount,
      academyJustSucceeded,
      academyAction,
      instructionSelectedTitle,
      instructionJustCompleted,
      instructionStepNumber,
      newsCount,
      newsAction,
      plannerAction,
      plannerImportantCount,
      familyAction,
      familyLinksCount,
      settingsSaved,
      username,
    ]
  );

  return (
    <div
      className={`p-4 sm:p-6 rounded-3xl border shadow-md flex flex-col sm:flex-row items-center justify-between gap-4 sm:gap-5 transition-all duration-300 ${
        behavior.isWarningAlert
          ? 'bg-gradient-to-r from-red-950 via-[#1B1026] to-red-950 text-white border-red-400/60'
          : 'bg-gradient-to-r from-[#071533] via-[#0C2352] to-[#0F316E] text-white border-sky-400/35'
      }`}
    >
      <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-5 text-center sm:text-left">
        <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-[#050E24]/70 border border-sky-400/30 flex items-center justify-center shrink-0 overflow-hidden shadow-inner">
          <VinniMascot
            size="md"
            sectionContext={section}
            autoGreetOnMount={true}
            initialGreetingState={behavior.recommendedState}
            eventTriggerKey={eventTriggerKey}
            hologramProp={behavior.propType}
            warningAlert={behavior.isWarningAlert}
            showMiniWorld={false}
            showStatusCard={false}
          />
        </div>

        <div className="space-y-1.5">
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-extrabold uppercase tracking-wider ${
              behavior.isWarningAlert
                ? 'bg-red-500/25 text-red-200 border border-red-400/40'
                : 'bg-sky-400/15 text-sky-200 border border-sky-300/30'
            }`}
          >
            {behavior.isWarningAlert ? (
              <ShieldAlert className="w-3.5 h-3.5 text-red-300" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-sky-300" />
            )}
            <span>{behavior.badgeText}</span>
          </div>

          <h2 className="text-base sm:text-xl font-black text-white leading-snug">
            {behavior.title}
          </h2>

          <p className="text-xs sm:text-sm font-medium text-sky-100/90 leading-relaxed max-w-xl">
            {behavior.statusMessage}
          </p>
        </div>
      </div>

      {onAskVinni && (
        <button
          type="button"
          onClick={() => {
            playClickSound();
            onAskVinni(
              section === 'scam'
                ? 'Помоги проверить подозрительное сообщение или звонок на мошенничество'
                : section === 'instructions' && instructionSelectedTitle
                ? `Объясни по шагам инструкцию: ${instructionSelectedTitle}`
                : section === 'news'
                ? 'Объясни мне простыми словами главные новости дня и что нужно знать пенсионерам'
                : 'Помоги мне разобраться в этом разделе'
            );
          }}
          className="w-full sm:w-auto px-5 py-3 rounded-2xl bg-sky-500 hover:bg-sky-400 active:scale-95 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 shrink-0 shadow-md transition-all cursor-pointer"
        >
          <MessageSquare className="w-4 h-4" />
          <span>{section === 'news' ? 'Объяснить новость с Винни' : 'Спросить Винни'}</span>
        </button>
      )}
    </div>
  );
};

export const VinniFaceIcon: React.FC<{ size?: number; className?: string }> = ({ size = 32, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`inline-block flex-shrink-0 ${className}`}
      aria-hidden="true"
    >
      <rect x="3" y="24" width="11" height="20" rx="5.5" fill="#14275E" />
      <rect x="5.5" y="28" width="6" height="12" rx="3" fill="#22D3EE" />
      <rect x="50" y="24" width="11" height="20" rx="5.5" fill="#14275E" />
      <rect x="52.5" y="28" width="6" height="12" rx="3" fill="#22D3EE" />
      <rect x="9" y="8" width="46" height="46" rx="20" fill="#F1F5FF" stroke="#B9C8EE" strokeWidth="1.5" />
      <rect x="15" y="19" width="34" height="24" rx="11" fill="#0B1220" />
      <circle cx="25" cy="29.5" r="4" fill="#22D3EE" />
      <circle cx="24" cy="28.2" r="1.4" fill="#FFFFFF" />
      <circle cx="39" cy="29.5" r="4" fill="#22D3EE" />
      <circle cx="38" cy="28.2" r="1.4" fill="#FFFFFF" />
      <path d="M27.5 37.5Q32 41.5 36.5 37.5" stroke="#5EEAF5" strokeWidth="2.2" strokeLinecap="round" fill="none" />
    </svg>
  );
};
