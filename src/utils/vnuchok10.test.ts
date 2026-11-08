import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VINNI_ONBOARDING_STEPS,
  FONT_SIZE_LEVELS,
  buildComfortableModeSettingsPatch,
  SCREEN_QUESTION_PRESETS,
  deriveScreenAnalysisMetadata,
  enqueueOfflineAction,
  buildOfflineSavedInstructionsPack,
  RUSSIAN_CITIES_COORDS,
  getTipOfTheDay,
  interpretWmoWeatherCode,
  analyzeSuspiciousEmail,
  SUSPICIOUS_CALL_RULES,
  POST_SCAM_STEP_BY_STEP_PLAN,
  SMART_NOTIFICATION_CATEGORIES,
  appendDeduplicatedNotification,
  canUserAccessFeedbackTicket,
  FEEDBACK_TICKET_STATUS_META,
} from './vnuchok10.ts';
import { ALL_INSTRUCTIONS } from '../data/instructions/index.ts';

test('Этап 1: Интерактивное знакомство с Винни содержит все 9 обязательных шагов экскурсии', () => {
  assert.equal(VINNI_ONBOARDING_STEPS.length, 9);
  const types = VINNI_ONBOARDING_STEPS.map((s) => s.interactiveType);
  assert.deepEqual(types, [
    'greeting',
    'purpose',
    'sections',
    'assistant',
    'font_size',
    'notifications',
    'reminders',
    'family',
    'finish',
  ]);
});

test('Этап 2: Режим «Мне удобно» включает максимальный шрифт, высокую контрастность и упрощённый режим', () => {
  assert.equal(FONT_SIZE_LEVELS.length, 4);
  const enabledPatch = buildComfortableModeSettingsPatch(true);
  assert.equal(enabledPatch.comfortableMode, true);
  assert.equal(enabledPatch.simplifiedMode, true);
  assert.equal(enabledPatch.fontSize, 'xxl');
  assert.equal(enabledPatch.contrast, true);

  const disabledPatch = buildComfortableModeSettingsPatch(false);
  assert.equal(disabledPatch.comfortableMode, false);
  assert.equal(disabledPatch.fontSize, 'normal');
});

test('Этап 3: Мультимодальный помощник «Винни видит экран» определяет интерфейс, уверенность и область подсветки', () => {
  assert.equal(SCREEN_QUESTION_PRESETS.length, 5);
  const scamMeta = deriveScreenAnalysisMetadata(
    'Это мошенники?',
    'Внимание! Это мошенники и фишинг. Ни в коем случае не вводите код из СМС.'
  );
  assert.equal(scamMeta.isSuspiciousScam, true);
  assert.equal(scamMeta.highlightRegion?.tone, 'warning');

  const uncertainMeta = deriveScreenAnalysisMetadata(
    'Куда здесь нажать?',
    'На снимке плохо видно и размыт текст кнопки, я не уверен в точном названии.'
  );
  assert.equal(uncertainMeta.confidence, 'low');
  assert.ok(uncertainMeta.confidenceNote.includes('не все детали'));
});

test('Этап 4: Офлайн-режим формирует очередь синхронизации без дублей и сохраняет пакет инструкций', () => {
  const targetId = ALL_INSTRUCTIONS[0].id;
  let q = enqueueOfflineAction([], 'save_settings', { fontSize: 'large' });
  q = enqueueOfflineAction(q, 'save_settings', { fontSize: 'xl' });
  q = enqueueOfflineAction(q, 'toggle_favorite', { instructionId: targetId });
  assert.equal(q.length, 2);
  assert.equal(q[0].payload.fontSize, 'xl');

  const pack = buildOfflineSavedInstructionsPack(ALL_INSTRUCTIONS, [targetId], []);
  assert.ok(pack.length >= 6);
  assert.ok(pack.some((i) => i.id === targetId));
});

test('Этап 5: Утренний Винни возвращает реальные координаты городов России, погоду WMO и совет дня', () => {
  assert.ok(RUSSIAN_CITIES_COORDS.length >= 8);
  assert.equal(interpretWmoWeatherCode(0).description, 'Ясно');
  assert.equal(interpretWmoWeatherCode(61).description, 'Дождь');
  assert.ok(getTipOfTheDay(new Date('2026-10-31')).length > 20);
});

test('Этап 6: Центр защиты от мошенников 2.0 распознаёт фишинговые письма и предупреждает об отсутствии 100% гарантии', () => {
  const phishingEmail = analyzeSuspiciousEmail({
    senderEmail: 'gosuslugi-vyplata@mail.ru',
    subject: 'Срочно в течение 24 часов получите компенсацию',
    bodyText: 'Введите данные карты и код из СМС на сайте http://gos-bonus.xyz',
  });
  assert.equal(phishingEmail.riskLevel, 'critical');
  assert.ok(phishingEmail.detectedSigns.length >= 2);
  assert.ok(phishingEmail.disclaimer.includes('не даёт 100% гарантии'));

  const neutralEmail = analyzeSuspiciousEmail({
    senderEmail: 'info@library.ru',
    subject: 'График работы библиотеки в субботу',
    bodyText: 'Приглашаем читателей с 10:00 до 18:00.',
  });
  assert.equal(neutralEmail.riskLevel, 'caution');
  assert.ok(neutralEmail.disclaimer.includes('не даёт 100% гарантии'));

  assert.ok(SUSPICIOUS_CALL_RULES.length >= 3);
  assert.equal(POST_SCAM_STEP_BY_STEP_PLAN.length, 5);
});

test('Этап 8: Умные уведомления защищают от дубликатов и поддерживают все 6 категорий', () => {
  assert.equal(SMART_NOTIFICATION_CATEGORIES.length, 6);
  const first = appendDeduplicatedNotification([], {
    type: 'reminder',
    title: 'Принять лекарство',
    message: 'Утренний приём в 09:00',
  });
  assert.equal(first.added, true);
  assert.equal(first.updated.length, 1);

  const duplicate = appendDeduplicatedNotification(first.updated, {
    type: 'reminder',
    title: '  принять лекарство ',
    message: 'Утренний приём в 09:00',
  });
  assert.equal(duplicate.added, false);
  assert.equal(duplicate.updated.length, 1);
});

test('Этап 9: Центр обратной связи поддерживает 4 статуса (Новое, Принято, В работе, Решено) и защищает чужие обращения', () => {
  assert.deepEqual(Object.keys(FEEDBACK_TICKET_STATUS_META), [
    'new',
    'accepted',
    'in_progress',
    'resolved',
  ]);

  const sampleTicket = {
    id: 't1',
    ownerUserId: 'u_alice',
    ownerClientToken: 'tok_alice_123456',
    authorName: 'Алиса',
    category: 'bug' as const,
    title: 'Тест',
    description: 'Описание',
    status: 'new' as const,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  // Owner can access
  assert.equal(canUserAccessFeedbackTicket(sampleTicket, { userId: 'u_alice' }), true);
  // Another regular user CANNOT access
  assert.equal(canUserAccessFeedbackTicket(sampleTicket, { userId: 'u_bob' }), false);
  // Admin CAN access
  assert.equal(canUserAccessFeedbackTicket(sampleTicket, { userId: 'u_admin', isAdmin: true }), true);
});
