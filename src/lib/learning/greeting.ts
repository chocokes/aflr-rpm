/**
 * What HIMMEL says when the app is opened. Put together on this device from fixed sentences and the
 * examinee's real records (no AI, works offline). Every number and achievement mentioned comes from
 * those records; with nothing recorded yet, the greeting says nothing about progress.
 */
import { headlineScore, scoreText } from '@/lib/exam/scoring';
import { submissionDate } from '@/lib/analytics';
import { SUBJECT_MAP } from '@/data/subjects';
import { daysBetween, localDate, parseLocalDate } from '@/lib/utils';
import type { Profile, Settings, TutorLanguage } from '@/types';
import { overdueCards, type LearningData } from './data';
import { planStatus } from './plan';
import { recommend } from './recommend';
import { currentStreak } from './xp';

export type GreetingStyle = NonNullable<Settings['greetingStyle']>;
/** What the middle sentence is about (kept so the same one is not used twice in a row). */
export type GreetingTopic = 'none' | 'new' | 'away' | 'exam-soon' | 'streak' | 'good-exam' | 'hard-exam' | 'goal-done' | 'plan' | 'cards' | 'cheer';
export interface Greeting { text: string; topic: GreetingTopic; language: TutorLanguage }

type Line = Record<TutorLanguage, string>;
const pickBy = <T,>(list: T[], seed: number): T => list[Math.abs(seed) % list.length];

export function greetingLanguage(s: Pick<Settings, 'greetingLanguage' | 'language'>): TutorLanguage {
  return !s.greetingLanguage || s.greetingLanguage === 'app' ? s.language : s.greetingLanguage;
}

/** The name HIMMEL uses: the nickname, else the first name, else none. */
export function callName(p: Pick<Profile, 'nickname' | 'fullName'>): string {
  return p.nickname.trim() || p.fullName.trim().split(/\s+/)[0] || '';
}

export function partOfDay(hour: number): 'morning' | 'afternoon' | 'evening' {
  return hour >= 4 && hour < 12 ? 'morning' : hour >= 12 && hour < 18 ? 'afternoon' : 'evening';
}

