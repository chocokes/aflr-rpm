export type SubjectId = 'developmental' | 'abnormal' | 'industrial' | 'assessment';
export type Difficulty = 'easy' | 'moderate' | 'difficult';
export type QuestionStatus = 'DRAFT' | 'AI_GENERATED' | 'REVIEW_REQUIRED' | 'VERIFIED' | 'REJECTED';
export type QuestionSource = 'bank' | 'import' | 'ai' | 'custom';

export interface CrossCheck {
  /** Independent models that answered the item blind (never the authoring model). */
  models: string[];
  /** Answers given by each model, as choice indexes (null = abstained / unparseable). */
  answers: (number | null)[];
  agreement: 'full' | 'partial' | 'none';
  checkedAt: string;
}

export interface QuestionValidation {
  structural: boolean;
  duplicateOf?: string;
  nearDuplicateOf?: string;
  crossCheck?: CrossCheck;
  humanReviewed: boolean;
  flags?: string[];
}

export interface Question {
  id: string;
  subject: SubjectId;
  topic: string;
  subtopic: string;
  objective: string;
  difficulty: Difficulty;
  stem: string;
  choices: string[];
  /** Index into `choices` of the single correct answer. */
  answer: number;
  explanation: string;
  distractorRationale?: string;
  references: string[];
  status: QuestionStatus;
  source: QuestionSource;
  validation?: QuestionValidation;
  createdAt: string;
  reviewedAt?: string;
  /** Imported-material metadata */
  importId?: string;
  sourceFile?: string;
  page?: number;
  extractionConfidence?: number;
  contentVersion?: string;
  /** Hash of the authored item (bank only); lets exported human reviews detect later edits. */
  contentHash?: string;
}

export interface ReviewOverride {
  questionId: string;
  status?: QuestionStatus;
  topic?: string;
  subtopic?: string;
  note?: string;
  reviewedAt: string;
}

export interface LessonSection { heading: string; body: string }
export interface KeyTerm { term: string; definition: string }
export interface Theorist { name: string; contribution: string }

export interface Lesson {
  id: string;
  subject: SubjectId;
  order: number;
  title: string;
  summary: string;
  topics: string[];
  sections: LessonSection[];
  keyTerms: KeyTerm[];
  theorists: Theorist[];
  examples: string[];
  references: string[];
  readingMinutes: number;
  /** REVIEW_REQUIRED until two independent models reviewed this exact text with no open flags (AI_GENERATED), or a human expert signed it off (VERIFIED). */
  status?: QuestionStatus;
  reviewer?: string;
  contentHash?: string;
  review?: { models: string[]; openFlags: number; fresh: boolean };
}

export interface Profile {
  id: 'me';
  fullName: string;
  /** Name HIMMEL uses when greeting (e.g. "Anne"). */
  nickname: string;
  examDate?: string; // ISO date (yyyy-mm-dd)
  school?: string;
  createdAt: string;
  updatedAt: string;
}

export type ThemePref = 'dark' | 'light' | 'system';
export type TutorLanguage = 'en' | 'fil' | 'taglish';
export type AiMode = 'auto' | 'local-only';

