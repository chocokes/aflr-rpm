import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { Bell, CalendarDays, CalendarPlus, Check, Plus, Sparkles, Trash2 } from 'lucide-react';
import { db } from '@/db/db';
import { SUBJECTS, SUBJECT_MAP } from '@/data/subjects';
import { Card, Dialog, PageHeader, ProgressBar, useConfirm, useToast } from '@/components/ui';
import { buildIcs, generatePlan } from '@/lib/planner';
import { weekStart } from '@/lib/analytics';
import { addDays, cx, daysBetween, downloadBlob, formatDate, localDate, parseLocalDate, uid } from '@/lib/utils';
import { useApp } from '@/state/AppState';
import type { PlannerItem, SubjectId } from '@/types';

const KIND_STYLE: Record<PlannerItem['kind'], string> = { study: 'chip', exam: 'chip chip-warning', review: 'chip chip-success', rest: 'chip chip-muted' };
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function Planner() {
  const { profile, settings, updateProfile, updateSettings } = useApp();
  const toast = useToast();
  const { confirm, confirmNode } = useConfirm();
  const [editing, setEditing] = useState<Partial<PlannerItem> | null>(null);
  const [genOpen, setGenOpen] = useState(false);
  const [gen, setGen] = useState({ days: 14, minutesPerDay: settings.dailyGoalMinutes, restWeekday: 0 });
  const today = localDate();

  const data = useLiveQuery(async () => {
    const items = await db.planner.where('date').aboveOrEqual(localDate(addDays(new Date(), -7))).sortBy('date');
    const log = await db.studyLog.where('date').aboveOrEqual(weekStart()).toArray();
    return { items, log };
  }, []);
  const items = data?.items ?? [];
  const log = data?.log ?? [];

  const todayLog = log.filter((l) => l.date === today);
  const todayMin = Math.round(todayLog.reduce((n, l) => n + l.minutes, 0));
  const todayQ = todayLog.reduce((n, l) => n + (l.questions ?? 0), 0);
  const weekQ = log.reduce((n, l) => n + (l.questions ?? 0), 0);
  const daysLeft = profile.examDate ? daysBetween(new Date(), parseLocalDate(profile.examDate)) : null;

  const byDate = useMemo(() => {
    const m = new Map<string, PlannerItem[]>();
    for (const it of items) (m.get(it.date) ?? m.set(it.date, []).get(it.date)!).push(it);
    for (const list of m.values()) list.sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'));
    return m;
  }, [items]);
  const upcoming = [...byDate.keys()].filter((d) => d >= today).sort();
  const past = [...byDate.keys()].filter((d) => d < today).sort().reverse();

  async function saveItem() {
    if (!editing?.title?.trim() || !editing.date) return;
    await db.planner.put({
      id: editing.id ?? uid('plan'), date: editing.date, title: editing.title.trim(), kind: editing.kind ?? 'study',
      subject: editing.subject, minutes: editing.minutes, time: editing.time || undefined, done: editing.done ?? false, createdAt: editing.createdAt ?? new Date().toISOString(),
    });
    setEditing(null);
  }
  async function runGenerate() {
    const plan = await generatePlan({ ...gen, examDate: profile.examDate });
    const from = plan[0]?.date;
    if (from && await db.planner.where('date').aboveOrEqual(from).count()) {
      const ok = await confirm({ title: 'Replace upcoming plan?', body: 'Generated items replace any unfinished items already planned for these dates. Completed items are kept.', confirmLabel: 'Replace' });
      if (!ok) return;
      const old = await db.planner.where('date').between(from, plan[plan.length - 1].date, true, true).filter((p) => !p.done).primaryKeys();
      await db.planner.bulkDelete(old);
    }
    await db.planner.bulkPut(plan);
    setGenOpen(false);
    toast(`Added ${plan.length} plan items.`, 'success');
  }
  async function enableReminders() {
    if (typeof Notification === 'undefined') {
      toast('This browser does not support notifications. Reminders will appear inside the app instead.');
      await updateSettings({ notifications: true });
      return;
    }
    const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    await updateSettings({ notifications: true });
    toast(perm === 'granted' ? 'Reminders on. They appear while AFLR RPm is open — export to your calendar for reminders when it is closed.' : 'Notifications were not allowed, so reminders will appear inside the app while it is open.');
  }
  function exportIcs() {
    const list = items.filter((i) => i.date >= today);
    if (profile.examDate) list.push({ id: 'board-exam', date: profile.examDate, title: 'Psychometrician Licensure Examination', kind: 'exam', done: false, createdAt: '' });
    if (!list.length) return toast('Nothing upcoming to export.');
    downloadBlob(new Blob([buildIcs(list)], { type: 'text/calendar' }), 'aflr-rpm-study-plan.ics');
    toast('Calendar file downloaded. Open it to add your plan (with reminders) to your phone or computer calendar.', 'success');
  }

  return (
    <>
      <PageHeader eyebrow="Stay on track" title="Study Planner"
        actions={<>
          <button className="btn" onClick={() => setGenOpen(true)}><Sparkles size={16} /> Generate plan</button>
          <button className="btn btn-primary" onClick={() => setEditing({ date: today, kind: 'study' })}><Plus size={16} /> Add</button>
        </>} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card>
          <h2 className="section-title mb-3 flex items-center gap-2"><CalendarDays size={18} /> Board exam date</h2>
          <input type="date" className="input" value={profile.examDate ?? ''} min={today} onChange={(e) => updateProfile({ examDate: e.target.value || undefined })} aria-label="Board exam date" />
          <p className="mt-2 text-sm">{daysLeft == null ? <span className="text-muted">Set the date to start a countdown.</span> : daysLeft > 0 ? <><b className="text-gradient text-2xl font-extrabold">{daysLeft}</b> days to go</> : daysLeft === 0 ? <b>Today is the day. You've got this!</b> : <span className="text-muted">This date has passed.</span>}</p>
          <p className="mt-1 text-xs text-faint">Check the official PRC schedule for your exam date and venue.</p>
        </Card>
        <Card>
          <h2 className="section-title mb-3">Today's goals</h2>
          <div className="mb-1 flex justify-between text-sm"><span>Study minutes</span><span className="text-muted">{todayMin} / {settings.dailyGoalMinutes}</span></div>
          <ProgressBar value={(todayMin / Math.max(1, settings.dailyGoalMinutes)) * 100} label="Minutes today" className="mb-3" />
          <div className="mb-1 flex justify-between text-sm"><span>Questions</span><span className="text-muted">{todayQ} / {settings.dailyGoalQuestions}</span></div>
          <ProgressBar value={(todayQ / Math.max(1, settings.dailyGoalQuestions)) * 100} label="Questions today" className="mb-3" />
          <div className="mb-1 flex justify-between text-sm"><span>This week's questions</span><span className="text-muted">{weekQ} / {settings.weeklyGoalQuestions}</span></div>
          <ProgressBar value={(weekQ / Math.max(1, settings.weeklyGoalQuestions)) * 100} label="Questions this week" />
        </Card>
        <Card>
          <h2 className="section-title mb-3">Goals & reminders</h2>
          <div className="grid grid-cols-3 gap-2">
            <label className="text-xs"><span className="label">Min/day</span><input className="input" type="number" min={5} max={720} value={settings.dailyGoalMinutes} onChange={(e) => updateSettings({ dailyGoalMinutes: Math.max(5, Number(e.target.value) || 5) })} /></label>
            <label className="text-xs"><span className="label">Qs/day</span><input className="input" type="number" min={5} max={500} value={settings.dailyGoalQuestions} onChange={(e) => updateSettings({ dailyGoalQuestions: Math.max(5, Number(e.target.value) || 5) })} /></label>
            <label className="text-xs"><span className="label">Qs/week</span><input className="input" type="number" min={10} max={3000} value={settings.weeklyGoalQuestions} onChange={(e) => updateSettings({ weeklyGoalQuestions: Math.max(10, Number(e.target.value) || 10) })} /></label>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {settings.notifications
              ? <button className="btn btn-sm" onClick={() => updateSettings({ notifications: false })}><Bell size={14} /> Reminders on — turn off</button>
              : <button className="btn btn-sm" onClick={enableReminders}><Bell size={14} /> Turn on reminders</button>}
            <button className="btn btn-sm" onClick={exportIcs}><CalendarPlus size={14} /> Export to calendar</button>
          </div>
          <p className="mt-2 text-xs text-faint">In-app reminders work while the app is open. For reminders when it’s closed, export to your device calendar.</p>
        </Card>
      </div>

      <Card className="mt-4">
        <h2 className="section-title mb-3">Upcoming</h2>
        {upcoming.length === 0 ? <p className="text-sm text-muted">No plans yet. Use “Generate plan” or add your own.</p> : (
          <ol className="flex flex-col gap-4">
            {upcoming.map((d) => <DayBlock key={d} date={d} items={byDate.get(d)!} today={today} onEdit={setEditing} />)}
          </ol>
        )}
      </Card>
      {past.length > 0 && (
        <Card className="mt-4">
          <h2 className="section-title mb-3">Past week</h2>
          <ol className="flex flex-col gap-4">{past.map((d) => <DayBlock key={d} date={d} items={byDate.get(d)!} today={today} onEdit={setEditing} />)}</ol>
        </Card>
      )}

      <Dialog open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? 'Edit plan item' : 'Add to plan'}
        footer={<>
          {editing?.id && <button className="btn btn-danger mr-auto" onClick={async () => { await db.planner.delete(editing.id!); setEditing(null); }}><Trash2 size={16} /> Delete</button>}
          <button className="btn" onClick={() => setEditing(null)}>Cancel</button>
          <button className="btn btn-primary" onClick={saveItem} disabled={!editing?.title?.trim()}>Save</button>
        </>}>
        {editing && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="sm:col-span-2"><span className="label">What</span><input className="input" value={editing.title ?? ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} placeholder="e.g. Review Erikson's stages" data-autofocus /></label>
            <label><span className="label">Date</span><input className="input" type="date" value={editing.date} onChange={(e) => setEditing({ ...editing, date: e.target.value })} /></label>
            <label><span className="label">Time (optional, for reminders)</span><input className="input" type="time" value={editing.time ?? ''} onChange={(e) => setEditing({ ...editing, time: e.target.value })} /></label>
            <label><span className="label">Type</span>
              <select className="select" value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value as PlannerItem['kind'] })}>
                <option value="study">Study session</option><option value="review">Review / quiz</option><option value="exam">Exam</option><option value="rest">Rest day</option>
              </select></label>
            <label><span className="label">Subject</span>
              <select className="select" value={editing.subject ?? ''} onChange={(e) => setEditing({ ...editing, subject: (e.target.value || undefined) as SubjectId | undefined })}>
                <option value="">Any / mixed</option>{SUBJECTS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select></label>
            <label><span className="label">Minutes</span><input className="input" type="number" min={5} max={600} value={editing.minutes ?? ''} onChange={(e) => setEditing({ ...editing, minutes: Number(e.target.value) || undefined })} /></label>
          </div>
        )}
      </Dialog>

      <Dialog open={genOpen} onClose={() => setGenOpen(false)} title="Generate a study plan"
        footer={<><button className="btn" onClick={() => setGenOpen(false)}>Cancel</button><button className="btn btn-primary" onClick={runGenerate}><Sparkles size={16} /> Generate</button></>}>
        <p className="mb-3 text-sm text-muted">Subjects rotate by their PRC weight (Assessment 40%, the others 20% each), with extra time for subjects where your accuracy is lower. One rest day per week.</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label><span className="label">Days</span><select className="select" value={gen.days} onChange={(e) => setGen({ ...gen, days: Number(e.target.value) })}>{[7, 14, 21, 28].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>
          <label><span className="label">Minutes per day</span><input className="input" type="number" min={20} max={600} value={gen.minutesPerDay} onChange={(e) => setGen({ ...gen, minutesPerDay: Math.max(20, Number(e.target.value) || 20) })} /></label>
          <label><span className="label">Rest day</span><select className="select" value={gen.restWeekday} onChange={(e) => setGen({ ...gen, restWeekday: Number(e.target.value) })}>{WEEKDAYS.map((w, i) => <option key={w} value={i}>{w}</option>)}</select></label>
        </div>
      </Dialog>
      {confirmNode}
    </>
  );
}

