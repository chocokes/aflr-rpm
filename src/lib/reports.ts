import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { db } from '@/db/db';
import { APP } from '@/db/defaults';
import { SUBJECTS, SUBJECT_MAP } from '@/data/subjects';
import { activeDatesFrom, lastNDays, minutesByDate, studyStreak, subjectPerformance, topicPerformance } from '@/lib/analytics';
import { headlineScore } from '@/lib/exam/scoring';
import { isDue } from '@/lib/srs';
import { formatDate, formatDateTime, formatDuration, LETTERS } from '@/lib/utils';
import type { ExamAttempt, Question } from '@/types';

/** PDFs are generated entirely on this device; nothing is uploaded. */

// The built-in PDF fonts only cover Latin-1, so typographic characters are mapped to ASCII.
export function pdfSafe(s: string): string {
  return s
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[•·]/g, '-')
    .replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/×/g, 'x').replace(/→/g, '->')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
}

const BRAND: [number, number, number] = [69, 97, 245];
const MARGIN = 40;

function newDoc(title: string, subtitle: string, name: string) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, w, 74, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(pdfSafe(`${APP.name} - ${title}`), MARGIN, 34);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(pdfSafe(`${APP.subtitle} | ${subtitle}`), MARGIN, 54);
  doc.setTextColor(30, 34, 60);
  doc.setFontSize(11);
  doc.text(pdfSafe(`Examinee: ${name || '-'}`), MARGIN, 100);
  doc.text(pdfSafe(`Generated: ${new Date().toLocaleString('en-PH')}`), MARGIN, 116);
  return { doc, y: 136 };
}

function footer(doc: jsPDF) {
  const pages = doc.getNumberOfPages();
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120, 125, 150);
    doc.text(pdfSafe(`${APP.name} practice report - not an official PRC document. Page ${i} of ${pages}`), MARGIN, h - 20);
    doc.text('', w - MARGIN, h - 20, { align: 'right' });
  }
}

function heading(doc: jsPDF, y: number, text: string): number {
  if (y > doc.internal.pageSize.getHeight() - 90) { doc.addPage(); y = 50; }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(30, 34, 60);
  doc.text(pdfSafe(text), MARGIN, y);
  doc.setFont('helvetica', 'normal');
  return y + 10;
}

function table(doc: jsPDF, y: number, head: string[], body: (string | number)[][], opts: { columnStyles?: Record<number, { cellWidth?: number; halign?: 'left' | 'right' | 'center' }> } = {}): number {
  autoTable(doc, {
    startY: y,
    head: [head.map(pdfSafe)],
    body: body.map((r) => r.map((c) => pdfSafe(String(c)))),
    margin: { left: MARGIN, right: MARGIN },
    styles: { fontSize: 9, cellPadding: 4, textColor: [30, 34, 60] },
    headStyles: { fillColor: BRAND, textColor: 255 },
    alternateRowStyles: { fillColor: [244, 246, 255] },
    columnStyles: opts.columnStyles,
  });
  return ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 22;
}

function paragraph(doc: jsPDF, y: number, text: string, size = 10): number {
  doc.setFontSize(size);
  const w = doc.internal.pageSize.getWidth() - MARGIN * 2;
  const lines = doc.splitTextToSize(pdfSafe(text), w) as string[];
  for (const line of lines) {
    if (y > doc.internal.pageSize.getHeight() - 50) { doc.addPage(); y = 50; }
    doc.text(line, MARGIN, y);
    y += size * 1.35;
  }
  return y;
}

function save(doc: jsPDF, name: string) {
  footer(doc);
  doc.save(name);
}

