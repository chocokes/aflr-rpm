import { Suspense, useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { BrowserRouter, matchPath, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppStateProvider, useApp } from '@/state/AppState';
import { AppShell } from '@/components/layout/AppShell';
import { Spinner, ToastProvider, useToast } from '@/components/ui';
import { PwaUpdatePrompt } from '@/components/PwaUpdatePrompt';
import { Onboarding } from '@/components/onboarding/Onboarding';
import { BackupReminder } from '@/components/BackupReminder';
import { useStudyTimer } from '@/lib/studyTimer';
import { useReminders } from '@/lib/planner';
import { useLearningSync } from '@/lib/learning/sync';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { WelcomeGreeting } from '@/components/WelcomeGreeting';
import { LaunchScreen } from '@/launch/LaunchScreen';
import { isRestoring, startFinished } from '@/launch/startKind';
import { lazyPage } from '@/lib/lazyPage';
import { BrowserGate } from '@/browser/BrowserGate';
import { useStorageProtection } from '@/lib/useStorageProtection';

const PAGES = {
  '/': lazyPage(() => import('@/pages/Dashboard')),
  '/subjects': lazyPage(() => import('@/pages/Subjects')),
  '/subjects/:subjectId': lazyPage(() => import('@/pages/SubjectDetail')),
  '/lessons/:lessonId': lazyPage(() => import('@/pages/LessonView')),
  '/exams': lazyPage(() => import('@/pages/exams/ExamHome')),
  '/exams/take/:attemptId': lazyPage(() => import('@/pages/exams/ExamTake')),
  '/exams/results/:attemptId': lazyPage(() => import('@/pages/exams/ExamResults')),
  '/flashcards': lazyPage(() => import('@/pages/Flashcards')),
  '/himmel': lazyPage(() => import('@/pages/Kyle')),
  '/weakness': lazyPage(() => import('@/pages/Weakness')),
  '/analytics': lazyPage(() => import('@/pages/Analytics')),
  '/achievements': lazyPage(() => import('@/pages/Achievements')),
  '/planner': lazyPage(() => import('@/pages/Planner')),
  '/notes': lazyPage(() => import('@/pages/Notes')),
  '/import': lazyPage(() => import('@/pages/Import')),
  '/reports': lazyPage(() => import('@/pages/Reports')),
  '/review': lazyPage(() => import('@/pages/Review')),
  '/settings': lazyPage(() => import('@/pages/Settings')),
  '/help': lazyPage(() => import('@/pages/Help')),
  '*': lazyPage(() => import('@/pages/NotFound')),
};
const routes = Object.entries(PAGES).map(([path, { Page }]) => <Route key={path} path={path} element={<Page />} />);

/** Fetches the code of the page at this address, so that it is there as soon as the app is ready. */
function preloadPage(pathname: string): Promise<unknown> {
  const page = Object.entries(PAGES).find(([path]) => matchPath(path, pathname))?.[1];
  return page ? page.preload().catch(() => undefined) : Promise.resolve(); // a failure is reported when the page renders
}
/** Only after a refresh: when the app is opened, the page would render just as the launch screen's book starts to open, and make it stutter. */
const firstPage = isRestoring() ? preloadPage(window.location.pathname) : undefined;
/** After a refresh the app waits this long at most for the page's own code, rather than showing the page empty first. */
const PAGE_WAIT_MS = 1000;

/** The tutor's page moved from /kyle to /himmel; old links, bookmarks and shortcuts still work. */
function LegacyTutorRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={`/himmel${search}${hash}`} replace />;
}

function PageFallback() {
  return <div className="flex items-center gap-2 p-6 text-sm text-muted"><Spinner /> Loading…</div>;
}

/** True straight away when the app is opened (the launch screen covers it); after a refresh, once the page's code is here. */
function useFirstPage(): boolean {
  const [here, setHere] = useState(() => !firstPage || startFinished());
  useEffect(() => {
    if (here) return;
    const done = () => setHere(true);
    void firstPage?.then(done);
    const t = window.setTimeout(done, PAGE_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [here]);
  return here;
}

function Shell() {
  const { ready: booted, settings } = useApp();
  const pageReady = useFirstPage();
  const ready = booted && pageReady;
  const toast = useToast();
  // True once the launch screen starts fading into the app (after a refresh: as soon as it is ready).
  const [opened, setOpened] = useState(startFinished);
  const onOpen = useCallback(() => setOpened(true), []);
  useStudyTimer();
  useReminders(ready && settings.notifications, toast);
  useLearningSync(opened);
  useStorageProtection(opened);
  return (
    <MotionConfig reducedMotion={settings.reduceMotion ? 'always' : 'user'}>
      {/* The app renders under the launch screen as soon as it is ready, so the launch screen can
          fade straight into it. */}
      {ready && <ErrorBoundary><ReadyApp opened={opened} /></ErrorBoundary>}
      <LaunchScreen ready={ready} onOpen={onOpen} />
    </MotionConfig>
  );
}

/** opened: the launch screen has started to fade; only then may the introduction and prompts appear (and speak). */
function ReadyApp({ opened }: { opened: boolean }) {
  const { pathname } = useLocation();
  return (
    <>
      <AppShell>
        {opened && <WelcomeGreeting />}
        {opened && <BackupReminder />}
        <ErrorBoundary resetKey={pathname}>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            {routes}
            <Route path="/kyle" element={<LegacyTutorRedirect />} />
          </Routes>
        </Suspense>
        </ErrorBoundary>
      </AppShell>
      {opened && <Onboarding />}
      {/* Not delayed: it also registers the service worker for offline use. */}
      <PwaUpdatePrompt />
    </>
  );
}

export function App() {
  return (
    // First of all: outside Chrome and Safari, the recommendation. Nothing below starts before it is answered.
    <BrowserGate>
      <AppStateProvider>
        <ToastProvider>
          <BrowserRouter>
            <Shell />
          </BrowserRouter>
        </ToastProvider>
      </AppStateProvider>
    </BrowserGate>
  );
}
