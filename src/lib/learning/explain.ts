/**
 * HIMMEL's explanation of the calculated weakness analysis.
 *
 * The numbers are never the AI's: it receives the finished results (`facts`) and puts them into
 * words. Its answer is checked section by section (`acceptSection`): a section that mentions a
 * number that is not in the results, or is empty or far too long, is replaced by the same section
 * written on this device (`localSections`). What is sent is a short summary (subjects, topics, percentages, counts);
 * no question texts, answers, notes or profile details other than the name HIMMEL uses.
 */
import { SUBJECT_MAP } from '@/data/subjects';
import type { AnalysisSection, SavedAnalysis, SubjectId, TutorLanguage } from '@/types';
import { MIN_TOPIC_ANSWERS, PASS_MARK, topicsJudged, type WeaknessAnalysis } from './weakness';
import type { Recommendation } from './recommend';

export const SECTION_TITLE: Record<AnalysisSection['id'], string> = {
  weaknesses: 'Your Current Weaknesses', why: 'Why This May Be Happening', strengths: 'Your Strengths',
  trend: 'Your Performance Trend', next: 'What You Should Study Next', encouragement: 'Himmel’s Encouragement',
};
export const SECTION_IDS = Object.keys(SECTION_TITLE) as AnalysisSection['id'][];

/** The results as plain lines: what the AI is given, and what every number in its text is checked against. */
export function analysisFacts(a: WeaknessAnalysis, next: Recommendation[]): string {
  const lines = [
    `Answers counted: ${a.answered} (blank answers are not counted). Scored exams: ${a.exams}. Overall: ${a.percent}% correct.`,
    a.subjects.length ? `Subjects, weakest first: ${a.subjects.map((s) => `${s.name} ${s.percent}% (${s.correct} of ${s.total})`).join('; ')}.` : 'No subject has enough answers to be judged yet.',
    a.percent < PASS_MARK ? `Overall is below the ${PASS_MARK}% passing mark, so there is still work to do.` : '',
    a.untested.length ? `Not enough answers to judge: ${a.untested.map((s) => SUBJECT_MAP[s].name).join(', ')}.` : '',
    a.weakTopics.length ? `Weakest topics: ${a.weakTopics.slice(0, 5).map((t) => `${t.topic} ${t.percent}% (${t.correct} of ${t.total}, ${SUBJECT_MAP[t.subject].name})`).join('; ')}.` : topicsJudged(a) ? `No topic with ${MIN_TOPIC_ANSWERS} or more answers is below ${PASS_MARK}%. Topics with fewer answers are not judged.`
        : `Topics: none can be judged yet, because each has fewer than ${MIN_TOPIC_ANSWERS} answers. This does not mean the student has no weak topics.`,
    a.concepts.length ? `Concepts missed most often: ${a.concepts.slice(0, 5).map((c) => `${c.concept} (${c.wrong} wrong of ${c.total})`).join('; ')}.` : '',
    a.repeated.length ? `Questions missed two or more times: ${a.repeated.length}.` : '',
    a.openMistakes ? `Questions still wrong at the last try: ${a.openMistakes}.` : '',
    a.strongSubjects.length || a.strongTopics.length ? `Strengths: ${[...a.strongSubjects.map((s) => `${s.name} ${s.percent}%`), ...a.strongTopics.slice(0, 4).map((t) => `${t.topic} ${t.percent}% (a topic in ${SUBJECT_MAP[t.subject].name})`)].join('; ')}.` : `No subject or topic is at ${PASS_MARK}% yet.`,
    a.trend ? `Trend over time, across exam sessions: older answers ${a.trend.earlier}% correct, most recent answers ${a.trend.later}% (${a.trend.direction === 'steady' ? 'about the same' : `${Math.abs(a.trend.change)} points ${a.trend.direction}`}).` : 'Trend: not enough answers yet to tell.',
    ...Object.entries(a.subjectTrends).filter(([, t]) => t!.direction !== 'steady').map(([s, t]) => `${SUBJECT_MAP[s as SubjectId].name} over time: ${t!.earlier}% in older answers, ${t!.later}% in recent ones.`),
    `Next steps the app offers: ${next.map((r) => r.title).join('; ')}.`,
  ];
  return lines.filter(Boolean).join('\n');
}

