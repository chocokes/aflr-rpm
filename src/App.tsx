import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AppStateProvider, useApp } from '@/state/AppState';
import { AppShell } from '@/components/layout/AppShell';
import { KyleAvatar, Spinner, ToastProvider, useToast } from '@/components/ui';
import { PwaUpdatePrompt } from '@/components/PwaUpdatePrompt';
import { Onboarding } from '@/components/onboarding/Onboarding';
import { BackupReminder } from '@/components/BackupReminder';
import { useStudyTimer } from '@/lib/studyTimer';
import { useReminders } from '@/lib/planner';
import { APP } from '@/db/defaults';

const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Subjects = lazy(() => import('@/pages/Subjects'));
const SubjectDetail = lazy(() => import('@/pages/SubjectDetail'));
const LessonView = lazy(() => import('@/pages/LessonView'));
const ExamHome = lazy(() => import('@/pages/exams/ExamHome'));
const ExamTake = lazy(() => import('@/pages/exams/ExamTake'));
const ExamResults = lazy(() => import('@/pages/exams/ExamResults'));
const Flashcards = lazy(() => import('@/pages/Flashcards'));
const Kyle = lazy(() => import('@/pages/Kyle'));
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

function BootScreen() {
  const { bootError, bootStatus, retryBoot } = useApp();
  return (
    <div className="grid min-h-dvh place-items-center p-6">
      <div className="glass flex max-w-sm flex-col items-center gap-4 p-8 text-center">
        <KyleAvatar size={88} />
        <div>
          <div className="font-display text-2xl font-extrabold">{APP.name}</div>
          <div className="text-sm text-muted">{APP.subtitle}</div>
        </div>
        {bootError ? (
          <>
            <p className="text-sm text-danger" role="alert">We couldn't finish setting up: {bootError}</p>
            <p className="text-xs text-muted">The first launch needs an internet connection to download the study materials. After that, AFLR RPm works offline.</p>
            <button className="btn btn-primary" onClick={retryBoot}>Try again</button>
          </>
        ) : (
          <div className="flex items-center gap-2 text-sm text-muted"><Spinner /> {bootStatus}</div>
        )}
      </div>
    </div>
  );
}

function PageFallback() {
  return <div className="flex items-center gap-2 p-6 text-sm text-muted"><Spinner /> Loading…</div>;
}

function Shell() {
  const { ready, settings } = useApp();
  const toast = useToast();
  useStudyTimer();
  useReminders(ready && settings.notifications, toast);
  if (!ready) return <BootScreen />;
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
            <Route path="/kyle" element={<Kyle />} />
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
