/**
 * Turns a Markdown chat reply into text that reads naturally aloud: no symbols, no URLs, no
 * code, tables summarised as "(table shown on screen)".
 */
export function markdownToSpeech(md: string): string {
  let t = md.replace(/\r\n/g, '\n');
  t = t.replace(/```[\s\S]*?```/g, '\n(Code shown on screen.)\n');
  // Tables: keep a short note instead of reading cell by cell.
  t = t.replace(/(?:^\|.*\|\s*$\n?){2,}/gm, '\n(A table is shown on screen.)\n\n');
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
  t = t.replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, '$1');
  t = t.replace(/https?:\/\/\S+/g, '');
  t = t.replace(/`([^`]+)`/g, '$1');
  t = t.replace(/^\s{0,3}#{1,6}\s*(.+)$/gm, (_m, h: string) => `${h.replace(/[.:!?]\s*$/, '')}.`);
  t = t.replace(/^\s*>\s?/gm, '');
  t = t.replace(/^\s*(?:[-*+]|\d+[.)])\s+(.+)$/gm, (_m, item: string) => (/[.!?:;]$/.test(item.trim()) ? item : `${item}.`));
  t = t.replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(\*|_)(?=\S)(.+?)(?<=\S)\1/g, '$2');
  t = t.replace(/~~(.+?)~~/g, '$1');
  t = t.replace(/\[(\d+)\]/g, '');
  t = t.replace(/^\s*[-*_]{3,}\s*$/gm, '');
  t = t.replace(/[ \t]+/g, ' ');
  // Keep paragraph breaks; single newlines inside a paragraph become spaces.
  return t.split(/\n{2,}/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean).join('\n\n');
}