/* ---------------- Exam report ---------------- */
export async function downloadExamReport(attempt: ExamAttempt, questions: Question[], examinee: string, includeItems = true) {
  const r = attempt.result;
  if (!r) throw new Error('This exam has not been submitted yet.');
  const qmap = new Map(questions.map((q) => [q.id, q]));
  const { doc, y: y0 } = newDoc('Examination Report', attempt.config.title, examinee);
  let y = heading(doc, y0 + 6, 'Summary');
  y = table(doc, y + 4, ['Measure', 'Result'], [
    ['Score', `${r.correct} / ${r.total} (${r.percent.toFixed(1)}%)`],
    ...(r.weightedAverage != null ? [[attempt.config.mode === 'mock-board' ? 'Weighted general average' : 'With PRC subject weights', `${r.weightedAverage.toFixed(2)}%`]] : []),
    ['Answered', `${r.answered} of ${r.total}`],
    ['Time used', formatDuration(r.durationMs)],
    ...(attempt.config.scored === false
      ? [['Outcome', 'Unscored practice (answer keys not all verified; not counted)']]
      : [['Outcome', r.passed ? 'PASSED (practice)' : 'NOT YET PASSED (practice)'], ['Rule applied', r.passRule]]),
    ['Submitted', formatDateTime(attempt.submittedAt)],
  ], { columnStyles: { 0: { cellWidth: 150 } } });

  const subj = Object.entries(r.bySubject);
  if (subj.length) {
    y = heading(doc, y, 'By subject');
    y = table(doc, y + 4, ['Subject', 'Correct', 'Items', '%'], subj.map(([id, s]) => [SUBJECT_MAP[id as keyof typeof SUBJECT_MAP].name, s!.correct, s!.total, s!.percent.toFixed(1)]));
  }
  const topics = Object.entries(r.byTopic).sort((a, b) => a[1].correct / a[1].total - b[1].correct / b[1].total);
  if (topics.length) {
    y = heading(doc, y, 'By topic (weakest first)');
    y = table(doc, y + 4, ['Topic', 'Subject', 'Correct', 'Items', '%'], topics.map(([t, s]) => [t, SUBJECT_MAP[s.subject].short, s.correct, s.total, ((s.correct / s.total) * 100).toFixed(0)]));
  }

  if (includeItems) {
    y = heading(doc, y, 'Item review');
    attempt.questionIds.forEach((id, i) => {
      const q = qmap.get(id);
      if (!q) return;
      const chosen = attempt.answers[i];
      const ok = chosen === q.answer;
      doc.setFont('helvetica', 'bold');
      y = paragraph(doc, y + 6, `${i + 1}. ${q.stem}`, 10);
      doc.setFont('helvetica', 'normal');
      const order = attempt.choiceOrder[i] ?? q.choices.map((_, k) => k);
      order.forEach((orig, pos) => {
        const mark = orig === q.answer ? ' [correct]' : orig === chosen ? ' [your answer]' : '';
        y = paragraph(doc, y, `   ${LETTERS[pos]}. ${q.choices[orig]}${mark}`, 9);
      });
      if (q.source === 'import') {
        const src = q.sourceFile ? `${q.sourceFile}${q.page ? `, page ${q.page}` : ''}` : 'imported reviewer';
        const key = q.status === 'VERIFIED' ? 'answer key verified' : 'answer key NOT verified';
        y = paragraph(doc, y, `   ${chosen == null ? 'Not answered' : ok ? 'Correct' : 'Incorrect'} - Explanation from the reviewer: ${q.explanation}`, 9);
        y = paragraph(doc, y, `   Source: ${src} (${key})${attempt.keyNotes?.[q.id] ? ` - ${attempt.keyNotes[q.id]}` : ''}`, 9);
      } else {
        y = paragraph(doc, y, `   ${chosen == null ? 'Not answered' : ok ? 'Correct' : 'Incorrect'} - ${q.explanation}`, 9);
      }
    });
  }
  save(doc, `aflr-rpm-exam-${attempt.id.slice(-6)}.pdf`);
}

/* ---------------- Progress report ---------------- */
export async function downloadProgressReport(examinee: string) {
  const [attempts, stats, log, lessons, progress, cards] = await Promise.all([
    db.attempts.where('status').equals('submitted').toArray(),
    db.questionStats.toArray(), db.studyLog.toArray(), db.lessons.toArray(), db.lessonProgress.toArray(), db.flashcards.toArray(),
  ]);
  attempts.sort((a, b) => (a.submittedAt ?? '').localeCompare(b.submittedAt ?? ''));
  const { doc, y: y0 } = newDoc('Progress Report', 'Overall preparation progress', examinee);
  const minutes = Math.round(log.reduce((n, l) => n + l.minutes, 0));
  const answered = stats.reduce((n, s) => n + s.seen, 0);
  const correct = stats.reduce((n, s) => n + s.correct, 0);
  let y = heading(doc, y0 + 6, 'Overview');
  y = table(doc, y + 4, ['Measure', 'Value'], [
    ['Exams submitted', attempts.length],
    ['Questions answered (total / unique)', `${answered} / ${stats.length}`],
    ['Overall accuracy', answered ? `${((correct / answered) * 100).toFixed(1)}%` : '-'],
    ['Lessons completed', `${progress.filter((p) => p.completedAt).length} of ${lessons.length}`],
    ['Flashcards (due now / total)', `${cards.filter((c) => isDue(c)).length} / ${cards.length}`],
    ['Measured study time', `${Math.floor(minutes / 60)} h ${minutes % 60} min`],
    ['Current streak', `${studyStreak(activeDatesFrom(log, attempts))} days`],
  ], { columnStyles: { 0: { cellWidth: 220 } } });
  if (attempts.length) {
    y = heading(doc, y, 'Examination history');
    y = table(doc, y + 4, ['Date', 'Exam', 'Score', 'Outcome'], attempts.map((a) => [
      formatDate(a.submittedAt), a.config.title, `${headlineScore(a).toFixed(1)}%`, a.config.scored === false ? 'Unscored practice' : a.result!.passed ? 'Passed' : 'Not yet',
    ]));
  }
  y = heading(doc, y, 'Subjects');
  table(doc, y + 4, ['Subject', 'PRC weight', 'Answered', 'Accuracy', 'Bank seen'], subjectPerformance(stats).map((s) => [
    s.name, `${SUBJECT_MAP[s.subject].prcWeight}%`, s.total, s.total ? `${(s.accuracy * 100).toFixed(0)}%` : '-', `${(s.coverage * 100).toFixed(0)}%`,
  ]));
  save(doc, 'aflr-rpm-progress-report.pdf');
}

