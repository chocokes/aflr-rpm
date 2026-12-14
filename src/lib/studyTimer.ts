import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { db } from '@/db/db';
import { localDate } from '@/lib/utils';
import type { StudyLogEntry } from '@/types';

type Kind = StudyLogEntry['kind'];
const IDLE_MS = 4 * 60_000;

export function kindForPath(path: string): Kind | null {
  if (path.startsWith('/lessons') || path.startsWith('/subjects')) return 'lesson';
  if (path.startsWith('/exams/take')) return 'exam';
  if (path.startsWith('/flashcards')) return 'flashcards';
  // Stored as 'kyle' (the activity's original key) so earlier study history keeps counting.
  if (path.startsWith('/himmel') || path.startsWith('/kyle')) return 'kyle';
  if (path.startsWith('/import')) return 'import';
  return null;
}

/** Adds study minutes (and optionally answered questions) to today's log row for a kind. */
export async function logStudy(kind: Kind, minutes: number, questions = 0): Promise<void> {
  if (minutes <= 0 && questions <= 0) return;
  const date = localDate();
  await db.transaction('rw', db.studyLog, async () => {
    const row = await db.studyLog.where('date').equals(date).filter((r) => r.kind === kind).first();
    if (row?.id != null) {
      await db.studyLog.update(row.id, { minutes: row.minutes + minutes, questions: (row.questions ?? 0) + questions });
    } else {
      await db.studyLog.add({ date, kind, minutes, questions });
    }
  });
}

/**
 * Measures active study time: counts only while the tab is visible, the user has interacted
 * recently, and they are on a study screen. Flushed to IndexedDB every 30 s.
 */
export function useStudyTimer() {
  const { pathname } = useLocation();
  const kind = kindForPath(pathname);
  const state = useRef({ lastTick: Date.now(), lastActivity: Date.now(), pendingMs: 0, kind: null as Kind | null });

  useEffect(() => {
    state.current.kind = kind;
  }, [kind]);

  useEffect(() => {
    const s = state.current;
    const activity = () => { s.lastActivity = Date.now(); };
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, activity, { passive: true }));
    const flush = () => {
      if (s.pendingMs >= 1000 && s.kind) {
        const minutes = s.pendingMs / 60_000;
        s.pendingMs = 0;
        void logStudy(s.kind, minutes);
      }
    };
    const tick = setInterval(() => {
      const now = Date.now();
      const dt = now - s.lastTick;
      s.lastTick = now;
      const active = document.visibilityState === 'visible' && now - s.lastActivity < IDLE_MS && s.kind;
      if (active && dt < 10_000) s.pendingMs += dt;
    }, 5000);
    const flushTimer = setInterval(flush, 30_000);
    const onVis = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', flush);
    return () => {
      flush();
      clearInterval(tick);
      clearInterval(flushTimer);
      events.forEach((e) => window.removeEventListener(e, activity));
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', flush);
    };
  }, []);
}
