/**
 * Going on with an answer that a provider stopped at its length limit. The provider says so
 * (`truncated`); the chat then tells the student and offers Continue. The answer is taken back to
 * its last finished sentence or line, HIMMEL writes on from there, and the two parts are joined
 * so they read as one answer.
 */

/** Look this far back for the end of a sentence; anything longer is cut at a word instead. */
const LOOK_BACK = 400;

export const CONTINUE_REQUEST = `Your last answer was stopped by the length limit. Go on from exactly where it stops, in the same language and format, and finish it. Do not greet, do not mention the limit, and do not repeat or summarise anything already written. If it stops inside a list or a table, go on with the next item or row, without repeating the heading.`;

const isRow = (line: string) => /^\s*\|/.test(line);
const isItem = (line: string) => /^\s*(?:[-*+]|\d+[.)])\s/.test(line);
const lastLineOf = (s: string) => s.slice(s.lastIndexOf('\n') + 1);

/** The part of a cut answer that is complete: up to its last full sentence, list line or table row. */
export function finishedPart(answer: string): { text: string; atLineEnd: boolean } {
  const text = answer.trimEnd();
  const line = lastLineOf(text);
  const newline = text.length - line.length;
  // A table row is whole or not there at all.
  if (isRow(line)) return /\|$/.test(line) || newline === 0 ? { text, atLineEnd: true } : { text: text.slice(0, newline).trimEnd(), atLineEnd: true };
  if (/[.!?…]["”’')\]*_]*$/.test(text) && !/^\s*\d+[.)]$/.test(line)) return { text, atLineEnd: false };

  const from = Math.max(0, text.length - LOOK_BACK);
  let cut = 0;
  let atLineEnd = false;
  for (const m of text.slice(from).matchAll(/[.!?…]["”’')\]*_]*(?=\s)|\n/g)) {
    const end = from + m.index + m[0].length;
    // "2. " opens a list item; it does not end a sentence.
    if (m[0] !== '\n' && /^\s*\d+\.$/.test(lastLineOf(text.slice(0, end)))) continue;
    cut = end;
    atLineEnd = m[0] === '\n';
  }
  if (!cut) cut = Math.max(0, text.lastIndexOf(' '));
  const kept = text.slice(0, cut).trimEnd();
  return kept ? { text: kept, atLineEnd } : { text, atLineEnd: false };
}

/** Joins the finished part and what HIMMEL wrote next. */
export function joinAnswer(first: { text: string; atLineEnd: boolean }, next: string): string {
  const a = first.text.trimEnd();
  let b = next.trim().replace(/^(?:\.{3}|…)\s*/, '');
  // Models sometimes start by repeating the last words.
  for (let n = Math.min(300, a.length, b.length); n >= 12; n--) {
    if (a.endsWith(b.slice(0, n))) { b = b.slice(n).trimStart(); break; }
  }
  if (!b) return a;
  const before = lastLineOf(a);
  const after = b.split('\n', 1)[0];
  if (isRow(before) && isRow(after)) return `${a}\n${b}`;
  if (isItem(after)) return `${a}${isItem(before) ? '\n' : '\n\n'}${b}`;
  if (first.atLineEnd || /^(?:#{1,6}\s|\||>|```)/.test(after)) return `${a}\n\n${b}`;
  return `${a} ${b}`;
}
