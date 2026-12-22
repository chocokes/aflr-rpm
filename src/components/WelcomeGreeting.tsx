import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { PlayCircle, RotateCcw, Square, Volume2, X } from 'lucide-react';
import { db, getMeta, setMeta } from '@/db/db';
import { ONBOARDING_META_KEY, type OnboardingState } from '@/components/onboarding/Onboarding';
import { HimmelAvatar3D } from '@/kyle/avatar/HimmelAvatar3D';
import { kyleSpeech } from '@/kyle/speech/controller';
import { useKyleSpeech } from '@/kyle/speech/useKyleSpeech';
import { loadLearning } from '@/lib/learning/data';
import { composeGreeting, greetingStep, type Greeting, type GreetingTopic } from '@/lib/learning/greeting';
import type { Recommendation } from '@/lib/learning/recommend';
import { useStartTask } from '@/lib/learning/tasks';
import { useApp } from '@/state/AppState';

export const GREETING_SOURCE = 'welcome';
const LAST_KEY = 'greeting.last';
/** Coming back after this long counts as opening the app again (installed apps are often never closed). */
const AWAY_MS = 3 * 3_600_000;

/* Other views show a still picture while HIMMEL is here, so there is one 3D view at a time. */
let visible = false;
const listeners = new Set<() => void>();
const setVisible = (v: boolean) => { if (v !== visible) { visible = v; listeners.forEach((l) => l()); } };
export const useGreetingVisible = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => visible);

/** Once for each time the app is opened; kept outside the component so navigation cannot repeat it. */
let greeted = false;
const quietPage = (path: string) => path.startsWith('/exams/take') || path.startsWith('/himmel');
const turnedOffForTests = () => (window as unknown as { __aflrNoGreeting?: boolean }).__aflrNoGreeting === true;

