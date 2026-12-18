import { AlertTriangle, FileText } from 'lucide-react';
import type { Question } from '@/types';

/** What Reviewer Import saves when the reviewer had no explanation for an item. */
export const NO_SOURCE_EXPLANATION = 'No explanation in the source.';

export const isImported = (q: Question) => q.source === 'import';

/** "file.pdf, page 3", from the saved record. */
export function sourceLabel(q: Question): string | undefined {
  if (q.sourceFile) return q.page ? `${q.sourceFile}, page ${q.page}` : q.sourceFile;
  return q.references?.[0];
}

/** Where an imported item came from, and whether its answer key was verified. */
export function ReviewerItemChips({ q }: { q: Question }) {
  if (!isImported(q)) return null;
  const label = sourceLabel(q);
  return (
    <>
      {label && <span className="chip chip-muted max-w-full" data-testid="item-source"><FileText size={12} aria-hidden /><span className="truncate">{label}</span></span>}
      {q.status === 'VERIFIED'
        ? <span className="chip chip-success" data-testid="item-key">Answer key verified</span>
        : <span className="chip chip-warning" data-testid="item-key"><AlertTriangle size={12} aria-hidden /> Answer key not verified</span>}
    </>
  );
}

/**
 * The reviewer's own explanation, labelled as such so it is never mistaken for an AI explanation.
 * Shown exactly as saved; nothing is generated in its place.
 */
export function ImportedExplanation({ q, keyNote }: { q: Question; keyNote?: string }) {
  const none = !q.explanation?.trim() || q.explanation.trim() === NO_SOURCE_EXPLANATION;
  return (
    <div data-testid="imported-explanation">
      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Explanation from your reviewer</div>
      {none
        ? <p className="text-muted italic">The reviewer had no explanation for this item.</p>
        : <p className="whitespace-pre-line text-ink">{q.explanation}</p>}
      {keyNote && <p className="mt-2 flex gap-1.5 text-xs text-warning" data-testid="key-note"><AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden />{keyNote}</p>}
    </div>
  );
}
