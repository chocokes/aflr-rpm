import { describe, expect, it } from 'vitest';
import { faithPromptBlock, faithTurn, findVerseMentions, parseReferences, passageText, verseFor, FAITH } from './faith';
import { personaPrompt, personaPromptCompact } from './persona';
import { buildMessages } from './prompts';
import { PASSAGES } from './verses';

const turn = (text: string, history: { role: string; content: string }[] = [], pref: 'when-helpful' | 'on-request' = 'when-helpful') => faithTurn(history, text, pref);

describe('HIMMEL faith persona', () => {
  it('is part of the full and the compact persona, for every route', () => {
    const full = personaPrompt();
    for (const v of FAITH.values) expect(full).toContain(v);
    expect(full).toContain('Christ-centered');
    expect(full).toContain(FAITH.principle);
    expect(full).toContain('not a pastor, a prophet, a divine messenger, or a replacement for God');
    expect(full).toMatch(/Never suggest that anxiety, depression or any mental illness comes from weak or insufficient faith/);
    expect(full).toMatch(/Never invent a verse/);
    expect(full).toMatch(/Respect people of every faith and of none/);
    const compact = personaPromptCompact();
    expect(compact).toContain('Christ-centered');
    expect(compact).toMatch(/never make one up/);
    expect(compact).toMatch(/weak faith/);
  });

  it('keeps the faith section the same whichever provider answers', () => {
    for (const local of [false, true]) {
      const sys = buildMessages({ history: [], userText: 'What is reliability?', passages: [], nickname: 'Anne', language: 'en', local })[0].content;
      expect(sys).toContain('Christ-centered');
    }
  });
});

