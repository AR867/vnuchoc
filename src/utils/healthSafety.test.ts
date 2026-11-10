import { test } from 'node:test';
import assert from 'node:assert/strict';
import { looksLikeHealthQuestion } from './healthSafety.ts';
import { voiceStatusFrom } from '../hooks/useRussianVoice.ts';

test('здоровье: вопросы о самочувствии, лекарствах и врачах распознаются', () => {
  for (const q of [
    'У меня болит голова, что делать?',
    'Какое давление считается нормальным',
    'Можно ли пить таблетки от давления вместе с аспирином',
    'Подскажите, какая доза лекарства',
    'Как записаться к врачу через Госуслуги?',
    'у меня кружится голова и тошнит',
    'Что такое инсульт',
    'ДАВЛЕНИЕ 180 на 100 что делать',
  ]) assert.equal(looksLikeHealthQuestion(q), true, q);
});

test('здоровье: обычные вопросы о телефоне и сервисах не вызывают тревогу', () => {
  for (const q of [
    'Как установить WhatsApp на телефон?',
    'Как оплатить коммунальные услуги в приложении банка',
    'Не приходит код из СМС от Госуслуг',
    'Как увеличить шрифт на экране',
    'Как позвонить внуку по видеосвязи',
    'Где посмотреть новости',
    '',
  ]) assert.equal(looksLikeHealthQuestion(q), false, q);
  assert.equal(looksLikeHealthQuestion(null), false);
  assert.equal(looksLikeHealthQuestion(undefined), false);
});

test('здоровье: короткие корни не срабатывают на посторонние слова', () => {
  // «рак» — не «раковина»/«ракета»; «доз» — не «дозвониться»
  assert.equal(looksLikeHealthQuestion('Как дозвониться до внука'), false);
  assert.equal(looksLikeHealthQuestion('Купить раковину в интернете'), false);
  assert.equal(looksLikeHealthQuestion('Запуск ракеты по телевизору'), false);
  // очень частые слова с корнем «боль»/«голов» не должны вызывать тревогу
  assert.equal(looksLikeHealthQuestion('Как сделать шрифт больше'), false);
  assert.equal(looksLikeHealthQuestion('Нужен большой экран для чтения'), false);
  assert.equal(looksLikeHealthQuestion('Какая головоломка есть в приложении'), false);
  assert.equal(looksLikeHealthQuestion('Как сделать шаг за шагом'), false);
  // а настоящие формы — по-прежнему распознаются
  assert.equal(looksLikeHealthQuestion('У меня сильно болит спина'), true);
  assert.equal(looksLikeHealthQuestion('голова кружится'), true);
  assert.equal(looksLikeHealthQuestion('у бабушки рак'), true);
});

test('озвучивание: честный статус по списку голосов браузера', () => {
  assert.equal(voiceStatusFrom(null), 'unsupported');
  assert.equal(voiceStatusFrom({ getVoices: () => [] }), 'unknown');
  assert.equal(voiceStatusFrom({ getVoices: () => [{ lang: 'en-US' }, { lang: 'de-DE' }] }), 'no-ru-voice');
  assert.equal(voiceStatusFrom({ getVoices: () => [{ lang: 'en-US' }, { lang: 'ru-RU' }] }), 'ready');
  assert.equal(voiceStatusFrom({ getVoices: () => [{ lang: 'ru_RU' }] }), 'ready');
  assert.equal(voiceStatusFrom({ getVoices: () => [{ lang: 'rus-RU' }] }), 'no-ru-voice', 'не принимаем похожие, но чужие коды');
});