const HELLO: Record<TutorLanguage, Record<'morning' | 'afternoon' | 'evening', string>> = {
  en: { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening' },
  taglish: { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening' },
  fil: { morning: 'Magandang umaga', afternoon: 'Magandang hapon', evening: 'Magandang gabi' },
};

const READY: Line[] = [
  { en: "Ready for today's review? Let's take another step toward your RPm dream!", taglish: "Ready ka na ba for today's review? Let's make another step toward your RPm dream!", fil: 'Handa ka na ba sa review ngayong araw? Isang hakbang na naman tungo sa pangarap mong maging RPm!' },
  { en: "Good to see you. Let's review a little and learn something that stays.", taglish: "Masaya akong makita ka. Mag-review tayo kahit kaunti, basta tuloy-tuloy.", fil: 'Masaya akong makita ka. Mag-aral tayo kahit kaunti, basta tuloy-tuloy.' },
  { en: "One topic at a time. Let's begin when you are ready.", taglish: 'One topic at a time lang. Magsimula tayo kapag ready ka na.', fil: 'Isa-isang paksa lang. Magsimula tayo kapag handa ka na.' },
];
const CHEER: Line[] = [
  { en: 'You do not need a perfect day, only an honest one. I am right here with you.', taglish: 'Hindi kailangang perfect ang araw mo, basta tapat ang effort. Nandito lang ako.', fil: 'Hindi kailangang perpekto ang araw mo, basta tapat ang pagsisikap. Nandito lang ako.' },
  { en: 'Small steps still count. Let us make one today, together.', taglish: 'Counted pa rin ang small steps. Gawin natin ang isa ngayon, magkasama.', fil: 'Mahalaga pa rin ang maliliit na hakbang. Gawin natin ang isa ngayon, magkasama.' },
  { en: 'Every question you study is one you will recognise later. You can do this!', taglish: 'Bawat tanong na pinag-aaralan mo, makikilala mo na mamaya. Kaya mo ito!', fil: 'Bawat tanong na pinag-aaralan mo ay makikilala mo na sa susunod. Kaya mo ito!' },
];

interface Candidate { topic: GreetingTopic; line: Line }

/** True statements about the records that fit now, the most useful first. */
export function greetingFacts(data: LearningData, profile: Pick<Profile, 'examDate'>, settings: Pick<Settings, 'dailyGoalQuestions'>): Candidate[] {
  const out: Candidate[] = [];
  const today = localDate(data.now);
  if (!data.activeDates.size) {
    return [{ topic: 'new', line: { en: "A short practice exam is a good first step: it shows us where to start.", taglish: 'Magandang first step ang short practice exam para makita natin kung saan magsisimula.', fil: 'Magandang unang hakbang ang maikling pagsusulit para makita natin kung saan magsisimula.' } }];
  }
  const last = [...data.activeDates].filter((d) => d <= today).sort().pop();
  const away = last ? daysBetween(parseLocalDate(last), data.now) : 0;
  if (away >= 3) out.push({ topic: 'away', line: { en: `It has been ${away} days since your last study session. Welcome back! Let's start light today.`, taglish: `${away} days na since your last study session. Welcome back! Light lang muna tayo today.`, fil: `${away} araw na mula noong huli kang nag-aral. Maligayang pagbabalik! Magaan lang muna tayo ngayon.` } });

  const left = profile.examDate ? daysBetween(data.now, parseLocalDate(profile.examDate)) : null;
  if (left === 0) out.push({ topic: 'exam-soon', line: { en: 'Today is your board exam. Breathe, read each question well, and trust your preparation.', taglish: 'Today na ang board exam mo. Hinga nang malalim, basahin nang mabuti ang bawat tanong, at magtiwala sa preparation mo.', fil: 'Ngayon na ang board exam mo. Huminga nang malalim, basahing mabuti ang bawat tanong, at magtiwala sa iyong paghahanda.' } });
  else if (left != null && left > 0 && left <= 30) out.push({ topic: 'exam-soon', line: { en: `${left} ${left === 1 ? 'day' : 'days'} to go before your board exam. Let's use today well.`, taglish: `${left} ${left === 1 ? 'day' : 'days'} na lang bago ang board exam mo. Sulitin natin ang araw na ito.`, fil: `${left} araw na lang bago ang board exam mo. Sulitin natin ang araw na ito.` } });

  const exam = data.scored[data.scored.length - 1];
  if (exam && daysBetween(parseLocalDate(submissionDate(exam)), data.now) <= 2 && exam.result!.answered >= 5) {
    const score = scoreText(exam);
    if (exam.result!.passed) out.push({ topic: 'good-exam', line: { en: `You scored ${score} on your last practice exam. Well done!`, taglish: `${score} ang score mo sa last practice exam mo. Ang galing!`, fil: `${score} ang nakuha mo sa huli mong pagsusulit. Magaling!` } });
    else {
      const weak = Object.entries(exam.result!.bySubject).sort((a, b) => a[1]!.percent - b[1]!.percent)[0]?.[0] as keyof typeof SUBJECT_MAP | undefined;
      const name = weak ? SUBJECT_MAP[weak].name : 'the hard parts';
      const short = exam.config.passingPercent - headlineScore(exam);
      if (short > 0 && short <= 10) out.push({ topic: 'hard-exam', line: { en: `You scored ${score} on your last practice exam, and ${exam.config.passingPercent}% is close. A little more ${name} will help.`, taglish: `${score} ang score mo sa last practice exam, malapit na sa ${exam.config.passingPercent}%. Konting ${name} pa.`, fil: `${score} ang nakuha mo sa huli mong pagsusulit, malapit na sa ${exam.config.passingPercent}%. Kaunting ${name} pa.` } });
      else if (short > 10) out.push({ topic: 'hard-exam', line: { en: `Your last exam was a tough one, and that is how we learn what to review. Let's look at ${name} together.`, taglish: `Medyo mahirap ang last exam mo, pero okay lang. Doon natin nalalaman ang dapat i-review. Balikan natin ang ${name}.`, fil: `Mahirap ang huli mong pagsusulit, pero ayos lang. Doon natin nalalaman ang dapat balikan. Magsimula tayo sa ${name}.` } });
    }
  }

  const todayQ = data.log.filter((l) => l.date === today).reduce((n, l) => n + (l.questions ?? 0), 0);
  if (todayQ >= settings.dailyGoalQuestions) out.push({ topic: 'goal-done', line: { en: `You already reached your goal of ${settings.dailyGoalQuestions} questions today. Anything more is a bonus.`, taglish: `Naabot mo na ang goal mong ${settings.dailyGoalQuestions} questions today. Bonus na lang ang susunod!`, fil: `Naabot mo na ang layunin mong ${settings.dailyGoalQuestions} tanong ngayong araw. Dagdag na lang ang susunod!` } });

  const streak = currentStreak(data);
  if (streak >= 2) out.push({ topic: 'streak', line: { en: `You are on a ${streak}-day study streak. Let's keep it going!`, taglish: `${streak}-day study streak ka na. Ituloy natin!`, fil: `${streak} araw ka nang sunod-sunod na nag-aaral. Ituloy natin!` } });

  const pending = data.planner.filter((it) => it.date === today && planStatus(it, today) === 'pending');
  if (pending.length) out.push({ topic: 'plan', line: { en: `You have ${pending.length} ${pending.length === 1 ? 'task' : 'tasks'} in today's study plan.`, taglish: `May ${pending.length} ${pending.length === 1 ? 'task' : 'tasks'} ka sa study plan mo today.`, fil: `May ${pending.length} gawain ka sa iyong plano ngayong araw.` } });
  const overdue = overdueCards(data.cards, data.now).length;
  if (overdue >= 3) out.push({ topic: 'cards', line: { en: `${overdue} flashcards are waiting for you. Ten minutes will bring them back.`, taglish: `May ${overdue} flashcards na naghihintay sa iyo. Ten minutes lang, babalik na sila sa memory mo.`, fil: `May ${overdue} flashcard na naghihintay sa iyo. Sampung minuto lang at maaalala mo na ulit.` } });
  return out;
}

export interface GreetingInput {
  data: LearningData;
  profile: Pick<Profile, 'nickname' | 'fullName' | 'examDate'>;
  settings: Pick<Settings, 'language' | 'greetingLanguage' | 'greetingStyle' | 'dailyGoalQuestions'>;
  /** Topic of the previous greeting, avoided when something else is true as well. */
  last?: GreetingTopic;
  /** Chooses among equal sentences. */
  seed?: number;
}

export function composeGreeting({ data, profile, settings, last, seed = Math.floor(data.now.getTime() / 60_000) }: GreetingInput): Greeting {
  const language = greetingLanguage(settings);
  const style: GreetingStyle = settings.greetingStyle ?? 'personal';
  const name = callName(profile);
  const hello = `${HELLO[language][partOfDay(data.now.getHours())]}${name ? `, ${name}` : ''}!`;
  if (style === 'simple') return { text: `${hello} ${pickBy(READY, seed)[language]}`, topic: 'none', language };
  if (style === 'encouraging') return { text: `${hello} ${pickBy(CHEER, seed)[language]}`, topic: 'cheer', language };

  const facts = greetingFacts(data, profile, settings);
  // Time-bound news always comes first; the rest take turns.
  const urgent = facts.find((f) => f.topic === 'exam-soon' || f.topic === 'away');
  const choice = urgent && urgent.topic !== last ? urgent : facts.find((f) => f.topic !== last) ?? facts[0];
  if (!choice) return { text: `${hello} ${pickBy(READY, seed)[language]}`, topic: 'none', language };
  return { text: `${hello} ${choice.line[language]}`, topic: choice.topic, language };
}

/** The next useful step, for the button under the greeting. */
export const greetingStep = (data: LearningData) => recommend(data, 1)[0];
