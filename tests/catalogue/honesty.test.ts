/**
 * Release 1.1 · audit B-06: the catalogue and the screens do not claim what is not true.
 * Structural checks only (no internet): dates exist and are not in the future, ids are unique, links are well-formed
 * https URLs, no invented version numbers, no «verified / official» labels without a verification process, no
 * hard-coded counts of things, no fake reminders / notifications. Whether a link still opens is a different check
 * that needs internet: scripts/check-links.ts (release blocker B-13).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ALL_INSTRUCTIONS, SERVICES_CATALOG } from '../../src/data/instructions/index.ts';
import { SCAM_TOPICS } from '../../src/data/scamData.ts';
import { VIDEO_LIBRARY_ITEMS } from '../../src/data/videoLibraryData.ts';
import { APP_VERSION } from '../../src/config/release.ts';
import { purgeLegacySeeds, LEGACY_SEEDS_FLAG } from '../../src/utils/legacySeeds.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');

function parseRuDate(v: string): number | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(v);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d ? t : null;
}

test('B-06: у каждого материала есть настоящая дата в формате ДД.ММ.ГГГГ, и она не из будущего', () => {
  const endOfToday = Date.now() + 24 * 3600_000;
  const items: Array<[string, string]> = [
    ...ALL_INSTRUCTIONS.map((i): [string, string] => [`instruction ${i.id}`, i.verifiedDate]),
    ...SERVICES_CATALOG.map((s): [string, string] => [`service ${s.id}`, s.verifiedDate]),
    ...SCAM_TOPICS.map((s: any): [string, string] => [`scam ${s.id}`, s.verifiedDate]),
    ...VIDEO_LIBRARY_ITEMS.map((v): [string, string] => [`lesson ${v.id}`, v.publishedDate]),
  ];
  assert.ok(items.length > 300, `проверено материалов: ${items.length}`);
  const bad = items.filter(([, d]) => {
    const t = parseRuDate(String(d));
    return t === null || t > endOfToday;
  });
  assert.deepEqual(bad.slice(0, 8), [], `${bad.length} материалов с некорректной или будущей датой`);
});

test('B-06: идентификаторы инструкций, услуг и уроков уникальны', () => {
  const dup = (ids: string[]) => ids.filter((id, i) => ids.indexOf(id) !== i);
  assert.deepEqual(dup(ALL_INSTRUCTIONS.map((i) => i.id)), [], 'инструкции');
  assert.deepEqual(dup(SERVICES_CATALOG.map((s) => s.id)), [], 'услуги');
  assert.deepEqual(dup(VIDEO_LIBRARY_ITEMS.map((v) => v.id)), [], 'уроки');
});

test('B-06: ссылки на источники — корректные https-адреса настоящих сайтов (без заглушек)', () => {
  const urls: Array<[string, string]> = [
    ...ALL_INSTRUCTIONS.filter((i) => i.sourceUrl).map((i): [string, string] => [`instruction ${i.id}`, i.sourceUrl!]),
    ...SERVICES_CATALOG.map((s): [string, string] => [`service ${s.id}`, s.officialUrl]),
    ...VIDEO_LIBRARY_ITEMS.map((v): [string, string] => [`lesson ${v.id}`, v.officialPortalUrl]),
  ];
  const bad: string[] = [];
  for (const [what, raw] of urls) {
    try {
      const u = new URL(raw);
      const host = u.hostname.toLowerCase();
      const ok = u.protocol === 'https:' && /^[a-zа-я0-9-]+(\.[a-zа-я0-9-]+)+$/.test(host) && !/(^|\.)(example|test|localhost|invalid)(\.|$)/.test(host) && !/^\d+\.\d+\.\d+\.\d+$/.test(host);
      if (!ok) bad.push(`${what}: ${raw}`);
    } catch {
      bad.push(`${what}: ${raw}`);
    }
  }
  assert.ok(urls.length > 100, `проверено ссылок: ${urls.length}`);
  assert.deepEqual(bad.slice(0, 8), [], `${bad.length} некорректных ссылок`);
});

test('B-06: уроки не выдают себя за официальный материал; метка честная', () => {
  for (const v of VIDEO_LIBRARY_ITEMS) {
    assert.equal(v.officialStatus, 'educational_walkthrough');
    assert.match(v.officialStatusLabel, /не официальный материал/);
    assert.ok(!/Проверенн|официальный источник/i.test(v.officialStatusLabel));
  }
});

// ---------------------------- the text of the screens ----------------------------

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.ts$/.test(e.name)) out.push(full);
  }
  return out;
}
const SRC = sourceFiles(path.join(ROOT, 'src')).filter((f) => !f.endsWith(path.join('utils', 'legacySeeds.ts')));

const FORBIDDEN: Array<[string, RegExp]> = [
  ['выдуманный номер версии («Внучок 6.0 / 8.0 / 10.0»)', /Внучок \d+\.\d/],
  ['«Next Gen» / «INSTRUCTIONS 2.0» / «экосистема 10.0»', /Next Gen|INSTRUCTIONS \d|[Ээ]косистема \d/],
  ['выпуск, датированный будущим месяцем («Декабрьское обновление 2026», «Декабрь 2026»)', /[Дд]екабрьск\w+ обновлени\w+ 2026|[Дд]екабр[ья] 2026|Декабрь 2026/],
  ['«проверенный официальный …» без процесса проверки', /[Пп]роверенн\w+ официальн\w+|Официальные проверенные|Только проверенн\w+|Проверенный официальный/],
  ['«проверенные новости / ссылки / сервисы» о самом продукте', /[Пп]роверенные новости|проверенн\w+ ссылк\w+|Проверенная ссылка|проверенного сайта|\d+ проверенных|из проверенных источников|проверенн\w+ российск\w+/],
  ['жёстко записанное число материалов', /\b42 (обучающих |официальных )?(видео)?урок|\b128 (гидов|пошаговых)|\b134 российским/],
  ['устаревшие статусы уроков', /verified_educational_walkthrough|official_portal_guide/],
  ['выдуманные напоминания и уведомления', /Позвонить дочери и узнать как дела|Оплатить квитанцию ЖКХ без комиссии|notif-welcome-8|notif-security-tip/],
  ['«видеоурок», когда это слайды', /[Вв]идеоурок/],
];

test('B-06: в тексте экранов и данных нет выдуманных версий, будущих выпусков, непроверяемых меток и жёстких счётчиков', () => {
  const hits: string[] = [];
  for (const file of SRC) {
    const text = fs.readFileSync(file, 'utf-8');
    for (const [label, re] of FORBIDDEN) {
      const m = re.exec(text);
      if (m) hits.push(`${path.relative(ROOT, file)} — ${label}: «${m[0]}»`);
    }
  }
  assert.deepEqual(hits, []);
});

test('B-06: номер версии в одном месте и совпадает с package.json', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
  assert.ok(String(pkg.version).startsWith(`${APP_VERSION}.`), `package.json ${pkg.version} ≠ ${APP_VERSION}`);
});

// ---------------------------- invented reminders / notifications ----------------------------

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, v); }
}
const seededReminder = { id: 'r1', title: 'Позвонить дочери и узнать как дела', dateOrDay: 'Сегодня', time: '14:00', repeat: 'once', completed: false, createdAt: 1730000000000 };
const seededBills = { id: 'rem-bills', title: 'Оплатить коммунальные услуги без комиссии', dateOrDay: 'До 10 числа', time: '12:00', repeat: 'monthly', completed: false, createdAt: 1760000001000 };
const seededNotif = { id: 'notif-security-tip', type: 'security', title: 'Памятка безопасности', message: 'x', createdAt: 1730000000000, read: false };

test('B-06: выдуманные напоминания и уведомления старых версий удаляются, а своё остаётся', () => {
  const st = new MemoryStorage();
  const mine = { id: 'rem-1790000000000', title: 'Позвонить врачу', dateOrDay: 'Завтра', time: '09:00', repeat: 'once', completed: false, createdAt: 1790000000000 };
  const edited = { ...seededReminder, id: 'r2', title: 'Передать показания счётчиков воды и света (Иван)', createdAt: 1730000000000 };
  const done = { ...seededBills, completed: true };
  st.setItem('vnuchok_reminders_v1', JSON.stringify([seededReminder, mine, edited, seededBills, done]));
  st.setItem('vnuchok_notifications_v1', JSON.stringify([seededNotif, { id: 'real-1', title: 'От семьи', createdAt: 1790000000001 }]));
  const r = purgeLegacySeeds(st);
  assert.deepEqual(r, { remindersRemoved: 2, notificationsRemoved: 1 });
  const reminders = JSON.parse(st.getItem('vnuchok_reminders_v1')!);
  assert.deepEqual(reminders.map((x: any) => x.id), ['rem-1790000000000', 'r2', 'rem-bills'], 'своё, изменённое и отмеченное выполненным — остаются');
  assert.equal(reminders[2].completed, true);
  assert.deepEqual(JSON.parse(st.getItem('vnuchok_notifications_v1')!).map((x: any) => x.id), ['real-1']);
  assert.equal(st.getItem(LEGACY_SEEDS_FLAG), '1');
  // Runs once: a seed the person adds AGAIN later by hand is not touched.
  st.setItem('vnuchok_reminders_v1', JSON.stringify([seededReminder]));
  assert.deepEqual(purgeLegacySeeds(st), { remindersRemoved: 0, notificationsRemoved: 0 });
  assert.equal(JSON.parse(st.getItem('vnuchok_reminders_v1')!).length, 1);
});

test('B-06: очистка не падает на пустом, повреждённом и заблокированном хранилище', () => {
  assert.deepEqual(purgeLegacySeeds(new MemoryStorage()), { remindersRemoved: 0, notificationsRemoved: 0 });
  const broken = new MemoryStorage();
  broken.setItem('vnuchok_reminders_v1', '{not json');
  broken.setItem('vnuchok_notifications_v1', '"a string"');
  assert.deepEqual(purgeLegacySeeds(broken), { remindersRemoved: 0, notificationsRemoved: 0 });
  assert.equal(broken.getItem('vnuchok_reminders_v1'), '{not json', 'чужое повреждённое значение не трогаем');
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.deepEqual(purgeLegacySeeds(blocked), { remindersRemoved: 0, notificationsRemoved: 0 });
});
