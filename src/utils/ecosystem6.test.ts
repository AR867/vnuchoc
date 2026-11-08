import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VINNI_DETAIL_MODES,
  getVinniSystemInstructionForMode,
  formatVinniAnswerByDetailMode,
  analyzeSuspiciousUrl,
  ACCOUNT_RECOVERY_GUIDES,
  ACHIEVEMENTS_CATALOG,
  computeUnlockedAchievements,
  VINNI_GUIDE_FLOWS,
  VINNI_ACCESSORY_THEMES,
  VINNI_MINI_WORLD_OBJECTS,
  runUniversalSearch,
} from './ecosystem6.ts';

test('Сверхумный Винни: поддерживает все 4 обязательных режима детализации ответа', () => {
  assert.equal(VINNI_DETAIL_MODES.length, 4);
  const modeIds = VINNI_DETAIL_MODES.map((m) => m.id);
  assert.deepEqual(modeIds, ['simple', 'step_by_step', 'brief', 'detailed']);

  for (const mode of VINNI_DETAIL_MODES) {
    const sys = getVinniSystemInstructionForMode(mode.id);
    assert.ok(sys.length > 20);
    const formatted = formatVinniAnswerByDetailMode('Шаг 1. Откройте приложение.\n\nШаг 2. Нажмите кнопку.', mode.id);
    assert.ok(formatted.includes('Шаг 1'));
  }
});

test('Центр безопасности — Проверка ссылок: отличает официальные домены от фишинговых подделок', () => {
  // 1. Official Gosuslugi domain
  const officialGosuslugi = analyzeSuspiciousUrl('https://www.gosuslugi.ru/help');
  assert.equal(officialGosuslugi.riskLevel, 'safe_official');
  assert.equal(officialGosuslugi.normalizedDomain, 'gosuslugi.ru');

  // 2. Official Sberbank domain
  const officialSber = analyzeSuspiciousUrl('sberbank.ru');
  assert.equal(officialSber.riskLevel, 'safe_official');
  assert.equal(officialSber.matchedOfficialService?.phone, '900');

  // 3. Phishing lookalike domain impersonating Gosuslugi
  const fakeGosuslugi = analyzeSuspiciousUrl('http://gosuslugi-vyplata-bonus.xyz/login');
  assert.equal(fakeGosuslugi.riskLevel, 'critical');
  assert.ok(fakeGosuslugi.warningSigns.some((w) => w.includes('ОПАСНОСТЬ ПОДДЕЛКИ')));
  assert.ok(fakeGosuslugi.disclaimer.includes('не может гарантировать 100%'));

  // 4. URL shortener
  const shortUrl = analyzeSuspiciousUrl('https://clck.ru/39abc');
  assert.equal(shortUrl.riskLevel, 'high');
});

test('Центр безопасности — Помощь при взломе: содержит все 5 сценариев восстановления и включения 2FA', () => {
  assert.equal(ACCOUNT_RECOVERY_GUIDES.length, 5);
  const ids = ACCOUNT_RECOVERY_GUIDES.map((g) => g.id);
  assert.ok(ids.includes('recovery-telegram-max'));
  assert.ok(ids.includes('recovery-gosuslugi'));
  assert.ok(ids.includes('recovery-email'));
  assert.ok(ids.includes('recovery-social'));
  assert.ok(ids.includes('recovery-general-2fa'));

  for (const guide of ACCOUNT_RECOVERY_GUIDES) {
    assert.ok(guide.immediateSteps.length >= 3);
    assert.ok(guide.howToTerminateSessions.length >= 2);
    assert.ok(guide.howToEnable2FA.length >= 2);
  }
});

test('Реальная система достижений: не выдаёт достижения без реальных действий пользователя', () => {
  assert.equal(ACHIEVEMENTS_CATALOG.length, 7);

  // Brand new user with zero actions -> 0 unlocked achievements
  const initial = computeUnlockedAchievements({
    visitedVinniChat: false,
    completedLessonIds: [],
    readInstructionIds: [],
    completedQuizIds: [],
    scamChecksCount: 0,
  });
  assert.equal(initial.filter((a) => a.unlocked).length, 0);

  // User who chatted with Vinni, completed 1 lesson + quiz, and read 1 instruction
  const active = computeUnlockedAchievements({
    visitedVinniChat: true,
    completedLessonIds: ['acad-smartphone-1'],
    readInstructionIds: ['gosuslugi-doctor'],
    completedQuizIds: ['acad-smartphone-1'],
    scamChecksCount: 1,
  });
  const unlockedIds = active.filter((a) => a.unlocked).map((a) => a.id);
  assert.ok(unlockedIds.includes('first_vinni_chat'));
  assert.ok(unlockedIds.includes('first_lesson'));
  assert.ok(unlockedIds.includes('first_instruction'));
  assert.ok(unlockedIds.includes('first_quiz'));
  assert.ok(unlockedIds.includes('security_basics'));
  assert.ok(!unlockedIds.includes('digital_skills_master'));
});