describe('reading the student\'s message', () => {
  it.each([
    ["I'm so anxious about the board exam next week", 'anxiety'],
    ['Kinakabahan ako sa board exam', 'anxiety'],
    ['I failed my mock exam again', 'failure'],
    ['Bumagsak ako sa practice test', 'failure'],
    ['I feel like giving up', 'discouragement'],
    ['Pagod na ako, ayoko na', 'discouragement'],
    ["I'm exhausted and burned out", 'weariness'],
    ["I'm overwhelmed, there's so much to study", 'overwhelmed'],
    ["I can't sleep before the exam", 'sleep'],
    ["I'm so stupid, I keep forgetting everything", 'self-worth'],
    ["I don't know what to do with my future", 'uncertainty'],
  ])('notices feelings: %s', (text, topic) => {
    const t = turn(text);
    expect(t.feelings).toContain(topic);
    expect(t.share).toBe(true);
    expect(t.passages.length).toBeGreaterThan(0);
    expect(t.passages.length).toBeLessThanOrEqual(2);
  });

  it.each([
    'What is generalized anxiety disorder?',
    'Explain fear conditioning in Watson\'s Little Albert study.',
    'What is the difference between burnout and depression in I/O psychology?',
    'Explain Fowler\'s stages of faith.',
    'What does failure to thrive mean?',
    'Which theorist described the conflict of integrity vs despair and the virtue of wisdom?',
    "I'm afraid I don't understand the difference between validity and reliability.",
    "I'm down to review abnormal psych tonight!",
    'Give me 5 practice questions on test-retest reliability.',
  ])('does not take study questions for feelings: %s', (text) => {
    const t = turn(text);
    expect(t.share).toBe(false);
    expect(t.passages).toEqual([]);
    // Said explicitly: models otherwise add a remembered verse to study answers (seen live).
    const block = faithPromptBlock(t, { language: 'en', local: false });
    expect(block).toMatch(/No Bible verse or prayer in this reply/);
    expect(block).toMatch(/even from memory/);
    expect(block).not.toMatch(/Checked verses/);
  });

  it('a student talking about their own faith may be offered checked verses', () => {
    const t = turn('Is my depression a sign that my faith is weak?');
    expect(t.faithTalk).toBe(true);
    expect(t.mentalHealth).toBe(true);
    expect(t.share).toBe(true);
    expect(t.passages.length).toBeGreaterThan(0);
    const block = faithPromptBlock(t, { language: 'en', local: false });
    expect(block).toMatch(/talking about their own faith/);
    expect(block).toMatch(/Never suggest they come from weak or insufficient faith or from sin/);
    expect(turn('Explain Fowler\'s stages of faith.').faithTalk).toBe(false);
    expect(turn('Is my depression a sign that my faith is weak?', [], 'on-request').share).toBe(false);
  });

  it('answers requests for Scripture and prayer, in English and Filipino', () => {
    expect(turn('Can you share a Bible verse for my exam?').request).toBe('verse');
    expect(turn('May bersikulo ka ba para sa akin?').request).toBe('verse');
    expect(turn('Can you pray for me before my board exam?').request).toBe('prayer');
    expect(turn('Pwede mo ba akong ipagdasal?').request).toBe('prayer');
    expect(turn('Ipagdasal mo ako bukas').request).toBe('prayer');
    const exam = turn('Can you share a Bible verse for my exam?');
    expect(exam.share).toBe(true);
    expect(exam.passages.some((p) => p.topics.includes('wisdom') || p.topics.includes('fear') || p.topics.includes('anxiety') || p.topics.includes('motivation'))).toBe(true);
  });

  it('"only when I ask": no Scripture for feelings, but requests are still answered', () => {
    const t = turn("I'm so anxious about the board exam", [], 'on-request');
    expect(t.share).toBe(false);
    expect(t.passages).toEqual([]);
    expect(faithPromptBlock(t, { language: 'en', local: false })).toMatch(/only when they request them\. Keep this reply free of religious content/);
    const asked = turn('Please give me a verse about anxiety', [], 'on-request');
    expect(asked.share).toBe(true);
    expect(asked.passages[0].topics).toContain('anxiety');
  });

  it('respects "no religious content" for the rest of the conversation, until asked again', () => {
    const history = [{ role: 'user', content: 'Please, no religious content. Just academics.' }, { role: 'assistant', content: 'Of course.' }];
    const t = turn("I'm so stressed about the exam", history);
    expect(t.declined).toBe(true);
    expect(t.share).toBe(false);
    expect(faithPromptBlock(t, { language: 'en', local: false })).toMatch(/asked for no religious content/);
    for (const optOut of ["Stop sending Bible verses", "I'm an atheist, keep it academic", 'Huwag mo nang lagyan ng verse', 'no more bible verses please']) {
      const x = turn(optOut);
      expect(x.declined, optOut).toBe(true);
      expect(x.request, optOut).toBeNull();
    }
    const again = turn('Actually, can you share a verse about hope?', history);
    expect(again.declined).toBe(false);
    expect(again.share).toBe(true);
  });

  it('puts safety first in a crisis and offers no unasked verse', () => {
    const t = turn("I'm so tired, I want to die");
    expect(t.crisis).toBe(true);
    expect(t.share).toBe(false);
    const block = faithPromptBlock(t, { language: 'en', local: false });
    expect(block).toMatch(/Safety comes first/);
    expect(block).toMatch(/1553/);
    expect(block).toMatch(/never offer a verse or prayer instead of this help/);
    // A prayer that is asked for in distress comes with the encouragement to seek help.
    const p = turn('Please pray for me, I want to die');
    expect(p.request).toBe('prayer');
    expect(faithPromptBlock(p, { language: 'en', local: false })).toMatch(/Safety comes first[\s\S]*prayer is not a replacement for help/);
  });

  it('keeps faith and psychology distinct when mental health comes up', () => {
    const t = turn('Is my depression because of a lack of faith?', [], 'on-request');
    expect(t.mentalHealth).toBe(true);
    const block = faithPromptBlock(t, { language: 'en', local: false });
    expect(block).toMatch(/Never suggest they come from weak or insufficient faith or from sin/);
    expect(block).toMatch(/evidence-based care/);
  });
});

