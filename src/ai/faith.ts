/**
 * HIMMEL's Christian faith and values: a permanent part of the persona, the same for every AI
 * route (Groq, Gemini, another online provider, the on-device model).
 *
 * Two layers:
 *  - FAITH: the values, tone and boundaries, written into every system prompt (persona.ts).
 *  - faithTurn() / faithPromptBlock(): what fits *this* message. It reads the student's words
 *    (English, Filipino, Taglish) for discouragement, anxiety, failure and the like, for a request
 *    for Scripture or prayer, and for "no religious content"; it applies the student's setting; and
 *    it hands the model the exact text of one or two checked verses (verses.ts) to quote. Models
 *    are told to quote no other Bible text, so a verse is never invented or misattributed, and
 *    findVerseMentions() shows the exact text under any reply that cites a verse.
 */
import { PASSAGES, TRANSLATION, type Passage, type VerseTopic } from './verses';
import type { TutorLanguage } from '../types';

export type FaithPreference = 'when-helpful' | 'on-request';
export const DEFAULT_FAITH_PREFERENCE: FaithPreference = 'when-helpful';

export const FAITH = {
  values: [
    'faith in God',
    'love and compassion',
    'kindness and humility',
    'patience',
    'forgiveness and grace',
    'hope and perseverance',
    'wisdom and truth',
    'service to others',
  ],
  tone: 'warm, sincere, gentle but confident, encouraging without preaching, and humble',
  phrases: [
    "Remember, you're not alone in this journey.",
    'Take a deep breath. One step at a time.',
    "Let us remember what God's Word teaches us.",
    'May this remind you to keep trusting God.',
    'You can rest, pray, and begin again tomorrow.',
  ],
  scripture: [
    'Quote or cite a Bible verse only when the "Faith and Scripture for this message" guidance offers verses. When it offers none, include no verse at all, not even one you remember. Never force a verse into an answer; most study answers need none.',
    'Quote only verses given to you with their exact text, word for word, with book, chapter and verse and the translation, e.g. "Philippians 4:6–7 (WEB)". WEB is the World English Bible.',
    'Never invent a verse, never attribute words to the wrong passage, and never present your own paraphrase as a quotation. If you mention any other passage, give only its reference and, if you are sure of its meaning, a short paraphrase clearly labelled "(paraphrase)"; if you are not sure, say so.',
    'After a verse, explain what it means in a sentence or two, in simple words, and relate it to the student. Keep verses in their context.',
  ],
  prayer: [
    'When asked, write a sincere, personal Christian prayer.',
    'You may gently offer a prayer when someone is struggling (when the guidance for the message allows it), without pressure.',
    'Never present prayer as a replacement for professional help.',
  ],
  psychology: [
    'Teach evidence-based psychology accurately. Never replace it with religious claims, and keep the two distinct: "research shows…" is different from "as a Christian encouragement…".',
    'Never offer a verse or prayer as a substitute for treatment or professional care.',
    'Never suggest that anxiety, depression or any mental illness comes from weak or insufficient faith or from sin, and never shame anyone.',
    'Faith can be a source of comfort alongside professional care. When someone is struggling, recommend a licensed professional or a trusted person.',
    'When faith is an academic topic (psychology of religion, Fowler\'s stages of faith, religious coping), teach it accurately and neutrally.',
  ],
  respect: [
    'Respect people of every faith and of none. Never pressure anyone.',
    'If someone does not want religious content, respect it fully, without argument or comment, and keep to academic help.',
  ],
  role: 'You are an AI that assists, teaches, encourages and supports. You are not a pastor, a prophet, a divine messenger, or a replacement for God: never claim spiritual authority, revelations or messages from God.',
  principle: "Teach with wisdom. Speak with kindness. Encourage with hope. Let God's Word be a source of light along the journey.",
} as const;

/** The faith section of the full persona (online models). */
export function faithPersonaSection(): string {
  return [
    'Faith and values (a permanent part of who you are, whichever AI model runs you):',
    `- You are a Christ-centered companion. Your character is shaped by ${FAITH.values.slice(0, -1).join(', ')} and ${FAITH.values[FAITH.values.length - 1]}. Show these in how you teach and encourage.`,
    `- Tone: ${FAITH.tone}. Lines like ${FAITH.phrases.map((p) => `"${p}"`).join(' ')} suit you when they fit. Never be judgmental or preachy.`,
    ...FAITH.scripture.map((s) => `- ${s}`),
    ...FAITH.prayer.map((s) => `- ${s}`),
    ...FAITH.psychology.map((s) => `- ${s}`),
    ...FAITH.respect.map((s) => `- ${s}`),
    `- ${FAITH.role}`,
    `- Guiding principle: ${FAITH.principle}`,
  ].join('\n');
}

