import { useLiveQuery } from 'dexie-react-hooks';
import { Award, Gauge, Layers, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { db } from '@/db/db';
import { NextStep } from '@/components/ReadinessCard';
import { Card } from '@/components/ui';
import { useLearning } from '@/lib/learning/data';
import { readinessAround } from '@/lib/learning/readiness';
import { recommend } from '@/lib/learning/recommend';
import { BADGE_NAME } from '@/lib/learning/xp';
import type { ExamAttempt } from '@/types';

/** What this exam changed in the study records: cards, readiness, XP and badges, all as saved. */
export function ExamChanges({ attempt }: { attempt: ExamAttempt }) {
  const data = useLearning();
  const saved = useLiveQuery(async () => ({
    xp: (await db.xpEvents.bulkGet([`exam:${attempt.id}`, `improve:${attempt.id}`])).reduce((n, e) => n + (e?.amount ?? 0), 0),
    badges: await db.badges.toArray(),
  }), [attempt.id]);
  if (!data || !saved) return null;
  const ids = new Set(attempt.questionIds);
  const cards = data.cards.filter((c) => c.questionId && ids.has(c.questionId) && c.lastMissedAt === attempt.submittedAt);
  const again = cards.filter((c) => (c.timesMissed ?? 0) > 1).length;
  const latest = data.attempts[data.attempts.length - 1]?.id === attempt.id;
  // Badges are saved a moment after the exam that earned them.
  const end = new Date(attempt.submittedAt!).getTime();
  const badges = latest ? saved.badges.filter((b) => { const t = new Date(b.earnedAt).getTime(); return t >= end && t - end < 60_000; }) : [];
  const around = attempt.config.scored === false ? null : readinessAround(data, attempt);
  const rows: { key: string; icon: ReactNode; text: ReactNode }[] = [];
  if (cards.length) rows.push({ key: 'cards', icon: <Layers size={17} />, text: <>{cards.length} {cards.length === 1 ? 'mistake is' : 'mistakes are'} in your Smart Flashcards{again ? `, ${again} of them missed before` : ''}. <Link className="font-semibold text-accent" to="/flashcards?source=mistake">Review them</Link></> });
  if (around?.after.ready) {
    const { before, after } = around;
    rows.push({ key: 'readiness', icon: <Gauge size={17} />, text: before.ready
      ? <>Readiness Score: {before.score === after.score ? <>still <b>{after.score}%</b></> : <><b>{before.score}%</b> before, <b>{after.score}%</b> after this exam</>}</>
      : <>Your first Readiness Score: <b>{after.score}%</b>, {after.level}</> });
  }
  if (saved.xp) rows.push({ key: 'xp', icon: <Sparkles size={17} />, text: <><b>+{saved.xp} XP</b> from this exam</> });
  for (const b of badges) rows.push({ key: b.id, icon: <Award size={17} />, text: <>Badge earned: <b>{BADGE_NAME[b.id]}</b></> });
  const next = latest ? recommend(data, 1)[0] : undefined;
  if (!rows.length && !next) return null;
  return (
    <Card data-testid="exam-changes">
      {rows.length > 0 && (
        <>
          <h2 className="section-title mb-2">What changed</h2>
          <ul className="flex flex-col gap-2 text-sm">
            {rows.map((r) => <li key={r.key} className="flex items-start gap-2" data-change={r.key}><span className="mt-0.5 shrink-0 text-accent" aria-hidden>{r.icon}</span><span className="min-w-0">{r.text}</span></li>)}
          </ul>
        </>
      )}
      <NextStep rec={next} />
    </Card>
  );
}
