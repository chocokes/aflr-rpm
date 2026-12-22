import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

const RELOAD_KEY = 'aflr-reloaded-for-code';
/** A page's code could not be loaded: a new version replaced the files, or the connection dropped. */
export const isCodeLoadError = (e: unknown) => /dynamically imported module|importing a module script failed|unable to preload css|loading (css )?chunk/i.test(e instanceof Error ? e.message : String(e));

/** Reloads once to pick up the new version's files; false when that was already tried a moment ago. */
export function reloadForNewCode(now = Date.now(), reload = () => location.reload()): boolean {
  if (!navigator.onLine) return false;
  try {
    if (now - Number(sessionStorage.getItem(RELOAD_KEY) ?? 0) < 60_000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(now));
  } catch { return false; }
  reload();
  return true;
}

/**
 * Keeps one broken page from blanking the whole app: the navigation stays, the message says what
 * happened, and the saved study records are untouched. `resetKey` (the address) clears the error
 * when another page is opened.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: unknown; key?: string }> {
  state: { error: unknown; key?: string } = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: unknown) { return { error: error ?? new Error('Unknown error') }; }
  static getDerivedStateFromProps(props: { resetKey?: string }, state: { error: unknown; key?: string }) {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null;
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('This page could not be shown.', error, info.componentStack);
    if (isCodeLoadError(error)) reloadForNewCode();
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const code = isCodeLoadError(error);
    return (
      <section className="glass mx-auto my-6 flex max-w-xl flex-col items-center gap-3 p-6 text-center" role="alert" data-testid="page-error">
        <h1 className="text-xl font-bold">{code ? 'This page could not be loaded' : 'Something went wrong on this page'}</h1>
        <p className="text-sm text-muted">
          {code
            ? navigator.onLine ? 'A new version may have just been published, or the connection dropped. Reload to try again.' : 'You are offline and this page has not been saved on this device yet. Connect to the internet, then reload.'
            : 'Your study records are still saved on this device. Reload the page. If it happens again, open Settings and download a backup.'}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <button className="btn btn-primary" onClick={() => location.reload()}><RefreshCw size={16} aria-hidden /> Reload</button>
          <a className="btn" href="/">Back to dashboard</a>
          {!code && <a className="btn" href="/settings#backup">Backup settings</a>}
        </div>
        {!code && <p className="break-words text-xs text-muted">Details: {error instanceof Error ? error.message : String(error)}</p>}
      </section>
    );
  }
}
