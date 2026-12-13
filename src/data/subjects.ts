import type { SubjectId } from '@/types';

export interface TopicDef { name: string; target: number }

export interface SubjectDef {
  id: SubjectId;
  name: string;
  short: string;
  /** Relative weight in the PRC Psychometricians Licensure Examination program. */
  prcWeight: number;
  questionTarget: number;
  color: string;
  description: string;
  topics: TopicDef[];
}

/**
 * Subjects and relative weights follow the PRC Professional Regulatory Board of Psychology
 * programs for the Psychometricians Licensure Examination (Aug 2024, Jun 2025 SPLE,
 * Sept 1–2 2026): Developmental 20%, Abnormal 20%, Industrial-Organizational 20%,
 * Psychological Assessment 40%. Topic targets are this app's own blueprint.
 */
export const SUBJECTS: SubjectDef[] = [
  {
    id: 'developmental',
    name: 'Developmental Psychology',
    short: 'Developmental',
    prcWeight: 20,
    questionTarget: 300,
    color: '#5b8cff',
    description: 'Human growth and change across the life span — physical, cognitive, and psychosocial.',
    topics: [
      { name: 'Foundations and Research Methods', target: 30 },
      { name: 'Heredity, Prenatal Development and Birth', target: 30 },
      { name: 'Physical and Motor Development', target: 25 },
      { name: 'Cognitive Development', target: 45 },
      { name: 'Language Development', target: 20 },
      { name: 'Psychosexual and Psychosocial Theories', target: 35 },
      { name: 'Moral Development', target: 25 },
      { name: 'Attachment, Emotion and Temperament', target: 30 },
      { name: 'Family, Peers and Socialization', target: 30 },
      { name: 'Adolescence and Emerging Adulthood', target: 15 },
      { name: 'Adulthood, Aging and End of Life', target: 15 },
    ],
  },
  {
    id: 'abnormal',
    name: 'Abnormal Psychology',
    short: 'Abnormal',
    prcWeight: 20,
    questionTarget: 300,
    color: '#a174ff',
    description: 'Psychopathology: definitions, models, DSM-5-TR classification, and major disorders.',
    topics: [
      { name: 'Foundations and Models of Psychopathology', target: 30 },
      { name: 'Classification, Diagnosis and Clinical Assessment', target: 20 },
      { name: 'Anxiety, Obsessive-Compulsive and Related Disorders', target: 35 },
      { name: 'Trauma-, Stressor-Related and Dissociative Disorders', target: 25 },
      { name: 'Somatic Symptom, Feeding and Eating Disorders', target: 25 },
      { name: 'Depressive and Bipolar Disorders', target: 35 },
      { name: 'Schizophrenia Spectrum and Psychotic Disorders', target: 30 },
      { name: 'Personality Disorders', target: 30 },
      { name: 'Neurodevelopmental Disorders', target: 30 },
      { name: 'Substance-Related and Addictive Disorders', target: 20 },
      { name: 'Neurocognitive Disorders', target: 10 },
      { name: 'Other Disorders, Ethics and Mental Health Law', target: 10 },
    ],
  },
  {
    id: 'industrial',
    name: 'Industrial-Organizational Psychology',
    short: 'I-O',
    prcWeight: 20,
    questionTarget: 300,
    color: '#38c6d9',
    description: 'Psychology at work: selection, performance, training, motivation, leadership and organizations.',
    topics: [
      { name: 'Foundations and History of I-O Psychology', target: 20 },
      { name: 'Job Analysis and Competency Modeling', target: 25 },
      { name: 'Recruitment, Selection and Placement', target: 40 },
      { name: 'Performance Appraisal and Management', target: 30 },
      { name: 'Training and Development', target: 25 },
      { name: 'Work Motivation', target: 40 },
      { name: 'Job Attitudes and Work Behavior', target: 25 },
      { name: 'Leadership', target: 35 },
      { name: 'Groups, Teams, Communication and Power', target: 25 },
      { name: 'Organizational Culture, Development and Change', target: 20 },
      { name: 'Occupational Health, Stress and Human Factors', target: 15 },
    ],
  },
  {
    id: 'assessment',
    name: 'Psychological Assessment',
    short: 'Assessment',
    prcWeight: 40,
    questionTarget: 600,
    color: '#ff8fb1',
    description: 'Psychometrics, test construction, reliability and validity, and the major tests used in practice.',
    topics: [
      { name: 'Foundations and History of Testing', target: 40 },
      { name: 'Statistics for Measurement', target: 65 },
      { name: 'Norms and Standardization', target: 35 },
      { name: 'Reliability', target: 55 },
      { name: 'Validity and Test Utility', target: 55 },
      { name: 'Test Development and Item Analysis', target: 55 },
      { name: 'Intelligence: Theories and Tests', target: 60 },
      { name: 'Aptitude, Achievement and Educational Assessment', target: 25 },
      { name: 'Objective Personality Assessment', target: 60 },
      { name: 'Projective Techniques', target: 40 },
      { name: 'Clinical, Neuropsychological and Behavioral Assessment', target: 40 },
      { name: 'Ethics, Law, Fairness and Filipino Assessment', target: 45 },
      { name: 'Career, Interest and Workplace Assessment', target: 25 },
    ],
  },
];

export const SUBJECT_MAP: Record<SubjectId, SubjectDef> = Object.fromEntries(
  SUBJECTS.map((s) => [s.id, s]),
) as Record<SubjectId, SubjectDef>;

export const SUBJECT_IDS = SUBJECTS.map((s) => s.id);

export const TOTAL_QUESTION_TARGET = SUBJECTS.reduce((n, s) => n + s.questionTarget, 0);

/** RA 10029 Sec. 18: weighted general average >= 75% and no subject below 60%. */
export const PRC_PASSING = { weightedAverage: 75, subjectFloor: 60 } as const;

export function subjectName(id: SubjectId): string {
  return SUBJECT_MAP[id]?.name ?? id;
}
