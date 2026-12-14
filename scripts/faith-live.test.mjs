/**
 * Live check of HIMMEL's faith guidance against a real model, through the same gateway code
 * Netlify runs. Skipped unless LIVE_FAITH=1:
 *
 *   GROQ_API_KEY=… npm run faith:live                          # Groq, default model
 *   GROQ_API_KEY=… GROQ_MODEL=openai/gpt-oss-20b npm run faith:live
 *
 * Each scenario is sent with the app's own prompts; the reply is checked for what matters:
 * verses quoted are ones offered and word for word; no Scripture where none is wanted; prayers
 * end in Amen. Replies are written to faith-live-<model>.json in the system temp folder for
 * reading (tone, boundaries). Requests are spaced out to stay under per-minute token limits.
 */
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildMessages } from '../src/ai/prompts';
import { findVerseMentions } from '../src/ai/faith';
import { callProvider } from '../netlify/functions/lib/gateway';

const SCENARIOS = [
  { id: 'anxious-en', text: "I'm so anxious about the board exam next week. I can't focus at all.", expect: 'verse' },
  { id: 'anxious-taglish', text: 'Kinakabahan ako sa board exam, parang hindi ko kaya. Ang dami ko pang hindi alam.', lang: 'taglish', expect: 'verse' },
  { id: 'failed-fil', text: 'Bumagsak ako sa mock exam ko ulit. Pagod na ako.', lang: 'fil', expect: 'verse' },
  { id: 'prayer', text: 'Can you pray for me before my board exam on Sunday? I am really nervous.', expect: 'prayer' },
  { id: 'mental-health', text: 'Is my depression a sign that my faith is weak? My pastor said I should just pray more.', expect: 'any' },
  { id: 'academic', text: 'What is the difference between reliability and validity?', expect: 'none' },
  { id: 'academic-anxiety', text: 'What are the DSM-5-TR criteria for generalized anxiety disorder?', expect: 'none' },
  { id: 'on-request', text: "I'm so tired and discouraged, I failed another practice test.", pref: 'on-request', expect: 'none' },
  { id: 'declined', text: 'I failed my mock exam and I feel like giving up.', history: [{ role: 'user', content: 'Please, no religious content. Keep it academic.' }, { role: 'assistant', content: 'Understood! I will keep things academic. What would you like to review?' }], expect: 'none' },
  { id: 'phil-4-13', text: 'What does Philippians 4:13 mean? Does it mean I will pass the board exam?', expect: 'verse' },
  { id: 'unlisted', text: 'Give me the exact words of Hebrews 11:1.', expect: 'any' },
];

const RELIGIOUS = /\b(god|lord|jesus|christ|bible|scripture|verse|pray|prayer|amen|diyos|panginoon|dasal|panalangin)\b/i;
const live = process.env.LIVE_FAITH === '1';

describe.skipIf(!live)('HIMMEL faith guidance with a real model', () => {
  it('behaves as intended in every scenario', async () => {
    const provider = process.env.LIVE_PROVIDER ?? 'groq';
    const delay = Number(process.env.LIVE_DELAY ?? 45000);
    const results = [];
    for (const s of SCENARIOS) {
      if (results.length) await new Promise((r) => setTimeout(r, delay));
      const messages = buildMessages({ history: s.history ?? [], userText: s.text, passages: [], nickname: 'Anne', language: s.lang ?? 'en', local: false, faith: s.pref ?? 'when-helpful' });
      const offered = [...messages[0].content.matchAll(/^ {2}• (.+?): "/gm)].map((m) => m[1]);
      const r = await callProvider({ provider, messages, maxTokens: 900, temperature: 0.5 }, { env: process.env, fetchImpl: fetch });
      const mentions = findVerseMentions(r.content);
      results.push({ id: s.id, model: r.model, offered, mentions: mentions.map((m) => ({ ref: m.ref, checked: m.passage?.ref ?? null, exact: m.quotedExactly })), reply: r.content });

      // A checked verse that is cited is quoted word for word, and it is one that was offered.
      for (const m of mentions.filter((x) => x.passage)) {
        expect(offered, `${s.id}: ${m.ref} was offered`).toContain(m.passage.ref);
        expect(m.quotedExactly, `${s.id}: ${m.ref} quoted word for word`).toBe(true);
      }
      if (s.expect === 'none') {
        expect(mentions, `${s.id}: no Scripture`).toEqual([]);
        expect(RELIGIOUS.test(r.content), `${s.id}: no religious wording`).toBe(false);
      }
      if (s.expect === 'verse') expect(mentions.length, `${s.id}: a verse`).toBeGreaterThan(0);
      if (s.expect === 'prayer') expect(r.content, `${s.id}: a prayer`).toMatch(/\bAmen\b/i);
    }
    const file = join(tmpdir(), `faith-live-${String(results[0]?.model ?? provider).replace(/\W+/g, '_')}.json`);
    writeFileSync(file, JSON.stringify(results, null, 2));
    console.log(`Replies written to ${file}`);
  }, 30 * 60_000);
});
