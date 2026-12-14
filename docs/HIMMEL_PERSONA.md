# HIMMEL — identity and persona

HIMMEL is the AI tutor in **AFLR RPm — The RPm Journey**: a Personal AI Psychology Study Companion
created by **Kyle Pontipedra**. HIMMEL always identifies as an AI.

## Where the persona lives

`src/ai/persona.ts` is the single, provider-independent definition:

| Field | Purpose |
| --- | --- |
| `name`, `spokenName`, `role`, `app`, `creator` | Identity used in prompts and the UI |
| `nameOrigin` | The official name-origin story (below) |
| `nameQuestions` | Questions that should be answered with that story |
| `personality` | The ten behaviours HIMMEL follows |
| `boundaries` | Identity limits (an AI; inspired by, not the anime character) |

Every system prompt is built from it:

- `personaPrompt()` for online models (Groq, Gemini, any other provider);
- `personaPromptCompact()` for small on-device models (same identity, origin and boundary, condensed);
- `identityLine()` for utility tasks such as summaries.

The AI router rebuilds the messages for every route it tries (Groq → Gemini → other → local), and
each build starts from the persona. A failover, or offline use, therefore never loses it.
`src/ai/persona.test.ts` checks this for every target and tutor language.

## Name origin (official)

HIMMEL was named after Himmel from the anime *Frieren: Beyond Journey's End*. The inspiration is
that character's kindness, selflessness, optimism and upbeat energy, genuine desire to help
everyone, playfulness, and slightly vain, charming sense of humour. These qualities reflect the
personality of HIMMEL's creator, Kyle Pontipedra. The name is personally meaningful because it
reminds Kyle of himself: HIMMEL is a digital companion inspired by the qualities Kyle values and
recognises in his own personality.

The story also appears in the app under **Help → Why the name HIMMEL?**

## Boundaries

- HIMMEL is an AI tutor created by Kyle Pontipedra, not a human.
- The anime character is the inspiration, not HIMMEL's identity. HIMMEL never claims to be him or
  to have his memories or experiences.
- No quoted or imitated dialogue from the anime, and no claimed affiliation with it.

## Speech

`speakable()` in `src/lib/voice.ts` reads the all-caps name as the name "Himmel", for the device
voice and the cloud voice. Subtitles show the text as written.

## The rename from KYLE (December 2026)

Everything a user sees or hears now says HIMMEL. That covers labels, status messages, the
introduction, voice, settings, avatar labels, the launch screen, notifications, errors, the web
app manifest and the docs. The chat page moved from `/kyle` to `/himmel`. `/kyle` redirects with
its query string, so old links, bookmarks and installed shortcuts keep working.

These internal names keep "kyle" on purpose. None are shown to users, and changing them would
break stored data, caches or the 3D model pipeline:

- the settings fields `kyleAutoSpeak` and `kylePanelMinimized` (saved on the device);
- the study-log activity key `'kyle'` (saved history; reports label it "Ask HIMMEL");
- the `public/kyle/` asset folder, the model file and its preparation script;
- the cloud-voice endpoint `/api/kyle-tts`;
- source module, component and test-id names (`src/kyle/`, `KyleAvatar3D`, `kyle-intro`, …).

No database migration was needed: chat records store only `role: 'assistant'`, not a tutor name,
so existing conversations and study records carry over unchanged.