function DayBlock({ date, items, today, onEdit }: { date: string; items: PlannerItem[]; today: string; onEdit: (p: PlannerItem) => void }) {
  return (
    <li>
      <div className={cx('mb-1.5 text-xs font-bold uppercase tracking-wide', date === today ? 'text-accent' : 'text-muted')}>
        {date === today ? 'Today · ' : ''}{formatDate(date + 'T00:00:00', { weekday: 'long', month: 'short', day: 'numeric' })}
      </div>
      <ul className="flex flex-col gap-1.5">
        {items.map((it) => (
          <li key={it.id} className="glass-soft flex items-center gap-3 px-3 py-2">
            <button role="checkbox" aria-checked={it.done} aria-label={`Mark “${it.title}” ${it.done ? 'not done' : 'done'}`} onClick={() => db.planner.update(it.id, { done: !it.done })}
              className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-lg border', it.done ? 'border-transparent bg-success text-white' : 'border-line-strong')}>
              {it.done && <Check size={16} />}
            </button>
            <button className="min-w-0 flex-1 text-left" onClick={() => onEdit(it)}>
              <div className={cx('truncate text-sm font-medium', it.done && 'text-muted line-through')}>{it.title}</div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                <span className={KIND_STYLE[it.kind]}>{it.kind}</span>
                {it.time && <span>{it.time}</span>}
                {it.minutes && <span>{it.minutes} min</span>}
                {it.subject && <span>{SUBJECT_MAP[it.subject].short}</span>}
              </div>
            </button>
            {it.kind !== 'rest' && !it.done && date === today && (
              <Link className="btn btn-sm shrink-0" to={it.kind === 'study' && it.subject ? `/subjects/${it.subject}` : it.kind === 'exam' ? '/exams?mode=random' : `/exams?mode=subject${it.subject ? `&subject=${it.subject}` : ''}`}>Start</Link>
            )}
          </li>
        ))}
      </ul>
    </li>
  );
}

