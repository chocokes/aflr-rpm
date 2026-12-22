/**
 * Brings the saved learning records up to date after something changed: XP, badges, today's
 * Readiness Score, and the days ahead in the planner. Safe to run at any time and in several tabs:
 * every award and snapshot has its own key, so running it again changes nothing.
 */
import { useEffect, useRef } from 'react';
import { liveQuery } from 'dexie';
import { db, getMeta, RECORDS_EPOCH_KEY } from '@/db/db';
import { getQuestionsByIds } from '@/db/content';
import { useToast } from '@/components/ui';
import { isMistakeCard } from '@/lib/srs';
import { localDate } from '@/lib/utils';
import type { EarnedBadge } from '@/types';
import { withQuestion } from './cards';
import { loadLearning } from './data';
import { adaptPlan } from './plan';
import { computeReadiness, missingSnapshots, toSnapshot } from './readiness';
import { BADGE_NAME, badgeProgress, newBadges, xpFrom } from './xp';

/** Set the first time the records were read, so awards for earlier studying are not announced as new. */
const SINCE_KEY = 'learning.since';

export interface SyncResult { badges: EarnedBadge[]; first: boolean }

let running: Promise<SyncResult> | null = null;
let again = false;

/** One run at a time; a call during a run makes one more run afterwards. */
export function syncLearning(): Promise<SyncResult> {
  if (running) { again = true; return running; }
  running = run().finally(() => {
    running = null;
    if (again) { again = false; void syncLearning().catch(() => undefined); }
  });
  return running;
}

async function run(): Promise<SyncResult> {
  await adoptOldCards();
  const epoch = await getMeta(RECORDS_EPOCH_KEY);
  const data = await loadLearning();
  const today = localDate(data.now);
  const at = data.now.toISOString();
  const readiness = computeReadiness(data);
  const snapshot = toSnapshot(readiness, today, at);
  const earlier = missingSnapshots(data);
  const events = xpFrom(data);
  const progress = badgeProgress(data);

  const result = await db.transaction('rw', db.xpEvents, db.badges, db.readiness, db.meta, async () => {
    // The records were reset or replaced since they were read: writing now would bring the old XP back.
    if ((await db.meta.get(RECORDS_EPOCH_KEY))?.value !== epoch) return null;
    const first = !(await db.meta.get(SINCE_KEY));
    if (first) await db.meta.put({ key: SINCE_KEY, value: at });
    const have = new Map((await db.xpEvents.toArray()).map((e) => [e.key, e.amount]));
    await db.xpEvents.bulkPut(events.filter((e) => e.amount > (have.get(e.key) ?? 0)));
    const badges = newBadges(progress, new Set(await db.badges.toCollection().primaryKeys()), at);
    await db.badges.bulkPut(badges);
    if (earlier.length) await db.readiness.bulkPut(earlier);
    if (snapshot) {
      const cur = await db.readiness.get(today);
      if (cur?.score !== snapshot.score || cur.answered !== snapshot.answered) await db.readiness.put(snapshot);
    }
    return { badges, first };
  });
  if (!result) { again = true; return { badges: [], first: false }; }

  const [settings, profile] = await Promise.all([db.settings.get('app'), db.profile.get('me')]);
  if (settings && settings.planAuto !== false) {
    await adaptPlan(data, { minutesPerDay: settings.dailyGoalMinutes, restWeekday: settings.planRestDay ?? 0, sessionMinutes: settings.planSessionMinutes, startTime: settings.planStartTime, examDate: profile?.examDate });
  }
  return result;
}

/** Cards made with the older "Mistakes → flashcards" button (also from a restored backup) get the details they lack. */
async function adoptOldCards(): Promise<void> {
  const old = await db.flashcards.filter((c) => isMistakeCard(c) && !c.questionId).toArray();
  if (!old.length) return;
  const byId = new Map((await getQuestionsByIds(old.map((c) => c.id.slice(2)))).map((q) => [q.id, q]));
  // Changes the card as it is now, not the copy read above: it may have been reviewed in between.
  await db.flashcards.where('id').anyOf(old.filter((c) => byId.has(c.id.slice(2))).map((c) => c.id)).modify((c, ref) => { ref.value = withQuestion(c, byId.get(c.id.slice(2))!); });
}

/** Keeps the learning records in step while the app is open, and says so (once) when a badge is earned. */
export function useLearningSync(ready: boolean) {
  const toast = useToast();
  const say = useRef(toast);
  say.current = toast;
  useEffect(() => {
    if (!ready) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        syncLearning().then(({ badges, first }) => {
          if (first || !badges.length || window.location.pathname.startsWith('/exams/take')) return;
          say.current(`Badge earned: ${badges.map((b) => BADGE_NAME[b.id]).join(', ')}`, 'success');
        }).catch((e) => console.error('Learning records were not updated', e));
      }, 800);
    };
    // Any change to these records starts an update; the update itself writes to none of them
    // except the planner, whose basis is then unchanged, so it settles after one more look.
    const sub = liveQuery(async () => [
      await db.attempts.where('status').equals('submitted').count(), await db.flashcardReviews.count(), await db.studyLog.toArray().then((r) => r.reduce((n, l) => n + Math.floor(l.minutes) + (l.questions ?? 0), r.length)),
      await db.planner.filter((p) => p.done).count(), await db.lessonProgress.filter((p) => !!p.completedAt).count(),
      JSON.stringify(await db.settings.get('app').then((s) => s && [s.dailyGoalMinutes, s.planRestDay, s.planSessionMinutes, s.planStartTime, s.planAuto])), (await db.profile.get('me'))?.examDate,
    ].join('|')).subscribe({ next: update, error: (e) => console.error(e) });
    return () => { clearTimeout(timer); sub.unsubscribe(); };
  }, [ready]);
}
