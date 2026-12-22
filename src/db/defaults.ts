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
    voicePitch: 1,
    voiceVolume: 1,
    voiceFilipino: true,
    voiceProfile: 2,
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
    faithContent: 'when-helpful',
    avatar3d: true,
    avatarQuality: 'auto',
    avatarAllowMetered: false,
    avatarPreviewUnapproved: false,
    kylePanelMinimized: false,
    greetingEnabled: true,
    greetingVoice: true,
    greetingVolume: 0.9,
    greetingLanguage: 'app',
    greetingStyle: 'personal',
    autoFlashcards: true,
    planAuto: true,
    planRestDay: 0,
    planSessionMinutes: 25,
    shareProgress: false,
  };
}

/** "FUTURE ANNE FRANCINE LOVENARIO RODANILLO, RPm." */
export function dashboardHeadline(fullName: string): string {
  const name = fullName.trim() || 'Examinee';
  return `FUTURE ${name.toUpperCase()}, RPm.`;
}

/**
 * Saved settings merged over the defaults (so settings added later get defaults), brought up to
 * date without losing the person's choices. Voice profile 2 (HIMMEL's male voice): the old
 * default pitch of 1.08 raised every voice slightly; it becomes the voice's own pitch (1.0), and
 * any pitch outside the new 0.85–1.1 range is brought into it.
 */
export function mergeSettings(stored?: Partial<Settings> | null): Settings {
  const out: Settings = { ...defaultSettings(), ...(stored ?? {}) };
  const profile = stored ? (stored.voiceProfile ?? 1) : 2;
  if (profile < 2) {
    if (out.voicePitch === 1.08 || !Number.isFinite(out.voicePitch)) out.voicePitch = 1;
    out.voicePitch = Math.min(1.1, Math.max(0.85, out.voicePitch));
  }
  out.voiceProfile = 2;
  return out;
}
