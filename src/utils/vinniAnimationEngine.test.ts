import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_VINNI_ANIMATION_STATES,
  AUTONOMOUS_16_STATES,
  AUTONOMOUS_CYCLE_INTERVAL_MS,
  VINNI_STATE_METADATA,
  VINNI_ACTION_MENU_ITEMS,
  pickNextAutonomousAnimation,
  pickNextClickAnimation,
  resolveActiveVinniState,
  computePointerTracking,
  getVinniVisitGreeting,
  getVinniSectionBehavior,
  type VinniAnimationState,
} from './vinniAnimationEngine.ts';

describe('VINNI 4.0 — Автономная система анимаций Винни и контекстное поведение', () => {
  it('интервал автономного контроллера анимаций составляет ровно 15 секунд (15000 мс)', () => {
    assert.equal(AUTONOMOUS_CYCLE_INTERVAL_MS, 15000);
  });

  it('содержит все 16 обязательных автономных состояний из ТЗ Redesign 4.0 и полный набор метаданных', () => {
    const required16Autonomous: VinniAnimationState[] = [
      'idle',
      'blink',
      'look_around',
      'wave',
      'happy',
      'curious',
      'thinking',
      'dance',
      'heart',
      'play',
      'jump',
      'sit',
      'sleeping',
      'surprised',
      'celebration',
      'hologram_interaction',
    ];

    assert.equal(AUTONOMOUS_16_STATES.length, 16);
    for (const st of required16Autonomous) {
      assert.ok(AUTONOMOUS_16_STATES.includes(st), `Missing autonomous state ${st}`);
      assert.ok(ALL_VINNI_ANIMATION_STATES.includes(st), `Missing from all states: ${st}`);
      const meta = VINNI_STATE_METADATA[st];
      assert.ok(meta, `Metadata missing for ${st}`);
      assert.ok(meta.label.length > 0);
      assert.ok(meta.statusLine.length > 0);
      assert.ok(meta.pose.auraColor.startsWith('#'));
      assert.ok(
        ['calm_blue', 'pulse_comm', 'think_modulate', 'joy_burst'].includes(
          meta.pose.chestCoreMode
        ),
        `Invalid chestCoreMode for ${st}`
      );
    }
  });

  it('автономный контроллер никогда не повторяет одну и ту же анимацию подряд и избегает последних 3 действий', () => {
    let history: VinniAnimationState[] = ['idle'];

    for (let step = 0; step < 40; step++) {
      const prevThree = history.slice(-3);
      const { nextState, updatedHistory, durationMs } = pickNextAutonomousAnimation({
        section: 'home',
        recentHistory: history,
        intensity: 'normal',
        randomValue: (step * 0.173) % 1,
      });

      assert.ok(
        !prevThree.includes(nextState),
        `Step ${step}: state "${nextState}" repeated within recent 3 history [${prevThree.join(', ')}]`
      );
      assert.ok(durationMs >= 3000);
      history = updatedHistory;
    }
  });

  it('в спокойном режиме интенсивности (calm) выбирает только мягкие ненавязчивые анимации без резких прыжков', () => {
    let history: VinniAnimationState[] = [];
    for (let i = 0; i < 20; i++) {
      const { nextState, updatedHistory } = pickNextAutonomousAnimation({
        section: 'home',
        recentHistory: history,
        intensity: 'calm',
        randomValue: (i * 0.23) % 1,
      });
      assert.notEqual(nextState, 'jump');
      assert.notEqual(nextState, 'dance');
      history = updatedHistory;
    }
  });

  it('при повторном нажатии на Винни всегда меняет анимацию без повторов подряд', () => {
    let current: VinniAnimationState = 'idle';
    let lastIdx = 0;

    for (let i = 0; i < 30; i++) {
      const { nextState, nextIndex } = pickNextClickAnimation(current, lastIdx);
      assert.notEqual(
        nextState,
        current,
        `Animation repeated on click #${i}: ${nextState}`
      );
      current = nextState;
      lastIdx = nextIndex;
    }
  });

  it('соблюдает приоритеты состояний: Speaking > Thinking > Listening > Triggered > Ambient', () => {
    assert.equal(
      resolveActiveVinniState({
        isSpeaking: true,
        isThinking: true,
        isListening: true,
        triggeredState: 'dance',
        ambientState: 'sleeping',
      }),
      'speaking'
    );

    assert.equal(
      resolveActiveVinniState({
        isSpeaking: false,
        isThinking: true,
        isListening: true,
        triggeredState: 'heart',
        ambientState: 'idle',
      }),
      'thinking'
    );

    assert.equal(
      resolveActiveVinniState({
        isSpeaking: false,
        isThinking: false,
        isListening: true,
        triggeredState: 'wave',
        ambientState: 'idle',
      }),
      'listening'
    );

    assert.equal(
      resolveActiveVinniState({
        isSpeaking: false,
        isThinking: false,
        isListening: false,
        triggeredState: 'hologram_interaction',
        ambientState: 'idle',
      }),
      'hologram_interaction'
    );

    assert.equal(
      resolveActiveVinniState({
        isSpeaking: false,
        isThinking: false,
        isListening: false,
        triggeredState: null,
        ambientState: 'sit',
      }),
      'sit'
    );
  });

  it('корректно рассчитывает слежение глаз за курсором и 3D-параллакс в допустимых границах', () => {
    const rect = { left: 100, top: 100, width: 300, height: 300 };
    const rightBottom = computePointerTracking(400, 400, rect);
    assert.ok(rightBottom.pupilX > 0 && rightBottom.pupilX <= 6.5);
    assert.ok(rightBottom.pupilY > 0 && rightBottom.pupilY <= 5.0);
    assert.ok(rightBottom.tiltY > 0 && rightBottom.tiltY <= 10.5);

    const leftTop = computePointerTracking(100, 100, rect);
    assert.ok(leftTop.pupilX < 0 && leftTop.pupilX >= -6.5);
    assert.ok(leftTop.pupilY < 0 && leftTop.pupilY >= -5.0);
    assert.ok(leftTop.tiltY < 0 && leftTop.tiltY >= -10.5);
  });

  it('формирует точное приветствие главного экрана («Здравствуйте! Я Винни 💙» / «Ваш цифровой помощник всегда рядом»)', () => {
    const morningFirst = getVinniVisitGreeting({
      hour: 8,
      isFirstVisit: true,
      alreadyGreetedInSession: false,
    });
    assert.equal(morningFirst.period, 'morning');
    assert.equal(morningFirst.headline, 'Здравствуйте! Я Винни 💙');
    assert.equal(morningFirst.subline, 'Ваш цифровой помощник всегда рядом');
    assert.equal(morningFirst.shouldPlayGreetingAnimation, true);
    assert.equal(morningFirst.initialState, 'wave');

    const nightAlreadyGreeted = getVinniVisitGreeting({
      hour: 1,
      isFirstVisit: false,
      alreadyGreetedInSession: true,
    });
    assert.equal(nightAlreadyGreeted.period, 'night');
    assert.equal(nightAlreadyGreeted.shouldPlayGreetingAnimation, false);
    assert.equal(nightAlreadyGreeted.initialState, 'idle');
  });

  it('возвращает контекстные реакции и голографические атрибуты для всех разделов сайта', () => {
    const inst = getVinniSectionBehavior({
      section: 'instructions',
      instructionSelectedTitle: 'Госуслуги',
    });
    assert.equal(inst.propType, 'tablet_pointer');
    assert.equal(inst.recommendedState, 'encouraging');

    const instBrowse = getVinniSectionBehavior({
      section: 'instructions',
      instructionSelectedTitle: null,
    });
    assert.equal(instBrowse.recommendedState, 'hologram_interaction');

    const news = getVinniSectionBehavior({ section: 'news', newsCount: 15 });
    assert.equal(news.propType, 'newspaper');

    const acadSuccess = getVinniSectionBehavior({
      section: 'scenarios',
      academyCompletedCount: 5,
      academyJustSucceeded: true,
    });
    assert.equal(acadSuccess.propType, 'teacher_pointer');
    assert.equal(acadSuccess.recommendedState, 'celebration');

    const scamCritical = getVinniSectionBehavior({
      section: 'scam',
      scamRiskLevel: 'critical',
    });
    assert.equal(scamCritical.propType, 'scam_scanner');
    assert.equal(scamCritical.isWarningAlert, true);

    const profile = getVinniSectionBehavior({
      section: 'profile',
      username: 'Анна Ивановна',
    });
    assert.equal(profile.propType, 'profile_badge');
    assert.ok(profile.title.includes('Анна Ивановна'));
  });

  it('сохраняет обратную совместимость структуры VINNI_ACTION_MENU_ITEMS', () => {
    assert.equal(VINNI_ACTION_MENU_ITEMS.length, 6);
  });
});
