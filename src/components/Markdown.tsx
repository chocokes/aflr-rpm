import { Fragment, type ReactNode } from 'react';

/**
 * Minimal, XSS-safe markdown renderer (no HTML injection): paragraphs, headings (#..####),
 * bullet / numbered lists, block quotes, fenced code blocks, horizontal rules, pipe tables,
 * **bold**, *italic* and `code`. Used for lessons and for HIMMEL's replies (AI output is
 * untrusted text: it only ever becomes text nodes).
 *
 * Wide content never widens the page: a table scrolls sideways inside its own box (a focusable
 * region, so it can be scrolled with the keyboard too), and so does a code block.
 */
const FENCE = /^\s*(```|~~~)/;
const BULLET = /^\s*[-*•+]\s+/;
const NUMBERED = /^\s*\d+[.)]\s+/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const QUOTE = /^\s*>\s?/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const HEADING = /^(#{1,4})\s+(.*)$/;
const SEPARATOR_CELL = /^:?-{2,}:?$/;
/** A line that starts a block of its own (and so ends a paragraph). */
const BLOCK_START = /^(#{1,4}\s|\s*[-*•+]\s|\s*\d+[.)]\s|\s*\||\s*>|\s*```|\s*~~~)/;

export function Markdown({ text, className }: { text: string; className?: string }) {
  return <div className={className ?? 'prose-lesson'}>{blocks(text.replace(/\r\n?/g, '\n').split('\n'))}</div>;
}

function blocks(lines: string[]): ReactNode[] {
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    const fence = line.match(FENCE);
    if (fence) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i++]);
      i++; // closing fence (or the end of the text)
      out.push(<pre key={key++} className="md-pre" tabIndex={0}><code>{code.join('\n')}</code></pre>);
      continue;
    }
    const h = line.match(HEADING);
    if (h) {
      out.push(<h3 key={key++}>{inline(h[2])}</h3>);
      i++;
      continue;
    }
    if (RULE.test(line)) {
      out.push(<hr key={key++} />);
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i])) quoted.push(lines[i++].replace(QUOTE, ''));
      out.push(<blockquote key={key++}>{blocks(quoted)}</blockquote>);
      continue;
    }
    if (BULLET.test(line)) {
      const items: string[] = [];
      while (i < lines.length && BULLET.test(lines[i])) items.push(lines[i++].replace(BULLET, ''));
      out.push(<ul key={key++}>{items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ul>);
      continue;
    }
    if (NUMBERED.test(line)) {
      const items: string[] = [];
      while (i < lines.length && NUMBERED.test(lines[i])) items.push(lines[i++].replace(NUMBERED, ''));
      out.push(<ol key={key++}>{items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ol>);
      continue;
    }
    if (TABLE_ROW.test(line)) {
      const rows: string[][] = [];
      let header = false;
      while (i < lines.length && TABLE_ROW.test(lines[i])) {
        const cells = lines[i].trim().slice(1, -1).split('|').map((c) => c.trim());
        if (cells.every((c) => SEPARATOR_CELL.test(c))) header = rows.length === 1;
        else rows.push(cells);
        i++;
      }
      out.push(<Table key={key++} rows={rows} header={header || rows.length > 1} />);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !(para.length && (BLOCK_START.test(lines[i]) || RULE.test(lines[i])))) para.push(lines[i++].trim());
    out.push(<p key={key++}>{inline(para.join(' '))}</p>);
  }
  return out;
}

/** Each cell's text sits in a block with a minimum and maximum width (browsers ignore max-width
 *  on table cells), so long cells wrap and the table grows sideways, inside its own scroll box. */
function Table({ rows, header }: { rows: string[][]; header: boolean }) {
  const cols = Math.max(0, ...rows.map((r) => r.length));
  const pad = (r: string[]) => (r.length < cols ? [...r, ...Array<string>(cols - r.length).fill('')] : r);
  const head = header ? rows[0] : undefined;
  const body = header ? rows.slice(1) : rows;
  const about = head ? `Table: ${pad(head).map((c) => c.replace(/[*_`]/g, '').trim()).filter(Boolean).join(', ')}` : `Table with ${cols} columns`;
  return (
    <div className="md-table" role="region" aria-label={`${about} (scrolls sideways when wide)`} tabIndex={0} data-testid="md-table">
      <table>
        {head && <thead><tr>{pad(head).map((c, j) => <th key={j} scope="col"><span className="md-cell">{inline(c)}</span></th>)}</tr></thead>}
        <tbody>{body.map((r, ri) => <tr key={ri}>{pad(r).map((c, j) => <td key={j}><span className="md-cell">{inline(c)}</span></td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function inline(text: string): ReactNode {
  const parts: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('**') || tok.startsWith('__')) parts.push(<strong key={k++}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith('`')) parts.push(<code key={k++} className="rounded bg-accent-soft px-1 text-[0.9em]">{tok.slice(1, -1)}</code>);
    else parts.push(<em key={k++}>{tok.slice(1, -1)}</em>);
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <Fragment>{parts}</Fragment>;
}
