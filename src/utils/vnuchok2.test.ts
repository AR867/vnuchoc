import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACADEMY_CATEGORIES,
  ACADEMY_LESSONS,
  calculateAcademyProgress,
} from '../data/academyData.ts';
import {
  AID_KIT_CATEGORIES,
  AID_KIT_RESOURCES,
} from '../data/digitalAidKitData.ts';
import {
  isValidInviteCode,
  buildFamilyInviteLink,
  canHelperPerformAction,
  FAMILY_PRIVACY_GUARANTEES,
} from './familyCircle.ts';
import {
  ANTISCAM_CATEGORIES,
  analyzeSuspiciousSituation,
} from './scamAnalyzer.ts';

test('Академия цифровой грамотности: содержит все 10 обязательных категорий и 3 уровня', () => {
  assert.equal(ACADEMY_CATEGORIES.length, 10);
  assert.equal(ACADEMY_LESSONS.length, 10);

  // Level 1: Начинающий (0-2 lessons)
  const p0 = calculateAcademyProgress([]);
  assert.equal(p0.currentLevel, 'Начинающий');
  assert.equal(p0.completedCount, 0);
  assert.equal(p0.recommendedLesson.id, 'acad-smartphone-1');

  // Level 2: Уверенный пользователь (3-5 lessons)
  const p3 = calculateAcademyProgress([
    'acad-smartphone-1',
    'acad-internet-2',
    'acad-social-3',
  ]);
  assert.equal(p3.currentLevel, 'Уверенный пользователь');
  assert.equal(p3.completedCount, 3);
  assert.equal(p3.recommendedLesson.id, 'acad-gosuslugi-4');

  // Level 3: Продвинутый пользователь (6+ lessons)
  const p6 = calculateAcademyProgress([
    'acad-smartphone-1',
    'acad-internet-2',
    'acad-social-3',
    'acad-gosuslugi-4',
    'acad-banking-5',
    'acad-security-6',
  ]);
  assert.equal(p6.currentLevel, 'Продвинутый пользователь');
  assert.equal(p6.nextLevel, null);
});

test('Антимошенник: содержит все 7 категорий и предупреждение об отсутствии 100% гарантии', () => {
  assert.equal(ANTISCAM_CATEGORIES.length, 7);
  for (const cat of ANTISCAM_CATEGORIES) {
    const res = analyzeSuspiciousSituation(cat.sampleSituation);
    assert.ok(res.riskLevel === 'critical' || res.riskLevel === 'high');
    assert.ok(res.disclaimer.includes('не может гарантировать 100%'));
  }
});

test('Моя цифровая аптечка: содержит экстренный номер 112 и все 5 официальных рубрик', () => {
  assert.equal(AID_KIT_CATEGORIES.length, 5);
  const sos112 = AID_KIT_RESOURCES.find((r) => r.phone === '112');
  assert.ok(sos112, 'Номер 112 должен присутствовать в Цифровой аптечке');
  const sber = AID_KIT_RESOURCES.find((r) => r.id === 'aid-sber');
  assert.equal(sber?.phone, '900');
  assert.equal(sber?.officialDomain, 'sberbank.ru');
});

test('Семейный круг: валидация кодов приглашений и строгий запрет доступа к личным чатам и аккаунту', () => {
  assert.equal(isValidInviteCode('FAM-8A9B2C'), true);
  assert.equal(isValidInviteCode('invalid'), false);
  assert.equal(
    buildFamilyInviteLink('https://vnuchok.ru/', 'fam-8a9b2c'),
    'https://vnuchok.ru/?view=family&invite=FAM-8A9B2C'
  );

  const activeLink = {
    status: 'active' as const,
    permissions: {
      allowSettingsHelp: true,
      allowShareInstructions: true,
    },
  };
  assert.equal(canHelperPerformAction(activeLink, 'settings'), true);
  assert.equal(canHelperPerformAction(activeLink, 'share_instruction'), true);
  // Private chats and account access are strictly forbidden even when all permissions are enabled
  assert.equal(canHelperPerformAction(activeLink, 'read_private_chats'), false);
  assert.equal(canHelperPerformAction(activeLink, 'access_account'), false);
  assert.ok(FAMILY_PRIVACY_GUARANTEES.length >= 4);
});