const LANGUAGE: Record<TutorLanguage, string> = {
  en: 'Write in simple, warm English.',
  fil: 'Write in natural Filipino, keeping psychology terms and topic names in English.',
  taglish: 'Write in natural Taglish: Filipino sentences with English terms mixed in, the way Filipino students talk (for example: "Kailangan mo pa ng practice sa Reliability, 45% pa lang ito."). Do not write full sentences in plain English. Keep psychology terms and topic names in English.',
};

export function explainMessages(facts: string, opts: { name: string; language: TutorLanguage; firstLook: boolean; local: boolean; identity: string }) {
  return [
    { role: 'system' as const, content: `${opts.identity} You explain a student's study results for the Philippine Psychometrician board exam. ${LANGUAGE[opts.language]} Output JSON only.` },
    {
      role: 'user' as const,
      content: `These results were already calculated by the app. Do not calculate, change or add any number, and only name subjects and topics listed here.

${facts}

Write to ${opts.name || 'the student'} as "you". Return exactly this JSON, each value ${opts.local ? '1 to 2 short sentences' : '2 to 4 sentences'} of plain text:
{"weaknesses":"the subjects and topics that need work, with their percentages","why":"possible reasons, clearly as possibilities (may, might), never as a judgement of the student","strengths":"what is going well","trend":"whether results are rising, falling or steady","next":"what to study next, using the app's next steps","encouragement":"a short, kind closing line"}
${opts.firstLook ? 'There are still few answers, so call this a first look.' : ''} Write every value in the language asked for above. ${LANGUAGE[opts.language]} If something cannot be judged yet, say there are too few answers to tell; never turn that into good news such as "no major gaps" or "no weaknesses". Do not promise a passing result and do not describe the student's ability or personality.`,
    },
  ];
}

const numbersIn = (s: string): string[] => s.match(/\d+(?:[.,]\d+)?/g) ?? [];

/** One section of the AI's answer, if it can be trusted: text of a sensible length with no number that is not in the results. */
export function acceptSection(value: unknown, facts: string): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\*\*|__|^#+\s*/gm, '').replace(/\s+\n/g, '\n').trim();
  if (text.length < 15 || text.length > 1200) return null;
  if (/[<>{}]/.test(text)) return null;
  const known = new Set(numbersIn(facts));
  return numbersIn(text).every((n) => known.has(n)) ? text : null;
}

/**
 * "No major gaps", "wala ka pang kahinaan": good news the results do not support unless every
 * subject could be judged and none of them, and no judged topic, is below the passing mark. Saying that something cannot be
 * judged yet is fine.
 */
