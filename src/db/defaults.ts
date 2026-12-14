import type { Profile, Settings } from '@/types';

export const APP = {
  name: 'AFLR RPm',
  subtitle: 'The RPm Journey',
  tagline: 'Your journey to becoming a Registered Psychometrician.',
  tutor: 'HIMMEL',
  tutorDescription: 'Your Personal AI Psychology Study Companion',
  creator: 'Kyle Pontipedra',
} as const;

export function defaultProfile(now = new Date().toISOString()): Profile {
  return {
    id: 'me',
    fullName: 'Anne Francine Lovenario Rodanillo',
    nickname: 'Anne',
    createdAt: now,
    updatedAt: now,
  };
}

export function defaultSettings(): Settings {
  return {
    id: 'app',
    theme: 'system',
    language: 'en',
    aiMode: 'auto',
    saveChatHistory: true,
    voiceEnabled: true,
    voiceRate: 1,
    voicePitch: 1.08,
    reduceMotion: false,
    shuffleChoices: true,
    dailyGoalQuestions: 40,
    dailyGoalMinutes: 60,
    weeklyGoalQuestions: 250,
    notifications: false,
    backupReminderDays: 7,
    includeUnreviewedImports: false,
    voiceSource: 'device',
    kyleAutoSpeak: false,
    avatar3d: true,
    avatarQuality: 'auto',
    avatarAllowMetered: false,
    avatarPreviewUnapproved: false,
    kylePanelMinimized: false,
  };
}

/** "FUTURE ANNE FRANCINE LOVENARIO RODANILLO, RPm." */
export function dashboardHeadline(fullName: string): string {
  const name = fullName.trim() || 'Examinee';
  return `FUTURE ${name.toUpperCase()}, RPm.`;
}
