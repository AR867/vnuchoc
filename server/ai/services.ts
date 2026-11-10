import { ALL_INSTRUCTIONS } from '../../src/data/instructions/index.ts';
import { PHONES_DATA } from '../../src/data/phonesData.ts';
import { findRelevantKnowledge } from '../../src/utils/vinniBrain.ts';
import { analyzeSuspiciousSituation } from '../../src/utils/scamAnalyzer.ts';
import { OFFICIAL_HOSTS } from '../assistantSafety.ts';
import type { KnowledgeHit } from './orchestrator.ts';
import type { ToolServices } from './tools.ts';

/**
 * Retrieval from the app's own verified material (instructions, phones, scam guides). It is a HELPER of the assistant,
 * not a gate: it only adds context when the question matches (the matcher has a score threshold), and the model still
 * answers everything else from its own knowledge or from search. There is no vector database: the catalogue is a few
 * hundred short entries and keyword scoring over it is exact, free and explainable (see report, «RAG»).
 */
export function knowledgeFor(message: string): KnowledgeHit {
  const k = findRelevantKnowledge(message);
  return {
    related: k.matchedInstructions.map((inst) => ({ id: inst.id, title: inst.title, serviceName: inst.serviceName || inst.category, icon: inst.icon || '📘' })),
    quickPhones: k.quickPhones,
    followUps: k.followUpQuestions,
    context: k.ragContextText,
  };
}

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е');

export function findInstructionsLocal(query: string): Array<{ id: string; title: string; summary: string }> {
  return findRelevantKnowledge(query).matchedInstructions.map((i) => ({ id: i.id, title: i.title, summary: String((i as any).summary ?? (i as any).description ?? '').slice(0, 300) }));
}

export function getInstructionLocal(id: string): { id: string; title: string } | null {
  const hit = ALL_INSTRUCTIONS.find((i) => i.id === id);
  return hit ? { id: hit.id, title: hit.title } : null;
}

export function findPhonesLocal(query: string): Array<{ name: string; number: string; note?: string }> {
  const q = norm(query);
  const words = q.split(/[^а-яa-z0-9]+/).filter((w) => w.length > 2);
  const out: Array<{ name: string; number: string; note?: string; score: number }> = [];
  for (const cat of PHONES_DATA) {
    for (const p of cat.items) {
      const hay = norm(`${cat.category} ${p.name} ${p.description}`);
      let score = 0;
      for (const w of words) if (hay.includes(w.slice(0, Math.max(4, w.length - 2)))) score++;
      if (score > 0 || !words.length) out.push({ name: p.name, number: p.number, note: p.description.slice(0, 200), score });
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 6).map(({ score: _s, ...r }) => r);
}

const SHORTENERS = new Set(['bit.ly', 'clck.ru', 't.co', 'goo.gl', 'tinyurl.com', 'cutt.ly', 'is.gd', 'vk.cc', 'ow.ly', 'rebrand.ly', 'tiny.cc', 'shorturl.at', 'u.to']);
const ODD_TLDS = new Set(['top', 'xyz', 'click', 'icu', 'buzz', 'vip', 'cfd', 'rest', 'sbs', 'cyou', 'monster', 'quest', 'bond']);
/** Domains that scammers like to imitate. Used ONLY to notice look-alikes; nothing is claimed about them being «official». */
const IMITATED = [...OFFICIAL_HOSTS, 'sberbank.ru', 'sber.ru', 'vtb.ru', 'tbank.ru', 'alfabank.ru', 'gazprombank.ru', 'pochta.ru', 'wildberries.ru', 'ozon.ru'];

function distance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 3) return 9;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
const baseDomain = (host: string) => host.split('.').slice(-2).join('.');

/** What can be said about web addresses in a message from the address alone — no network, no verdict. */
export function urlSignals(text: string): string[] {
  const out: string[] = [];
  const urls = [...new Set((text.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? []).map((u) => u.replace(/[.,;:!?]+$/, '')))].slice(0, 5);
  for (const raw of urls) {
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      continue;
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const label = `«${host}»`;
    const notes: string[] = [];
    const official = OFFICIAL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
    if (official) notes.push('адрес входит в список официальных сайтов приложения (само сообщение это всё равно не подтверждает)');
    else {
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) notes.push('вместо названия сайта — набор цифр');
      if (SHORTENERS.has(host)) notes.push('сокращённая ссылка скрывает настоящий адрес');
      if (host.split('.').some((p) => p.startsWith('xn--'))) notes.push('в адресе необычные символы — буквы могут быть подменены');
      const tld = host.split('.').pop() ?? '';
      if (ODD_TLDS.has(tld)) notes.push('необычное окончание адреса, которое часто используют мошенники');
      if ((host.match(/-/g) ?? []).length >= 3) notes.push('слишком много дефисов в адресе');
      const base = baseDomain(host);
      for (const real of IMITATED) {
        const name = real.split('.')[0];
        const imitates = (host.includes(name) && base !== real && !host.endsWith(`.${real}`)) || (base !== real && distance(base, real) <= 2);
        if (imitates) {
          notes.push(`похож на адрес ${real}, но им не является — так выглядит подделка`);
          break;
        }
      }
    }
    if (u.protocol === 'http:') notes.push('соединение без защиты (http)');
    if (u.username || u.password) notes.push('в адресе спрятаны имя и пароль — так маскируют настоящий сайт');
    if (notes.length) out.push(`${label}: ${notes.join('; ')}`);
  }
  return out;
}

/** Rule-based signals for the anti-scam scenario. They are given to the model as a preliminary hint, never as a verdict. */
export function scamHints(text: string): string {
  const r = analyzeSuspiciousSituation(text);
  const parts: string[] = [];
  // The analyzer answers «a suspicious call» to anything it does not recognise. That generic answer is used only when the
  // message is really about a call; otherwise it would put a "high risk" label on harmless text.
  const specific = r.matchedTopicId !== undefined && r.matchedTopicId !== 'scam-call';
  const aboutCall = /звон|трубк|телефон|позвон/i.test(text);
  if (r.detectedSigns.length && (specific || aboutCall)) parts.push(`Предварительные признаки по правилам приложения (это подсказка, а не вердикт; уровень: ${r.riskLevel}): ${r.detectedSigns.slice(0, 5).join(' · ')}`);
  const urls = urlSignals(text);
  if (urls.length) parts.push(`Что видно по самим адресам в сообщении (только по написанию адреса, ссылки не открывались): ${urls.join(' | ')}`);
  return parts.join('\n');
}

export const baseToolServices: Pick<ToolServices, 'findInstructions' | 'getInstruction' | 'findPhones'> = {
  findInstructions: findInstructionsLocal,
  getInstruction: getInstructionLocal,
  findPhones: findPhonesLocal,
};
