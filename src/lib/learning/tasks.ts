/** Opens a study task for real: a page, or an exam built from the question bank at that moment. */
import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '@/db/db';
import { SUBJECT_MAP } from '@/data/subjects';
import { useToast } from '@/components/ui';
import { defaultConfig } from '@/lib/exam/generator';
import { createAttempt, createAttemptFromIds } from '@/lib/exam/service';
import { getAllQuestions, isExamEligible } from '@/db/content';
import { useApp } from '@/state/AppState';
import type { ExamConfig, Settings, StudyTask } from '@/types';
import { openMistakes } from './recommend';

/** The page a task opens, when it needs no exam. */
export function taskLink(task: StudyTask): string | null {
  switch (task.type) {
    case 'lesson': return `/lessons/${task.lessonId}`;
    case 'subject': return `/subjects/${task.subject}`;
    case 'flashcards': {
      const p = new URLSearchParams({ ...(task.subject ? { subject: task.subject } : {}), ...(task.topic ? { topic: task.topic } : {}) }).toString();
      return `/flashcards${p ? `?${p}` : ''}`;
    }
    case 'resume': return `/exams/take/${task.attemptId}`;
    default: return null;
  }
}

/** Where to go for a task, creating its exam first if it is one. `path` is null when there is nothing to practise. */
export async function openTask(task: StudyTask, settings: Pick<Settings, 'shuffleChoices' | 'includeUnreviewedImports'>): Promise<{ path: string | null; warnings: string[] }> {
  const link = taskLink(task);
  if (link) return { path: link, warnings: [] };
  const prefs = { shuffleChoices: settings.shuffleChoices, includeImported: settings.includeUnreviewedImports };
  const minutes = (n: number) => Math.max(5, Math.ceil(n * 1.25));
  if (task.type === 'mistakes') {
    // Items since taken out of the exam pool (under review) are not practised again.
    const eligible = new Set((await getAllQuestions()).filter((q) => isExamEligible(q, settings.includeUnreviewedImports)).map((q) => q.id));
    const ids = openMistakes(await db.questionStats.toArray()).map((s) => s.questionId).filter((id) => eligible.has(id)).slice(0, task.count);
    if (!ids.length) return { path: null, warnings: ['No missed questions are waiting. Every one was answered correctly the last time.'] };
    const config: ExamConfig = { ...defaultConfig('custom'), ...prefs, title: 'Review: questions I missed', timeLimitMinutes: minutes(ids.length), instantFeedback: true };
    const attempt = await createAttemptFromIds(ids, config);
    return { path: attempt ? `/exams/take/${attempt.id}` : null, warnings: [] };
  }
  let config: ExamConfig;
  if (task.type === 'quiz') {
    config = {
      ...defaultConfig(task.topic ? 'topic' : 'subject'), subjects: [task.subject], topics: task.topic ? [task.topic] : [], count: task.count, timeLimitMinutes: minutes(task.count),
      title: `Practice: ${task.topic ?? SUBJECT_MAP[task.subject].name}`, instantFeedback: true,
    };
  } else if (task.type === 'exam' && task.mode === 'weakness') {
    config = { ...defaultConfig('weakness'), count: task.count, timeLimitMinutes: minutes(task.count) };
  } else {
    config = task.type === 'exam' && task.mode === 'mock-board'
      ? { ...defaultConfig('mock-board'), ...(task.count < 200 ? { count: task.count, timeLimitMinutes: minutes(task.count), title: `Short mock board (${task.count})` } : {}) }
      : { ...defaultConfig('random'), count: task.type === 'exam' ? task.count : 20, timeLimitMinutes: minutes(task.type === 'exam' ? task.count : 20), title: `Mixed practice (${task.type === 'exam' ? task.count : 20})` };
  }
  const { attempt, warnings } = await createAttempt({ ...config, ...prefs });
  return { path: attempt ? `/exams/take/${attempt.id}` : null, warnings };
}

export function useStartTask(): { start: (task: StudyTask) => Promise<void>; starting: boolean } {
  const navigate = useNavigate();
  const toast = useToast();
  const { settings } = useApp();
  const [starting, setStarting] = useState(false);
  const start = useCallback(async (task: StudyTask) => {
    setStarting(true);
    try {
      const { path, warnings } = await openTask(task, settings);
      warnings.forEach((w) => toast(w));
      if (path) navigate(path);
    } catch (e) {
      console.error(e);
      toast('That could not be opened. Please try again.', 'error');
    } finally {
      setStarting(false);
    }
  }, [navigate, settings, toast]);
  return { start, starting };
}
