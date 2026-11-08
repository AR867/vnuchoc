import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSuspiciousSituation, SUSPICIOUS_SITUATION_PRESETS } from './scamAnalyzer.ts';
import { SCAM_TOPICS } from '../data/scamData.ts';

describe('Scam Protection & Suspicious Situation Analyzer (December 2026)', () => {
  it('contains all 13 comprehensive scam topics including December 2026 additions', () => {
    assert.ok(SCAM_TOPICS.length >= 13, `Expected at least 13 scam topics, got ${SCAM_TOPICS.length}`);
    const ids = new Set(SCAM_TOPICS.map((t) => t.id));
    assert.ok(ids.has('scam-fake-bank-apps'));
    assert.ok(ids.has('scam-sms-code-trap'));
    assert.ok(ids.has('scam-fake-online-stores'));
    assert.ok(ids.has('scam-avito-delivery-link'));
    assert.ok(ids.has('scam-suspicious-links'));
  });

  it('detects SMS code trap (utility meters / clinic / SIM extension) as critical risk', () => {
    const res = analyzeSuspiciousSituation('Звонят из Энергосбыта про замену счетчика и просят назвать код из СМС');
    assert.equal(res.riskLevel, 'critical');
    assert.equal(res.matchedTopicId, 'scam-sms-code-trap');
    assert.ok(res.safeActions.length >= 2);
  });

  it('detects fake bank app (.apk) and remote access (AnyDesk) as critical risk', () => {
    const res = analyzeSuspiciousSituation('Прислали в мессенджере файл Сбербанк.apk и просят включить экран');
    assert.equal(res.riskLevel, 'critical');
    assert.equal(res.matchedTopicId, 'scam-fake-bank-apps');
  });

  it('detects safe account / FSB / police phone scam as critical risk', () => {
    const res = analyzeSuspiciousSituation('Звонит следователь и просит перевести сбережения на безопасный счет Центробанка');
    assert.equal(res.riskLevel, 'critical');
    assert.equal(res.matchedTopicId, 'scam-bank');
  });

  it('detects emergency when user already gave SMS code or transferred money', () => {
    const res = analyzeSuspiciousSituation('Я случайно уже назвал код из СМС незнакомцу, что делать?');
    assert.equal(res.riskLevel, 'critical');
    assert.equal(res.matchedTopicId, 'scam-after-transfer');
    assert.ok(res.officialNumbers.some((n) => n.number === '900'));
  });

  it('detects Avito delivery link and fake discount stores as high risk', () => {
    const res = analyzeSuspiciousSituation('Покупатель на Авито прислал ссылку для получения денег и просит ввести три цифры с оборота карты');
    assert.equal(res.riskLevel, 'high');
    assert.equal(res.matchedTopicId, 'scam-avito-delivery-link');
  });

  it('evaluates all presets accurately', () => {
    assert.equal(SUSPICIOUS_SITUATION_PRESETS.length, 6);
    for (const preset of SUSPICIOUS_SITUATION_PRESETS) {
      const result = analyzeSuspiciousSituation(preset.sampleText);
      assert.ok(result.riskLevel === 'critical' || result.riskLevel === 'high');
      assert.ok(result.headline.length > 10);
      assert.ok(result.disclaimer.length > 20);
    }
  });
});
