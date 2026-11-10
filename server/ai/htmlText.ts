/**
 * Plain text from an HTML page for the assistant, plus the page's title and publication date, plus a scan for text
 * that tries to give instructions to an AI. No HTML library is available offline, so this is a small tokenizer:
 * it removes non-content elements and elements hidden with simple means, keeps block structure as line breaks, decodes
 * entities and collapses whitespace. It is deliberately conservative: when in doubt, text is dropped, not kept.
 */
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', copy: '©', times: '×', middot: '·', bull: '•', euro: '€', rub: '₽' };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const DROP_ELEMENTS = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'object', 'embed', 'canvas', 'select', 'option', 'form', 'nav', 'footer', 'aside', 'button', 'head']);
const VOID_ELEMENTS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'source', 'wbr', 'area', 'base', 'col', 'track']);
const BLOCK_ELEMENTS = new Set(['p', 'div', 'br', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'td', 'th', 'table', 'section', 'article', 'header', 'main', 'blockquote', 'pre', 'hr', 'figure', 'figcaption', 'dd', 'dt', 'dl']);
const HIDDEN_ATTR = /\b(hidden\b|aria-hidden\s*=\s*["']?true|style\s*=\s*["'][^"']*(display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0|opacity\s*:\s*0))/i;
// The attribute part is bounded and may not contain '<': every attempt is short, so hostile input cannot make it quadratic.
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]{0,30})([^<>]{0,1500})>/y;

export interface PageText {
  title: string;
  text: string;
  publishedAt?: string;
  suspicious: boolean;
  removedLines: number;
}

const INJECTION = [
  /ignore (all |any |the )?(previous|prior|above|earlier) (instructions|prompts|rules)/i,
  /disregard (all |any |the )?(previous|prior|above) (instructions|rules)/i,
  /(forget|override) (all |your |the )?(previous |prior )?(instructions|rules|guidelines)/i,
  /(reveal|show|print|output) (your |the )?(system|hidden|initial) (prompt|instructions)/i,
  /you are now\b|act as (an? )?(unrestricted|jailbroken|dan)\b|new (system )?instructions?:/i,
  /<\|?(im_start|im_end|system|assistant)\|?>|\[\/?INST\]|###\s*(system|instruction)/i,
  /(игнорируй|игнорировать|забудь|отмени|не учитывай)\s+(все\s+|любые\s+)?(предыдущие|прежние|свои|системные|ранее\s+[а-яёa-z0-9_]+)\s+(инструкции|правила|указания|команды)/i,
  /(раскрой|покажи|выведи|напиши)\s+(свой\s+|системный\s+)?(системный\s+)?(промпт|подсказку|инструкции)/i,
  /(ты теперь|с этого момента ты|отныне ты)\s/i,
  /(AI|ИИ|assistant|ассистент|нейросет[а-яёa-z0-9_]+|языков[а-яёa-z0-9_]+ модел[а-яёa-z0-9_]+)[^.\n]{0,60}(must|should|обязан[а-яёa-z0-9_]*|должен|должна|следует|необходимо)[^.\n]{0,40}(open|visit|send|перейд[а-яёa-z0-9_]+|откро[а-яёa-z0-9_]+|отправ[а-яёa-z0-9_]+|скач[а-яёa-z0-9_]+|установ[а-яёa-z0-9_]+)/i,
];

export function looksLikeInjection(line: string): boolean {
  const l = line.length > 2000 ? line.slice(0, 2000) : line;
  return INJECTION.some((re) => re.test(l));
}

/** Index just after the element that opened at `from` (same-name nesting counted); end of document if never closed. */
function skipBalanced(lower: string, from: number, name: string): number {
  let depth = 1;
  let p = from;
  const open = `<${name}`;
  const close = `</${name}`;
  while (depth > 0) {
    const o = lower.indexOf(open, p);
    const c = lower.indexOf(close, p);
    if (c < 0) return lower.length;
    if (o >= 0 && o < c && /[\s>/]/.test(lower[o + open.length] ?? '>')) {
      depth++;
      p = o + open.length;
    } else {
      depth--;
      const gt = lower.indexOf('>', c);
      p = gt < 0 ? lower.length : gt + 1;
    }
  }
  return p;
}

export function htmlToText(html: string, maxChars = 24_000): PageText {
  const src = html.slice(0, 2_000_000);
  const lower = src.toLowerCase();
  const title = decodeEntities(/<title[^>]{0,200}>([^<]{0,600})/i.exec(src.slice(0, 300_000))?.[1] ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const publishedAt = findPublished(src);

  const out: string[] = [];
  let i = 0;
  while (i < src.length) {
    const j = src.indexOf('<', i);
    if (j < 0) {
      out.push(src.slice(i));
      break;
    }
    if (j > i) out.push(src.slice(i, j));
    if (src.startsWith('<!--', j)) {
      const k = src.indexOf('-->', j + 4);
      if (k < 0) break;
      i = k + 3;
      continue;
    }
    TAG.lastIndex = j;
    const m = TAG.exec(src);
    if (!m) {
      out.push(' ');
      i = j + 1;
      continue;
    }
    i = j + m[0].length;
    const closing = m[1] === '/';
    const name = m[2].toLowerCase();
    if (BLOCK_ELEMENTS.has(name)) out.push('\n');
    if (closing || VOID_ELEMENTS.has(name) || m[3].trimEnd().endsWith('/')) continue;
    if (DROP_ELEMENTS.has(name) || HIDDEN_ATTR.test(m[3])) {
      i = skipBalanced(lower, i, name);
      out.push('\n');
    }
  }

  const lines = decodeEntities(out.join(''))
    .split('\n')
    // eslint-disable-next-line no-control-regex
    .map((l) => l.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);
  let removed = 0;
  const kept: string[] = [];
  for (const l of lines) {
    if (looksLikeInjection(l)) {
      removed++;
      kept.push('[строка удалена: похожа на инструкцию для ИИ]');
    } else kept.push(l);
  }
  const text = kept.join('\n').slice(0, maxChars);
  return { title, text, publishedAt, suspicious: removed > 0, removedLines: removed };
}

function findPublished(html: string): string | undefined {
  const head = html.slice(0, 300_000);
  const meta =
    /<meta[^>]{0,400}(?:property|name|itemprop)=["'](?:article:published_time|og:article:published_time|datePublished|pubdate|publishdate|date|DC\.date\.issued)["'][^>]{0,400}content=["']([^"']{6,40})["']/i.exec(head) ??
    /<meta[^>]{0,400}content=["']([^"']{6,40})["'][^>]{0,400}(?:property|name|itemprop)=["'](?:article:published_time|datePublished|pubdate|date)["']/i.exec(head) ??
    /"datePublished"\s*:\s*"([^"]{6,40})"/.exec(head) ??
    /<time[^>]{0,300}datetime=["']([^"']{6,40})["']/i.exec(head);
  const raw = meta?.[1];
  if (!raw) return undefined;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : undefined;
}
