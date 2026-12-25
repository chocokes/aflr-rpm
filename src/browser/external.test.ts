// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detect } from './detect';
import { chromeIntentUrl, copyText, externalLink, FALLBACK_HASH, subjectsUrl } from './external';
import { manualSteps } from './guide';

const LIVE = { origin: 'https://aflr-rpm.netlify.app', href: 'https://aflr-rpm.netlify.app/subjects?from=fb#x' };
const FB_ANDROID = detect({ ua: 'Mozilla/5.0 (Linux; Android 14; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/470;]' });
const FB_IPHONE = detect({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470]' });
const EDGE = detect({ ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0' });

afterEach(() => vi.unstubAllGlobals());

describe('opening the real browser', () => {
  it('Android: Google’s documented intent link, to exactly the Subjects page', () => {
    expect(subjectsUrl(LIVE.origin)).toBe('https://aflr-rpm.netlify.app/subjects');
    const link = externalLink(FB_ANDROID, LIVE)!;
    expect(link).toBe('intent://aflr-rpm.netlify.app/subjects#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=https%3A%2F%2Faflr-rpm.netlify.app%2Fsubjects%3Ffrom%3Dfb%23open-in-browser;end');
    // What Android reads from it (Intent.parseUri): scheme + the part before "#Intent;".
    const [, path, params] = /^intent:\/\/(.+?)#Intent;(.+);end$/.exec(link)!;
    const fields = Object.fromEntries(params.split(';').map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)]));
    expect(`${fields.scheme}://${path}`).toBe('https://aflr-rpm.netlify.app/subjects');
    expect(fields.package).toBe('com.android.chrome');
    // The fallback is the page the user is already on; only the part after # differs, so it does not reload.
    expect(decodeURIComponent(fields['S.browser_fallback_url'])).toBe(LIVE.href.replace(/#.*/, '') + FALLBACK_HASH);
  });
  it('iPhone, iPad and computers: no link is tried, because none is documented', () => {
    expect(externalLink(FB_IPHONE, LIVE)).toBeNull();
    expect(externalLink(EDGE, LIVE)).toBeNull();
  });
  it('keeps the port and scheme of a local copy', () => {
    expect(chromeIntentUrl('http://localhost:4173/subjects', 'http://localhost:4173/')).toContain('intent://localhost:4173/subjects#Intent;scheme=http;');
  });
});

describe('manual steps', () => {
  it('fit the device and the app', () => {
    expect(manualSteps(FB_ANDROID).join(' ')).toMatch(/Facebook window.*external browser.*Google Chrome/s);
    expect(manualSteps(FB_IPHONE).join(' ')).toMatch(/Facebook window.*Open in Safari.*Paste and Go/s);
    expect(manualSteps(FB_IPHONE).join(' ')).not.toMatch(/Play Store|Google Chrome/);
    expect(manualSteps(EDGE).join(' ')).toMatch(/Google Chrome on this computer.*Ctrl \+ V/s);
  });
});

describe('copying the link', () => {
  it('reports what really happened', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    expect(await copyText('x')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('x');
    writeText.mockRejectedValue(new Error('NotAllowedError'));
    document.execCommand = vi.fn().mockReturnValue(false);
    expect(await copyText('x')).toBe(false);
    document.execCommand = vi.fn().mockReturnValue(true);
    expect(await copyText('x')).toBe(true);
    expect(document.querySelector('textarea')).toBeNull();
  });
});
