import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { HardDriveDownload, X } from 'lucide-react';
import { db } from '@/db/db';
import { useGreetingVisible } from '@/components/WelcomeGreeting';
import { useApp } from '@/state/AppState';

/** Browser storage can be evicted; nudge the user to export a backup regularly. */
export function BackupReminder() {
  // One notice at a time: this one waits until HIMMEL's welcome is closed.
  const greetingShown = useGreetingVisible();
  const { settings } = useApp();
  const [hidden, setHidden] = useState(() => sessionStorage.getItem('aflr-backup-nag') === '1');
  const { pathname } = useLocation();
  // Only nag once there is real progress worth saving, never in the middle of an exam, and not over
  // HIMMEL's full-screen chat, where it would push the message box off a phone's screen.
  const activity = useLiveQuery(async () => (await db.attempts.where('status').equals('submitted').count()) + (await db.notes.count()), [], 0);
  if (greetingShown || hidden || !activity || pathname.startsWith('/exams/take') || pathname.startsWith('/himmel')) return null;
  const last = settings.lastBackupAt ? new Date(settings.lastBackupAt).getTime() : 0;
  const due = Date.now() - last > settings.backupReminderDays * 86_400_000;
  if (!due) return null;
  return (
    <div className="glass mb-4 flex flex-wrap items-center justify-end gap-x-3 gap-y-2 p-3 text-sm" role="note">
      <HardDriveDownload size={18} className="shrink-0 text-warning" aria-hidden />
      <div className="min-w-0 flex-[1_1_12rem]">
        {settings.lastBackupAt ? `Your last backup was over ${settings.backupReminderDays} days ago.` : "You haven't backed up your progress yet."}{' '}
        Your data lives only on this device and browsers can clear it.
      </div>
      <div className="flex items-center gap-2">
      <Link className="btn btn-sm btn-primary" to="/settings#backup">Back up</Link>
      <button className="btn btn-sm btn-ghost btn-icon" aria-label="Dismiss for now" onClick={() => { sessionStorage.setItem('aflr-backup-nag', '1'); setHidden(true); }}><X size={16} /></button>
      </div>
    </div>
  );
}
