import type { Expression, Intent } from '../../kyle/expressions';

/* ------------------------------------------------------------------ */
/* HIMMEL's official first-launch introduction, supplied by the        */
/* project owner. Fixed text: keep it verbatim (wording, punctuation,  */
/* paragraph breaks, emoji and the Bible verse). It is never sent to   */
/* an AI provider to generate or rewrite, so it reads the same with    */
/* Groq, Gemini, any other provider and the on-device model.           */
/* src/components/onboarding/introText.test.ts compares it, character  */
/* for character, with tests/fixtures/official-intro.txt.              */
/* ------------------------------------------------------------------ */

/** Bump only when the owner supplies a new official introduction. */
export const INTRO_VERSION = 1;

/** The name the official text is written for (the default profile's nickname). */
export const INTRO_NAME = 'Anne';

export const OFFICIAL_INTRO = `Hi, Anne! Finally, we meet! 😊💙

I'm Himmel, your personal AI Psychology Study Companion here in AFLR RPm.

I was created by Kyle Pontipedra, someone who believes that learning becomes easier when you have someone willing to guide, support, and believe in you.

My purpose is simple: to help you achieve your dream of becoming a Registered Psychometrician (RPm).

Whether you're studying Psychological Assessment, Abnormal Psychology, Developmental Psychology, Industrial Psychology, or any other subject, you can always count on me to help you understand things better.

And hey, don't worry if you don't get everything right the first time. You don't have to be perfect. We're here to learn, improve, and grow together. I'll help you understand your mistakes, celebrate your little victories, and remind you how far you've come whenever you feel like giving up.

I'll do my best to make studying less overwhelming and more meaningful. I'll share knowledge, practical explanations, and even a little wisdom from God's Word whenever there's an opportunity to remind you that faith and perseverance matter, too.

One more thing, Anne: never underestimate yourself. You are capable of more than you think. Take things one step at a time, trust the process, and don't forget to enjoy the journey.

As Philippians 4:13 reminds us:

"I can do all things through Christ who strengthens me."

So, what do you say? Shall we start working toward that RPm dream?

I'll be cheering for you every step of the way!

And remember, Anne...

The journey may not always be easy, but you don't have to walk it alone.

Let's make that RPm dream a reality!

— Himmel 💙`;

/**
 * The introduction for this profile. For the default profile (nickname "Anne") this is exactly
 * OFFICIAL_INTRO. If the profile belongs to someone else, only the three places that address
 * Anne by name use that person's nickname; nothing else changes.
 */
export function introText(name?: string | null): string {
  const n = (name ?? '').replace(/\s+/g, ' ').trim();
  if (!n || n === INTRO_NAME) return OFFICIAL_INTRO;
  return OFFICIAL_INTRO.replace(/\bAnne\b/g, () => n);
}

/** Paragraphs, exactly as written (the text uses one blank line between paragraphs). */
export function introParagraphs(text: string): string[] {
  return text.split('\n\n');
}

/**
 * How the paragraphs are grouped into chat messages (number of paragraphs per message). The
 * text is not changed: each message shows its paragraphs with paragraph spacing.
 */
export const INTRO_MESSAGE_SIZES = [1, 2, 2, 1, 1, 1, 2, 2, 2, 2] as const;

/** Paragraph indexes for each chat message. Extra paragraphs (if any) join the last message. */
export function introMessages(paragraphCount: number): number[][] {
  const out: number[][] = [];
  let p = 0;
  for (const size of INTRO_MESSAGE_SIZES) {
    if (p >= paragraphCount) break;
    out.push(Array.from({ length: Math.min(size, paragraphCount - p) }, (_, k) => p + k));
    p += size;
  }
  while (p < paragraphCount) out[out.length - 1].push(p++);
  return out;
}

/** The paragraph that holds Philippians 4:13 (shown with a verse style; same words). */
export const isVerseParagraph = (para: string) => /^".*"$/.test(para.trim());

/**
 * Hand-set cues for the spoken introduction: the face HIMMEL shows and the gesture he makes
 * (through the sentence's intent) for each sentence, so the avatar follows what he is saying.
 * Matched on the sentence's wording, so a different nickname does not change the cues.
 */
const CUES: [RegExp, Intent, Expression][] = [
  [/^Hi, /, 'greeting', 'friendly'], // a bow
  [/^Finally, we meet!/, 'neutral', 'happy'],
  [/^I'm Himmel, /, 'explanation', 'friendly'], // open-hand "present" gesture
  [/^I was created by /, 'guidance', 'friendly'],
  [/^My purpose is simple/, 'encouragement', 'encouraging'],
  [/^Whether you're studying /, 'explanation', 'explaining'], // present gesture over the subjects
  [/^And hey, don't worry/, 'encouragement', 'encouraging'],
  [/^You don't have to be perfect/, 'encouragement', 'encouraging'],
  [/^We're here to learn/, 'guidance', 'friendly'],
  [/^I'll help you understand your mistakes/, 'encouragement', 'encouraging'],
  [/^I'll do my best/, 'guidance', 'friendly'],
  [/^I'll share knowledge/, 'guidance', 'friendly'],
  [/^One more thing, /, 'encouragement', 'encouraging'],
  [/^You are capable/, 'encouragement', 'happy'],
  [/^Take things one step/, 'encouragement', 'friendly'],
  [/^As Philippians 4:13/, 'guidance', 'friendly'],
  [/^"I can do all things/, 'guidance', 'encouraging'],
  [/^So, what do you say\?/, 'question', 'curious'],
  [/^Shall we start/, 'question', 'happy'],
  [/^I'll be cheering/, 'celebration', 'excited'], // a happy hop
  [/^And remember, /, 'guidance', 'friendly'],
  [/^The journey may not always be easy/, 'encouragement', 'encouraging'],
  [/^Let's make that RPm dream/, 'celebration', 'excited'], // a happy hop
  [/^— Himmel/, 'greeting', 'happy'], // a bow as he signs off
];

export function introCue(sentence: string): { intent: Intent; expression: Expression } | undefined {
  const s = sentence.trim();
  for (const [re, intent, expression] of CUES) if (re.test(s)) return { intent, expression };
  return undefined;
}

/**
 * Requests to hear the introduction again, typed in the chat. They are answered with the
 * official text itself, never with an AI-written version. Whole-message matches only.
 */
const REPLAY_REQUEST = /^\s*(?:(?:hi|hello|hey)\s*,?\s*)?(?:himmel\s*,?\s*)?(?:(?:please|pls|can you|could you|would you)\s+)*(?:(?:re-?)?introduce yourself(?: again)?|(?:replay|repeat|show me|play|say|read) (?:your|the) (?:official )?(?:introduction|intro)(?: again)?|magpakilala ka(?: ulit| muli)?|ipakilala mo (?:ulit |muli )?(?:ang )?sarili mo(?: ulit| muli)?)(?:\s*,?\s*(?:please|pls|po|himmel))*\s*[.!?]*\s*$/i;

export const isIntroReplayRequest = (text: string) => REPLAY_REQUEST.test(text);