/** HIMMEL's welcome. It never waits for anything the page needs, and closes on the first navigation. */
export function WelcomeGreeting() {
  const { settings, profile } = useApp();
  const { pathname } = useLocation();
  const [greeting, setGreeting] = useState<(Greeting & { step?: Recommendation }) | null>(null);
  const [round, setRound] = useState(0);
  const latest = useRef({ settings, profile, pathname });
  latest.current = { settings, profile, pathname };

  // Back after a long time away: greet again.
  useEffect(() => {
    let hiddenAt = 0;
    const onChange = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt >= AWAY_MS) { greeted = false; setRound((r) => r + 1); }
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  useEffect(() => {
    if (greeted || turnedOffForTests()) return;
    let alive = true;
    void (async () => {
      const now = latest.current;
      const onboarding = await getMeta<OnboardingState>(ONBOARDING_META_KEY);
      if (!alive) return;
      // First launch: HIMMEL's introduction is the welcome. An exam or an open chat is not interrupted.
      if (now.settings.greetingEnabled === false || !onboarding?.introCompletedAt || !onboarding.tourCompletedAt || quietPage(now.pathname)) { greeted = true; return; }
      const data = await loadLearning();
      const last = await getMeta<GreetingTopic>(LAST_KEY);
      if (!alive || quietPage(latest.current.pathname)) return;
      greeted = true;
      const g = composeGreeting({ data, profile: now.profile, settings: now.settings, last });
      setGreeting({ ...g, step: greetingStep(data) });
      void setMeta(LAST_KEY, g.topic).catch(() => undefined);
    })().catch((e) => { greeted = true; console.warn('No greeting this time', e); });
    return () => { alive = false; };
  }, [round]);

  const close = useCallback(() => {
    if (kyleSpeech.getSnapshot().sourceId === GREETING_SOURCE) kyleSpeech.stop();
    setGreeting(null);
  }, []);
  const openedOn = useRef(pathname);
  useEffect(() => { if (greeting) openedOn.current = latest.current.pathname; }, [greeting]);
  useEffect(() => { if (pathname !== openedOn.current) { openedOn.current = pathname; close(); } }, [pathname, close]);
  useEffect(() => { window.addEventListener('aflr:onboarding', close); return () => window.removeEventListener('aflr:onboarding', close); }, [close]);
  useEffect(() => { setVisible(!!greeting); return () => setVisible(false); }, [greeting]);

  if (!greeting) return null;
  return <GreetingCard key={greeting.text} greeting={greeting} onClose={close} />;
}

/** Speaks the text in HIMMEL's voice. Resolves to false when the browser did not let it start. */
function speakGreeting(text: string, volume: number, autoplay: boolean): void {
  kyleSpeech.load(text, { sourceId: GREETING_SOURCE, intent: 'greeting', idleExpression: 'friendly', volume, autoplay });
}

function GreetingCard({ greeting, onClose }: { greeting: Greeting & { step?: Recommendation }; onClose: () => void }) {
  const { settings } = useApp();
  const { start, starting } = useStartTask();
  const snap = useKyleSpeech();
  const mine = snap.sourceId === GREETING_SOURCE;
  const active = mine && ['speaking', 'preparing', 'resuming'].includes(snap.state);
  const canSpeak = settings.voiceEnabled && settings.greetingVoice !== false;
  const [blocked, setBlocked] = useState(false);
  const heard = useRef(false);
  const volume = settings.greetingVolume ?? 0.9;

  // Try once. Browsers may refuse sound before the first tap: then the text stays and a button offers the voice.
  useEffect(() => {
    if (!canSpeak) return;
    // The voice list and settings reach the speech controller just after the app opens.
    const begin = setTimeout(() => { if (!heard.current) speakGreeting(greeting.text, volume, true); }, 400);
    const giveUp = setTimeout(() => {
      const s = kyleSpeech.getSnapshot();
      if (s.sourceId === GREETING_SOURCE && !heard.current) { kyleSpeech.stop(); setBlocked(true); }
    }, settings.voiceSource === 'cloud' ? 9000 : 3500);
    return () => { clearTimeout(begin); clearTimeout(giveUp); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!mine) return;
    if (snap.state === 'speaking') { heard.current = true; setBlocked(false); }
    if (snap.state === 'error' && !heard.current) setBlocked(true);
  }, [mine, snap.state]);

  const play = () => { setBlocked(false); heard.current = true; speakGreeting(greeting.text, volume, true); };
  return (
    <section className="glass mb-4 p-4" aria-label="Welcome from HIMMEL" data-testid="welcome-greeting" data-topic={greeting.topic}>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-3 sm:gap-x-4">
        <HimmelAvatar3D size={76} bindSpeech expression="friendly" debugId="greeting" />
        <div className="min-w-0">
          <p className="text-[0.95rem] font-medium leading-relaxed sm:text-base" data-testid="greeting-text" lang={greeting.language === 'fil' ? 'fil' : undefined}>{greeting.text}</p>
          {blocked && <p className="mt-1 text-xs text-muted" role="status">Your browser waits for a tap before HIMMEL can speak.</p>}
        </div>
        <button className="btn btn-sm btn-ghost btn-icon -mr-2 -mt-2 shrink-0" aria-label="Close the welcome" onClick={onClose}><X size={18} /></button>
        <div className="col-span-full flex flex-wrap gap-2 sm:col-span-2 sm:col-start-2">
            {canSpeak && (active
              ? <button className="btn btn-sm" onClick={() => kyleSpeech.stop()}><Square size={14} /> Stop</button>
              : <button className={blocked ? 'btn btn-sm btn-primary' : 'btn btn-sm'} onClick={play}>{blocked ? <><Volume2 size={15} /> Enable sound</> : <><RotateCcw size={14} /> Replay</>}</button>)}
            {greeting.step && <button className="btn btn-sm btn-wrap" disabled={starting} onClick={() => start(greeting.step!.task)}><PlayCircle size={15} className="shrink-0" /> {greeting.step.title}</button>}
        </div>
      </div>
    </section>
  );
}

/** Settings → Preview: exactly what HIMMEL would say now with the chosen options. */
export async function previewGreeting(volume: number, aloud: boolean): Promise<Greeting> {
  const [settings, profile, data] = await Promise.all([db.settings.get('app'), db.profile.get('me'), loadLearning()]);
  const g = composeGreeting({ data, profile: profile!, settings: settings!, seed: Date.now() });
  if (aloud) speakGreeting(g.text, volume, true);
  return g;
}
