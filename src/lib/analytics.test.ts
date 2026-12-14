import { describe, expect, it } from 'vitest';
import { activeDatesFrom, improvementTrend, lastNDays, repeatedMistakes, studyStreak, weakTopics, weekStart, wilsonLowerBound } from './analytics';
import { localDate } from './utils';
import type { ExamAttempt, QuestionStat } from '@/types';

const stat = (id: string, topic: string, seen: number, correct: number): QuestionStat => ({
  questionId: id, subject: 'abnormal', topic, seen, correct, wrong: seen - correct, lastCorrect: correct > 0, lastAnsweredAt: `2026-01-0${(seen % 9) + 1}T00:00:00Z`,
});

describe('wilsonLowerBound', () => {
  it('matches the textbook value and is cautious with little evidence', () => {
    expect(wilsonLowerBound(0, 0)).toBe(0);
    expect(wilsonLowerBound(8, 10)).toBeCloseTo(0.4902, 3);
    // Same 80% accuracy, more evidence → higher lower bound.
    expect(wilsonLowerBound(80, 100)).toBeGreaterThan(wilsonLowerBound(8, 10));
    expect(wilsonLowerBound(1, 1)).toBeLessThan(0.25);
  });
});

describe('weak topics and mistakes', () => {
  const stats = [
    stat('a1', 'Anxiety', 3, 0), stat('a2', 'Anxiety', 2, 1), // 1/5
    stat('m1', 'Mood', 4, 3), stat('m2', 'Mood', 4, 4), // 7/8
    stat('s1', 'Schizophrenia', 2, 0), // only 2 answers: not enough evidence
  ];
  it('needs enough answers and sub-75% accuracy, weakest first', () => {
    expect(weakTopics(stats).map((t) => t.topic)).toEqual(['Anxiety']);
    expect(weakTopics(stats, 2).map((t) => t.topic)).toEqual(['Schizophrenia', 'Anxiety']); // 0/2 has the lower Wilson bound
  });
  it('lists repeated mistakes', () => {
    expect(repeatedMistakes(stats).map((s) => s.questionId)).toEqual(['a1', 's1']);
  });
});

describe('streaks and trends', () => {
  const today = new Date(2026, 4, 20, 9);
  const day = (offset: number) => localDate(new Date(2026, 4, 20 + offset, 12));

  it('counts consecutive days ending today, or yesterday if today is empty so far', () => {
    expect(studyStreak(new Set([day(0), day(-1), day(-2), day(-4)]), today)).toBe(3);
    expect(studyStreak(new Set([day(-1), day(-2)]), today)).toBe(2);
    expect(studyStreak(new Set([day(-2)]), today)).toBe(0);
  });

  it('uses study minutes, answered questions and submitted exams as activity', () => {
    const dates = activeDatesFrom(
      [{ date: day(0), kind: 'lesson', minutes: 0.4 }, { date: day(-1), kind: 'exam', minutes: 0, questions: 5 }, { date: day(-3), kind: 'lesson', minutes: 12 }],
      [{ submittedAt: new Date(2026, 4, 18, 15).toISOString() } as ExamAttempt],
    );
    expect([...dates].sort()).toEqual([day(-3), day(-2), day(-1)].sort());
  });

  it('reports improvement only with at least four scores', () => {
    expect(improvementTrend([50, 60, 70])).toBeNull();
    expect(improvementTrend([50, 60, 70, 80])).toBe(20);
    expect(improvementTrend([80, 70, 65, 60, 50])).toBe(-20); // middle score ignored
  });

  it('weeks start on Monday and day lists end today', () => {
    expect(weekStart(new Date(2026, 4, 20))).toBe('2026-05-18'); // Wednesday → Monday
    expect(weekStart(new Date(2026, 4, 24))).toBe('2026-05-18'); // Sunday → same week
    const days = lastNDays(7, today);
    expect(days).toHaveLength(7);
    expect(days[6]).toBe(day(0));
    expect(days[0]).toBe(day(-6));
  });
});
