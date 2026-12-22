import { BookCheck, CircleHelp, TriangleAlert } from 'lucide-react';
import type { AuditStatus, Question } from '@/types';

export const AUDIT_LABEL: Record<AuditStatus, string> = {
  verified: 'Verified against a reference',
  unverified: 'Unverified: no reference found yet',
  'academic-review': 'Needs academic review',
  'needs-revision': 'Needs revision',
  duplicate: 'Duplicate',
  outdated: 'Outdated',
};

const AUDIT_HELP: Record<AuditStatus, string> = {
  verified: 'The answer was found in a named reference or recalculated. A licensed professional has not reviewed it unless the item says "Human-verified".',
  unverified: 'No error was found when the item was read, but its answer has not been matched to a reference yet.',
  'academic-review': 'The answer is disputed or could not be confirmed. A qualified person should decide.',
  'needs-revision': 'The item has a known problem and is waiting for a correction.',
  duplicate: 'Another item asks the same thing.',
  outdated: 'The item uses an older term or edition.',
};

export function auditStatus(q: Question): AuditStatus | undefined {
  return q.source === 'bank' ? q.validation?.audit?.status ?? 'unverified' : undefined;
}

export function auditLabel(q: Question): string | undefined {
  const s = auditStatus(q);
  if (!s) return undefined;
  if (s === 'verified') {
    const basis = q.validation?.audit?.basis;
    if (basis === 'computed') return 'Verified by calculation';
    if (basis === 'official') return 'Verified against an official document';
  }
  return AUDIT_LABEL[s];
}

/** What the question-bank audit found for a built-in item. */
export function AuditBadge({ q }: { q: Question }) {
  const s = auditStatus(q);
  if (!s) return null;
  const Icon = s === 'verified' ? BookCheck : s === 'unverified' ? CircleHelp : TriangleAlert;
  return (
    <span className={`chip chip-wrap ${s === 'verified' ? 'chip-success' : s === 'unverified' ? 'chip-muted' : 'chip-warning'}`} title={AUDIT_HELP[s]} data-testid="audit-badge" data-audit={s}>
      <Icon size={12} aria-hidden className="shrink-0" /> {auditLabel(q)}
    </span>
  );
}

/** The sources this item was checked against, then the general readings for its topic. */
export function QuestionReferences({ q }: { q: Question }) {
  const audit = q.validation?.audit;
  const sources = audit?.status === 'verified' ? audit.sources ?? [] : [];
  return (
    <div className="space-y-1" data-testid="question-references">
      {sources.length > 0 && (
        <p><b>Checked against:</b>{' '}
          {sources.map((s, i) => (
            <span key={s.title + i}>{i > 0 && '; '}{s.url ? <a className="underline" href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}</span>
          ))}
        </p>
      )}
      {audit?.note && <p><b>Audit note:</b> {audit.note}</p>}
      {q.references.length > 0 && <p><b>{q.source === 'bank' ? 'Readings for this topic' : 'Reference'}:</b> {q.references.join('; ')}</p>}
    </div>
  );
}
