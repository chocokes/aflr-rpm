import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ArrowUpRight, Check, ChevronDown, Copy, HardDriveDownload, ShieldCheck } from 'lucide-react';
import { db } from '@/db/db';
import { createBackup } from '@/lib/backup';
import { cx, downloadBlob } from '@/lib/utils';
import { bestBrowser, type BrowserInfo } from './detect';
import { copyText, externalLink, FALLBACK_HASH, subjectsUrl } from './external';
import { manualSteps } from './guide';
import { ChromeIcon, SafariIcon } from './icons';
import './browser-reminder.css';

/** After a tap, how long to wait for the page to be covered by the other browser before showing the steps. */
const CONFIRM_MS = 2000;
/** Set just before the tap leaves this page, in case the app answers with an error page instead. */
const TRIED_KEY = 'aflr-browser-tried';

/**
 * What is known about the last tap on the main button. Opening Chrome is never reported as done:
 * a web page is not told, it can only see that it was covered ('left').
 */
type Attempt = 'none' | 'opening' | 'unconfirmed' | 'not-opened' | 'left' | 'manual';

const session = {
  take(key: string) { try { const v = sessionStorage.getItem(key); sessionStorage.removeItem(key); return v !== null; } catch { return false; } },
  set(key: string) { try { sessionStorage.setItem(key, '1'); } catch { /* no session storage */ } },
};
const atFallback = () => window.location.hash === FALLBACK_HASH;
const clearFallback = () => window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);

/** One attempt per tap, then an honest answer. */
function useAttempt(first: () => Attempt) {
  const [attempt, setAttempt] = useState<Attempt>(first);
  const stop = useRef<() => void>(() => {});
  useEffect(() => () => stop.current(), []);
  const begin = useCallback(() => {
    stop.current();
    let left = false;
    const finish = (result: Attempt) => { stop.current(); session.take(TRIED_KEY); setAttempt(result); };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') left = true;
      else if (left) finish('left');
    };
    const onHash = () => { if (atFallback()) { clearFallback(); finish('not-opened'); } };
    const timer = window.setTimeout(() => { if (document.visibilityState === 'visible') finish(left ? 'left' : 'unconfirmed'); }, CONFIRM_MS);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('hashchange', onHash);
    stop.current = () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('hashchange', onHash);
      stop.current = () => {};
    };
    session.set(TRIED_KEY);
    setAttempt('opening');
  }, []);
  return { attempt, setAttempt, begin };
}

/** Are there study records in this browser that would stay behind? */
async function hasStudyRecords(): Promise<boolean> {
  const counts = await Promise.all([db.attempts.count(), db.questionStats.count(), db.notes.count(), db.lessonProgress.count(), db.imports.count(), db.chats.count(), db.flashcards.count()]);
  return counts.some((n) => n > 0);
}

export interface ReminderProps {
  info: BrowserInfo;
  onContinue: () => void;
  /** Opened from Settings, over the running app. */
  fromSettings?: boolean;
}

