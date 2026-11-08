import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  findRelevantKnowledge,
  generateSmartVinniAnswer,
  tokenizeRussianQuery,
} from './vinniBrain.ts';

describe('Vinni AI Smart Brain & Knowledge Engine', () => {
  it('1. Tokenizes Russian queries and strips stop words', () => {
    const tokens = tokenizeRussianQuery('Здравствуйте Винни, как мне записаться к врачу через Госуслуги?');
    assert.ok(tokens.includes('записаться'));
    assert.ok(tokens.includes('врачу'));
    assert.ok(tokens.includes('госуслуги'));
    assert.ok(!tokens.includes('здравствуйте'));
  });

  it('2. Retrieves matching Russian instructions and quick phones for doctor booking', () => {
    const knowledge = findRelevantKnowledge('Как записаться к врачу?');
    assert.ok(knowledge.matchedInstructions.length > 0);
    assert.ok(knowledge.ragContextText.includes('Шаг 1'));
    assert.ok(knowledge.quickPhones.some((p) => p.number === '122' || p.number === '103'));
  });

  it('3. Retrieves matching instructions for Russian email services (Mail.ru, Yandex)', () => {
    const res = generateSmartVinniAnswer('Как отправить письмо с фото в Почте Mail.ru?');
    assert.ok(res.answer.includes('Шаг 1'));
    assert.ok(res.relatedInstructions.length > 0);
    assert.ok(res.followUpQuestions.length > 0);
  });

  it('4. Detects scam / fraud emergencies and warns immediately with emergency phones', () => {
    const res = generateSmartVinniAnswer('Мне позвонили из банка и просят назвать код из СМС на безопасный счет');
    assert.ok(res.answer.includes('ВНИМАНИЕ') || res.answer.includes('мошенник'));
    assert.ok(res.quickPhones.some((p) => p.number === '102' || p.number === '112'));
  });

  it('5. Answers health / blood pressure questions with medical hotline 103 and 122', () => {
    const res = generateSmartVinniAnswer('Какое артериальное давление считается нормальным и что делать если высокое?');
    assert.ok(res.answer.includes('120/80'));
    assert.ok(res.answer.includes('103'));
    assert.ok(res.quickPhones.some((p) => p.number === '103'));
  });

  it('6. Solves everyday math and percentage questions for seniors', () => {
    const mathRes = generateSmartVinniAnswer('Сколько будет 15% от 2000?');
    assert.ok(mathRes.answer.includes('300'));

    const sumRes = generateSmartVinniAnswer('Посчитай 1450 + 650');
    assert.ok(sumRes.answer.includes('2100'));
  });

  it('7. Always provides a non-empty structured answer for any arbitrary question', () => {
    const res = generateSmartVinniAnswer('Расскажи что-нибудь полезное на сегодня');
    assert.ok(res.answer.length > 80);
    assert.ok(res.followUpQuestions.length > 0);
  });
});