/* ---------------- Subject performance report ---------------- */
export async function downloadSubjectReport(examinee: string) {
  const stats = await db.questionStats.toArray();
  const { doc, y: y0 } = newDoc('Subject Performance', 'Accuracy by subject and topic', examinee);
  let y = y0 + 6;
  const topics = topicPerformance(stats);
  for (const s of SUBJECTS) {
    const rows = topics.filter((t) => t.subject === s.id).sort((a, b) => a.accuracy - b.accuracy);
    y = heading(doc, y, `${s.name} (${s.prcWeight}% of the exam)`);
    if (!rows.length) { y = paragraph(doc, y + 8, 'No answers recorded yet.', 9) + 12; continue; }
    y = table(doc, y + 4, ['Topic', 'Answered', 'Correct', 'Accuracy', 'Status'], rows.map((t) => [
      t.topic, t.total, t.correct, `${(t.accuracy * 100).toFixed(0)}%`, t.total < 4 ? 'Need more data' : t.accuracy >= 0.75 ? 'On track' : t.accuracy >= 0.6 ? 'Review' : 'Priority',
    ]));
  }
  save(doc, 'aflr-rpm-subject-performance.pdf');
}

/* ---------------- Study summary ---------------- */
export async function downloadStudySummary(examinee: string, days = 30) {
  const [log, planner, cards] = await Promise.all([db.studyLog.toArray(), db.planner.toArray(), db.flashcards.toArray()]);
  const { doc, y: y0 } = newDoc('Study Summary', `Last ${days} days`, examinee);
  const range = lastNDays(days);
  const from = range[0];
  const recent = log.filter((l) => l.date >= from);
  const mins = minutesByDate(recent);
  const byKind = new Map<string, number>();
  // Display names for the stored activity keys ('kyle' is the tutor chat's original key).
  const KIND: Record<string, string> = { lesson: 'Lessons', exam: 'Examinations', flashcards: 'Flashcards', kyle: 'Ask HIMMEL', import: 'Reviewer import' };
  recent.forEach((l) => { const k = KIND[l.kind] ?? l.kind; byKind.set(k, (byKind.get(k) ?? 0) + l.minutes); });
  let y = heading(doc, y0 + 6, 'Time by activity');
  y = table(doc, y + 4, ['Activity', 'Minutes'], [...byKind.entries()].map(([k, m]) => [k, Math.round(m)]).concat([['Total', Math.round(recent.reduce((n, l) => n + l.minutes, 0))]]));
  y = heading(doc, y, 'Daily log');
  y = table(doc, y + 4, ['Date', 'Minutes', 'Questions'], range.filter((d) => mins.get(d)).map((d) => [d, Math.round(mins.get(d) ?? 0), recent.filter((l) => l.date === d).reduce((n, l) => n + (l.questions ?? 0), 0)]));
  const plan = planner.filter((p) => p.date >= from).sort((a, b) => a.date.localeCompare(b.date));
  if (plan.length) {
    y = heading(doc, y, 'Planner');
    y = table(doc, y + 4, ['Date', 'Plan', 'Type', 'Done'], plan.map((p) => [p.date, p.title, p.kind, p.done ? 'Yes' : 'No']));
  }
  const reviewed = cards.filter((c) => c.lastReviewedAt && c.lastReviewedAt.slice(0, 10) >= from).length;
  paragraph(doc, y, `Flashcards reviewed in this period: ${reviewed}. Cards due now: ${cards.filter((c) => isDue(c)).length}.`, 10);
  save(doc, 'aflr-rpm-study-summary.pdf');
}