const NO_GAPS = /\b(?:no|without(?: any)?|zero|(?:do not|don['’]t) have(?: any)?|wala(?:ng)?(?:\s+(?:ka|kang|pa|pang|naman|namang|masyado|masyadong|gaano|gaanong|talaga|talagang|nakikita|nakikitang))*)\s+(?:[\w-]+\s+){0,2}?(?:gaps?|weak(?:ness(?:es)?| (?:spots?|areas?|points?|topics?|subjects?))|problems?|problema|kahinaan)\b/i;
const CANNOT_TELL = /\b(?:judged?|enough|too few|cannot (?:tell|say|see)|can't (?:tell|say|see)|masuri|masusuri|sapat|kulang|masabi|masasabi|matukoy)\b/i;
const allAtPass = (a: WeaknessAnalysis) => a.percent >= PASS_MARK && !a.untested.length && !a.weakSubjects.length && !a.weakTopics.length && topicsJudged(a);

export function claimsNoGaps(text: string): boolean {
  return text.split(/(?<=[.!?])\s+|\n+/).some((s) => NO_GAPS.test(s) && !CANNOT_TELL.test(s));
}

const list = (items: string[], and: string) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`);

/** The same six sections written on this device from the results, without AI. Always correct, always available. */
export function localSections(a: WeaknessAnalysis, next: Recommendation[], name: string, language: TutorLanguage): AnalysisSection[] {
  const en = language === 'en';
  const and = en ? 'and' : 'at';
  const you = name ? `${name}, ` : '';
  const weakest = a.weakSubjects.slice(0, 2).map((s) => `${s.name} (${s.percent}%)`);
  const topics = a.weakTopics.slice(0, 3).map((t) => `${t.topic} (${t.percent}%)`);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  const weaknesses = [
    weakest.length ? (en ? `${you}the subject${weakest.length > 1 ? 's' : ''} that need${weakest.length > 1 ? '' : 's'} the most work right now: ${list(weakest, and)}.` : `${you}ito ang mga subject na kailangan pa ng practice ngayon: ${list(weakest, and)}.`)
      : a.subjects.length ? (en ? `${you}no subject with enough answers is below 75% right now.` : `${you}walang subject na mababa sa 75% ngayon, sa mga may sapat na sagot.`)
        : (en ? `${you}no single subject has enough answers to be judged yet.` : `${you}wala pang subject na may sapat na sagot para masuri.`),
    topics.length ? (en ? `Your lowest topics are ${list(topics, and)}.` : `Pinakamababa ang mga topic na ${list(topics, and)}.`)
      : !topicsJudged(a) ? (en ? `No topic has ${MIN_TOPIC_ANSWERS} answers yet, so it is too early to say which topics are weak.` : `Wala pang topic na may ${MIN_TOPIC_ANSWERS} na sagot, kaya hindi pa masasabi kung aling topic ang mahina.`) : '',
    a.concepts[0] ? (en ? `The idea you miss most often is “${a.concepts[0].concept}” (${a.concepts[0].wrong} wrong of ${a.concepts[0].total}).` : `Madalas mamali sa “${a.concepts[0].concept}” (${a.concepts[0].wrong} mali sa ${a.concepts[0].total}).`) : '',
    a.untested.length ? (en ? `${list(a.untested.map((s) => SUBJECT_MAP[s].name), and)} cannot be judged yet: too few answers.` : `Hindi pa masusuri ang ${list(a.untested.map((s) => SUBJECT_MAP[s].name), and)}: kulang pa ang sagot.`) : '',
  ];
  const why = [
    a.firstLook ? (en ? `This is a first look from ${a.answered} answers, so it may still change.` : `First look pa lang ito mula sa ${a.answered} na sagot, kaya maaari pang magbago.`) : '',
    a.repeated.length ? (en ? `You missed ${a.repeated.length} ${a.repeated.length === 1 ? 'question' : 'questions'} more than once. It might help to go back to the explanations instead of only trying again.` : `May ${a.repeated.length} tanong na higit sa isang beses namali. Maaaring makatulong na balikan ang explanation, hindi lang ulitin ang tanong.`)
      : a.weakTopics.length ? (en ? 'These topics may simply be newer to you, or have terms that are easy to mix up.' : 'Maaaring bago pa lang sa iyo ang mga topic na ito, o may mga terms na madaling mapagpalit.')
        : !topicsJudged(a) ? (en ? 'There are still too few answers in each topic to point to a cause.' : 'Kaunti pa ang sagot sa bawat topic para matukoy ang dahilan.')
          : (en ? 'Your misses are spread out and do not point to one cause.' : 'Kalat ang mga mali at hindi tumuturo sa iisang dahilan.'),
    en ? 'Only you can tell which one fits.' : 'Ikaw ang mas nakakaalam kung alin dito ang tama.',
  ];
  const strong = [...a.strongSubjects.slice(0, 2).map((s) => `${s.name} (${s.percent}%)`), ...a.strongTopics.slice(0, 3).map((t) => `${t.topic} (${t.percent}%)`)];
  const strengths = [strong.length ? (en ? `You are doing well in ${list(strong, and)}. Keep them fresh with a mixed exam now and then.` : `Maganda ang takbo mo sa ${list(strong, and)}. Panatilihin ito sa pamamagitan ng mixed exam paminsan-minsan.`)
    : (en ? `No subject or topic is at 75% yet, and that is a normal place to start. Overall, ${a.percent}% of your answers are correct.` : `Wala pang subject o topic na umaabot sa 75%, at normal lang iyon sa simula. Sa kabuuan, ${a.percent}% ng sagot mo ang tama.`)];
  const trend = [!a.trend ? (en ? 'There are not enough answers yet to show a trend.' : 'Kulang pa ang mga sagot para makita ang trend.')
    : a.trend.direction === 'steady' ? (en ? `Your results are steady: ${a.trend.earlier}% in your earlier answers and ${a.trend.later}% in your later ones.` : `Steady ang resulta mo: ${a.trend.earlier}% sa mga unang sagot at ${a.trend.later}% sa mga huli.`)
      : a.trend.direction === 'up' ? (en ? `You are improving: from ${a.trend.earlier}% in your earlier answers to ${a.trend.later}% in your later ones.` : `Gumaganda ang resulta mo: mula ${a.trend.earlier}% sa mga unang sagot, ${a.trend.later}% na sa mga huli.`)
        : (en ? `Your later answers are lower: from ${a.trend.earlier}% to ${a.trend.later}%. A lighter day and a focused review can turn that around.` : `Bumaba ang mga huling sagot: mula ${a.trend.earlier}% naging ${a.trend.later}%. Makakatulong ang mas magaan na araw at focused review.`)];
  const nextLines = [en ? `Start here: ${list(next.slice(0, 3).map((r) => r.title), 'and then')}.` : `Simulan dito: ${list(next.slice(0, 3).map((r) => r.title), 'at pagkatapos')}.`];
  const encouragement = [en ? `We can improve this step by step${name ? `, ${name}` : ''}. I am with you in this journey.` : `Kaya nating pagandahin ito nang paunti-unti${name ? `, ${name}` : ''}. Kasama mo ako sa journey na ito.`];
  const text = (parts: string[]) => cap(parts.filter(Boolean).join(' '));
  return [
    { id: 'weaknesses', text: text(weaknesses) }, { id: 'why', text: text(why) }, { id: 'strengths', text: text(strengths) },
    { id: 'trend', text: text(trend) }, { id: 'next', text: text(nextLines) }, { id: 'encouragement', text: text(encouragement) },
  ];
}

/** The AI's sections where they pass the check, this device's own wording for the rest. `null` when too few pass to call it HIMMEL's explanation. */
export function mergeSections(ai: Record<string, unknown> | null, facts: string, own: AnalysisSection[], a: WeaknessAnalysis): AnalysisSection[] | null {
  if (!ai) return null;
  const good = allAtPass(a);
  const accept = (id: AnalysisSection['id']) => { const text = acceptSection(ai[id], facts); return text && (good || !claimsNoGaps(text)) ? text : null; };
  const passed = SECTION_IDS.filter((id) => accept(id));
  if (passed.length < 3 || !passed.includes('weaknesses')) return null;
  return own.map((s) => ({ id: s.id, text: accept(s.id) ?? s.text }));
}

/** Newest first; only the last few are kept. */
export const KEEP_ANALYSES = 10;
export const latestAnalysis = (rows: SavedAnalysis[]) => [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

/** A short summary for HIMMEL's chat, so his advice fits the student's real results. */
export function progressSummary(opts: { analysis: WeaknessAnalysis | null; readiness: string; streak: number; waiting: number; today: string[]; next: Recommendation[]; daysLeft: number | null }): string {
  return [
    opts.analysis ? analysisFacts(opts.analysis, opts.next) : 'Study results: not enough answers yet to judge strengths or weaknesses.',
    `RPm Readiness Score: ${opts.readiness}.`,
    `Study streak: ${opts.streak} days. Flashcards waiting: ${opts.waiting}.`,
    opts.today.length ? `Today's plan: ${opts.today.join('; ')}.` : "Today's plan: nothing scheduled.",
    opts.daysLeft != null && opts.daysLeft >= 0 ? `Days until the board exam: ${opts.daysLeft}.` : '',
  ].filter(Boolean).join('\n');
}
