/**
 * The waving 3D HIMMEL for the launch screen (loaded on demand; three.js is never in the main
 * bundle). Uses the same approved model and the same download rules as the avatar elsewhere:
 * it loads only if the model is already on the device, or the connection is not metered and the
 * device is not a phone or tablet. Otherwise nothing happens and the portrait stays.
 *
 * Chibi-inspired: the head is drawn a little larger than modelled, and he waves every few
 * seconds and blinks. If the first frame is not ready shortly before the launch screen leaves,
 * the portrait stays rather than swapping at the last moment.
 */
import { useEffect, useState } from 'react';
import { useApp } from '@/state/AppState';
import KyleCanvas from '@/kyle/avatar/KyleCanvas';
import { loadKyleModel, type LoadedModel } from '@/kyle/avatar/loadModel';
import { fetchAvatarManifest, isApproved, modelUrl } from '@/kyle/avatar/manifest';
import { downloadConsent, isCached, isHandheld, needsDownloadConsent, networkCost, pickQuality, type QualityTier } from '@/kyle/avatar/capabilities';

/** Head size for the launch screen's cute look. He also waves within a second of appearing, then
 *  every 4.2 s, and blinks once the crossfade from the portrait is done (then at his usual pace). */
const CHIBI_HEAD = 1.22;

export default function LaunchHimmel3D({ deadline, onShown, onLost }: { deadline: number; onShown: () => void; onLost: () => void }) {
  const { settings } = useApp();
  const [model, setModel] = useState<LoadedModel | null>(null);
  const [tier, setTier] = useState<QualityTier>('low');
  const [dropped, setDropped] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const m = await fetchAvatarManifest();
      if (!alive || !m || (!isApproved(m) && !settings.avatarPreviewUnapproved)) return;
      const net = networkCost();
      const handheld = isHandheld();
      const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
      if (memory !== undefined && memory < 2) return;
      const cached = await isCached(modelUrl(m));
      if (!alive) return;
      if (needsDownloadConsent({ net, handheld, allowMetered: !!settings.avatarAllowMetered, cached, sessionConsent: downloadConsent.get() })) return;
      setTier(pickQuality(settings.avatarQuality, { handheld, saveData: net.saveData }));
      const loaded = await loadKyleModel(modelUrl(m));
      if (alive && performance.now() < deadline) setModel(loaded);
    })().catch(() => { /* the portrait stays */ });
    return () => { alive = false; };
    // Decided once, when the launch screen asks for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!model || dropped) return null;
  const debug = localStorage.getItem('aflr-debug-kyle') === '1' || import.meta.env.DEV;
  return (
    <KyleCanvas
      model={model}
      framing="launch"
      quality={tier}
      adaptive={(settings.avatarQuality ?? 'auto') === 'auto'}
      bindSpeech={false}
      expression="friendly"
      reducedMotion={false}
      active
      greetEvery={4.2}
      headScale={CHIBI_HEAD}
      firstBlinkAt={1.1}
      debugId={debug ? 'launch' : undefined}
      onFirstFrame={() => { if (performance.now() < deadline) onShown(); else setDropped(true); }}
      onContextLost={() => { setDropped(true); onLost(); }}
    />
  );
}