export interface Settings {
  id: 'app';
  theme: ThemePref;
  language: TutorLanguage;
  aiMode: AiMode;
  saveChatHistory: boolean;
  voiceEnabled: boolean;
  voiceURI?: string;
  voiceRate: number;
  /** 1 = the voice's own pitch. Kept between 0.85 and 1.1 (medium to medium-low). */
  voicePitch: number;
  /** 0–1. */
  voiceVolume?: number;
  /** Use a Filipino voice listed as male for sentences in Filipino, when the device has one. */
  voiceFilipino?: boolean;
  /** Settings migrations for the voice (2: male-voice defaults). */
  voiceProfile?: number;
  reduceMotion: boolean;
  shuffleChoices: boolean;
  dailyGoalQuestions: number;
  dailyGoalMinutes: number;
  weeklyGoalQuestions: number;
  notifications: boolean;
  backupReminderDays: number;
  lastBackupAt?: string;
  includeUnreviewedImports: boolean;
  preferredLocalModel?: string;
  /** Where HIMMEL's voice comes from: the device's speech engine (default, offline) or the cloud voice via the server gateway. */
  voiceSource?: 'device' | 'cloud';
  /** Read HIMMEL's chat replies aloud automatically. */
  kyleAutoSpeak?: boolean;
  /** Show the 3D avatar when an approved model is installed. */
  avatar3d?: boolean;
  avatarQuality?: 'auto' | 'low' | 'high';
  /** The user agreed to download the 3D model even on a metered/mobile connection. */
  avatarAllowMetered?: boolean;
  /** Owner preview of a model that has not been approved yet. */
  avatarPreviewUnapproved?: boolean;
  kylePanelMinimized?: boolean;
  /**
   * Bible verses and prayer from HIMMEL: 'when-helpful' (default) when the student seems
   * discouraged, anxious or asks; 'on-request' only when the student asks (academic otherwise).
   */
  faithContent?: 'when-helpful' | 'on-request';
}

export type ExamMode =
  | 'random'
  | 'sequential'
  | 'subject'
  | 'topic'
  | 'weakness'
  | 'difficult'
  | 'custom'
  | 'mock-board'
  | 'reviewer-import';

export interface ExamConfig {
  mode: ExamMode;
  title: string;
  count: number;
  timeLimitMinutes: number | null;
  subjects: SubjectId[];
  topics: string[];
  difficulties: Difficulty[];
  /** Explicit per-subject counts (mock board / custom distribution). */
  distribution?: Partial<Record<SubjectId, number>>;
  passingPercent: number;
  shuffleChoices: boolean;
  includeImported: boolean;
  /** Show the answer after each item (practice) instead of only at the end. */
  instantFeedback: boolean;
  /** Reviewer Import Examination: the imported reviewers (ImportRecord ids) the questions come from. */
  importIds?: string[];
  /**
   * Reviewer Import Examination: 'verified' uses only answer keys the examinee checked (a scored
   * exam); 'all' also uses unchecked keys, as unscored practice.
   */
  answerKeys?: 'verified' | 'all';
  /** Reviewer Import Examination: the reviewer's own order, or shuffled. */
  questionOrder?: 'random' | 'sequential';
  /** false = unscored practice: no pass/fail, not counted in scores, analytics or weakness stats. */
  scored?: boolean;
}

export interface SubjectScore { correct: number; total: number; percent: number }

export interface ExamResult {
  correct: number;
  total: number;
  answered: number;
  percent: number;
  bySubject: Partial<Record<SubjectId, SubjectScore>>;
  byTopic: Record<string, { subject: SubjectId; correct: number; total: number }>;
  /** PRC-style weighted general average (mock board / multi-subject exams). */
  weightedAverage?: number;
  passed: boolean;
  passRule: string;
  failedSubjects: SubjectId[];
  durationMs: number;
}

export interface ExamAttempt {
  id: string;
  config: ExamConfig;
  questionIds: string[];
  /** choiceOrder[i] = permutation of original choice indexes shown for question i. */
  choiceOrder: number[][];
  /** answers[i] = ORIGINAL choice index chosen, or null. */
  answers: (number | null)[];
  marked: boolean[];
  currentIndex: number;
  status: 'in-progress' | 'submitted' | 'abandoned';
  startedAt: string;
  updatedAt: string;
  submittedAt?: string;
  elapsedMs: number;
  result?: ExamResult;
  /**
   * Reviewer Import Examination: a read-only copy of the questions as they were when the exam
   * started, so the exam and its results stay complete if the reviewer is later deleted.
   */
  snapshot?: Question[];
  /** Reviewer Import Examination: answer-key notes by question id (e.g. no key in the reviewer). */
  keyNotes?: Record<string, string>;
}

