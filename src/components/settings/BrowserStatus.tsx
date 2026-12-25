import { lazy, Suspense, useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight } from 'lucide-react';
import { bestBrowser, detectBrowser } from '@/browser/detect';

const BrowserReminder = lazy(() => import('@/browser/BrowserReminder'));

/** Which browser keeps these records, and the recommendation again for anyone who stayed in another one. */
export function BrowserStatus() {
  const [info] = useState(() => detectBrowser());
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const name = info.name === 'this browser' ? 'another browser' : info.name;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm" data-testid="browser-status-row">
      <span className={`chip max-w-full !whitespace-normal ${info.recommended ? 'chip-success' : 'chip-warning'}`}>
        {info.recommended ? `Opened in ${name}` : `Opened in ${name}${info.inApp ? ' (in-app browser)' : ''}: ${bestBrowser(info)} is recommended`}
      </span>
      {!info.recommended && <button type="button" className="btn btn-sm" onClick={() => setOpen(true)}>Open in Chrome / Safari <ArrowUpRight size={15} aria-hidden /></button>}
      {open && createPortal(<Suspense fallback={null}><BrowserReminder info={info} fromSettings onContinue={close} /></Suspense>, document.body)}
    </div>
  );
}