/** The recommendation to use Google Chrome or Safari. It guides; it never blocks the app. */
export default function BrowserReminder({ info, onContinue, fromSettings }: ReminderProps) {
  const id = useId();
  const [link] = useState(() => externalLink(info));
  const [target] = useState(() => subjectsUrl());
  const { attempt, setAttempt, begin } = useAttempt(() => {
    // Back from an attempt that replaced this page, or sent here by a browser that has no Chrome to open.
    const tried = session.take(TRIED_KEY);
    if (atFallback()) { clearFallback(); return 'not-opened'; }
    return tried ? 'left' : 'none';
  });
  const [stepsOpen, setStepsOpen] = useState(attempt !== 'none');
  const [copied, setCopied] = useState<'no' | 'yes' | 'blocked'>('no');
  const [records, setRecords] = useState(false);
  const [backup, setBackup] = useState<{ state: 'idle' | 'busy' | 'asked' | 'failed'; text?: string }>({ state: 'idle' });
  const [leaving, setLeaving] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const steps = useRef<HTMLDivElement>(null);
  const best = bestBrowser(info);

  useEffect(() => { title.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { void hasStudyRecords().then(setRecords, () => { /* cannot be read: nothing to offer */ }); }, []);
  // Only after a tap: the answer and the steps come into view and are read out.
  useEffect(() => {
    if (attempt === 'none' || attempt === 'opening') return;
    setStepsOpen(true);
    const frame = requestAnimationFrame(() => steps.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [attempt]);
  // Over the running app: only this screen can be used until it is closed.
  useEffect(() => {
    if (!fromSettings) return;
    const root = document.getElementById('root');
    const back = document.activeElement as HTMLElement | null;
    root?.setAttribute('inert', '');
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onContinue(); };
    window.addEventListener('keydown', onKey);
    return () => { root?.removeAttribute('inert'); window.removeEventListener('keydown', onKey); back?.focus?.({ preventScroll: true }); };
  }, [fromSettings, onContinue]);

  async function copy() {
    const ok = await copyText(target);
    setCopied(ok ? 'yes' : 'blocked');
    return ok;
  }
  async function openByHand() {
    await copy();
    setAttempt('manual');
    setStepsOpen(true);
    steps.current?.focus();
  }
  async function saveBackup() {
    setBackup({ state: 'busy' });
    try {
      const { blob, fileName } = await createBackup();
      downloadBlob(blob, fileName);
      setBackup({ state: 'asked', text: `Your browser was asked to save ${fileName}. Check that it is in your downloads before you switch: ${info.inApp ? 'many in-app browsers do not save files' : 'a browser can refuse to save files'}. Then, in ${best}, open Settings → Backup & Restore → Choose backup file.` });
    } catch (e) {
      setBackup({ state: 'failed', text: `The backup could not be made: ${e instanceof Error ? e.message : String(e)}` });
    }
  }
  function stay() {
    if (leaving) return;
    setLeaving(true);
    onContinue();
  }

  const opening = attempt === 'opening';
  const answer: Record<Attempt, string> = {
    none: '',
    opening: 'Asking your device to open Google Chrome…',
    unconfirmed: 'We could not confirm that Google Chrome opened. This app may not allow it. If it did not open, follow these steps:',
    'not-opened': 'Google Chrome could not be opened. It may not be installed on this device. You can follow these steps instead:',
    left: 'If AFLR RPm opened in Google Chrome, continue there and close this window. If it did not, follow these steps:',
    manual: info.platform === 'ios'
      ? `${info.device === 'ipad' ? 'iPad' : 'iPhone'} does not let a website open Safari by itself, so this needs a tap or two from you:`
      : 'A website cannot open another browser on a computer by itself, so this needs one step from you:',
  };
  const primary = <><span>OPEN IN CHROME / SAFARI</span><ArrowUpRight size={18} aria-hidden className="shrink-0" /></>;

  return (
    <div className="browser-reminder" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-main`} data-testid="browser-reminder" data-kind={info.kind} data-attempt={attempt}>
      <div className="browser-reminder__sky" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
      <div className="browser-reminder__card glass-strong">
        <div className="browser-reminder__scroll scrollbar-thin" data-testid="browser-reminder-scroll">
          <div className="browser-reminder__icons" aria-hidden="true">
            <span><ChromeIcon /></span><b><ShieldCheck size={22} /></b><span><SafariIcon /></span>
          </div>
          <h1 id={`${id}-title`} ref={title} tabIndex={-1} className="text-center font-display text-[1.45rem] font-extrabold leading-tight outline-none sm:text-3xl">
            <span className="text-gradient">Keep Your RPm Journey Safe!</span> <span aria-hidden="true">💜</span>
          </h1>
          <p id={`${id}-main`} className="mx-auto mt-3 max-w-md text-center text-[0.95rem] font-semibold leading-relaxed">
            Open AFLR RPm in Google Chrome or Safari so your study progress can be saved more reliably on your device.
          </p>
          {info.inApp ? (
            <p className="glass-soft mt-3 px-3.5 py-3 text-sm leading-relaxed" data-testid="browser-in-app">
              You're currently using an in-app browser{info.kind === 'embedded' && info.name === 'another app' ? '' : ` (${info.name.replace(/^the /, '')})`}. To help protect your study progress and enjoy the best AFLR RPm experience, we recommend opening this application in Google Chrome or Safari.
            </p>
          ) : (
            <p className="mt-2 text-center text-xs text-muted" data-testid="browser-current">You are using {info.name === 'this browser' ? 'another browser' : info.name}.</p>
          )}

          <div id={`${id}-steps`} ref={steps} tabIndex={-1} hidden={!stepsOpen} className="glass-soft mt-3 px-3.5 py-3 outline-none" data-testid="browser-steps" role="region" aria-label="How to open AFLR RPm manually">
            {answer[attempt] && !opening && <p className="mb-2 text-sm font-semibold" data-testid="browser-answer">{answer[attempt]}</p>}
            <ol className="browser-reminder__steps">{manualSteps(info).map((s) => <li key={s}>{s}</li>)}</ol>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-[1_1_12rem] select-all break-all rounded-xl border border-line-strong px-3 py-2 text-sm font-semibold" data-testid="browser-link">{target}</span>
              <button type="button" className="btn btn-sm" onClick={() => void copy()}>{copied === 'yes' ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />} Copy link</button>
            </div>
          </div>
          <p role="status" className={cx('text-xs text-muted', (copied !== 'no' || opening) && 'mt-2')} data-testid="browser-status">
            {opening ? answer.opening : copied === 'yes' ? 'Link copied.' : copied === 'blocked' ? 'This browser does not let the page copy. Press and hold the link above to copy it.' : ''}
          </p>

          {records && (
            <div className="glass-soft mt-3 px-3.5 py-3 text-sm" data-testid="browser-records">
              <p><b>You already have study records in this browser.</b> They stay here and are not moved: each browser keeps its own copy. Download a backup first, then restore it in {best}.</p>
              <button type="button" className="btn btn-sm mt-2" disabled={backup.state === 'busy'} onClick={() => void saveBackup()}><HardDriveDownload size={16} aria-hidden /> Download a backup</button>
              {backup.text && <p role={backup.state === 'failed' ? 'alert' : 'status'} className="mt-2 text-xs text-muted">{backup.text}</p>}
            </div>
          )}

          <ul className="mt-3 grid grid-cols-1 gap-2 min-[430px]:grid-cols-2" aria-label="Recommended browsers">
            <li className="glass-soft flex items-center gap-3 px-3 py-2.5"><ChromeIcon className="size-9 shrink-0" /><span className="min-w-0 text-sm [overflow-wrap:anywhere]"><b className="block">Google Chrome</b><span className="text-xs text-muted">Recommended for Android and desktop.</span></span></li>
            <li className="glass-soft flex items-center gap-3 px-3 py-2.5"><SafariIcon className="size-9 shrink-0" /><span className="min-w-0 text-sm [overflow-wrap:anywhere]"><b className="block">Safari</b><span className="text-xs text-muted">Recommended for iPhone and iPad.</span></span></li>
          </ul>
          <p className="mt-3 text-center text-sm text-muted">Using a supported browser helps provide a better experience with examinations, saved progress, animations, voice, and offline study features.</p>
          <p className="mt-3 flex gap-2 border-t border-line pt-3 text-xs leading-relaxed text-muted" data-testid="browser-privacy">
            <ShieldCheck size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />
            <span>Your study progress is stored locally on your device. Browser storage can differ between browsers, so use the same browser consistently and export backups regularly.</span>
          </p>
        </div>

        <div className="browser-reminder__actions">
          {link ? (
            // A real link, tapped by the user: the documented way. A second tap while it is being opened does nothing.
            <a href={link} className="btn btn-primary w-full" aria-disabled={opening || undefined} data-testid="browser-open" onClick={(e) => { if (opening) e.preventDefault(); else begin(); }}>{primary}</a>
          ) : (
            <button type="button" className="btn btn-primary w-full" data-testid="browser-open" onClick={() => void openByHand()}>{primary}</button>
          )}
          <button type="button" className="btn w-full" aria-expanded={stepsOpen} aria-controls={`${id}-steps`} data-testid="browser-how"
            onClick={() => { const next = !stepsOpen; setStepsOpen(next); if (next) requestAnimationFrame(() => steps.current?.focus()); }}>
            HOW TO OPEN MANUALLY <ChevronDown size={16} aria-hidden className={cx('shrink-0 transition-transform', stepsOpen && 'rotate-180')} />
          </button>
          <button type="button" className="btn btn-ghost btn-sm w-full" disabled={leaving} data-testid="browser-continue" onClick={stay}>{fromSettings ? 'Close' : 'Continue in this browser'}</button>
        </div>
      </div>
    </div>
  );
}
