import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bell, CalendarClock, CalendarPlus, Check, ChevronLeft, ChevronRight, CircleSlash, Pencil, PlayCircle, Plus, SlidersHorizontal, Sparkles, Trash2, Undo2 } from 'lucide-react';
import { db } from '@/db/db';
import { SUBJECTS, SUBJECT_MAP } from '@/data/subjects';
import { Card, Dialog, EmptyState, NumberField, PageHeader, ProgressBar, Toggle, useToast } from '@/components/ui';
import { buildIcs } from '@/lib/planner';
import { createPlan, moveTask, OVERDUE_DAYS, overdueTasks, PLAN_META_KEY, planStatus, setTaskDone, type PlanMeta } from '@/lib/learning/plan';
import { useStartTask } from '@/lib/learning/tasks';
import { weekStart } from '@/lib/analytics';
import { addDays, cx, daysBetween, downloadBlob, formatDate, localDate, parseLocalDate, pct, uid } from '@/lib/utils';
import { useApp } from '@/state/AppState';
import type { PlannerItem, StudyTask, SubjectId } from '@/types';

const KIND: Record<PlannerItem['kind'], { label: string; chip: string }> = {
  study: { label: 'Study', chip: 'chip' }, exam: { label: 'Exam', chip: 'chip chip-warning' }, review: { label: 'Practice', chip: 'chip chip-success' },
  flashcards: { label: 'Flashcards', chip: 'chip' }, rest: { label: 'Rest', chip: 'chip chip-muted' },
};
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const byTime = (a: PlannerItem, b: PlannerItem) => (a.time ?? '99').localeCompare(b.time ?? '99');
const longDay = (d: string) => formatDate(`${d}T00:00:00`, { weekday: 'long', month: 'short', day: 'numeric' });

/** What "Start" does. Items the examinee wrote themselves, and those of older versions, use their type and subject. */
function taskOf(it: PlannerItem): StudyTask | null {
  if (it.task) return it.task;
  if (it.kind === 'rest') return null;
  if (it.kind === 'flashcards') return { type: 'flashcards', subject: it.subject };
  if (it.kind === 'exam') return { type: 'exam', mode: 'random', count: 50 };
  if (it.kind === 'review') return it.subject ? { type: 'quiz', subject: it.subject, count: 15 } : { type: 'exam', mode: 'random', count: 20 };
  return it.subject ? { type: 'subject', subject: it.subject } : null;
}

