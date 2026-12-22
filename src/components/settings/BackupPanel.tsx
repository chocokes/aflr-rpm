import { useRef, useState } from 'react';
import { Download, KeyRound, Lock, Upload } from 'lucide-react';
import { BackupError, createBackup, openBackup, parseBackupFile, restorePayload, type BackupFile, type BackupPayload } from '@/lib/backup';
import { Dialog, Spinner, useToast } from '@/components/ui';
import { downloadBlob, formatDateTime } from '@/lib/utils';
import { useApp } from '@/state/AppState';

const LABELS: Record<string, string> = {
  attempts: 'Exams', questionStats: 'Answered-question stats', flashcards: 'Flashcards', notes: 'Notes', bookmarks: 'Bookmarks',
  lessonProgress: 'Lesson progress', studyLog: 'Study log days', planner: 'Planner items', imports: 'Imported reviewers', chats: 'HIMMEL chats',
  chatMessages: 'HIMMEL messages', reviewOverrides: 'Review decisions', userQuestions: 'Your saved questions',
  flashcardReviews: 'Flashcard reviews', readiness: 'Readiness results', xpEvents: 'XP awards', badges: 'Badges', analyses: 'HIMMEL’s analyses',
};

export function BackupPanel() {
  const toast = useToast();
  const { settings, updateSettings } = useApp();
  const [encrypt, setEncrypt] = useState(false);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ file: BackupFile; name: string } | null>(null);
  const [restorePass, setRestorePass] = useState('');
  const [preview, setPreview] = useState<BackupPayload | null>(null);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [error, setError] = useState<string | null>(null);

  async function doExport() {
    if (encrypt && (pass.length < 8 || pass !== pass2)) return toast(pass.length < 8 ? 'Use a passphrase of at least 8 characters.' : 'Passphrases do not match.', 'error');
    setBusy(true);
    try {
      const { blob, fileName } = await createBackup(encrypt ? pass : undefined);
      downloadBlob(blob, fileName);
      await updateSettings({ lastBackupAt: new Date().toISOString() });
      toast(encrypt ? 'Encrypted backup downloaded. Keep the passphrase safe — it cannot be recovered.' : 'Backup downloaded. Keep it somewhere safe (it is not encrypted).', 'success');
      setPass(''); setPass2('');
    } catch (e) {
      toast(`Backup failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally { setBusy(false); }
  }

  async function pickFile(f?: File) {
    if (!f) return;
    setError(null); setPreview(null); setRestorePass('');
    if (f.size > 200 * 1024 * 1024) return toast('This file is too large to be an AFLR RPm backup.', 'error');
    try {
      const file = parseBackupFile(await f.text());
      setPending({ file, name: f.name });
      if (!file.encrypted) setPreview(await openBackup(file));
    } catch (e) {
      toast(e instanceof BackupError ? e.message : 'Could not read this file.', 'error');
    } finally { if (fileRef.current) fileRef.current.value = ''; }
  }
  async function unlock() {
    if (!pending) return;
    setBusy(true); setError(null);
    try { setPreview(await openBackup(pending.file, restorePass)); }
    catch (e) { setError(e instanceof BackupError ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  async function restore() {
    if (!preview) return;
    setBusy(true);
    try {
      await restorePayload(preview, mode);
      toast('Backup restored.', 'success');
      setPending(null); setPreview(null);
    } catch (e) {
      toast(`Restore failed and nothing was changed: ${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally { setBusy(false); }
  }

  return (
    <div>
      <p className="mb-3 text-sm text-muted">Your data lives only in this browser on this device. Back up regularly and use the file to move to another device. {settings.lastBackupAt ? `Last backup: ${formatDateTime(settings.lastBackupAt)}.` : 'No backup yet.'}</p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="glass-soft p-3">
          <h3 className="mb-2 font-semibold">Export backup</h3>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={encrypt} onChange={(e) => setEncrypt(e.target.checked)} /><Lock size={14} /> Encrypt with a passphrase (AES-256)</label>
          {encrypt && (
            <div className="mt-2 grid grid-cols-1 gap-2">
              <input className="input" type="password" autoComplete="new-password" placeholder="Passphrase (8+ characters)" value={pass} onChange={(e) => setPass(e.target.value)} aria-label="Backup passphrase" />
              <input className="input" type="password" autoComplete="new-password" placeholder="Repeat passphrase" value={pass2} onChange={(e) => setPass2(e.target.value)} aria-label="Repeat backup passphrase" />
              <p className="text-xs text-warning">If you forget the passphrase, the backup cannot be opened.</p>
            </div>
          )}
          <button className="btn btn-primary mt-3" onClick={doExport} disabled={busy}>{busy ? <Spinner size={16} /> : <Download size={16} />} Download backup</button>
          <p className="mt-2 text-xs text-faint">Includes profile, settings, exams, progress, flashcards, notes, planner, imports (extracted text) and chats. Offline AI models are not included.</p>
        </div>
        <div className="glass-soft p-3">
          <h3 className="mb-2 font-semibold">Restore from backup</h3>
          <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only" onChange={(e) => pickFile(e.target.files?.[0])} aria-label="Choose backup file" />
          <button className="btn" onClick={() => fileRef.current?.click()}><Upload size={16} /> Choose backup file</button>
          <p className="mt-2 text-xs text-faint">The file's SHA-256 checksum is verified before anything changes. Restores run as one transaction — if anything fails, nothing changes.</p>
        </div>
      </div>

      <Dialog open={!!pending} onClose={() => { setPending(null); setPreview(null); }} title="Restore backup"
        footer={preview ? <><button className="btn" onClick={() => { setPending(null); setPreview(null); }}>Cancel</button><button className={mode === 'replace' ? 'btn btn-danger' : 'btn btn-primary'} onClick={restore} disabled={busy}>{busy ? <Spinner size={16} /> : null} {mode === 'replace' ? 'Replace my data' : 'Merge into my data'}</button></> : undefined}>
        {pending && (
          <div className="space-y-3 text-sm">
            <p className="text-muted">{pending.name} · created {formatDateTime(pending.file.createdAt)}{pending.file.encrypted ? ' · encrypted' : ''}</p>
            {!preview && pending.file.encrypted && (
              <div className="flex gap-2">
                <input className="input" type="password" autoComplete="off" placeholder="Passphrase" value={restorePass} onChange={(e) => setRestorePass(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && unlock()} aria-label="Backup passphrase" data-autofocus />
                <button className="btn btn-primary" onClick={unlock} disabled={busy || !restorePass}>{busy ? <Spinner size={16} /> : <KeyRound size={16} />} Unlock</button>
              </div>
            )}
            {error && <p className="text-danger" role="alert">{error}</p>}
            {preview && (
              <>
                <p className="rounded-xl bg-success-soft p-2 text-xs">Integrity check passed.</p>
                <ul className="grid grid-cols-2 gap-1 text-xs text-muted">
                  {Object.entries(preview.counts).filter(([k, v]) => LABELS[k] && v > 0).map(([k, v]) => <li key={k}>{LABELS[k]}: <b className="text-ink">{v}</b></li>)}
                </ul>
                <fieldset className="space-y-1.5">
                  <legend className="label">How to restore</legend>
                  <label className="flex items-start gap-2"><input type="radio" name="mode" checked={mode === 'merge'} onChange={() => setMode('merge')} className="mt-1 accent-[var(--accent)]" /><span><b>Merge</b> — add the backup to this device; items with the same id are replaced by the backup's version.</span></label>
                  <label className="flex items-start gap-2"><input type="radio" name="mode" checked={mode === 'replace'} onChange={() => setMode('replace')} className="mt-1 accent-[var(--accent)]" /><span><b>Replace</b> — erase this device's study data first, then restore. Built-in lessons and questions stay.</span></label>
                </fieldset>
              </>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}
