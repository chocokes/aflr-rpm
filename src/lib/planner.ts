import { useEffect, useRef } from 'react';
import { db, getMeta, setMeta } from '@/db/db';
import { addDays, localDate, parseLocalDate } from '@/lib/utils';
import type { PlannerItem } from '@/types';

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
        if (!it.time || it.done || it.skipped || fired.includes(it.id)) return false;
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
