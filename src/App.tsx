import { lazy, Suspense, useState } from 'react';
import { AnimatePresence, MotionConfig, motion, useIsPresent } from 'framer-motion';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppStateProvider, useApp } from '@/state/AppState';
import { AppShell } from '@/components/layout/AppShell';
import { Spinner, ToastProvider, useToast } from '@/components/ui';
import { PwaUpdatePrompt } from '@/components/PwaUpdatePrompt';
import { Onboarding } from '@/components/onboarding/Onboarding';
import { BackupReminder } from '@/components/BackupReminder';
import { useStudyTimer } from '@/lib/studyTimer';
import { useReminders } from '@/lib/planner';

const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Subjects = lazy(() => import('@/pages/Subjects'));
const SubjectDetail = lazy(() => import('@/pages/SubjectDetail'));
const LessonView = lazy(() => import('@/pages/LessonView'));
const ExamHome = lazy(() => import('@/pages/exams/ExamHome'));
const ExamTake = lazy(() => import('@/pages/exams/ExamTake'));
const ExamResults = lazy(() => import('@/pages/exams/ExamResults'));
const Flashcards = lazy(() => import('@/pages/Flashcards'));
const Himmel = lazy(() => import('@/pages/Kyle'));
const Weakness = lazy(() => import('@/pages/Weakness'));
const Analytics = lazy(() => import('@/pages/Analytics'));
const Planner = lazy(() => import('@/pages/Planner'));
const Notes = lazy(() => import('@/pages/Notes'));
const ImportPage = lazy(() => import('@/pages/Import'));
const Reports = lazy(() => import('@/pages/Reports'));
const Review = lazy(() => import('@/pages/Review'));
const SettingsPage = lazy(() => import('@/pages/Settings'));
const Help = lazy(() => import('@/pages/Help'));
const NotFound = lazy(() => import('@/pages/NotFound'));

/**
 * Launch screen: the official app icon over deep navy, with progress that follows the real
 * start-up work (database, study materials). It disappears the moment the app is ready.
 * index.html shows the same screen before this code loads; the entrance animation continues
 * from where that static copy got to instead of restarting.
 */
function BootScreen() {
  const { bootError, bootProgress, retryBoot } = useApp();
  const isPresent = useIsPresent();
  // performance.now() ≈ time since the static launch screen first painted.
  const [elapsed] = useState(() => Math.round(performance.now()));
  const pct = Math.round(bootProgress.value * 100);
  return (
    <motion.div
      className="aflr-splash"
      data-testid="splash"
      style={{ pointerEvents: isPresent ? 'auto' : 'none' }}
      initial={false}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
    >
      <div className="aflr-splash__mark">
        <div className="aflr-splash__glow" style={{ animationDelay: `-${elapsed}ms` }} />
        <img
          className="aflr-splash__logo"
          style={{ animationDelay: `-${elapsed}ms` }}
          src="/icons/icon-384.png"
          srcSet="/icons/icon-192.png 192w, /icons/icon-384.png 384w, /icons/icon-512.png 512w"
          sizes="(max-width: 456px) 46vw, 210px"
          width={210}
          height={210}
          alt="AFLR RPm — Study Smarter. Achieve Higher."
        />
      </div>
      {bootError ? (
        <>
          <p className="aflr-splash__error" role="alert">We couldn't finish setting up: {bootError}</p>
          <p className="aflr-splash__note">The first launch needs an internet connection to download the study materials. After that, AFLR RPm works offline.</p>
          <button type="button" className="aflr-splash__retry" onClick={retryBoot}>Try again</button>
        </>
      ) : (
        <>
          <div className="aflr-splash__progress" role="progressbar" aria-label="Loading AFLR RPm" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <div className="aflr-splash__bar" style={{ width: `${pct}%` }} />
          </div>
          <p className="aflr-splash__label" role="status">{bootProgress.label}</p>
        </>
      )}
    </motion.div>
  );
}

/** The tutor's page moved from /kyle to /himmel; old links, bookmarks and shortcuts still work. */
function LegacyTutorRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={`/himmel${search}${hash}`} replace />;
}

function PageFallback() {
  return <div className="flex items-center gap-2 p-6 text-sm text-muted"><Spinner /> Loading…</div>;
}

function Shell() {
  const { ready, settings } = useApp();
  const toast = useToast();
  useStudyTimer();
  useReminders(ready && settings.notifications, toast);
  return (
    <MotionConfig reducedMotion={settings.reduceMotion ? 'always' : 'user'}>
      {ready && <ReadyApp />}
      <AnimatePresence>{!ready && <BootScreen key="boot" />}</AnimatePresence>
    </MotionConfig>
  );
}

function ReadyApp() {
  return (
    <>
      <AppShell>
        <BackupReminder />
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/subjects" element={<Subjects />} />
            <Route path="/subjects/:subjectId" element={<SubjectDetail />} />
            <Route path="/lessons/:lessonId" element={<LessonView />} />
            <Route path="/exams" element={<ExamHome />} />
            <Route path="/exams/take/:attemptId" element={<ExamTake />} />
            <Route path="/exams/results/:attemptId" element={<ExamResults />} />
            <Route path="/flashcards" element={<Flashcards />} />
            <Route path="/himmel" element={<Himmel />} />
            <Route path="/kyle" element={<LegacyTutorRedirect />} />
            <Route path="/weakness" element={<Weakness />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/planner" element={<Planner />} />
            <Route path="/notes" element={<Notes />} />
            <Route path="/import" element={<ImportPage />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/review" element={<Review />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/help" element={<Help />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </AppShell>
      <Onboarding />
      <PwaUpdatePrompt />
    </>
  );
}

export function App() {
  return (
    <AppStateProvider>
      <ToastProvider>
        <BrowserRouter>
          <Shell />
        </BrowserRouter>
      </ToastProvider>
    </AppStateProvider>
  );
}
