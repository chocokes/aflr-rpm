import { useEffect } from 'react';
import { useToast } from '@/components/ui';
import { isQuotaError, keepStorage } from './storage';

/** One message for a burst of failed saves. */
const QUIET_MS = 30_000;

/**
 * Looks after the study records in this browser once the app is open: asks the browser to keep
 * them, and says so when something could not be saved because storage is full. (The exam and
 * HIMMEL's chat report their own failed saves; this covers every other one.)
 */
export function useStorageProtection(opened: boolean) {
  const toast = useToast();
  useEffect(() => { if (opened) void keepStorage(); }, [opened]);
  useEffect(() => {
    let last = -Infinity;
    const onRejection = (e: PromiseRejectionEvent) => {
      if (!isQuotaError(e.reason) || performance.now() - last < QUIET_MS) return;
      last = performance.now();
      toast('Your last change could not be saved: storage on this device is full. Free some space, then download a backup in Settings → Backup & Restore.', 'error');
    };
    window.addEventListener('unhandledrejection', onRejection);
    return () => window.removeEventListener('unhandledrejection', onRejection);
  }, [toast]);
}
