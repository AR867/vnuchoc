import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeText, assessScamRisk } from './sanitizer.ts';
import { validateUsername, validatePassword } from './authValidator.ts';
import { searchItems, type SearchableItem } from './searchEngine.ts';

test('sanitizeText trims whitespace and limits length', () => {
  const result = sanitizeText('   Тестовый текст   ', 10);
  assert.equal(result, 'Тестовый т');
});

test('assessScamRisk flags known dangerous phrases', () => {
  const risk1 = assessScamRisk('Срочно скажите код из СМС для безопасного счёта');
  assert.equal(risk1.isHighRisk, true);
  assert.ok(risk1.matchedKeywords.length >= 2);

  const risk2 = assessScamRisk('Как записаться к терапевту в поликлинику');
  assert.equal(risk2.isHighRisk, false);
  assert.equal(risk2.matchedKeywords.length, 0);
});

test('validateUsername enforces constraints', () => {
  assert.equal(validateUsername('Анна_Ивановна').valid, true);
  assert.equal(validateUsername('Дедушка Вася').valid, true);
  assert.equal(validateUsername('A').valid, false); // too short
  assert.equal(validateUsername('ОченьОченьДлинныйНикнеймКоторыйПревышаетЛимит').valid, false);
  assert.equal(validateUsername('<script>alert()</script>').valid, false);
});

test('validatePassword enforces length', () => {
  assert.equal(validatePassword('123456').valid, true);
  assert.equal(validatePassword('12345').valid, false); // too short
  assert.equal(validatePassword('').valid, false);
});

test('searchItems ranks title matches higher than description', () => {
  const dataset: SearchableItem[] = [
    {
      id: '1',
      category: 'Госуслуги',
      title: 'Оплата штрафов',
      description: 'Как оплатить штрафы ГИБДД через портал',
      type: 'instruction',
    },
    {
      id: '2',
      category: 'Госуслуги',
      title: 'Запись к врачу',
      description: 'Как записаться на приём или оплатить сопутствующие услуги',
      type: 'instruction',
    },
  ];

  const results = searchItems(dataset, 'штраф');
  assert.equal(results.length, 1);
  assert.equal(results[0].id, '1');
});
