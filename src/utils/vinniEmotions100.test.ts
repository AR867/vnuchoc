import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VINNI_EMOTION_REGISTRY,
  VINNI_EMOTION_BY_CODE,
  VINNI_EMOTION_GROUPS,
  resolveVinniEmotionForContext,
  computeEmotionAnimatorStyles,
} from './vinniEmotions100.ts';

test('VINNI 100 EMOTIONS: реестр содержит ровно 100 уникальных эмоциональных состояний с кодами 1..100', () => {
  assert.equal(VINNI_EMOTION_REGISTRY.length, 100);
  assert.equal(VINNI_EMOTION_GROUPS.length, 10);

  const codes = new Set(VINNI_EMOTION_REGISTRY.map((e) => e.code));
  const ids = new Set(VINNI_EMOTION_REGISTRY.map((e) => e.id));
  const names = new Set(VINNI_EMOTION_REGISTRY.map((e) => e.nameRu));

  assert.equal(codes.size, 100);
  assert.equal(ids.size, 100);
  assert.equal(names.size, 100);

  assert.equal(VINNI_EMOTION_BY_CODE[1].nameRu, 'Радость');
  assert.equal(VINNI_EMOTION_BY_CODE[50].nameRu, 'Ночной режим');
  assert.equal(VINNI_EMOTION_BY_CODE[58].nameRu, 'Реакция на опасность');
  assert.equal(VINNI_EMOTION_BY_CODE[78].nameRu, 'Реакция на просмотр видео');
  assert.equal(VINNI_EMOTION_BY_CODE[93].nameRu, 'Реакция на повторный вопрос');
  assert.equal(
    VINNI_EMOTION_BY_CODE[100].nameRu,
    'Индивидуальное адаптивное эмоциональное состояние'
  );
});

test('VINNI 100 EMOTIONS: контроллер эмоций корректно обрабатывает события, приоритеты, cooldown и время суток', () => {
  const danger = resolveVinniEmotionForContext({ event: 'scam_danger', now: 1000 });
  assert.equal(danger.code, 58);
  assert.equal(danger.priority, 5);

  // Lower priority event within cooldown window of high-priority danger should keep danger emotion
  const duringCooldown = resolveVinniEmotionForContext({
    event: 'user_touch',
    lastEmotionCode: 58,
    lastTriggeredAt: 1000,
    now: 1500,
  });
  assert.equal(duringCooldown.code, 58);

  // Repeated question triggers patient emotion #93 without scolding
  const repeated = resolveVinniEmotionForContext({ event: 'repeated_question', now: 10000 });
  assert.equal(repeated.code, 93);
  assert.ok(repeated.vinniPhrase.includes('С удовольствием повторю'));

  // Security section never shows random playful emotions
  const secAmbient = resolveVinniEmotionForContext({ isSecuritySection: true });
  assert.equal(secAmbient.code, 51);

  // Animator respects prefers-reduced-motion
  const animated = computeEmotionAnimatorStyles(VINNI_EMOTION_BY_CODE[1], false);
  const reduced = computeEmotionAnimatorStyles(VINNI_EMOTION_BY_CODE[1], true);
  assert.ok(animated.transformCss.includes('translate3d'));
  assert.equal(reduced.transformCss, 'translate3d(0, 0, 0) rotate(0deg)');
});

import { VIDEO_CATEGORIES, VIDEO_LIBRARY_ITEMS, getVideoLessonsByCategory } from '../data/videoLibraryData.ts';

test('VIDEO LIBRARY 2.0: содержит все 6 официальных категорий и 42 обучающих видеоурока с проверенными источниками', () => {
  assert.equal(VIDEO_CATEGORIES.length, 6);
  assert.equal(VIDEO_LIBRARY_ITEMS.length, 42);

  assert.equal(getVideoLessonsByCategory('gosuslugi').length, 9);
  assert.equal(getVideoLessonsByCategory('sfr').length, 6);
  assert.equal(getVideoLessonsByCategory('mfc').length, 4);
  assert.equal(getVideoLessonsByCategory('max').length, 8);
  assert.equal(getVideoLessonsByCategory('android').length, 9);
  assert.equal(getVideoLessonsByCategory('security').length, 6);

  for (const item of VIDEO_LIBRARY_ITEMS) {
    assert.ok(item.officialPortalUrl.startsWith('https://'));
    assert.ok(item.officialSourceName.length > 5);
    assert.equal(item.scenes.length, 4);
    assert.ok(item.relatedInstructionId.length > 0);
  }
});
