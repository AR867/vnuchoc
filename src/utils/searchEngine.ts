/**
 * Unified multi-field search engine with ranking and tolerance for Russian morphology
 */

export interface SearchableItem {
  id: string;
  category: string;
  title: string;
  description: string;
  keywords?: string[];
  type: 'instruction' | 'scam' | 'phone' | 'news' | 'svo';
  actionTarget?: string;
}

export function searchItems<T extends SearchableItem>(items: T[], rawQuery: string): T[] {
  const query = (rawQuery || '').trim().toLowerCase().replace(/ё/g, 'е');
  if (!query) return [];

  const tokens = query.split(/\s+/).filter((t) => t.length > 1);
  if (tokens.length === 0) return [];

  const scored: { item: T; score: number }[] = [];

  for (const item of items) {
    const titleNorm = (item.title || '').toLowerCase().replace(/ё/g, 'е');
    const descNorm = (item.description || '').toLowerCase().replace(/ё/g, 'е');
    const catNorm = (item.category || '').toLowerCase().replace(/ё/g, 'е');
    const kwNorm = (item.keywords || []).join(' ').toLowerCase().replace(/ё/g, 'е');

    let score = 0;

    for (const token of tokens) {
      // Exact title match receives highest weight
      if (titleNorm === token) score += 50;
      else if (titleNorm.includes(token)) score += 20;

      if (catNorm.includes(token)) score += 10;
      if (kwNorm.includes(token)) score += 8;
      if (descNorm.includes(token)) score += 5;
    }

    if (score > 0) {
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.item);
}