export default function Planner() {
  const { profile, settings, updateProfile, updateSettings } = useApp();
  const toast = useToast();
  const today = localDate();
  const [day, setDay] = useState(today);
  const [week, setWeek] = useState(() => weekStart());
  const [editing, setEditing] = useState<Partial<PlannerItem> | null>(null);
  const [moving, setMoving] = useState<PlannerItem | null>(null);
  const [setup, setSetup] = useState(false);

  const data = useLiveQuery(async () => ({
    items: await db.planner.toArray(),
    log: await db.studyLog.where('date').aboveOrEqual(weekStart()).toArray(),
    meta: (await db.meta.get(PLAN_META_KEY))?.value as PlanMeta | undefined,
  }), []);

  const items = useMemo(() => data?.items ?? [], [data]);
  const byDate = useMemo(() => {
    const m = new Map<string, PlannerItem[]>();
    for (const it of items) (m.get(it.date) ?? m.set(it.date, []).get(it.date)!).push(it);
    for (const list of m.values()) list.sort(byTime);
    return m;
  }, [items]);
  if (!data) return null;

  const { log, meta } = data;
  const todayLog = log.filter((l) => l.date === today);
  const todayMin = Math.round(todayLog.reduce((n, l) => n + l.minutes, 0));
  const todayQ = todayLog.reduce((n, l) => n + (l.questions ?? 0), 0);
  const weekQ = log.reduce((n, l) => n + (l.questions ?? 0), 0);
  const daysLeft = profile.examDate ? daysBetween(new Date(), parseLocalDate(profile.examDate)) : null;
  const overdue = overdueTasks(items);
  const weekDays = Array.from({ length: 7 }, (_, i) => localDate(addDays(parseLocalDate(week), i)));
  const weekTasks = weekDays.flatMap((d) => byDate.get(d) ?? []).filter((it) => it.kind !== 'rest' && !it.skipped);
  const weekDone = weekTasks.filter((it) => it.done);
  const minutes = (list: PlannerItem[]) => list.reduce((n, it) => n + (it.minutes ?? 0), 0);
  const list = byDate.get(day) ?? [];
  const open = list.filter((it) => planStatus(it, today) === 'pending' || planStatus(it, today) === 'overdue');
  const adjusted = meta && !meta.why.startsWith('Made from') && Date.now() - new Date(meta.updatedAt).getTime() < 3 * 86_400_000 ? meta : null;

  const showWeek = (start: string) => { setWeek(start); setDay(start <= today && today <= localDate(addDays(parseLocalDate(start), 6)) ? today : start); };

  async function saveItem() {
    const e = editing;
    if (!e?.title?.trim() || !e.date) return;
    const before = e.id ? items.find((x) => x.id === e.id) : undefined;
    // "Start" keeps opening what the planner chose, unless the kind of work itself was changed.
    const sameWork = before && before.kind === e.kind && before.subject === e.subject && before.title === e.title.trim();
    await db.planner.put({
      ...before, id: e.id ?? uid('plan'), date: e.date, title: e.title.trim(), kind: e.kind ?? 'study', subject: e.subject, minutes: e.minutes, time: e.time || undefined,
      done: before?.done ?? false, skipped: before?.skipped && before.date === e.date, createdAt: before?.createdAt ?? new Date().toISOString(), origin: 'manual',
      task: sameWork ? before.task : undefined, reason: sameWork ? before.reason : undefined, movedFrom: before && before.date !== e.date ? before.movedFrom ?? before.date : before?.movedFrom,
    });
    setEditing(null);
  }
  async function skip(it: PlannerItem) { await db.planner.update(it.id, { skipped: !it.skipped, done: false, doneAt: undefined }); }

  async function enableReminders() {
    if (typeof Notification === 'undefined') {
      toast('This browser does not support notifications. Reminders will appear inside the app instead.');
      await updateSettings({ notifications: true });
      return;
    }
    const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    await updateSettings({ notifications: true });
    toast(perm === 'granted' ? 'Reminders on. They appear while AFLR RPm is open. Export to your calendar for reminders when it is closed.' : 'Notifications were not allowed, so reminders will appear inside the app while it is open.');
  }
  function exportIcs() {
    const upcoming = items.filter((i) => i.date >= today && !i.done && !i.skipped);
    if (profile.examDate) upcoming.push({ id: 'board-exam', date: profile.examDate, title: 'Psychometrician Licensure Examination', kind: 'exam', done: false, createdAt: '' });
    if (!upcoming.length) return toast('Nothing upcoming to export.');
    downloadBlob(new Blob([buildIcs(upcoming)], { type: 'text/calendar' }), 'aflr-rpm-study-plan.ics');
    toast('Calendar file downloaded. Open it to add your plan (with reminders) to your phone or computer calendar.', 'success');
  }

  return (
    <>
      <PageHeader eyebrow="Built from your results" title="My Study Planner"
        actions={<>
          <button className="btn" onClick={() => setSetup(true)}><Sparkles size={16} /> {items.some((i) => i.date >= today && i.kind !== 'rest') ? 'Update my plan' : 'Make my plan'}</button>
          <button className="btn btn-primary" onClick={() => setEditing({ date: day, kind: 'study' })}><Plus size={16} /> Add task</button>
        </>} />

      {adjusted && (
        <div className="glass mb-4 flex items-start gap-3 p-3.5 text-sm" role="note" data-testid="plan-adjusted">
          <Sparkles size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden />
          <div className="min-w-0"><b>Your plan was adjusted {adjusted.updatedAt.slice(0, 10) === new Date().toISOString().slice(0, 10) ? 'today' : formatDate(adjusted.updatedAt, { month: 'short', day: 'numeric' })}.</b> {adjusted.why} Only tasks from tomorrow on that you had not changed were updated.</div>
        </div>
      )}

      {overdue.length > 0 && (
        <Card className="mb-4" data-testid="plan-overdue">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="section-title">Overdue ({overdue.length})</h2>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-sm" onClick={async () => { await Promise.all(overdue.map((it) => moveTask(it, today))); toast(`${overdue.length} moved to today.`, 'success'); }}>Move all to today</button>
              <button className="btn btn-sm" onClick={async () => { await db.planner.bulkUpdate(overdue.map((it) => ({ key: it.id, changes: { skipped: true } }))); toast('Skipped. A fresh start is fine.'); }}>Skip all</button>
            </div>
          </div>
          <p className="mb-3 text-sm text-muted">Unfinished tasks from the last {OVERDUE_DAYS} days. Move what still matters and let the rest go.</p>
          <ul className="flex flex-col gap-2">
            {overdue.slice(0, 6).map((it) => <TaskRow key={it.id} it={it} today={today} showDate onEdit={setEditing} onMove={setMoving} onSkip={skip} />)}
          </ul>
          {overdue.length > 6 && <p className="mt-2 text-xs text-muted">And {overdue.length - 6} more.</p>}
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="section-title">Week of {formatDate(`${week}T00:00:00`, { month: 'short', day: 'numeric' })}</h2>
            <div className="flex items-center gap-1">
              {week !== weekStart() && <button className="btn btn-sm btn-ghost" onClick={() => showWeek(weekStart())}>This week</button>}
              <button className="btn btn-sm btn-ghost btn-icon" aria-label="Previous week" onClick={() => showWeek(localDate(addDays(parseLocalDate(week), -7)))}><ChevronLeft size={18} /></button>
              <button className="btn btn-sm btn-ghost btn-icon" aria-label="Next week" onClick={() => showWeek(localDate(addDays(parseLocalDate(week), 7)))}><ChevronRight size={18} /></button>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 sm:gap-2" role="group" aria-label="Days of the week">
            {weekDays.map((d) => {
              const all = byDate.get(d) ?? [];
              const tasks = all.filter((it) => it.kind !== 'rest' && !it.skipped);
              const done = tasks.filter((it) => it.done).length;
              const rest = !tasks.length && all.some((it) => it.kind === 'rest');
              return (
                <button key={d} aria-pressed={day === d} onClick={() => setDay(d)}
                  className={cx('glass-soft glass-interactive relative flex min-h-[4.5rem] min-w-0 flex-col items-center justify-center gap-1 px-0.5 py-2 text-center', day === d && 'ring-2 ring-accent')}>
                  <span className={cx('text-[0.7rem] font-semibold', d === today ? 'text-accent' : 'text-muted')}>{formatDate(`${d}T00:00:00`, { weekday: 'short' })}</span>
                  <span className="text-base font-bold leading-none">{Number(d.slice(8))}</span>
                  <span className={cx('text-[0.7rem] leading-none', tasks.length > 0 && done === tasks.length ? 'font-bold text-success' : 'text-muted')}>{rest ? 'Rest' : tasks.length ? `${done}/${tasks.length}` : '–'}</span>
                  <span className="sr-only">{longDay(d)}: {rest ? 'rest day' : tasks.length ? `${done} of ${tasks.length} tasks done` : 'nothing planned'}{d === today ? ', today' : ''}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex justify-between gap-3 text-xs text-muted"><span>{weekDone.length} of {weekTasks.length} tasks done</span><span>{minutes(weekDone)} of {minutes(weekTasks)} min</span></div>
          <ProgressBar value={pct(weekDone.length, weekTasks.length)} label="Tasks done this week" className="mt-1" />

          <div className="mb-2 mt-5 flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 className="font-semibold">{day === today ? 'Today · ' : ''}{longDay(day)}</h3>
            {open.length > 0 && <span className="text-xs text-muted">About {minutes(open)} min left</span>}
          </div>
          {list.length === 0 ? (
            items.length === 0
              ? <EmptyState icon={<CalendarClock size={30} />} title="No study plan yet" body="HIMMEL can build one from your results, your available time and your exam date." action={<button className="btn btn-primary" onClick={() => setSetup(true)}><Sparkles size={16} /> Make my plan</button>} />
              : <p className="text-sm text-muted">Nothing planned for this day.</p>
          ) : (
            <ul className="flex flex-col gap-2" data-testid="day-tasks">
              {list.map((it) => <TaskRow key={it.id} it={it} today={today} onEdit={setEditing} onMove={setMoving} onSkip={skip} />)}
            </ul>
          )}
        </Card>

        <div className="grid grid-cols-1 content-start gap-4 md:grid-cols-2 xl:grid-cols-1">
          <Card>
            <h2 className="section-title mb-3">Board exam date</h2>
            <input type="date" className="input" value={profile.examDate ?? ''} min={today} onChange={(e) => updateProfile({ examDate: e.target.value || undefined })} aria-label="Board exam date" />
            <p className="mt-2 text-sm">{daysLeft == null ? <span className="text-muted">Set the date to start a countdown.</span> : daysLeft > 0 ? <><b className="text-gradient text-2xl font-extrabold">{daysLeft}</b> days to go</> : daysLeft === 0 ? <b>Today is the day. You've got this!</b> : <span className="text-muted">This date has passed.</span>}</p>
            <p className="mt-1 text-xs text-faint">Check the official PRC schedule for your exam date and venue.</p>
          </Card>
          <Card>
            <h2 className="section-title mb-3">Goals</h2>
            <div className="mb-1 flex justify-between text-sm"><span>Study minutes today</span><span className="text-muted">{todayMin} / {settings.dailyGoalMinutes}</span></div>
            <ProgressBar value={(todayMin / Math.max(1, settings.dailyGoalMinutes)) * 100} label="Minutes today" className="mb-3" />
            <div className="mb-1 flex justify-between text-sm"><span>Questions today</span><span className="text-muted">{todayQ} / {settings.dailyGoalQuestions}</span></div>
            <ProgressBar value={(todayQ / Math.max(1, settings.dailyGoalQuestions)) * 100} label="Questions today" className="mb-3" />
            <div className="mb-1 flex justify-between text-sm"><span>Questions this week</span><span className="text-muted">{weekQ} / {settings.weeklyGoalQuestions}</span></div>
            <ProgressBar value={(weekQ / Math.max(1, settings.weeklyGoalQuestions)) * 100} label="Questions this week" />
            <div className="mt-4 grid grid-cols-3 gap-2">
              <label className="text-xs"><span className="label">Min/day</span><NumberField min={5} max={720} value={settings.dailyGoalMinutes} onChange={(v) => updateSettings({ dailyGoalMinutes: v })} /></label>
              <label className="text-xs"><span className="label">Qs/day</span><NumberField min={5} max={500} value={settings.dailyGoalQuestions} onChange={(v) => updateSettings({ dailyGoalQuestions: v })} /></label>
              <label className="text-xs"><span className="label">Qs/week</span><NumberField min={10} max={3000} value={settings.weeklyGoalQuestions} onChange={(v) => updateSettings({ weeklyGoalQuestions: v })} /></label>
            </div>
            <p className="mt-2 text-xs text-muted">Exam questions and reviewed flashcards both count.</p>
          </Card>
          <Card className="md:col-span-2 xl:col-span-1">
            <h2 className="section-title mb-2">Reminders and calendar</h2>
            <div className="flex flex-wrap gap-2">
              {settings.notifications
                ? <button className="btn btn-sm" onClick={() => updateSettings({ notifications: false })}><Bell size={14} /> Turn off reminders</button>
                : <button className="btn btn-sm" onClick={enableReminders}><Bell size={14} /> Turn on reminders</button>}
              <button className="btn btn-sm" onClick={exportIcs}><CalendarPlus size={14} /> Export to calendar</button>
              <button className="btn btn-sm" onClick={() => setSetup(true)}><SlidersHorizontal size={14} /> Plan preferences</button>
            </div>
            <p className="mt-2 text-xs text-muted">Tasks that have a time are announced while the app is open. For reminders when it is closed, export to your device calendar.</p>
          </Card>
        </div>
      </div>

      <Dialog open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? 'Edit task' : 'Add a task'}
        footer={<>
          {editing?.id && <button className="btn btn-danger mr-auto" onClick={async () => { await db.planner.delete(editing.id!); setEditing(null); }}><Trash2 size={16} /> Delete</button>}
          <button className="btn" onClick={() => setEditing(null)}>Cancel</button>
          <button className="btn btn-primary" onClick={saveItem} disabled={!editing?.title?.trim() || !editing.date}>Save</button>
        </>}>
        {editing && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="sm:col-span-2"><span className="label">What</span><input className="input" value={editing.title ?? ''} maxLength={160} onChange={(e) => setEditing({ ...editing, title: e.target.value })} placeholder="e.g. Review Erikson's stages" data-autofocus /></label>
            <label><span className="label">Date</span><input className="input" type="date" value={editing.date} onChange={(e) => setEditing({ ...editing, date: e.target.value })} /></label>
            <label><span className="label">Time (optional, for reminders)</span><input className="input" type="time" value={editing.time ?? ''} onChange={(e) => setEditing({ ...editing, time: e.target.value })} /></label>
            <label><span className="label">Type</span>
              <select className="select" value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value as PlannerItem['kind'] })}>
                <option value="study">Study session</option><option value="review">Practice questions</option><option value="flashcards">Flashcards</option><option value="exam">Exam</option><option value="rest">Rest day</option>
              </select></label>
            <label><span className="label">Subject</span>
              <select className="select" value={editing.subject ?? ''} onChange={(e) => setEditing({ ...editing, subject: (e.target.value || undefined) as SubjectId | undefined })}>
                <option value="">Any / mixed</option>{SUBJECTS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select></label>
            <label><span className="label">Minutes</span><input className="input" type="number" inputMode="numeric" min={5} max={600} value={editing.minutes ?? ''} onChange={(e) => setEditing({ ...editing, minutes: Math.min(600, Math.max(0, Math.floor(Number(e.target.value)))) || undefined })} /></label>
          </div>
        )}
      </Dialog>
      <MoveDialog it={moving} today={today} onClose={() => setMoving(null)} />
      <PlanSetup open={setup} onClose={() => setSetup(false)} onMade={() => showWeek(weekStart())} />
    </>
  );
}

const STATUS_CHIP = { done: 'chip chip-success', skipped: 'chip chip-muted', overdue: 'chip chip-danger', pending: '', rest: '' };

function TaskRow({ it, today, showDate = false, onEdit, onMove, onSkip }: { it: PlannerItem; today: string; showDate?: boolean; onEdit: (p: PlannerItem) => void; onMove: (p: PlannerItem) => void; onSkip: (p: PlannerItem) => void }) {
  const { start, starting } = useStartTask();
  const status = planStatus(it, today);
  const task = taskOf(it);
  const closed = status === 'done' || status === 'skipped';
  return (
    <li className="glass-soft flex flex-col gap-2 p-3" data-status={status}>
      <div className="flex items-start gap-3">
        {it.kind !== 'rest' && (
          <button role="checkbox" aria-checked={it.done} aria-label={`Mark “${it.title}” ${it.done ? 'not done' : 'done'}`} onClick={() => setTaskDone(it, !it.done)}
            className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-lg border', it.done ? 'border-transparent bg-success text-white' : 'border-line-strong')}>
            {it.done && <Check size={18} />}
          </button>
        )}
        <div className="min-w-0 flex-1">
          <div className={cx('break-words text-sm font-semibold', closed && 'text-muted line-through')}>{it.title}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
            <span className={KIND[it.kind].chip}>{KIND[it.kind].label}</span>
            {STATUS_CHIP[status] && <span className={STATUS_CHIP[status]}>{status === 'done' ? 'Done' : status === 'skipped' ? 'Skipped' : 'Overdue'}</span>}
            {showDate && <span>{formatDate(`${it.date}T00:00:00`, { weekday: 'short', month: 'short', day: 'numeric' })}</span>}
            {it.time && <span>{it.time}</span>}
            {it.minutes ? <span>{it.minutes} min</span> : null}
            {it.subject && <span>{SUBJECT_MAP[it.subject].short}</span>}
            {it.movedFrom && it.movedFrom !== it.date && <span>moved from {formatDate(`${it.movedFrom}T00:00:00`, { month: 'short', day: 'numeric' })}</span>}
          </div>
          {it.reason && !closed && <p className="mt-1 text-xs text-muted">{it.reason}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {!closed && task && <button className="btn btn-sm btn-primary" disabled={starting} onClick={() => start(task)}><PlayCircle size={15} /> Start</button>}
        {status === 'overdue' && <button className="btn btn-sm" onClick={() => moveTask(it, today)}>Do today</button>}
        {!it.done && it.kind !== 'rest' && <button className="btn btn-sm" onClick={() => onMove(it)}><CalendarClock size={15} /> Move</button>}
        {!it.done && it.kind !== 'rest' && <button className="btn btn-sm" onClick={() => onSkip(it)}>{it.skipped ? <><Undo2 size={15} /> Undo skip</> : <><CircleSlash size={15} /> Skip</>}</button>}
        <button className="btn btn-sm btn-ghost btn-icon ml-auto" aria-label={`Edit “${it.title}”`} onClick={() => onEdit(it)}><Pencil size={15} /></button>
      </div>
    </li>
  );
}

function MoveDialog({ it, today, onClose }: { it: PlannerItem | null; today: string; onClose: () => void }) {
  const toast = useToast();
  const [date, setDate] = useState('');
  useEffect(() => { if (it) setDate(it.date < today ? today : it.date); }, [it, today]);
  const go = async (d: string) => { await moveTask(it!, d); toast(`Moved to ${longDay(d)}.`, 'success'); onClose(); };
  const quick = [{ label: 'Today', d: today }, { label: 'Tomorrow', d: localDate(addDays(parseLocalDate(today), 1)) }, { label: 'In 2 days', d: localDate(addDays(parseLocalDate(today), 2)) }, { label: 'Next week', d: localDate(addDays(parseLocalDate(today), 7)) }];
  return (
    <Dialog open={!!it} onClose={onClose} title="Move this task" size="sm"
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!date || date === it?.date} onClick={() => go(date)}>Move</button></>}>
      <p className="mb-3 text-sm font-semibold">{it?.title}</p>
      <div className="mb-3 grid grid-cols-2 gap-2">{quick.filter((q) => q.d !== it?.date).map((q) => <button key={q.label} className="btn btn-sm" onClick={() => go(q.d)}>{q.label}</button>)}</div>
      <label><span className="label">Or choose a date</span><input type="date" className="input" min={today} value={date} onChange={(e) => setDate(e.target.value)} /></label>
    </Dialog>
  );
}

function PlanSetup({ open, onClose, onMade }: { open: boolean; onClose: () => void; onMade: () => void }) {
  const { profile, settings, updateSettings } = useApp();
  const toast = useToast();
  const [days, setDays] = useState(14);
  const [busy, setBusy] = useState(false);
  const rest = settings.planRestDay ?? 0;
  const session = settings.planSessionMinutes ?? 25;
  async function make() {
    setBusy(true);
    try {
      const { added, kept } = await createPlan({ days, minutesPerDay: settings.dailyGoalMinutes, restWeekday: rest, sessionMinutes: session, startTime: settings.planStartTime, examDate: profile.examDate });
      onClose();
      onMade();
      toast(added ? `Plan ready: ${added} items.${kept ? ` ${kept} of your own or finished tasks were kept.` : ''}` : 'Nothing was added: these days are already full, or the exam date is here.', added ? 'success' : 'info');
    } catch (e) {
      console.error(e);
      toast('The plan could not be made. Your current plan is unchanged.', 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onClose={onClose} title="My study plan"
      footer={<><button className="btn" onClick={onClose}>Close</button><button className="btn btn-primary" onClick={make} disabled={busy}><Sparkles size={16} /> Make the plan</button></>}>
      <p className="mb-3 text-sm text-muted">The plan starts today. It gives more time to the subjects and topics you get wrong most, adds due flashcards and missed questions, and ends each week with an exam. Finished tasks and anything you added or changed are kept.</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label><span className="label">Plan for</span><select className="select" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 14, 21, 28].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>
        <label><span className="label">Study minutes per day</span><NumberField min={15} max={600} value={settings.dailyGoalMinutes} onChange={(v) => updateSettings({ dailyGoalMinutes: v })} /></label>
        <label><span className="label">Preferred length of one task</span><select className="select" value={session} onChange={(e) => updateSettings({ planSessionMinutes: Number(e.target.value) })}>{[15, 25, 40, 60].map((m) => <option key={m} value={m}>About {m} minutes</option>)}</select></label>
        <label><span className="label">Rest day</span><select className="select" value={rest} onChange={(e) => updateSettings({ planRestDay: Number(e.target.value) })}>{WEEKDAYS.map((w, i) => <option key={w} value={i}>{w}</option>)}<option value={7}>No rest day</option></select></label>
        <label><span className="label">Usual start time (optional, for reminders)</span><input type="time" className="input" value={settings.planStartTime ?? ''} onChange={(e) => updateSettings({ planStartTime: e.target.value || undefined })} /></label>
      </div>
      <div className="mt-2"><Toggle checked={settings.planAuto !== false} onChange={(v) => updateSettings({ planAuto: v })} label="Adjust my plan when my results change" description="Only tasks from tomorrow on that you have not changed." /></div>
    </Dialog>
  );
}
