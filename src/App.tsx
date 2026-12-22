import { lazy, Suspense, useCallback, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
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
const Achievements = lazy(() => import('@/pages/Achievements'));
const Analytics = lazy(() => import('@/pages/Analytics'));
const Planner = lazy(() => import('@/pages/Planner'));
const Notes = lazy(() => import('@/pages/Notes'));
const ImportPage = lazy(() => import('@/pages/Import'));
const Reports = lazy(() => import('@/pages/Reports'));
const Review = lazy(() => import('@/pages/Review'));
const SettingsPage = lazy(() => import('@/pages/Settings'));
const Help = lazy(() => import('@/pages/Help'));
const NotFound = lazy(() => import('@/pages/NotFound'));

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
  // True once the launch screen starts fading into the app.
  const [opened, setOpened] = useState(false);
  const onOpen = useCallback(() => setOpened(true), []);
  useStudyTimer();
  useReminders(ready && settings.notifications, toast);
  useLearningSync(opened);
  return (
    <MotionConfig reducedMotion={settings.reduceMotion ? 'always' : 'user'}>
      {/* The app renders under the launch screen as soon as it is ready, so the launch screen can
          fade straight into it. */}
      {ready && <ErrorBoundary><ReadyApp opened={opened} /></ErrorBoundary>}
      <LaunchScreen onOpen={onOpen} />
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
            <Route path="/achievements" element={<Achievements />} />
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
    <AppStateProvider>
      <ToastProvider>
        <BrowserRouter>
          <Shell />
        </BrowserRouter>
      </ToastProvider>
    </AppStateProvider>
  );
}
