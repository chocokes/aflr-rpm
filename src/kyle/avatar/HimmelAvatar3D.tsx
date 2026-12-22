/**
 * HIMMEL's avatar, used everywhere he appears: his 3D model when it can be shown, otherwise a 2D
 * portrait (a still picture of the same model).
 *
 * Order of checks: 3D enabled in Settings → WebGL available → an approved model is installed →
 * download allowed (never automatically on Save-Data / mobile data) → model loads. Any failure
 * falls back to the 2D portrait and reports why, so the UI never pretends the 3D view is there.
 */
import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Box, Loader2 } from 'lucide-react';
import { useApp } from '@/state/AppState';
import { cx } from '@/lib/utils';
import type { Expression } from '@/kyle/expressions';
import { fetchAvatarManifest, isApproved, modelUrl, type AvatarManifest } from './manifest';
import { detectWebGL, downloadConsent, formatMB, isCached, isHandheld, needsDownloadConsent, networkCost, pickQuality, prefersReducedMotion, type QualityTier } from './capabilities';
import type { LoadedModel } from './loadModel';
import type { Framing } from './framing';

const HimmelCanvas = lazy(() => import('./HimmelCanvas'));

export type AvatarStatus =
  | { mode: '3d'; tier: QualityTier }
  | { mode: 'loading'; progress: number }
  | { mode: 'consent'; bytes: number }
  | { mode: '2d'; reason: string; code: 'off' | 'no-webgl' | 'no-model' | 'unapproved' | 'load-failed' | 'context-lost' | 'render-error' };

export interface HimmelAvatar3DProps {
  /** Pixel size (square), or "fill" to fill the parent. */
  size?: number | 'fill';
  framing?: Framing;
  /** Follow HIMMEL's speech (lip sync and speaking expressions). */
  bindSpeech?: boolean;
  /** Expression while silent (or always, when not bound to speech). */
  expression?: Expression;
  round?: boolean;
  className?: string;
  /** Show the "download 3D model" button when consent is needed (large views only). */
  allowConsentPrompt?: boolean;
  debugId?: string;
  onStatus?: (s: AvatarStatus) => void;
}

const REASONS: Record<Exclude<AvatarStatus, { mode: '3d' | 'loading' | 'consent' }>['code'], string> = {
  off: '3D avatar is turned off in Settings.',
  'no-webgl': 'This browser or device cannot show 3D graphics (WebGL unavailable).',
  'no-model': 'The 3D model is not installed in this version.',
  unapproved: 'The 3D model is waiting for the project owner’s approval.',
  'load-failed': 'The 3D model could not be downloaded. Check your connection and try again.',
  'context-lost': 'The device paused 3D graphics to save resources.',
  'render-error': 'The 3D view stopped because of an error.',
};

