# Environment variables

AFLR RPm has no cloud database and no login. The only server-side code is two Netlify Functions:

| Function | Paths | Purpose |
|---|---|---|
| `netlify/functions/ai.mts` | `/api/ai`, `/api/ai/status` | HIMMEL's online AI gateway (Groq, Gemini, one optional OpenAI-compatible provider) |
| `netlify/functions/tts.mts` | `/api/kyle-tts`, `/api/kyle-tts/status` | Optional cloud voice for HIMMEL (off unless configured) |

Every API key lives **only** in Netlify environment variables and is read by these functions at request time. The functions never return or log a key (`gateway.test.ts` and `tts.test.ts` check this, and the security e2e test scans the source and the built site for credentials).

## Where to set them

Netlify: **Site configuration → Environment variables → Add a variable**. Give each variable the **Functions** scope (it does not need the Builds scope).

> **Never prefix a key with `VITE_`.** Vite copies `VITE_*` variables into the public JavaScript bundle that every visitor downloads.

For local development, copy `.env.example` to `.env` (git-ignored). `npm run dev` serves the app only; to run the functions locally use the Netlify CLI (`netlify dev`), which reads `.env`.

The learning features (Readiness Score, Smart Flashcards, planner, XP, Weakness Analysis, greeting) need **no new variables**: HIMMEL's explanations use the same `/api/ai` gateway.

After changing a variable, redeploy (Deploys → Trigger deploy) so the functions pick it up.

## AI gateway (`/api/ai`)

HIMMEL tries the providers in this order: **Groq → Gemini → other provider → the offline model on the device**. A provider is used only when its key (and, for "other", URL and model) is set. With none set, HIMMEL still works offline once an offline model is downloaded on the device.

| Variable | Required | Default | Notes |
|---|---|---|---|
| `GROQ_API_KEY` | Recommended | – | Groq API key (console.groq.com). Sent as `Authorization: Bearer`. |
| `GROQ_MODEL` | No | `openai/gpt-oss-120b` | Any chat model your Groq account can use. |
| `GEMINI_API_KEY` | Recommended | – | Google AI Studio API key. Sent in the `x-goog-api-key` header (an API key, not an OAuth token). |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` | |
| `OTHER_AI_BASE_URL` | No | – | Base URL of any OpenAI-compatible chat-completions API, e.g. `https://api.example.com/v1`. |
| `OTHER_AI_API_KEY` | No | – | Key for that API. |
| `OTHER_AI_MODEL` | No | – | Model name for that API. All three `OTHER_AI_*` values must be set. |
| `OTHER_AI_NAME` | No | `Other provider` | Name shown in HIMMEL's status ("HIMMEL Online — Other Provider"). |

### Limits and abuse protection

| Variable | Default | Meaning |
|---|---|---|
| `AI_RATE_LIMIT_PER_MIN` | `20` | Requests per minute per visitor IP. |
| `AI_DAILY_REQUEST_CAP` | `2000` | Requests per UTC day for the whole site; above it HIMMEL falls back to the offline model. |
| `AI_MAX_OUTPUT_TOKENS` | `1200` | Upper bound on the length of any answer. A chat answer that reaches it says so and offers **Continue**. |
| `AI_PROVIDER_TIMEOUT_MS` | `8500` | Time allowed per provider before HIMMEL moves to the next one. |
| `AI_ALLOWED_ORIGINS` | – | Extra browser origins allowed to call the gateway, comma-separated (e.g. a custom domain: `https://review.example.com`). The site's own Netlify URLs (`URL`, `DEPLOY_PRIME_URL`, `DEPLOY_URL`, set by Netlify) are always allowed. |
| `AI_ALLOW_NO_ORIGIN` | – | `1` accepts AI and voice requests without an `Origin` header on Netlify. Not recommended: it makes it easier for scripts outside a browser to use your quota. (The status routes always accept a missing `Origin`, because browsers leave it out of same-origin GET requests; they reveal no keys.) |

The gateway also enforces fixed request limits: 96 KB body, 40 messages, 20,000 characters per message and 60,000 in total.

The rate limits are counted in the function's memory. Netlify may run several instances, and an instance starts fresh after it is idle, so treat these limits as a brake against abuse, not an exact meter. The real spending limits are the ones you set with each provider (see [DEPLOYMENT.md](DEPLOYMENT.md#costs-and-free-tiers)).

## Cloud voice (`/api/kyle-tts`, optional)

Without these variables HIMMEL speaks with the device's built-in voice, which works offline and costs nothing. The cloud voice is opt-in: a provider is used only when its **voice** is set (an AI key alone never turns it on).

HIMMEL speaks with a male voice. The cloud voice gives the same male voice on every device, which device voices cannot (Android's Chrome, for example, does not let a page choose a male voice). The voice provider is separate from the AI chat providers: changing the chat provider never changes the voice.

A voice that the provider's documentation lists as **female** is refused: `/api/kyle-tts/status` reports `"code": "VOICE_NOT_MALE"`, and the app keeps using the device voice. Groq's `canopylabs/orpheus-v1-english` lists `austin`, `daniel` and `troy` as male and `autumn`, `diana` and `hannah` as female. Voices the server does not know are allowed and shown as "gender not listed".

Check what a voice actually sounds like before you choose it: with the Groq key in your shell, `node scripts/voice-check.mjs --groq austin daniel troy` requests a sample sentence from each voice and reports its measured median pitch (adult men typically speak at about 85–180 Hz). In the app, **Settings → HIMMEL's voice → Cloud voice → Preview** measures the pitch of the audio it plays.

| Variable | Default | Notes |
|---|---|---|
| `GROQ_TTS_VOICE` | – | Turns the Groq cloud voice on. A male voice of the model, e.g. `troy`, `daniel` or `austin`. Uses `GROQ_API_KEY`. |
| `GROQ_TTS_MODEL` | `canopylabs/orpheus-v1-english` | The Groq account admin must first accept the model's terms in the Groq console (console.groq.com → Playground → this model), otherwise Groq answers `model_terms_required` and HIMMEL uses the device voice. |
| `GROQ_TTS_FORMAT` | `wav` | |
| `OTHER_TTS_BASE_URL` | – | Any OpenAI-compatible `/audio/speech` API. |
| `OTHER_TTS_API_KEY` | – | |
| `OTHER_TTS_MODEL` | – | |
| `OTHER_TTS_VOICE` | – | |
| `OTHER_TTS_FORMAT` | `mp3` | |
| `TTS_RATE_LIMIT_PER_MIN` | `40` | Per visitor IP. |
| `TTS_DAILY_CHAR_CAP` | `200000` | Characters per UTC day for the whole site. |
| `TTS_TIMEOUT_MS` | `15000` | |

## Variables Netlify sets for you

`URL`, `DEPLOY_PRIME_URL`, `DEPLOY_URL` and `NETLIFY` are provided by Netlify and are used for the origin check. Do not set them yourself.

## Build-time settings

`netlify.toml` sets `NODE_VERSION = "22"`. The build needs no secrets: `npm run build` compiles the question bank and lessons, copies the self-hosted engines (ONNX Runtime, Tesseract, PDF.js data), type-checks and bundles.

## Checking the configuration

Open `https://<your-site>/api/ai/status` in a browser. It lists each provider as configured or not, with its model name, and never shows a key. `https://<your-site>/api/kyle-tts/status` does the same for the cloud voice. In the app, HIMMEL's status chip shows which provider answered.
