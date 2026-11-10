import React from 'react';

/**
 * Shows an answer: paragraphs, lists, **bold**, headings and links — without ever putting text into the page as HTML.
 * A link is shown with its real host next to the words («текст (gosuslugi.ru)»), so the words of a link can never hide
 * where it leads; only http(s) links become clickable.
 */
const URL_RE = /(https?:\/\/[^\s<>"')\]]+)/g;

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function Link({ href, label, plain }: { href: string; label?: string; plain?: boolean }) {
  const host = hostOf(href);
  if (!host) return <>{label ?? href}</>;
  // While an answer is still streaming the server has not checked its links yet: they are shown, but cannot be clicked.
  if (plain) return <span className="font-bold break-words">{label && label !== href ? `${label} (${host})` : host}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="font-bold text-sky-800 underline decoration-2 underline-offset-2 break-words dark:text-sky-300">
      {label && label !== href ? `${label} (${host})` : host + (new URL(href).pathname.length > 1 ? new URL(href).pathname.slice(0, 30) : '')}
    </a>
  );
}

function inline(text: string, keyBase: string, plain?: boolean): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  // [label](url) | **bold** | bare url
  const TOKEN = /\[([^\]\n]{1,120})\]\((https?:\/\/[^\s)]+)\)|\*\*([^*\n]{1,300})\*\*|(https?:\/\/[^\s<>"')\]]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = TOKEN.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[2]) out.push(<Link key={`${keyBase}-${i++}`} href={m[2]} label={m[1]} plain={plain} />);
    else if (m[3] !== undefined) out.push(<strong key={`${keyBase}-${i++}`}>{m[3]}</strong>);
    else if (m[4]) {
      const trimmed = m[4].replace(/[.,;:!?]+$/, '');
      out.push(<Link key={`${keyBase}-${i++}`} href={trimmed} plain={plain} />);
      if (trimmed.length < m[4].length) out.push(m[4].slice(trimmed.length));
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function RichText({ text, className = '', plainLinks = false }: { text: string; className?: string; plainLinks?: boolean }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const blocks: React.ReactNode[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let k = 0;
  const flushPara = () => {
    if (para.length) {
      blocks.push(
        <p key={`p${k++}`} className="leading-relaxed">
          {para.map((l, i) => (
            <React.Fragment key={i}>
              {i > 0 && <br />}
              {inline(l, `p${k}-${i}`, plainLinks)}
            </React.Fragment>
          ))}
        </p>,
      );
      para = [];
    }
  };
  const flushList = () => {
    if (list) {
      const Tag = list.ordered ? 'ol' : 'ul';
      blocks.push(
        <Tag key={`l${k++}`} className={`${list.ordered ? 'list-decimal' : 'list-disc'} space-y-1.5 pl-6 leading-relaxed marker:font-bold`}>
          {list.items.map((it, i) => (
            <li key={i}>{inline(it, `l${k}-${i}`, plainLinks)}</li>
          ))}
        </Tag>,
      );
      list = null;
    }
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const ol = /^\s*(\d{1,2})[.)]\s+(.*)$/.exec(line);
    const ul = /^\s*[-•*]\s+(.*)$/.exec(line);
    const h = /^\s*#{1,4}\s+(.*)$/.exec(line);
    if (!line.trim()) {
      flushPara();
      flushList();
    } else if (h) {
      flushPara();
      flushList();
      blocks.push(
        <p key={`h${k++}`} className="font-extrabold">
          {inline(h[1], `h${k}`, plainLinks)}
        </p>,
      );
    } else if (ol || ul) {
      flushPara();
      const ordered = Boolean(ol);
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push((ol ? ol[2] : ul![1]) ?? '');
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara();
  flushList();
  return <div className={`space-y-3 ${className}`}>{blocks}</div>;
}

/** Plain text for reading aloud: no symbols, no web addresses read letter by letter. */
export function plainForSpeech(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1')
    .replace(URL_RE, (u) => (hostOf(u) ? `сайт ${hostOf(u)}` : ''))
    .replace(/\*\*/g, '')
    .replace(/^\s*#{1,4}\s*/gm, '')
    .replace(/^\s*[-•*]\s+/gm, '')
    .replace(/[\u{1F300}-\u{1FAFF}☀-➿]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}
