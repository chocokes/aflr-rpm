import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import { buildIcs } from './planner';
import { generatePlan } from './learning/plan';
import type { PlannerItem } from '@/types';

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('generatePlan', () => {
  it('rests one day a week and weights subjects like the board exam', async () => {
    const start = new Date(2026, 5, 1); // a Monday
    const items = await generatePlan({ days: 28, minutesPerDay: 120, restWeekday: 0, startDate: start });
    const rest = items.filter((i) => i.kind === 'rest');
    expect(rest).toHaveLength(4);
    expect(rest.every((r) => new Date(`${r.date}T12:00`).getDay() === 0)).toBe(true);
    const study = items.filter((i) => i.kind === 'study');
    expect(study).toHaveLength(24);
    const count = (s: string) => study.filter((i) => i.subject === s).length;
    // Assessment carries 40% of the exam, so it gets about twice the days of each other subject.
    expect(count('assessment')).toBeGreaterThanOrEqual(9);
    for (const s of ['developmental', 'abnormal', 'industrial']) expect(count(s)).toBeGreaterThanOrEqual(4);
    // Study + practice fill the daily minutes.
    const day1 = items.filter((i) => i.date === '2026-06-01');
    expect(day1.reduce((n, i) => n + (i.minutes ?? 0), 0)).toBe(120);
    // One weekly mixed exam, on the Saturday before each Sunday rest day.
    const exams = items.filter((i) => i.kind === 'exam');
    expect(exams.map((e) => e.date)).toEqual(['2026-06-06', '2026-06-13', '2026-06-20', '2026-06-27']);
  });

  it('gives weak subjects more days', async () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ questionId: `D${i}`, subject: 'developmental' as const, topic: 't', seen: 1, correct: i < 6 ? 1 : 0, wrong: i < 6 ? 0 : 1, lastCorrect: i < 6, lastAnsweredAt: 'x' }));
    await db.questionStats.bulkPut(rows);
    const items = await generatePlan({ days: 30, minutesPerDay: 60, restWeekday: 7, startDate: new Date(2026, 5, 1) });
    const study = items.filter((i) => i.kind === 'study');
    const dev = study.filter((i) => i.subject === 'developmental').length;
    const abn = study.filter((i) => i.subject === 'abnormal').length;
    expect(dev).toBeGreaterThan(abn);
  });

  it('still holds a weekly exam every 7 days when there is no rest day', async () => {
    const items = await generatePlan({ days: 21, minutesPerDay: 60, restWeekday: 7, startDate: new Date(2026, 5, 3) });
    expect(items.filter((i) => i.kind === 'exam').map((e) => e.date)).toEqual(['2026-06-09', '2026-06-16', '2026-06-23']);
  });

  it('stops the day before the exam', async () => {
    const items = await generatePlan({ days: 60, minutesPerDay: 60, restWeekday: 0, startDate: new Date(2026, 5, 1), examDate: '2026-06-10' });
    expect(items.every((i) => i.date < '2026-06-10')).toBe(true);
    expect(items.some((i) => i.date === '2026-06-09')).toBe(true);
  });
});

describe('buildIcs', () => {
  const items: PlannerItem[] = [
    { id: 'a', date: '2026-06-01', time: '23:30', minutes: 60, title: 'Study Assessment; reliability, validity', kind: 'study', done: false, createdAt: '' },
    { id: 'b', date: '2026-06-02', title: 'Rest day — recharge, sleep well, light review only, and a very long title that must be folded at seventy-five octets', kind: 'rest', done: false, createdAt: '' },
  ];
  const ics = buildIcs(items, new Date('2026-05-30T10:00:00Z'));
  const lines = ics.split('\r\n');

  it('is valid RFC 5545 with CRLF line endings and folded long lines', () => {
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/\n/);
    for (const l of lines) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(lines.some((l) => l.startsWith(' '))).toBe(true);
  });

  it('escapes text, adds a 10-minute alarm to timed items and crosses midnight correctly', () => {
    expect(ics).toContain('SUMMARY:Study Assessment\\; reliability\\, validity');
    expect(ics).toContain('DTSTART:20260601T233000');
    expect(ics).toContain('DTEND:20260602T003000');
    expect(ics).toContain('TRIGGER:-PT10M');
    expect(ics).toContain('DTSTART;VALUE=DATE:20260602');
    expect(ics).toContain('DTEND;VALUE=DATE:20260603');
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(1);
  });
});
