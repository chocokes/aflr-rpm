import { useEffect, useRef } from 'react';
import { db, getMeta, setMeta } from '@/db/db';
import { SUBJECTS } from '@/data/subjects';
import { subjectPerformance } from '@/lib/analytics';
import { addDays, localDate, parseLocalDate, uid } from '@/lib/utils';
import type { PlannerItem, SubjectId } from '@/types';

/* ---------------- Plan generation ---------------- */

/**
 * Builds a study plan for `days` days starting tomorrow. Subjects rotate in proportion to
 * PRC weight, boosted for subjects where the examinee's accuracy is low. One rest day a week.
 */
export async function generatePlan(opts: { days: number; minutesPerDay: number; restWeekday: number; startDate?: Date; examDate?: string }): Promise<PlannerItem[]> {
  const stats = await db.questionStats.toArray();
  const perf = new Map(subjectPerformance(stats).map((s) => [s.subject, s]));
  const weights = SUBJECTS.map((s) => {
    const p = perf.get(s.id);
    const weakness = p && p.total >= 10 ? 1 + Math.max(0, 0.8 - p.accuracy) * 2 : 1.15;
    return { id: s.id, name: s.name, w: s.prcWeight * weakness };
  });
  const total = weights.reduce((n, w) => n + w.w, 0);
  const credit = new Map<SubjectId, number>(weights.map((w) => [w.id, 0]));
  const items: PlannerItem[] = [];
  const start = opts.startDate ?? addDays(new Date(), 1);
  const exam = opts.examDate ? parseLocalDate(opts.examDate) : null;
  const now = new Date().toISOString();
  let studySince = 0;
  for (let i = 0; i < opts.days; i++) {
    const d = addDays(start, i);
    const date = localDate(d);
    if (exam && d >= exam) break;
    if (d.getDay() === opts.restWeekday) {
      items.push({ id: uid('plan'), date, title: 'Rest day — recharge, sleep well, light review only', kind: 'rest', done: false, createdAt: now });
      continue;
    }
    // Weighted round-robin (largest accumulated credit wins).
    for (const w of weights) credit.set(w.id, credit.get(w.id)! + w.w / total);
    const pick = [...credit.entries()].sort((a, b) => b[1] - a[1])[0][0];
    credit.set(pick, credit.get(pick)! - 1);
    const s = weights.find((w) => w.id === pick)!;
    const studyMin = Math.round(opts.minutesPerDay * 0.65);
    items.push({ id: uid('plan'), date, title: `Study ${s.name}: lessons + flashcards`, kind: 'study', subject: pick, minutes: studyMin, done: false, createdAt: now });
    // Weekly mixed exam: on the last study day before the rest day (after at least 3 study
    // days), or every 7th study day when no rest day is set.
    studySince++;
    const nextIsRest = addDays(d, 1).getDay() === opts.restWeekday;
    const isWeekEnd = nextIsRest ? studySince >= 3 : studySince >= 7;
    if (isWeekEnd) studySince = 0;
    items.push(isWeekEnd
      ? { id: uid('plan'), date, title: 'Weekly mixed exam (50 items, timed)', kind: 'exam', minutes: opts.minutesPerDay - studyMin, done: false, createdAt: now }
      : { id: uid('plan'), date, title: `Practice quiz: ${s.name}`, kind: 'review', subject: pick, minutes: opts.minutesPerDay - studyMin, done: false, createdAt: now });
  }
  return items;
}

/* ---------------- Calendar export (.ics) ---------------- */

function icsEscape(s: string) {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (new TextEncoder().encode(rest).length > 74) {
    let cut = 74;
    while (new TextEncoder().encode(rest.slice(0, cut)).length > 74) cut--;
    out.push(rest.slice(0, cut));
    rest = ' ' + rest.slice(cut);
  }
  out.push(rest);
  return out.join('\r\n');
}

/** RFC 5545 calendar with a 10-minute alarm per timed item — reminders that work even when the app is closed. */
export function buildIcs(items: PlannerItem[], stamp = new Date()): string {
  const dtstamp = stamp.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//AFLR RPm//Study Planner//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const it of items) {
    const ymd = it.date.replace(/-/g, '');
    lines.push('BEGIN:VEVENT', `UID:${it.id}@aflr-rpm.local`, `DTSTAMP:${dtstamp}`);
    if (it.time) {
      const [h, m] = it.time.split(':').map(Number);
      const start = `${ymd}T${String(h).padStart(2, '0')}${String(m).padStart(2, '0')}00`;
      const endDate = new Date(parseLocalDate(it.date).getTime() + (h * 60 + m + (it.minutes ?? 60)) * 60_000);
      const end = `${localDate(endDate).replace(/-/g, '')}T${String(endDate.getHours()).padStart(2, '0')}${String(endDate.getMinutes()).padStart(2, '0')}00`;
      lines.push(`DTSTART:${start}`, `DTEND:${end}`);
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(it.title)}`, 'TRIGGER:-PT10M', 'END:VALARM');
    } else {
      const next = localDate(addDays(parseLocalDate(it.date), 1)).replace(/-/g, '');
      lines.push(`DTSTART;VALUE=DATE:${ymd}`, `DTEND;VALUE=DATE:${next}`);
    }
    lines.push(`SUMMARY:${icsEscape(it.title)}`);
    if (it.minutes) lines.push(`DESCRIPTION:${icsEscape(`${it.minutes} minutes · AFLR RPm study plan`)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/* ---------------- In-app reminders ---------------- */

/**
 * While AFLR RPm is open, shows a reminder when a timed planner item starts (system notification
 * if permitted, otherwise the in-app toast). Web apps cannot reliably wake themselves without a
 * push server, so the Planner also offers a calendar export for reminders when the app is closed.
 */
export function useReminders(enabled: boolean, toast: (msg: string) => void) {
  const toastRef = useRef(toast);
  toastRef.current = toast;
  useEffect(() => {
    if (!enabled) return;
    const check = async () => {
      const today = localDate();
      const items = await db.planner.where('date').equals(today).toArray();
      const fired = (await getMeta<string[]>('reminders.fired')) ?? [];
      const now = new Date();
      const hhmm = now.getHours() * 60 + now.getMinutes();
      const due = items.filter((it) => {
        if (!it.time || it.done || fired.includes(it.id)) return false;
        const [h, m] = it.time.split(':').map(Number);
        const t = h * 60 + m;
        return hhmm >= t && hhmm - t <= 15;
      });
      if (!due.length) return;
      for (const it of due) {
        const msg = `Study reminder: ${it.title}`;
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try {
            const reg = await navigator.serviceWorker?.getRegistration?.();
            if (reg) await reg.showNotification('AFLR RPm', { body: it.title, icon: '/icons/icon-192.png', tag: it.id });
            else new Notification('AFLR RPm', { body: it.title, icon: '/icons/icon-192.png', tag: it.id });
          } catch { toastRef.current(msg); }
        } else toastRef.current(msg);
      }
      await setMeta('reminders.fired', [...fired, ...due.map((d) => d.id)].slice(-200));
    };
    void check();
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  }, [enabled]);
}
