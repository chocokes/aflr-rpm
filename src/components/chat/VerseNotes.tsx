import { useMemo } from 'react';
import { BookOpen, Check } from 'lucide-react';
import { displayText, findVerseMentions } from '@/ai/faith';
import { TRANSLATION } from '@/ai/verses';

/**
 * Under a reply that cites Scripture: the exact text of each cited verse from HIMMEL's checked
 * library (World English Bible), marked when HIMMEL quoted it word for word. A cited passage that
 * is not in the library is named as unchecked, so a misquoted or mistaken reference never passes
 * as Scripture.
 */
export function VerseNotes({ text }: { text: string }) {
  const mentions = useMemo(() => findVerseMentions(text).slice(0, 3), [text]);
  if (!mentions.length) return null;
  return (
    <div className="mt-2 flex flex-col gap-1.5" data-testid="verse-notes">
      {mentions.map((m) =>
        m.passage ? (
          <figure key={m.passage.id} className="rounded-xl border border-line bg-surface-soft px-3 py-2 text-[0.82rem]" data-testid="verse-card" data-ref={m.passage.ref} data-exact={m.quotedExactly ? 'true' : 'false'}>
            <blockquote className="leading-snug">{displayText(m.passage)}</blockquote>
            <figcaption className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.7rem] text-muted">
              <span className="font-semibold text-ink"><BookOpen size={11} className="mr-1 inline" aria-hidden />{m.passage.ref} · {TRANSLATION.name}</span>
              {m.quotedExactly
                ? <span className="text-success"><Check size={11} className="mr-0.5 inline" aria-hidden />Quoted word for word</span>
                : <span>The exact text of the verse HIMMEL cited</span>}
            </figcaption>
          </figure>
        ) : (
          <p key={m.ref} className="text-[0.7rem] text-muted" data-testid="verse-unchecked">
            <BookOpen size={11} className="mr-1 inline" aria-hidden />{m.ref} is not in HIMMEL's checked verse list. Read it in your Bible to confirm the wording.
          </p>
        ),
      )}
    </div>
  );
}
