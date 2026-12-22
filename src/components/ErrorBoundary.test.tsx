// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary, isCodeLoadError, reloadForNewCode } from './ErrorBoundary';

const Broken = ({ message }: { message: string }): never => { throw new Error(message); };

describe('ErrorBoundary', () => {
  beforeEach(() => { sessionStorage.clear(); vi.spyOn(console, 'error').mockImplementation(() => undefined); });
  afterEach(() => vi.restoreAllMocks());

  it('shows a message with a way out instead of a blank page, and clears it on another page', () => {
    const { rerender } = render(<ErrorBoundary resetKey="/reports"><Broken message="no title" /></ErrorBoundary>);
    expect(screen.getByRole('alert').textContent).toContain('Your study records are still saved on this device.');
    expect(screen.getByRole('alert').textContent).toContain('no title');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to dashboard' })).toBeTruthy();
    rerender(<ErrorBoundary resetKey="/notes"><p>Notes</p></ErrorBoundary>);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Notes')).toBeTruthy();
  });

  it('knows code that could not be loaded in Chrome, Safari and Firefox', () => {
    for (const m of ['Failed to fetch dynamically imported module: https://x/a.js', 'Importing a module script failed.', 'error loading dynamically imported module: https://x/a.js', 'Unable to preload CSS for /assets/a.css']) expect(isCodeLoadError(new Error(m)), m).toBe(true);
    expect(isCodeLoadError(new TypeError("Cannot read properties of undefined (reading 'title')"))).toBe(false);
  });

  it('reloads for new code once, not in a loop', () => {
    const reload = vi.fn();
    expect(reloadForNewCode(1_000_000, reload)).toBe(true);
    expect(reloadForNewCode(1_010_000, reload)).toBe(false);
    expect(reloadForNewCode(1_100_000, reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
