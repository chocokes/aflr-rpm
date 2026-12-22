import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, CloudCheck } from 'lucide-react';

const NOTE_KEY = 'aflr-offline-ready-shown';
// localStorage can be blocked by the browser's privacy settings.
function offlineNoteShown() { try { return localStorage.getItem(NOTE_KEY) === '1'; } catch { return false; } }
function rememberOfflineNote() { try { localStorage.setItem(NOTE_KEY, '1'); } catch { /* shown again next time */ } }

/** Shows "ready for offline use" once, and an explicit update button when a new version is waiting. */
export function PwaUpdatePrompt() {
  const [dismissedOffline, setDismissedOffline] = useState(offlineNoteShown);
  const { needRefresh: [needRefresh, setNeedRefresh], offlineReady: [offlineReady], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      // Check for updates hourly while the app stays open.
      setInterval(() => { if (navigator.onLine) void reg.update(); }, 60 * 60 * 1000);
    },
  });

  useEffect(() => {
    if (offlineReady && !dismissedOffline) {
      const t = setTimeout(() => { rememberOfflineNote(); setDismissedOffline(true); }, 8000);
      return () => clearTimeout(t);
    }
  }, [offlineReady, dismissedOffline]);

  if (needRefresh) {
    return (
      <div className="glass-strong fixed inset-x-3 bottom-24 z-[85] mx-auto flex max-w-md items-center gap-3 p-3 text-sm md:bottom-6" role="alert">
        <RefreshCw size={18} className="shrink-0 text-accent" aria-hidden />
        <div className="flex-1">A new version of AFLR RPm is ready. Your study data stays on this device.</div>
        <button className="btn btn-sm btn-ghost" onClick={() => setNeedRefresh(false)}>Later</button>
        <button className="btn btn-sm btn-primary" onClick={() => updateServiceWorker(true)}>Update</button>
      </div>
    );
  }
  if (offlineReady && !dismissedOffline) {
    return (
      <div className="glass-strong fixed inset-x-3 bottom-24 z-[85] mx-auto flex max-w-md items-center gap-3 p-3 text-sm md:bottom-6" role="status">
        <CloudCheck size={18} className="shrink-0 text-success" aria-hidden />
        <div className="flex-1">AFLR RPm is now available offline on this device.</div>
        <button className="btn btn-sm" onClick={() => { rememberOfflineNote(); setDismissedOffline(true); }}>OK</button>
      </div>
    );
  }
  return null;
}