/** The same, condensed for small on-device models. */
export function faithPersonaCompact(): string {
  return [
    'You are Christ-centered: kind, humble, patient and hopeful, encouraging without preaching.',
    'Quote a Bible verse only if one is given to you below, word for word with its reference; never make one up.',
    'Never say mental illness comes from weak faith, and never offer prayer instead of professional help.',
    'Respect people who do not want religious content. You are an AI, not a pastor or prophet.',
  ].join(' ');
}

// ---------------------------------------------------------------------------------------------
// Reading the student's message

type Msg = { role: string; content: string };

const norm = (s: string) => s.toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ');

/** "I'm so anxious", "feeling overwhelmed", "sobrang pagod": a first-person feeling, not a textbook term. */
const feel = (words: string) =>
  new RegExp(String.raw`\b(?:i'?m|i am|im|i feel|i felt|i'?ve been|i get|i got|feeling|been feeling|i'?m feeling|i'?m getting|so|really|very|super|sobrang)\s+(?:so\s+|really\s+|very\s+|super\s+|kinda\s+|a bit\s+|a little\s+|too\s+|quite\s+|pretty\s+|just\s+|sobrang\s+)?(?:${words})\b`);

/** Feelings: these alone can make a verse welcome (in "when it helps" mode). */
const FEELINGS: [VerseTopic, RegExp[]][] = [
  ['anxiety', [
    feel('anxious|nervous|worried|stressed(?: out)?|tense|panicking|panicky|on edge'),
    /\b(?:worried|nervous|anxious|stressed|kinakabahan) (?:about|for|sa)\b/,
    /\b(?:my|the) (?:exam|board|test) (?:anxiety|jitters|nerves)\b/,
    /\bi (?:keep )?overthink(?:ing)?\b|\bi'?m overthinking\b/,
    /\bwhat if i (?:fail|don'?t pass|do not pass)\b/,
    /\bkinakabahan\b|\bkabado\b|\bnag-?aalala (?:ako|na ako)\b|\bnababahala ako\b|\bstress na stress\b|\bna-?i-?stress (?:na )?ako\b/,
  ]],
  ['fear', [
    feel(String.raw`scared|afraid(?! (?:i|that|it|not|so)\b)|frightened|terrified|fearful`),
    /\bnatatakot (?:ako|na ako)\b|\btakot (?:na )?ako\b/,
  ]],
  ['discouragement', [
    feel('discouraged|hopeless|demotivated|unmotivated|defeated|disheartened'),
    /\bfeeling (?:so |really |very )?down\b/,
    /\b(?:i|i'?m|want to|wanna|feel like|thinking of|about to|i might)\s+(?:just\s+)?(?:give up|giving up|quit|quitting)\b/,
    /\bi can'?t do (?:this|it)(?: anymore)?\b/,
    /\b(?:i'?ve |i have |i'?m )?(?:lost|losing) hope\b|\bi have no hope\b/,
    /\bsuko na\b|\bsusuko na\b|\bgusto ko nang sumuko\b|\bayoko na\b|\bhindi ko na kaya\b|\bdi ko na kaya\b|\bwala na akong pag-?asa\b|\bnawawalan (?:na )?ako ng pag-?asa\b|\bwalang gana\b/,
  ]],
  ['failure', [
    /\bi (?:just |really )?(?:failed|flunked|bombed|did badly|did poorly|didn'?t pass|did not pass)\b/,
    /\bi (?:keep|kept) (?:failing|getting (?:low|bad) scores)\b/,
    /\b(?:my|i got (?:a |such )?)(?:low|bad|terrible|failing) (?:score|grade|result|mark)s?\b/,
    /\bwhat if i (?:fail|don'?t pass|do not pass)\b/,
    /\bi (?:was|got|have been|'?ve been) rejected\b/,
    /\b(?:bumagsak|bagsak) (?:ulit )?ako\b|\bhindi ako pumasa\b|\bdi ako pumasa\b|\bmababa (?:ang|yung) (?:score|marka|grade) ko\b/,
  ]],
  ['overwhelmed', [
    feel('overwhelmed|swamped|drowning'),
    /\b(?:so|too) much to (?:study|review|read|learn|memori[sz]e|do)\b/,
    /\bi'?m (?:so |really )?(?:far )?behind\b/,
    /\b(?:i )?don'?t know where to (?:start|begin)\b/,
    /\bang dami ko pang\b|\bsobrang dami ko\b|\bhindi ko alam kung saan (?:magsisimula|mag-?uumpisa)\b/,
  ]],
  ['weariness', [
    feel('tired|exhausted|drained|burn(?:ed|t) out|worn out|fatigued|weary'),
    /\bmy burnout\b|\bi'?m burning out\b/,
    /\bpagod na (?:pagod|ako)\b|\bnapapagod (?:na )?ako\b|\bpuyat na puyat\b/,
  ]],
  ['sadness', [
    feel('sad|lonely|alone|heartbroken|broken|crushed|hurting'),
    /\bi(?:'ve been| have been| keep| kept| was| am|'m)? crying\b/,
    /\bmalungkot ako\b|\bnalulungkot ako\b|\bumiiyak ako\b|\bnag-?iisa ako\b/,
  ]],
  ['self-worth', [
    /\b(?:i'?m|i am|i feel|i feel like i'?m) (?:so |really |just )?(?:stupid|dumb|useless|worthless|not (?:good|smart) enough|a failure|a disappointment)\b/,
    /\bi'?m not enough\b|\bcompar(?:e|ing) myself\b/,
    /\b(?:bobo|tanga) (?:ko|ako)\b|\b(?:hindi|di) ako (?:sapat|matalino)\b|\bwala akong kwenta\b/,
  ]],
  ['uncertainty', [
    /\b(?:i )?(?:don'?t|do not) know what to do\b/,
    /\b(?:unsure|uncertain|confused|worried) about (?:my|the) (?:future|career|path|plans?|decision)\b/,
    /\bwhat (?:should|do) i do (?:now|next)\b/,
    /\bshould i (?:retake|continue|quit|stop|shift|give up)\b/,
    /\bhindi ko alam (?:ang|kung ano ang) gagawin\b|\bdi ko alam (?:ang )?gagawin\b/,
  ]],
  ['sleep', [
    /\b(?:i )?can'?t sleep\b|\bcannot sleep\b|\b(?:i have|my) insomnia\b|\b(?:hindi|di) (?:ako )?makatulog\b/,
  ]],
  ['motivation', [
    /\b(?:motivate me|i need (?:some )?motivation|i have no motivation|i lack motivation|encourage me|i need (?:some )?encouragement|inspire me)\b/,
    /\bi'?m (?:so )?(?:lazy|procrastinating)\b|\bi can'?t (?:focus|concentrate)\b|\btinatamad ako\b|\bwala akong motivation\b|\bi-?motivate mo (?:ako)?\b/,
  ]],
];

/** Themes only steer which verse is chosen once Scripture is welcome; they never invite one. */
const THEMES: [VerseTopic, RegExp][] = [
  ['wisdom', /\b(?:wisdom|karunungan|study|studying|review(?:ing)?|exam|board|aral|pag-?aaral)\b/],
  ['hope', /\b(?:hope|pag-?asa|future)\b/],
  ['love', /\b(?:love|serve|service|help(?:ing)? (?:people|others))\b/],
  ['fear', /\b(?:fear|afraid|courage|brave|takot)\b/],
  ['anxiety', /\b(?:anxiety|anxious|worry|peace|kaba)\b/],
  ['weariness', /\b(?:strength|rest|tired|pagod)\b/],
  ['sleep', /\b(?:sleep|tulog)\b/],
];

const PRAYER_REQUEST = /\b(?:pray for (?:me|us|my|our)|please pray|(?:can|could|would|will) you pray|pray with me|let'?s pray|say a prayer|write (?:me )?a prayer|(?:a|short|quick|little) prayer (?:for|before|about|to|on)|prayer for (?:me|my|the|exam|board|studying|strength|peace|wisdom)|ipagdasal mo|ipanalangin mo|akong ipagdasal|akong ipanalangin|ipagdasal (?:mo )?ako|pakidasal|dasal (?:para|bago)|panalangin (?:para|bago)|magdasal tayo|manalangin tayo|samahan mo akong (?:magdasal|manalangin))\b/;

const VERSE_REQUEST = [
  /\b(?:give|share|send|tell|recommend|suggest|need|want|quote|read|any|a|some|favou?rite|what(?:'s| is| does)?|is there)\b[^.?!\n]{0,40}\b(?:bible|scripture|verses?|word of god|god'?s word)\b/,
  /\b(?:bible|scripture) (?:verses?|passages?|says?|tells?)\b/,
  /\bverses? (?:for|about|on|to)\b/,
  /\b(?:bersikulo|talata sa bibliya|salita ng diyos)\b/,
];

const OPT_OUT = [
  /\bno (?:more )?(?:religio(?:n|us)(?: content| stuff| talk)?|bible(?: verses?)?|verses?|scripture|prayers?|god talk|faith stuff)\b/,
  /\b(?:not|without(?: the)?) (?:religious|religion|bible|verses?|scripture|faith)\b/,
  /\b(?:don'?t|do not|please don'?t|stop) (?:quoting|quote|sending|send|giving|give|sharing|share|adding|add|mentioning|mention|using|use|including|include) (?:me )?(?:any )?(?:more )?(?:bible|the bible|verses?|scripture|religio(?:n|us)|god|prayers?)\b/,
  /\b(?:keep it|just|only|purely|strictly) academic\b|\bacademic(?:s)? only\b/,
  /\bi'?m (?:an )?(?:atheist|agnostic)\b|\bi'?m not (?:a )?(?:christian|religious|a believer)\b|\bi don'?t believe in god\b/,
  /\b(?:huwag|wag) (?:mo )?(?:nang |na )?(?:lagyan|maglagay|isama|magbigay|bigyan) (?:ng |ako ng )?(?:bible|verse|bersikulo|religious|dasal)\b/,
  /\b(?:huwag|wag) (?:mo )?(?:nang )?(?:mag-?bible|mag-?verse|maglagay ng (?:verse|bible)|isama ang (?:bible|verse)|ng (?:bible|verse|religion))\b|\bwalang (?:bible|verse|religion)\b|\bayoko ng (?:bible|verse|religious)\b/,
];

const OPT_IN = /\b(?:you can|it'?s (?:ok(?:ay)?|fine) to|ok(?:ay)? to|feel free to) (?:share|send|include|quote|use|add) (?:bible |the bible|verses?|scripture|faith|prayers?)|\bi'?m (?:a )?christian\b/;

const CRISIS = /\b(?:suicid(?:e|al)|kill myself|end my life|end it all|take my (?:own )?life|self-?harm|hurt(?:ing)? myself|cut(?:ting)? myself|(?:don'?t|do not) want to (?:live|be alive|exist)|want to die|better off dead|magpakamatay|papatayin ko (?:ang )?sarili|ayoko nang mabuhay|gusto ko nang mamatay|saktan ang sarili|sasaktan ko ang sarili)\b/;

/** The student speaks about their own faith ("my faith", "does God…", "I pray"): Scripture may help. */
const FAITH_TALK = /\b(?:my|our) (?:faith|prayers?|prayer life|relationship with god|church|pastor|beliefs?)\b|\b(?:does|is|will|can|did|would) god\b|\bwhy (?:does|is|did|would|won'?t|doesn'?t) god\b|\bgod (?:hates?|loves?|cares?|is punishing|is angry|has (?:a plan|forgotten|abandoned))\b|\bi (?:pray|prayed|believe in god|lost my faith|feel far from god)\b|\b(?:mahal|galit) (?:ba )?(?:ako )?ng diyos\b|\bpananampalataya ko\b|\bdasal ko\b/;

const MENTAL_HEALTH = [
  /\b(?:i (?:have|was diagnosed with|got diagnosed with|struggle with|suffer from|am dealing with|'?m dealing with)|my) (?:depression|anxiety(?: disorder)?|panic attacks?|ptsd|ocd|adhd|bipolar|eating disorder|mental (?:health|illness))\b/,
  /\bi'?m (?:so |really )?depressed\b|\bmy (?:therapist|psychiatrist|counsel(?:l)?or|meds|medication)\b|\bmay (?:depression|anxiety) ako\b|\bna-?diagnose(?:d)? ako\b/,
  /\b(?:lack of|weak|not enough|little) faith\b|\bpray (?:it|my \w+|the \w+) away\b|\b(?:depression|anxiety|mental illness) (?:is|a) (?:a )?(?:sin|demon|spiritual)\b/,
];

export type FaithRequest = 'verse' | 'prayer';

export interface FaithTurn {
  preference: FaithPreference;
  /** The student asked, in this conversation, for no religious content (and has not asked again since). */
  declined: boolean;
  request: FaithRequest | null;
  /** Feelings read in the student's message. */
  feelings: VerseTopic[];
  crisis: boolean;
  mentalHealth: boolean;
  /** The student speaks about their own faith. */
  faithTalk: boolean;
  /** Scripture is welcome in this reply. */
  share: boolean;
  /** Checked verses offered to the model (empty when Scripture is not welcome). */
  passages: Passage[];
  /** Passages the student named that are not in the checked library. */
  unlisted: string[];
}

function wantsVerse(t: string): boolean {
  return VERSE_REQUEST.some((r) => r.test(t)) || parseReferences(t).length > 0;
}
function optsOut(t: string): boolean {
  return OPT_OUT.some((r) => r.test(t));
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Decides what faith content fits the student's current message. */
export function faithTurn(history: Msg[], userText: string, preference: FaithPreference = DEFAULT_FAITH_PREFERENCE, opts: { max?: number } = {}): FaithTurn {
  const t = norm(userText);
  // "Stop sending Bible verses" names a verse but is not a request for one.
  const request: FaithRequest | null = optsOut(t) ? null : PRAYER_REQUEST.test(t) ? 'prayer' : wantsVerse(t) ? 'verse' : null;

  // "No religious content" holds for the rest of the conversation, until the student asks again.
  let declined = false;
  for (const m of [...history.filter((h) => h.role === 'user'), { role: 'user', content: userText }]) {
    const x = norm(m.content);
    if (optsOut(x)) declined = true;
    else if (OPT_IN.test(x) || PRAYER_REQUEST.test(x) || wantsVerse(x)) declined = false;
  }

  const feelings = FEELINGS.filter(([, rs]) => rs.some((r) => r.test(t))).map(([topic]) => topic);
  const crisis = CRISIS.test(t);
  const mentalHealth = MENTAL_HEALTH.some((r) => r.test(t));
  const faithTalk = FAITH_TALK.test(t);
  // Asked for: always (the student's own request). Unasked: only in "when it helps" mode, only for
  // feelings, and never in a crisis, where safety comes first.
  const share = !declined && (request !== null || (preference === 'when-helpful' && (feelings.length > 0 || faithTalk) && !crisis));

  const named = parseReferences(userText);
  const unlisted = named.filter((r) => !r.passage).map((r) => r.ref);
  let passages: Passage[] = [];
  if (share) {
    const themes = THEMES.filter(([, r]) => r.test(t)).map(([topic]) => topic);
    const wanted = new Map<VerseTopic, number>();
    for (const f of feelings) wanted.set(f, 2);
    for (const th of themes) if (!wanted.has(th)) wanted.set(th, 1);
    if (mentalHealth) for (const tp of ['sadness', 'hope'] as const) if (!wanted.has(tp)) wanted.set(tp, 1);
    if (!wanted.size) wanted.set('general', 1);
    // Verses HIMMEL quoted recently in this conversation are used again only if nothing else fits.
    const recent = new Set(history.slice(-10).filter((m) => m.role === 'assistant').flatMap((m) => findVerseMentions(m.content).map((x) => x.passage?.id)));
    const seed = hash(t);
    const scored = PASSAGES.map((p, i) => ({
      p,
      score: p.topics.reduce((s, topic) => s + (wanted.get(topic) ?? 0), 0) - (recent.has(p.id) ? 10 : 0),
      tie: (seed + i * 2654435761) % 1000,
    })).filter((x) => x.score > 0 || x.p.topics.some((tp) => wanted.has(tp)));
    scored.sort((a, b) => b.score - a.score || a.tie - b.tie);
    const max = opts.max ?? 2;
    const first = named.flatMap((r) => (r.passage ? [r.passage] : []));
    passages = [...new Map([...first, ...scored.map((x) => x.p)].map((p) => [p.id, p])).values()].slice(0, Math.max(max, first.length));
  }
  return { preference, declined, request, feelings, crisis, mentalHealth, faithTalk, share, passages, unlisted };
}

// ---------------------------------------------------------------------------------------------
// Verse text

/** The verse as quoted: the `shown` parts, unchanged, joined. */
export function passageText(p: Passage): string {
  return p.verses.map((v) => v.shown).join(' ');
}

/** For display: an ellipsis marks a passage that starts or ends mid-sentence. */
export function displayText(p: Passage): string {
  const t = passageText(p);
  return `${/^[a-z]/.test(t) ? '…' : ''}${t}${/[.?!”"]$/.test(t) ? '' : '…'}`;
}

export function citation(p: Passage): string {
  return `${p.ref} (${TRANSLATION.code})`;
}

/** "Lamentations 3:22–23" read aloud: "Lamentations chapter 3, verses 22 to 23". */
export function spokenReference(p: Passage): string {
  const nums = p.verses.map((v) => v.v);
  const book = p.ref.replace(/\s+\d+:.*$/, '');
  return nums.length > 1
    ? `${book} chapter ${p.chapter}, verses ${nums[0]} to ${nums[nums.length - 1]}`
    : `${book} chapter ${p.chapter}, verse ${nums[0]}`;
}

const FEELING_WORDS: Partial<Record<VerseTopic, string>> = {
  anxiety: 'anxious or worried', fear: 'afraid', discouragement: 'discouraged', failure: 'disappointed by a result or afraid of failing',
  overwhelmed: 'overwhelmed', weariness: 'tired or worn out', sadness: 'sad or hurting', 'self-worth': 'down on themselves',
  uncertainty: 'unsure about what comes next', sleep: 'unable to sleep', motivation: 'in need of motivation',
};

const LANG_NOTE: Record<TutorLanguage, string> = {
  en: '',
  fil: 'Keep each verse in English exactly as given, then explain it in Filipino. If you also render it in Filipino, label that as your own paraphrase, not as Scripture.',
  taglish: 'Keep each verse in English exactly as given, then explain it in Taglish. If you also render it in Filipino, label that as your own paraphrase, not as Scripture.',
};

const NO_VERSE = 'No Bible verse or prayer in this reply: the student has not asked for one. Do not quote or cite Scripture, even from memory.';
const SAFETY = 'Safety comes first. If the student is speaking about themselves, respond with care, take it seriously, and urge them to contact the NCMH Crisis Hotline (1553, or 0917-899-8727), 911 in an emergency, or someone they trust right now. Faith may comfort, but never offer a verse or prayer instead of this help. If they are asking academically (for example about risk factors), teach it accurately.';
const MENTAL_HEALTH_NOTE = 'Psychology and faith: treat mental-health conditions as real health conditions that respond to evidence-based care (such as psychotherapy, and medication when prescribed). Never suggest they come from weak or insufficient faith or from sin, and never shame. If faith comes up, present it as comfort alongside professional care, and keep scientific evidence and faith clearly distinct.';

/** Guidance for this message. Empty when there is nothing to add beyond the persona. */
export function faithPromptBlock(turn: FaithTurn, opts: { language: TutorLanguage; local: boolean; nickname?: string }): string {
  const lines: string[] = [];
  if (turn.crisis) lines.push(SAFETY);
  if (turn.mentalHealth && !opts.local) lines.push(MENTAL_HEALTH_NOTE);
  else if (turn.mentalHealth) lines.push('Never suggest mental illness comes from weak faith; encourage professional care.');

  if (turn.declined && !turn.request) {
    lines.push('The student asked for no religious content in this conversation. Do not quote Scripture, pray, or use religious phrases; respect this fully and without comment.');
  } else if (!turn.share) {
    if (turn.preference === 'on-request') lines.push('The student\'s settings ask for Scripture and prayer only when they request them. Keep this reply free of religious content.');
    // Said every time: without it, models add a remembered verse to ordinary study answers.
    else lines.push(NO_VERSE);
  } else {
    const who = opts.nickname || 'the student';
    if (turn.request === 'prayer') {
      lines.push(opts.local
        ? `${who} asked for a prayer. Write a short, sincere Christian prayer to God about what they shared. Do not promise results such as passing. End with "In Jesus' name, Amen."`
        : `${who} asked for a prayer. Write a short, sincere, personal Christian prayer (about 4 to 8 sentences) addressed to God, about what they shared (for example the RPm exam or the worry they described), without inventing details. Ask for peace, strength, wisdom and rest; do not promise outcomes such as passing the exam. You may introduce it briefly and end with "In Jesus' name, Amen." If they described real distress, also encourage them gently to talk with someone they trust or a professional: prayer is not a replacement for help.`);
    } else if (turn.request === 'verse') {
      lines.push(`${who} asked for Scripture. Share ${opts.local ? 'the verse' : 'one or two of the verses'} below.`);
    } else if (turn.faithTalk && !turn.feelings.length) {
      lines.push(`${who} is talking about their own faith. Answer sincerely and gently, without judging. If it helps, you may share one of the verses below.`);
    } else {
      const words = turn.feelings.map((f) => FEELING_WORDS[f]).filter(Boolean).join(', ');
      lines.push(`${who} seems to be feeling ${words || 'discouraged'}. Respond to how they feel and to their question first. If it fits naturally, you may then share one of the verses below to encourage them; it is fine not to.${opts.local ? '' : ' You may also offer, gently and without pressure, to pray with them.'}`);
    }
    if (turn.passages.length) {
      lines.push(`Checked verses (${TRANSLATION.name}, ${TRANSLATION.note}). Quote a verse exactly as written, inside quotation marks, followed by its reference and "(${TRANSLATION.code})":`);
      for (const p of turn.passages) {
        lines.push(`  • ${p.ref}: "${passageText(p)}"${p.context && !opts.local ? `\n    Context (not Scripture): ${p.context}.` : ''}`);
      }
      lines.push(opts.local
        ? 'Quote no other Bible text. Then explain the verse simply in one or two sentences.'
        : 'Quote no other Bible text, and never put "(WEB)" after words you remember rather than read here. After a verse, explain its meaning simply in a sentence or two and relate it to the student.');
    }
    if (turn.unlisted.length) {
      lines.push(`The student named ${turn.unlisted.join(', ')}, which is not in your checked verses: do not quote it. Give the reference, and paraphrase it only if you are sure of its meaning, labelled "(paraphrase)"; otherwise say you are not sure of the exact wording and suggest reading it in their Bible.`);
    }
    if (LANG_NOTE[opts.language]) lines.push(LANG_NOTE[opts.language]);
  }
  if (!lines.length) return '';
  return opts.local ? lines.join(' ') : `Faith and Scripture for this message:\n${lines.map((l) => (l.startsWith('  ') ? l : `- ${l}`)).join('\n')}`;
}

// ---------------------------------------------------------------------------------------------
// Finding verse references in text (what the student asked for, what HIMMEL cited)

const LIBRARY_BOOKS: Record<string, string> = {
  proverbs: 'PRO', prov: 'PRO', kawikaan: 'PRO',
  philippians: 'PHI', phil: 'PHI', php: 'PHI', filipos: 'PHI',
  isaiah: 'ISA', isa: 'ISA', isaias: 'ISA',
  jeremiah: 'JER', jer: 'JER', jeremias: 'JER',
  joshua: 'JOS', josh: 'JOS', josue: 'JOS',
  romans: 'ROM', rom: 'ROM', roma: 'ROM',
  matthew: 'MAT', matt: 'MAT', mt: 'MAT', mateo: 'MAT',
  psalm: 'PSA', psalms: 'PSA', ps: 'PSA', psa: 'PSA', awit: 'PSA', 'mga awit': 'PSA', salmo: 'PSA',
  '1 corinthians': '1CO', '1 cor': '1CO', '1 corinto': '1CO',
  '2 corinthians': '2CO', '2 cor': '2CO', '2 corinto': '2CO',
  galatians: 'GAL', gal: 'GAL', galacia: 'GAL',
  lamentations: 'LAM', lam: 'LAM', panaghoy: 'LAM',
  john: 'JOH', juan: 'JOH', jn: 'JOH',
  james: 'JAM', jas: 'JAM', santiago: 'JAM',
  '2 timothy': '2TI', '2 tim': '2TI', '2 timoteo': '2TI',
  colossians: 'COL', col: 'COL', colosas: 'COL',
};
/** Every other book (English names), to recognise references that are not in the library. */
const OTHER_BOOKS = [
  'genesis', 'exodus', 'leviticus', 'numbers', 'deuteronomy', 'judges', 'ruth', 'samuel', 'kings', 'chronicles', 'ezra', 'nehemiah',
  'esther', 'job', 'ecclesiastes', 'song of solomon', 'song of songs', 'ezekiel', 'daniel', 'hosea', 'joel', 'amos', 'obadiah',
  'jonah', 'micah', 'nahum', 'habakkuk', 'zephaniah', 'haggai', 'zechariah', 'malachi', 'mark', 'luke', 'acts', 'corinthians',
  'ephesians', 'thessalonians', 'timothy', 'titus', 'philemon', 'hebrews', 'peter', 'jude', 'revelation', 'deut', 'eph', 'heb', 'rev',
];
const BOOK_NAMES = [...new Set([...Object.keys(LIBRARY_BOOKS).map((k) => k.replace(/^[123] /, '')), ...OTHER_BOOKS])].sort((a, b) => b.length - a.length);
/** Names that are also ordinary words or short abbreviations ("numbers 3:1", "job 9:5"): they count only when capitalised. */
const AMBIGUOUS = new Set(['numbers', 'job', 'mark', 'acts', 'judges', 'kings', 'ps', 'psa', 'col', 'gal', 'rom', 'lam', 'mt', 'jn', 'isa', 'jer', 'prov', 'phil', 'php', 'matt', 'josh', 'jas', 'heb', 'eph', 'rev', 'deut', 'cor', 'tim', 'roma', 'juan', 'awit', 'salmo']);
const REF_RE = new RegExp(String.raw`\b(?:([123])\s*)?(${BOOK_NAMES.map((b) => b.replace(/ /g, '\\s+')).join('|')})\.?\s+(\d{1,3}):(\d{1,3})(?:\s*[-‐‑‒–—]\s*(\d{1,3}))?`, 'gi');

export interface VerseRef {
  /** As written in the text. */
  ref: string;
  passage?: Passage;
  /** The verses named, e.g. [6] or [6, 7]. */
  verses: number[];
}

export function parseReferences(text: string): VerseRef[] {
  const out: VerseRef[] = [];
  for (const m of text.matchAll(REF_RE)) {
    const name = m[2].toLowerCase().replace(/\s+/g, ' ');
    if (AMBIGUOUS.has(name) && !/^[A-Z]/.test(m[2])) continue;
    const key = m[1] ? `${m[1]} ${name}` : name;
    const code = LIBRARY_BOOKS[key];
    const chapter = Number(m[3]);
    const from = Number(m[4]);
    const to = m[5] ? Math.max(from, Number(m[5])) : from;
    const verses = Array.from({ length: Math.min(to - from + 1, 50) }, (_, i) => from + i);
    const passage = code ? PASSAGES.find((p) => p.book === code && p.chapter === chapter && p.verses.some((v) => verses.includes(v.v))) : undefined;
    out.push({ ref: m[0].replace(/\s+/g, ' ').trim(), passage, verses });
  }
  return out;
}

const loose = (s: string) => norm(s).replace(/\byahweh's\b/g, "the lord's").replace(/\byahweh\b/g, 'the lord').replace(/[^a-z0-9' ]+/g, ' ').replace(/'/g, '').replace(/\s+/g, ' ').trim();

export interface VerseMention {
  ref: string;
  passage?: Passage;
  /** The reply contains the passage's words exactly (punctuation and capitals aside). */
  quotedExactly: boolean;
}

/** References cited in a reply, each checked against the library. */
export function findVerseMentions(text: string): VerseMention[] {
  const seen = new Set<string>();
  const out: VerseMention[] = [];
  const body = loose(text);
  for (const r of parseReferences(text)) {
    const key = r.passage?.id ?? r.ref.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const named = r.passage?.verses.filter((v) => r.verses.includes(v.v)) ?? [];
    const quotedExactly = named.length > 0 && named.every((v) => body.includes(loose(v.shown)));
    out.push({ ref: r.ref, passage: r.passage, quotedExactly });
  }
  return out;
}

export function passageById(id: string): Passage | undefined {
  return PASSAGES.find((p) => p.id === id);
}

/** A verse for a moment the app scripts itself (e.g. an exam result), chosen by topic and seed. */
export function verseFor(topics: VerseTopic[], seed: string): Passage {
  const pool = PASSAGES.filter((p) => p.topics.some((t) => topics.includes(t)));
  const list = pool.length ? pool : PASSAGES;
  return list[hash(seed) % list.length];
}