export function HimmelAvatar3D({ size = 96, framing = 'portrait', bindSpeech = false, expression, round = true, className, allowConsentPrompt = false, debugId, onStatus }: HimmelAvatar3DProps) {
  const { settings } = useApp();
  const [status, setStatusState] = useState<AvatarStatus>({ mode: 'loading', progress: 0 });
  const [manifest, setManifest] = useState<AvatarManifest | null>(null);
  const [model, setModel] = useState<LoadedModel | null>(null);
  const [drawn, setDrawn] = useState(false);
  const [active, setActive] = useState(true);
  const [tier, setTier] = useState<QualityTier>('low');
  const [attempt, setAttempt] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;

  const setStatus = useCallback((s: AvatarStatus) => { setStatusState(s); onStatusRef.current?.(s); }, []);
  const fallback = useCallback((code: Extract<AvatarStatus, { mode: '2d' }>['code']) => {
    setModel(null);
    setDrawn(false);
    setStatus({ mode: '2d', code, reason: REASONS[code] });
  }, [setStatus]);

  const load = useCallback((m: AvatarManifest) => {
    setStatus({ mode: 'loading', progress: 0 });
    // three.js and the loaders are fetched only now, never in the main bundle.
    import('./loadModel')
      .then(({ loadHimmelModel }) => loadHimmelModel(modelUrl(m), (p) => setStatus({ mode: 'loading', progress: p })))
      .then((loaded) => { setModel(loaded); })
      .catch(() => fallback('load-failed'));
  }, [fallback, setStatus]);

  useEffect(() => {
    let alive = true;
    let poll: ReturnType<typeof setInterval> | undefined;
    setDrawn(false);
    setModel(null);
    if (!settings.avatar3d) { fallback('off'); return; }
    if (!detectWebGL()) { fallback('no-webgl'); return; }
    (async () => {
      const m = await fetchAvatarManifest();
      if (!alive) return;
      if (!m) return fallback('no-model');
      if (!isApproved(m) && !settings.avatarPreviewUnapproved) return fallback('unapproved');
      setManifest(m);
      const net = networkCost();
      const handheld = isHandheld();
      setTier(pickQuality(settings.avatarQuality, { handheld, saveData: net.saveData }));
      const cached = await isCached(modelUrl(m));
      if (!alive) return;
      if (needsDownloadConsent({ net, handheld, allowMetered: !!settings.avatarAllowMetered, cached, sessionConsent: downloadConsent.get() })) {
        setStatus({ mode: 'consent', bytes: m.bytes });
        // Another view may get consent first; pick it up.
        poll = setInterval(() => { if (downloadConsent.get() && alive) { clearInterval(poll); load(m); } }, 500);
        return;
      }
      load(m);
    })();
    return () => { alive = false; if (poll) clearInterval(poll); };
  }, [settings.avatar3d, settings.avatarPreviewUnapproved, settings.avatarQuality, settings.avatarAllowMetered, attempt, fallback, load, setStatus]);

  // Only draw while visible on screen and while the app is in the foreground.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let onScreen = true;
    const update = () => setActive(onScreen && document.visibilityState === 'visible');
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; update(); }) : null;
    io?.observe(el);
    document.addEventListener('visibilitychange', update);
    return () => { io?.disconnect(); document.removeEventListener('visibilitychange', update); };
  }, []);

  const reducedMotion = prefersReducedMotion(settings.reduceMotion);
  const px = size === 'fill' ? undefined : size;
  const portrait = (px ?? 400) > 160 || size === 'fill' ? '/himmel/himmel-640.webp' : (px ?? 0) > 64 ? '/himmel/himmel-256.webp' : '/himmel/himmel-128.webp';
  const label = status.mode === '3d' ? 'HIMMEL, your AI study companion (3D avatar)' : 'HIMMEL, your AI study companion';

  return (
    <div
      ref={ref}
      role={status.mode === 'consent' ? 'group' : 'img'}
      aria-label={label}
      data-avatar-mode={status.mode}
      className={cx('relative shrink-0 overflow-hidden', round && 'himmel-disc rounded-full ring-2 ring-accent/50 shadow-[var(--shadow-glow)]', size === 'fill' && 'h-full w-full', className)}
      style={px ? { width: px, height: px } : undefined}
    >
      <img
        src={portrait}
        alt=""
        aria-hidden
        decoding="async"
        className={cx('absolute inset-0 h-full w-full transition-opacity duration-500', round ? 'object-cover' : 'object-contain', drawn ? 'opacity-0' : 'opacity-100')}
      />
      {model && (
        <div className={cx('absolute inset-0 transition-opacity duration-500', drawn ? 'opacity-100' : 'opacity-0')}>
          <RenderBoundary onError={() => fallback('render-error')}>
            <Suspense fallback={null}>
              <HimmelCanvas
                model={model}
                framing={framing}
                quality={tier}
                adaptive={(settings.avatarQuality ?? 'auto') === 'auto'}
                bindSpeech={bindSpeech}
                expression={expression}
                reducedMotion={reducedMotion}
                active={active}
                debugId={debugId && (import.meta.env.DEV || localStorage.getItem('aflr-debug-kyle') === '1') ? debugId : undefined}
                onFirstFrame={() => { setDrawn(true); setStatus({ mode: '3d', tier }); }}
                onContextLost={() => fallback('context-lost')}
                onDowngrade={(t) => { setTier(t); setStatus({ mode: '3d', tier: t }); }}
              />
            </Suspense>
          </RenderBoundary>
        </div>
      )}
      {status.mode === 'loading' && model === null && manifest && (
        <div className="absolute bottom-1 right-1 grid place-items-center rounded-full bg-black/45 p-1 text-white" aria-hidden>
          <Loader2 size={14} className="animate-spin" />
        </div>
      )}
      {status.mode === 'consent' && allowConsentPrompt && manifest && (
        <button
          type="button"
          className="absolute inset-x-2 bottom-2 flex items-center justify-center gap-1.5 rounded-xl bg-black/55 px-2 py-1.5 text-xs font-semibold text-white backdrop-blur hover:bg-black/70"
          onClick={() => { downloadConsent.set(true); load(manifest); }}
        >
          <Box size={14} /> Load 3D HIMMEL ({formatMB(manifest.bytes)})
        </button>
      )}
      {status.mode === '2d' && status.code === 'load-failed' && allowConsentPrompt && (
        <button type="button" className="absolute inset-x-2 bottom-2 rounded-xl bg-black/55 px-2 py-1.5 text-xs font-semibold text-white" onClick={() => setAttempt((a) => a + 1)}>
          Retry 3D
        </button>
      )}
    </div>
  );
}

class RenderBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: unknown) { console.warn('HIMMEL 3D view failed', err); this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}