export interface QuestionStat {
  questionId: string;
  subject: SubjectId;
  topic: string;
  seen: number;
  correct: number;
  wrong: number;
  lastCorrect: boolean;
  lastAnsweredAt: string;
}

export interface Flashcard {
  id: string;
  front: string;
  back: string;
  subject?: SubjectId;
  topic?: string;
  source: 'glossary' | 'custom' | 'ai';
  ease: number;
  interval: number; // days
  reps: number;
  lapses: number;
  due: string; // ISO datetime
  lastReviewedAt?: string;
  confidence: number[]; // history of 0..3 ratings
  createdAt: string;
}

export interface Note {
  id: string;
  title: string;
  body: string;
  tags: string[];
  linkedType?: 'lesson' | 'question' | 'general';
  linkedId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Bookmark {
  id: string; // `${type}:${refId}`
  type: 'lesson' | 'question' | 'flashcard';
  refId: string;
  createdAt: string;
}

export interface LessonProgress { lessonId: string; subject: SubjectId; completedAt?: string; lastOpenedAt: string }

export interface StudyLogEntry {
  id?: number;
  date: string; // yyyy-mm-dd (local)
  /** 'kyle' = time in the HIMMEL chat (the activity's original key, kept so existing records still count). */
  kind: 'lesson' | 'exam' | 'flashcards' | 'kyle' | 'import';
  minutes: number;
  questions?: number;
}

export interface PlannerItem {
  id: string;
  date: string; // yyyy-mm-dd
  title: string;
  kind: 'study' | 'exam' | 'review' | 'rest';
  subject?: SubjectId;
  minutes?: number;
  time?: string; // HH:mm
  done: boolean;
  createdAt: string;
}

/** A question found in an imported reviewer, awaiting the examinee's review. */
export interface ImportCandidate {
  key: string;
  number?: number;
  page: number;
  stem: string;
  choices: string[];
  answer: number | null;
  answerSource?: 'inline' | 'marked' | 'key';
  explanation: string;
  subject: SubjectId | null;
  topic: string | null;
  difficulty: Difficulty;
  confidence: number;
  flags: string[];
  fromOcr: boolean;
  decision: 'pending' | 'approved' | 'rejected';
  /** The examinee confirmed the answer key is correct (-> VERIFIED). */
  answerChecked: boolean;
  questionId?: string;
}

export interface ImportRecord {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  pages: number;
  createdAt: string;
  status: 'extracted' | 'reviewed';
  usedOcr: boolean;
  text: string; // extracted text (page-delimited)
  pageTexts: string[];
  candidates: number;
  approved: number;
  useInKnowledge: boolean;
  summary?: string;
  warnings?: string[];
  candidateList?: ImportCandidate[];
  copyrightAck?: boolean;
}

export interface ChatThread { id: string; title: string; createdAt: string; updatedAt: string }

export interface ChatMessage {
  id: string;
  threadId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  provider?: string;
  model?: string;
  sources?: { id: string; title: string; kind: string; verified: boolean }[];
  error?: boolean;
  /** Fixed text from the app, not written by a model ('intro': HIMMEL's official introduction). */
  official?: 'intro';
}

export interface ReviewLogEntry {
  id?: number;
  questionId: string;
  action: 'approve' | 'reject' | 'edit' | 'flag';
  detail?: string;
  at: string;
}

export interface InstalledModel {
  id: string; // catalog id
  backend: 'webgpu' | 'wasm';
  dtype: string;
  revision: string;
  status: 'downloading' | 'paused' | 'installed' | 'error';
  bytesTotal: number;
  bytesDone: number;
  files: { path: string; size: number; sha256: string; done: boolean }[];
  storage: 'opfs' | 'cache';
  installedAt?: string;
  verifiedAt?: string;
  error?: string;
  lastLoadOk?: boolean;
  lastLoadMs?: number;
}