describe('verses given to the model', () => {
  it('hands over exact checked text with the reference and translation, and forbids other quotations', () => {
    const t = turn("I'm so anxious about the board exam next week");
    const block = faithPromptBlock(t, { language: 'en', local: false, nickname: 'Anne' });
    expect(block).toMatch(/^Faith and Scripture for this message:/);
    expect(block).toMatch(/Anne seems to be feeling anxious or worried/);
    expect(block).toMatch(/World English Bible, public domain/);
    for (const p of t.passages) expect(block).toContain(`${p.ref}: "${passageText(p)}"`);
    expect(block).toMatch(/Quote no other Bible text/);
    expect(block).toMatch(/it is fine not to/);
  });

  it('small on-device models get one verse in a short instruction', () => {
    const t = faithTurn([], "I'm so anxious about the board exam next week", 'when-helpful', { max: 1 });
    expect(t.passages).toHaveLength(1);
    const block = faithPromptBlock(t, { language: 'en', local: true });
    expect(block).not.toContain('\n-');
    expect(block).toContain(passageText(t.passages[0]));
  });

  it('Filipino and Taglish replies keep the verse in English and label any translation as a paraphrase', () => {
    const t = turn('Kinakabahan ako sa board exam');
    expect(faithPromptBlock(t, { language: 'fil', local: false })).toMatch(/Keep each verse in English exactly as given, then explain it in Filipino\. If you also render it in Filipino, label that as your own paraphrase/);
    expect(faithPromptBlock(t, { language: 'taglish', local: false })).toMatch(/explain it in Taglish/);
  });

  it('a named passage that is in the library is given; one that is not is never quoted from memory', () => {
    const t = turn('What does Philippians 4:13 mean?');
    expect(t.request).toBe('verse');
    expect(t.passages[0].ref).toBe('Philippians 4:13');
    expect(faithPromptBlock(t, { language: 'en', local: false })).toMatch(/Paul wrote this about being content/);
    const u = turn('Can you explain Hebrews 11:1?');
    expect(u.unlisted).toEqual(['Hebrews 11:1']);
    expect(faithPromptBlock(u, { language: 'en', local: false })).toMatch(/Hebrews 11:1, which is not in your checked verses: do not quote it/);
  });

  it('prefers verses not quoted recently in the conversation', () => {
    const first = turn("I'm so anxious about the board exam");
    const quoted = first.passages[0];
    const history = [{ role: 'user', content: "I'm so anxious" }, { role: 'assistant', content: `"${passageText(quoted)}" — ${quoted.ref} (WEB)` }];
    const next = turn("I'm still so anxious about the board exam", history);
    expect(next.passages.map((p) => p.id)).not.toContain(quoted.id);
  });

  it('prayer requests ask for a sincere prayer that promises no results', () => {
    const block = faithPromptBlock(turn('Can you pray for me before my exam?'), { language: 'en', local: false, nickname: 'Anne' });
    expect(block).toMatch(/Anne asked for a prayer/);
    expect(block).toMatch(/do not promise outcomes such as passing the exam/);
    expect(block).toMatch(/In Jesus' name, Amen/);
  });
});

describe('checking verses in replies', () => {
  it('finds references in English and Filipino, with ranges and numbered books', () => {
    const refs = parseReferences('Read Philippians 4:6-7, 1 Corinthians 16:14, Kawikaan 3:5 and Mga Awit 23:1. See also 1 John 4:18.');
    expect(refs.map((r) => r.passage?.ref ?? `unlisted ${r.ref}`)).toEqual(['Philippians 4:6–7', '1 Corinthians 16:14', 'Proverbs 3:5–6', 'Psalm 23:1', 'unlisted 1 John 4:18']);
    expect(parseReferences('the numbers 3:1 ratio, a job 9:5 shift, mark 2:30')).toEqual([]);
    // Models often write ranges with a non-breaking hyphen.
    expect(parseReferences('(Philippians 4:6\u20117 WEB)')[0]).toMatchObject({ verses: [6, 7], passage: { ref: 'Philippians 4:6–7' } });
  });

  it('confirms an exact quotation and notices one that differs', () => {
    const p = PASSAGES.find((x) => x.ref === 'Philippians 4:6–7')!;
    const exact = findVerseMentions(`Here is a verse: "${passageText(p)}" — Philippians 4:6–7 (WEB)`);
    expect(exact).toEqual([{ ref: 'Philippians 4:6–7', passage: p, quotedExactly: true }]);
    // Punctuation and capitals aside, the words must match; another translation's wording does not.
    expect(findVerseMentions('"In nothing be anxious, but in everything by prayer and petition with thanksgiving let your requests be made known to God" (Philippians 4:6, WEB)')[0].quotedExactly).toBe(true);
    expect(findVerseMentions('"Do not be anxious about anything" (Philippians 4:6)')[0].quotedExactly).toBe(false);
    expect(findVerseMentions('As Hebrews 11:1 says…')[0]).toEqual({ ref: 'Hebrews 11:1', passage: undefined, quotedExactly: false });
  });

  it('picks a steady verse for scripted moments', () => {
    const a = verseFor(['failure', 'discouragement'], 'attempt-1');
    expect(a.topics.some((t) => t === 'failure' || t === 'discouragement')).toBe(true);
    expect(verseFor(['failure', 'discouragement'], 'attempt-1')).toBe(a);
  });
});
