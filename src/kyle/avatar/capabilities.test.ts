import { describe, expect, it } from 'vitest';
import { needsDownloadConsent } from './capabilities';

const base = { net: { saveData: false, metered: 'no' as const }, handheld: false, allowMetered: false, cached: false, sessionConsent: false };

describe('needsDownloadConsent', () => {
  it('downloads automatically on Wi-Fi/desktop', () => {
    expect(needsDownloadConsent(base)).toBe(false);
    expect(needsDownloadConsent({ ...base, net: { saveData: false, metered: 'unknown' } })).toBe(false);
  });
  it('asks on mobile data, Save-Data, or an unknown connection on a phone/tablet', () => {
    expect(needsDownloadConsent({ ...base, net: { saveData: false, metered: 'yes' } })).toBe(true);
    expect(needsDownloadConsent({ ...base, net: { saveData: true, metered: 'no' } })).toBe(true);
    expect(needsDownloadConsent({ ...base, handheld: true, net: { saveData: false, metered: 'unknown' } })).toBe(true);
  });
  it('never asks again once cached or consented', () => {
    expect(needsDownloadConsent({ ...base, net: { saveData: true, metered: 'yes' }, cached: true })).toBe(false);
    expect(needsDownloadConsent({ ...base, net: { saveData: false, metered: 'yes' }, sessionConsent: true })).toBe(false);
  });
  it('the "allow on mobile data" setting does not override Save-Data', () => {
    expect(needsDownloadConsent({ ...base, net: { saveData: false, metered: 'yes' }, allowMetered: true })).toBe(false);
    expect(needsDownloadConsent({ ...base, net: { saveData: true, metered: 'yes' }, allowMetered: true })).toBe(true);
  });
});
