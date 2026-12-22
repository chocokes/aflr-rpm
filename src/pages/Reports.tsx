import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BarChart3, ClipboardCheck, FileDown, FileText, LineChart } from 'lucide-react';
import { db } from '@/db/db';
import { Card, PageHeader, Spinner, useToast } from '@/components/ui';
import { headlineScore } from '@/lib/exam/scoring';
import { attemptQuestions } from '@/lib/exam/service';
import { formatDate } from '@/lib/utils';
import { useApp } from '@/state/AppState';

export default function Reports() {
  const { profile } = useApp();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const attempts = useLiveQuery(async () => (await db.attempts.where('status').equals('submitted').toArray()).sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? '')), []);

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    try { await fn(); toast('PDF downloaded.', 'success'); }
    catch (e) { toast(`Could not create the PDF: ${e instanceof Error ? e.message : String(e)}`, 'error'); }
    finally { setBusy(null); }
  }
  const reports = [
    { key: 'progress', icon: <LineChart size={22} />, title: 'Progress report', body: 'Overview, exam history and subject accuracy.', fn: async () => (await import('@/lib/reports')).downloadProgressReport(profile.fullName) },
    { key: 'subject', icon: <BarChart3 size={22} />, title: 'Subject performance', body: 'Every topic in all four subjects, weakest first.', fn: async () => (await import('@/lib/reports')).downloadSubjectReport(profile.fullName) },
    { key: 'study', icon: <FileText size={22} />, title: 'Study summary (30 days)', body: 'Study time by activity and day, planner and flashcards.', fn: async () => (await import('@/lib/reports')).downloadStudySummary(profile.fullName) },
  ];

  return (
    <>
      <PageHeader eyebrow="Download & print" title="PDF Reports" subtitle="Reports are created on this device from your own data. Practice results are not official PRC records." />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {reports.map((r) => (
          <Card key={r.key} className="flex flex-col">
            <div className="mb-2 grid h-11 w-11 place-items-center rounded-xl bg-accent-soft text-accent">{r.icon}</div>
            <h2 className="font-semibold">{r.title}</h2>
            <p className="mb-3 text-sm text-muted">{r.body}</p>
            <button className="btn btn-primary mt-auto" onClick={() => run(r.key, r.fn)} disabled={!!busy}>{busy === r.key ? <Spinner size={16} /> : <FileDown size={16} />} Download PDF</button>
          </Card>
        ))}
      </div>
      <Card className="mt-4">
        <h2 className="section-title mb-3 flex items-center gap-2"><ClipboardCheck size={18} /> Examination reports</h2>
        {!attempts?.length ? <p className="text-sm text-muted">Submitted exams will appear here.</p> : (
          <ul className="flex flex-col gap-2">
            {attempts.slice(0, 50).map((a) => (
              <li key={a.id} className="glass-soft flex flex-wrap items-center gap-3 p-3 text-sm">
                <div className="min-w-0 flex-1"><div className="font-semibold">{a.config.title}</div><div className="text-xs text-muted">{formatDate(a.submittedAt)} · {headlineScore(a).toFixed(1)}% · {a.result!.total} items</div></div>
                <button className="btn btn-sm" disabled={!!busy} onClick={() => run(a.id, async () => {
                  const { downloadExamReport } = await import('@/lib/reports');
                  // The exam's own copy where it has one, so the report is whole even after its reviewer is deleted.
                  await downloadExamReport(a, await attemptQuestions(a), profile.fullName);
                })}>{busy === a.id ? <Spinner size={14} /> : <FileDown size={14} />} PDF</button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