test('Винни-проводник и Мини-мир Винни: содержат пошаговые сценарии и интерактивные объекты', () => {
  assert.ok(VINNI_GUIDE_FLOWS.length >= 4);
  for (const flow of VINNI_GUIDE_FLOWS) {
    assert.ok(flow.steps.length >= 3);
    assert.ok(flow.completionSummary.length > 15);
  }

  assert.equal(VINNI_ACCESSORY_THEMES.length, 5);
  assert.equal(VINNI_MINI_WORLD_OBJECTS.length, 5);
});

test('Единый умный поиск: находит инструкции, сервисы, уроки Академии, контакты и понимает естественные запросы', () => {
  // Natural language query: "Как оплатить свет через телефон?"
  const resUtility = runUniversalSearch({
    query: 'Как оплатить свет через телефон?',
  });
  assert.ok(resUtility.length > 0);
  assert.ok(resUtility.some((r) => r.category === 'instructions' || r.category === 'services'));

  // Search for emergency number 112
  const res112 = runUniversalSearch({
    query: '112 скорая',
  });
  assert.ok(res112.some((r) => r.category === 'contacts' && r.phone === '112'));

  // Search for Academy course on AI or Email
  const resEmail = runUniversalSearch({
    query: 'Электронная почта спам',
  });
  assert.ok(resEmail.some((r) => r.category === 'courses'));
});

import { normalizeUsernameLookup, validateUsername } from './authValidator.ts';
import { getVinniSectionBehavior, pickNextAutonomousAnimation } from './vinniAnimationEngine.ts';

test('Внучок 8.0 Авторизация: нормализация и валидация логина (пробелы, регистр, ё/е, телефон/почта)', () => {
  assert.equal(
    normalizeUsernameLookup('  Нина   Ивановна  '),
    normalizeUsernameLookup('нина ивановна')
  );
  assert.equal(
    normalizeUsernameLookup('Пётр Семёнович'),
    normalizeUsernameLookup('Петр Семенович')
  );
  assert.equal(validateUsername('Нина Ивановна').valid, true);
  assert.equal(validateUsername('user@mail.ru').valid, true);
  assert.equal(validateUsername('+7 999 123-45-67').valid, true);
});

test('Внучок 8.0 Сверханимации: единая система VinniAnimationEngine охватывает все вкладки и события', () => {
  const favAdded = getVinniSectionBehavior({
    section: 'favorites',
    plannerAction: 'added',
  });
  assert.equal(favAdded.recommendedState, 'happy');

  const favCompleted = getVinniSectionBehavior({
    section: 'favorites',
    plannerAction: 'completed',
  });
  assert.equal(favCompleted.recommendedState, 'celebration');

  const famInvite = getVinniSectionBehavior({
    section: 'family',
    familyAction: 'invite_created',
  });
  assert.equal(famInvite.recommendedState, 'wave');

  const famAccepted = getVinniSectionBehavior({
    section: 'family',
    familyAction: 'invite_accepted',
  });
  assert.equal(famAccepted.recommendedState, 'heart');

  const instDone = getVinniSectionBehavior({
    section: 'instructions',
    instructionJustCompleted: true,
    instructionSelectedTitle: 'Как войти на Госуслуги',
  });
  assert.equal(instDone.recommendedState, 'celebration');

  const settingsSaved = getVinniSectionBehavior({
    section: 'settings',
    settingsSaved: true,
  });
  assert.equal(settingsSaved.recommendedState, 'happy');

  const authAuto = pickNextAutonomousAnimation({
    section: 'auth',
    recentHistory: ['idle'],
    intensity: 'normal',
    randomValue: 0.3,
  });
  assert.ok(authAuto.nextState.length > 0);
});

