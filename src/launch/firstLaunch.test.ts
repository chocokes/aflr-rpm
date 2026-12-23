import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, getMeta, LAUNCH_META_KEY, setMeta } from '@/db/db';
import { markFirstLaunchComplete, readLaunchState, type LaunchRecord } from './firstLaunch';
import { ONBOARDING_META_KEY } from '@/components/onboarding/Onboarding';

beforeEach(async () => {
  await db.open();
  await db.meta.clear();
});
afterEach(() => vi.restoreAllMocks());

describe('first-launch record', () => {
  it('a brand-new device is a first launch until it completes', async () => {
    expect(await readLaunchState()).toBe('new');
    // Started, not finished: every later read says so.
    expect(await readLaunchState()).toBe('unfinished');
    expect(await readLaunchState()).toBe('unfinished');
    const rec = await getMeta<LaunchRecord>(LAUNCH_META_KEY);
    expect(rec?.hasCompletedFirstLaunch).toBe(false);
    expect(rec?.firstSeenAt).toBeTruthy();
  });

  it('after the first launch completes, every later launch is a later launch', async () => {
    expect(await readLaunchState()).toBe('new');
    await markFirstLaunchComplete();
    expect(await readLaunchState()).toBe('completed');
    expect(await readLaunchState()).toBe('completed');
    const rec = await getMeta<LaunchRecord>(LAUNCH_META_KEY);
    expect(rec).toMatchObject({ hasCompletedFirstLaunch: true });
    expect(rec?.completedAt).toBeTruthy();
  });

  it('an app set up before this record existed is not treated as new', async () => {
    await setMeta('contentVersion', '2026.12.1');
    expect(await readLaunchState()).toBe('completed');
    expect(await getMeta<LaunchRecord>(LAUNCH_META_KEY)).toMatchObject({ hasCompletedFirstLaunch: true, inferredFromExistingSetup: true });
  });

  it('a first launch that installed the study materials but did not finish is still a first launch', async () => {
    expect(await readLaunchState()).toBe('new');
    await setMeta('contentVersion', '2026.12.1');
    expect(await readLaunchState()).toBe('unfinished');
  });

  it('is separate from HIMMEL\'s introduction record', async () => {
    await readLaunchState();
    await markFirstLaunchComplete();
    expect(LAUNCH_META_KEY).not.toBe(ONBOARDING_META_KEY);
    expect(await getMeta(ONBOARDING_META_KEY)).toBeUndefined();
    // And finishing the introduction does not touch the launch record.
    await db.meta.clear();
    await setMeta(ONBOARDING_META_KEY, { introCompletedAt: new Date().toISOString() });
    expect(await readLaunchState()).toBe('new');
  });

  it('clearing the app\'s data brings the first-launch welcome back', async () => {
    await readLaunchState();
    await markFirstLaunchComplete();
    expect(await readLaunchState()).toBe('completed');
    await db.meta.clear();
    expect(await readLaunchState()).toBe('new');
  });

  it('never throws on a storage error: the shorter launch screen is used', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(db.meta, 'get').mockRejectedValue(new Error('QuotaExceededError'));
    expect(await readLaunchState()).toBe('completed');
    vi.spyOn(db.meta, 'put').mockRejectedValue(new Error('QuotaExceededError'));
    await expect(markFirstLaunchComplete()).resolves.toBeUndefined();
  });
});
