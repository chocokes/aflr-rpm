import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { HeartHandshake, HelpCircle, PlayCircle, RefreshCw, Sparkles, Target, TrendingUp, Trophy, WifiOff, type LucideIcon } from 'lucide-react';
import { db } from '@/db/db';
import { Card, KyleAvatar, Spinner } from '@/components/ui';
import { PROVIDER_NAME } from '@/ai/status';
import { latestAnalysis, SECTION_TITLE } from '@/lib/learning/explain';
import type { LearningData } from '@/lib/learning/data';
import { recommend } from '@/lib/learning/recommend';
import { useStartTask } from '@/lib/learning/tasks';
import { hasNewData, MIN_ANSWERS, NOT_ENOUGH_DATA, type WeaknessAnalysis } from '@/lib/learning/weakness';
import { formatDate } from '@/lib/utils';
import { useApp } from '@/state/AppState';
import type { AnalysisSection } from '@/types';

const ICON: Record<AnalysisSection['id'], LucideIcon> = { weaknesses: Target, why: HelpCircle, strengths: Trophy, trend: TrendingUp, next: Sparkles, encouragement: HeartHandshake };

/** HIMMEL puts the calculated results into words. The last explanation stays readable offline. */
export function WeaknessExplanation({ data, analysis, answered }: { data: LearningData; analysis: WeaknessAnalysis | null; answered: number }) {
  const { settings, online } = useApp();
  const { start, starting } = useStartTask();
  const saved = useLiveQuery(async () => latestAnalysis(await db.analyses.toArray()) ?? null, []);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  if (saved === undefined) return null;

  const next = recommend(data, 4);
  const stale = saved && analysis && hasNewData(saved.answered, analysis.answered);
  async function explain() {
    if (!analysis) return;
    abort.current = new AbortController();
    setBusy(true); setNote('');
    try {
      const { explainWeakness } = await import('@/ai/tasks');
      const { reason } = await explainWeakness(analysis, next, { signal: abort.current.signal });
      if (reason) setNote(`HIMMEL’s AI could not write this one (${reason.replace(/\.$/, '')}), so it was put together on this device from the same results. You can try again later.`);
    } catch (e) {
      if (!abort.current?.signal.aborted) setNote(`The explanation could not be saved. ${e instanceof Error ? e.message : ''}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mb-4" data-testid="weakness-explanation">
      <div className="flex flex-wrap items-center gap-3">
        <KyleAvatar size={44} />
        <div className="min-w-0 flex-[1_1_12rem]">
          <h2 className="section-title">Himmel’s Explanation</h2>
          {saved && <p className="text-xs text-muted" data-testid="analysis-time">Last analysis: {formatDate(saved.createdAt, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })} · {saved.answered} answers · {saved.provider === 'device' ? 'written on this device, without AI' : `written by HIMMEL (${PROVIDER_NAME[saved.provider] ?? saved.provider})`}</p>}
        </div>
        {analysis && (
          <button className={saved ? 'btn' : 'btn btn-primary'} onClick={explain} disabled={busy}>
            {busy ? <><Spinner size={16} /> HIMMEL is reading your results…</> : saved ? <><RefreshCw size={16} /> Regenerate</> : <><Sparkles size={16} /> Ask Himmel to Explain My Weaknesses</>}
          </button>
        )}
      </div>
      {!analysis && !saved && <p className="mt-3 text-sm" data-testid="analysis-insufficient">{NOT_ENOUGH_DATA} <span className="text-muted">({answered} of {MIN_ANSWERS} answers)</span></p>}
      {stale && !busy && <p className="mt-3 text-sm font-semibold text-accent" data-testid="analysis-stale">You have {analysis!.answered - saved.answered} new answers since this was written. Regenerate it to include them.</p>}
      {!online && !busy && <p className="mt-3 flex items-center gap-2 text-xs text-muted"><WifiOff size={14} aria-hidden /> Offline: your saved explanation and all results below still work.</p>}
      {note && <p className="mt-3 text-sm" role="status">{note}</p>}
      {saved && (
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2" aria-busy={busy}>
          {saved.sections.map((s) => {
            const Icon = ICON[s.id];
            return (
              <section key={s.id} className="glass-soft p-4 text-sm" data-section={s.id}>
                <h3 className="mb-1.5 flex items-center gap-2 font-semibold"><Icon size={16} className="text-accent" aria-hidden /> {SECTION_TITLE[s.id]}</h3>
                <p className="whitespace-pre-line leading-relaxed">{s.text}</p>
                {s.id === 'next' && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {next.slice(0, 3).map((r) => <button key={r.id} className="btn btn-sm btn-wrap" disabled={starting} onClick={() => start(r.task)}><PlayCircle size={15} className="shrink-0" /> {r.title}</button>)}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
      <p className="mt-3 text-xs text-muted">
        {settings.aiMode === 'local-only'
          ? 'Local AI Only is on: nothing leaves this device.'
          : 'The numbers are calculated on this device. When you press the button, a short summary (subjects, topics, percentages and the name you go by) is sent to the online AI so HIMMEL can put it into words.'}
      </p>
    </Card>
  );
}
