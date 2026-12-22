/**
 * HIMMEL's expression system. Expressions are chosen from conversational intent (what HIMMEL is
 * doing in that moment), never at random. Each expression is described with abstract facial
 * controls; the avatar rig adapter (src/kyle/avatar/rigMap.ts) maps them onto the model's
 * face shapes, gaze and head motion.
 */

export const EXPRESSIONS = ['happy', 'excited', 'friendly', 'thinking', 'listening', 'explaining', 'curious', 'surprised', 'encouraging', 'concerned', 'neutral'] as const;
export type Expression = (typeof EXPRESSIONS)[number];

export const INTENTS = ['greeting', 'explanation', 'thinking', 'correct', 'incorrect', 'encouragement', 'question', 'concern', 'surprise', 'celebration', 'guidance', 'neutral'] as const;
export type Intent = (typeof INTENTS)[number];

/** Abstract facial controls, each 0–1 (head values are radians). */
export interface FaceControls {
  smile: number;
  browRaise: number;
  browInnerUp: number;
  browDown: number;
  eyeSquint: number;
  eyeWide: number;
  sad: number;
  /** Extra head tilt (roll) and pitch, radians. */
  headTilt: number;
  headPitch: number;
  /** Gaze offset upward (thinking). */
  gazeUp: number;
  /** How lively head motion is while talking (0–1). */
  energy: number;
}

const base: FaceControls = { smile: 0, browRaise: 0, browInnerUp: 0, browDown: 0, eyeSquint: 0, eyeWide: 0, sad: 0, headTilt: 0, headPitch: 0, gazeUp: 0, energy: 0.5 };

export const EXPRESSION_PRESETS: Record<Expression, FaceControls> = {
  neutral: { ...base, smile: 0.08 },
  friendly: { ...base, smile: 0.55, eyeSquint: 0.15, headTilt: 0.04, energy: 0.55 },
  happy: { ...base, smile: 0.85, eyeSquint: 0.35, browRaise: 0.15, energy: 0.65 },
  excited: { ...base, smile: 1, eyeWide: 0.25, browRaise: 0.45, energy: 0.9 },
  thinking: { ...base, smile: 0.05, browDown: 0.25, browInnerUp: 0.1, headTilt: -0.08, headPitch: -0.03, gazeUp: 0.6, energy: 0.25 },
  listening: { ...base, smile: 0.35, browRaise: 0.3, headPitch: 0.02, energy: 0.3 },
  explaining: { ...base, smile: 0.25, browRaise: 0.25, energy: 0.7 },
  curious: { ...base, smile: 0.2, browRaise: 0.5, headTilt: 0.12, energy: 0.5 },
  surprised: { ...base, eyeWide: 0.7, browRaise: 0.85, energy: 0.6 },
  encouraging: { ...base, smile: 0.65, browInnerUp: 0.25, headTilt: 0.06, headPitch: 0.03, energy: 0.55 },
  concerned: { ...base, smile: 0, browInnerUp: 0.6, sad: 0.35, headTilt: 0.05, headPitch: 0.04, energy: 0.3 },
};

export const EXPRESSION_LABEL: Record<Expression, string> = {
  happy: 'Happy', excited: 'Excited', friendly: 'Friendly', thinking: 'Thinking', listening: 'Listening', explaining: 'Explaining',
  curious: 'Curious', surprised: 'Surprised', encouraging: 'Encouraging', concerned: 'Concerned', neutral: 'Neutral',
};

export const INTENT_EXPRESSION: Record<Intent, Expression> = {
  greeting: 'friendly',
  explanation: 'explaining',
  thinking: 'thinking',
  correct: 'happy',
  incorrect: 'encouraging',
  encouragement: 'encouraging',
  question: 'curious',
  concern: 'concerned',
  surprise: 'surprised',
  celebration: 'excited',
  guidance: 'friendly',
  neutral: 'neutral',
};

export function expressionForIntent(intent: Intent): Expression {
  return INTENT_EXPRESSION[intent] ?? 'neutral';
}

const RULES: [Intent, RegExp][] = [
  // Safety first: distress language always gets a calm, concerned face.
  ['concern', /\b(suicid\w*|self[- ]harm|kill (?:myself|yourself)|hopeless|crisis|hotline|1553|emergency|not alone|i'?m (?:so )?sorry (?:to hear|you)|that sounds (?:really )?(?:hard|difficult|painful))/i],
  ['celebration', /\b(congratulations|congrats|you passed|rpm dream|let'?s make that|future rpm|ang galing)\b|🎉/i],
  ['correct', /^(?:\W*)(correct|that'?s (?:right|correct)|exactly|tama|great job|well done|nice work|perfect)\b/i],
  ['incorrect', /^(?:\W*)(not quite|incorrect|that'?s not (?:right|correct)|close,? but|mali|almost)\b/i],
  ['greeting', /^(?:\W*)(hi|hello|hey|welcome|good (?:morning|afternoon|evening)|kumusta|magandang)\b/i],
  ['encouragement', /\b(you(?:'ve| have) got this|don'?t (?:give up|be afraid)|keep (?:going|learning)|every expert|you can do (?:it|this)|kaya mo|proud of you|believe in you|one step at a time|moving forward)\b/i],
  ['thinking', /\b(let me think|hmm+|let'?s see|thinking about)\b/i],
  ['surprise', /\b(wow|whoa|interesting!|surprisingly)\b/i],
  ['explanation', /\b(means|refers to|is defined as|for example|in other words|theory|because|this is called|the difference|step \d|first,|ibig sabihin|halimbawa)\b/i],
  ['guidance', /\b(i'?ll (?:help|guide)|i'?m here to|you can always|let'?s|we can|try (?:to|this))\b/i],
];

/**
 * Infers the intent of a sentence HIMMEL is about to say. Deterministic: the same text always
 * gives the same intent. A context hint (for example "the learner just answered correctly")
 * takes priority over text rules, except that distress language always maps to concern.
 */
export function inferIntent(sentence: string, hint?: Intent): Intent {
  const text = sentence.trim();
  if (RULES[0][1].test(text)) return 'concern';
  if (hint && hint !== 'neutral') return hint;
  const emotional = RULES.slice(1).filter(([i]) => i !== 'explanation' && i !== 'guidance');
  for (const [intent, re] of emotional) if (re.test(text)) return intent;
  // A sentence that asks something is a question, even if it mentions a theory.
  if (/\?["”')\]]*\s*$/.test(text)) return 'question';
  for (const [intent, re] of RULES) if ((intent === 'explanation' || intent === 'guidance') && re.test(text)) return intent;
  return text.split(/\s+/).length > 14 ? 'explanation' : 'neutral';
}

/** Linear blend between two control sets (for smooth expression changes). */
export function mixControls(a: FaceControls, b: FaceControls, t: number): FaceControls {
  const out = { ...a };
  (Object.keys(a) as (keyof FaceControls)[]).forEach((k) => { out[k] = a[k] + (b[k] - a[k]) * t; });
  return out;
}
