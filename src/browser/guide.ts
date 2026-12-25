import type { BrowserInfo } from './detect';

/** How to open the page in Chrome or Safari by hand, for the browser the user is really in. */
export function manualSteps(info: BrowserInfo): string[] {
  const { platform, device, inApp, kind, name } = info;
  if (platform === 'android') {
    if (inApp) {
      return [
        `Tap the menu (⋮ or ⋯) in the corner of this ${kind === 'embedded' ? '' : `${name} `}window.`,
        'Choose “Open in Chrome”, “Open in external browser” or “Open in browser”. The words depend on the app and its version.',
        'No such choice, or a different browser opened? Tap Copy link below, open Google Chrome, press and hold the address bar, then tap Paste.',
      ];
    }
    return ['Tap Copy link below.', 'Open Google Chrome. If it is not on your phone or tablet, get it from the Play Store.', 'Press and hold the address bar, tap Paste, then Go.'];
  }
  if (platform === 'ios') {
    if (inApp) {
      return [
        `Tap the menu (⋯) or the Share or compass button at the edge of this ${kind === 'embedded' ? '' : `${name} `}window.`,
        'Choose “Open in Safari”, “Open in external browser” or “Open in browser”. The words depend on the app and its version.',
        'No such choice? Tap Copy link below, open Safari, press and hold the address bar, then tap Paste and Go.',
      ];
    }
    return ['Tap Copy link below.', `Open Safari on your ${device === 'ipad' ? 'iPad' : 'iPhone'}.`, 'Press and hold the address bar, then tap Paste and Go.'];
  }
  return [
    'Click Copy link below.',
    `Open ${device === 'mac' ? 'Safari or Google Chrome' : 'Google Chrome'} on this computer.`,
    `Click the address bar, paste the link (${device === 'mac' ? '⌘ V' : 'Ctrl + V'}) and press Enter.`,
  ];
}
