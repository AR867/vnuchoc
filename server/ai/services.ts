import { ALL_INSTRUCTIONS } from '../../src/data/instructions/index.ts';
import { PHONES_DATA } from '../../src/data/phonesData.ts';
import { findRelevantKnowledge } from '../../src/utils/vinniBrain.ts';
import { analyzeSuspiciousSituation } from '../../src/utils/scamAnalyzer.ts';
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

/** Rule-based signals for the anti-scam scenario. They are given to the model as a preliminary hint, never as a verdict. */
export function scamHints(text: string): string {
  const r = analyzeSuspiciousSituation(text);
  if (!r.detectedSigns.length) return '';
  return `Предварительные признаки по правилам приложения (это подсказка, а не вердикт; уровень: ${r.riskLevel}): ${r.detectedSigns.slice(0, 5).join(' · ')}`;
}

export const baseToolServices: Pick<ToolServices, 'findInstructions' | 'getInstruction' | 'findPhones'> = {
  findInstructions: findInstructionsLocal,
  getInstruction: getInstructionLocal,
  findPhones: findPhonesLocal,
};
