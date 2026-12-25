import { afterEach, describe, expect, it, vi } from 'vitest';
import { isQuotaError, keepStorage } from './storage';

afterEach(() => vi.unstubAllGlobals());
const CHROME = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0';

describe('keeping the study records', () => {
  it('asks only when they are not already kept, and reports the browser’s real answer', async () => {
    const storage = { persisted: vi.fn().mockResolvedValue(false), persist: vi.fn().mockResolvedValue(false) };
    vi.stubGlobal('navigator', { storage, userAgent: CHROME });
    expect(await keepStorage()).toBe(false);
    expect(storage.persist).toHaveBeenCalledTimes(1);
    storage.persisted.mockResolvedValue(true);
    expect(await keepStorage()).toBe(true);
    expect(storage.persist).toHaveBeenCalledTimes(1);
  });
  it('Firefox asks the user a question, so it is left to the button in Settings', async () => {
    const storage = { persisted: vi.fn().mockResolvedValue(false), persist: vi.fn() };
    vi.stubGlobal('navigator', { storage, userAgent: FIREFOX });
    expect(await keepStorage()).toBe(false);
    expect(storage.persist).not.toHaveBeenCalled();
  });
  it('a browser without storage controls is no problem', async () => {
    vi.stubGlobal('navigator', { userAgent: CHROME });
    expect(await keepStorage()).toBe(false);
  });
});

describe('full storage', () => {
  it('is recognised however the database wraps it', () => {
    expect(isQuotaError(Object.assign(new Error('full'), { name: 'QuotaExceededError' }))).toBe(true);
    expect(isQuotaError({ name: 'AbortError', message: 'Transaction aborted', inner: { name: 'QuotaExceededError' } })).toBe(true);
    expect(isQuotaError({ name: 'AbortError', message: 'QuotaExceededError: Encountered full disk' })).toBe(true);
    expect(isQuotaError(new Error('network'))).toBe(false);
    expect(isQuotaError(undefined)).toBe(false);
    expect(isQuotaError('text')).toBe(false);
  });
});
