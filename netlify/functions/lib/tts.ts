/**
 * HIMMEL cloud voice: text-to-speech through the server, so API keys never reach the browser.
 *
 * Providers (first configured wins, then the next on failure):
 *  - groq:  GROQ_API_KEY + GROQ_TTS_VOICE (+ GROQ_TTS_MODEL, default canopylabs/orpheus-v1-english)
 *  - other: OTHER_TTS_BASE_URL + OTHER_TTS_API_KEY + OTHER_TTS_MODEL + OTHER_TTS_VOICE
 *
 * The cloud voice is opt-in: a provider is only "configured" when its voice is set explicitly
 * (an AI key alone never turns it on). HIMMEL is a male voice, so a voice that the provider's
 * documentation lists as female is refused (status explains why) and the app keeps using the
 * device voice. Voices the table below does not know are allowed and reported as "unlisted";
 * scripts/voice-check.mjs measures what a voice actually sounds like.
 *
 * This is separate from the AI text providers (ai.ts): the voice provider and voice are their
 * own settings, and changing the chat provider never changes the voice.
 *
 * Sentences only (≤ 600 characters); per-IP and daily character limits bound cost. Text is
 * never logged.
 */
import { originAllowed, statusOriginAllowed, type Env } from './gateway.ts';

export interface TtsContext { env: Env; clientIp?: string; fetchImpl?: typeof fetch; now?: () => number }
type TtsProvider = 'groq' | 'other';

const MAX_CHARS = 600;
export const DEFAULT_GROQ_TTS_MODEL = 'canopylabs/orpheus-v1-english';

/**
 * Voice genders as the providers document them. Groq's Orpheus English voices: autumn, diana
 * and hannah are listed as female; austin, daniel and troy as male (Groq / Canopy Labs model
 * documentation, as summarised in SignalWire's Groq TTS docs).
 */
const LISTED_VOICES: Record<string, Record<string, 'male' | 'female'>> = {
  'canopylabs/orpheus-v1-english': { austin: 'male', daniel: 'male', troy: 'male', autumn: 'female', diana: 'female', hannah: 'female' },
};

export function listedVoiceGender(model?: string, voice?: string): 'male' | 'female' | 'unlisted' {
  if (!model || !voice) return 'unlisted';
  return LISTED_VOICES[model]?.[voice.toLowerCase()] ?? 'unlisted';
}

export function ttsConfig(env: Env) {
  return {
    groq: {
      configured: !!(env.GROQ_API_KEY && env.GROQ_TTS_VOICE),
      baseUrl: 'https://api.groq.com/openai/v1',
      key: env.GROQ_API_KEY,
      model: env.GROQ_TTS_MODEL || DEFAULT_GROQ_TTS_MODEL,
      voice: env.GROQ_TTS_VOICE,
      format: env.GROQ_TTS_FORMAT || 'wav',
    },
    other: {
      configured: !!(env.OTHER_TTS_BASE_URL && env.OTHER_TTS_API_KEY && env.OTHER_TTS_MODEL && env.OTHER_TTS_VOICE),
      baseUrl: env.OTHER_TTS_BASE_URL?.replace(/\/$/, ''),
      key: env.OTHER_TTS_API_KEY,
      model: env.OTHER_TTS_MODEL,
      voice: env.OTHER_TTS_VOICE,
      format: env.OTHER_TTS_FORMAT || 'mp3',
    },
  } as const;
}

/* ---------------- limits (best effort, per function instance) ---------------- */
const hits = new Map<string, number[]>();
let daily = { day: '', chars: 0 };

export function resetTtsLimits() { hits.clear(); daily = { day: '', chars: 0 }; }

function limit(ip: string, chars: number, env: Env, now: number): string | null {
  const perMin = Number(env.TTS_RATE_LIMIT_PER_MIN || 40);
  const cap = Number(env.TTS_DAILY_CHAR_CAP || 200_000);
  const day = new Date(now).toISOString().slice(0, 10);
  if (daily.day !== day) daily = { day, chars: 0 };
  if (daily.chars + chars > cap) return 'Daily cloud voice limit reached. HIMMEL will use the device voice.';
  const list = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= perMin) { hits.set(ip, list); return 'Too many voice requests. Please wait a moment.'; }
  list.push(now);
  hits.set(ip, list);
  daily.chars += chars;
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < 60_000)) hits.delete(k);
  return null;
}

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

function explain(status: number, text: string): { code: string; message: string; status: number } {
  const t = text.toLowerCase();
  if (t.includes('model_terms_required') || t.includes('terms acceptance')) return { code: 'TERMS_REQUIRED', message: 'The cloud voice model needs its terms accepted by the provider account admin', status: 503 };
  if (status === 401 || status === 403) return { code: 'AUTH_ERROR', message: 'The cloud voice key was rejected', status: 503 };
  if (status === 404) return { code: 'MODEL_UNSUPPORTED', message: 'The cloud voice model is unavailable', status: 503 };
  if (status === 429) return { code: 'RATE_LIMITED', message: 'The cloud voice is busy', status: 429 };
  if (status === 400) return { code: 'BAD_REQUEST', message: 'The cloud voice rejected the request (check the voice name)', status: 502 };
  return { code: 'UPSTREAM_ERROR', message: `Cloud voice error ${status}`, status: 502 };
}

export async function handleTtsRequest(request: Request, ctx: TtsContext): Promise<Response> {
  const env = ctx.env;
  const url = new URL(request.url);
  const isStatus = request.method === 'GET' && url.pathname.endsWith('/status');
  const origin = request.headers.get('origin');
  if (!(isStatus ? statusOriginAllowed(origin, env) : originAllowed(origin, env))) return json(403, { ok: false, code: 'FORBIDDEN', message: 'Origin not allowed' });

  const cfg = ttsConfig(env);
  const set = (['groq', 'other'] as TtsProvider[]).filter((p) => cfg[p].configured);
  // A voice the provider lists as female is not HIMMEL's voice: leave it out and say why.
  const refused = set.filter((p) => listedVoiceGender(cfg[p].model, cfg[p].voice) === 'female');
  const order = set.filter((p) => !refused.includes(p));
  if (isStatus) {
    return json(200, {
      ok: true,
      configured: order.length > 0,
      providers: order,
      voices: order.map((p) => ({ provider: p, model: cfg[p].model, voice: cfg[p].voice, listedGender: listedVoiceGender(cfg[p].model, cfg[p].voice) })),
      ...(refused.length ? { issues: refused.map((p) => ({ provider: p, code: 'VOICE_NOT_MALE', message: `The ${p} voice "${cfg[p].voice}" is listed by the provider as a female voice. HIMMEL uses a male voice: choose one listed as male (for ${DEFAULT_GROQ_TTS_MODEL}: austin, daniel or troy).` })) } : {}),
    });
  }
  if (request.method !== 'POST') return json(405, { ok: false, code: 'BAD_REQUEST', message: 'Method not allowed' });
  if (!order.length) return json(503, { ok: false, code: 'NOT_CONFIGURED', message: 'No cloud voice is configured on the server' });

  let text: string;
  try {
    const raw = await request.text();
    if (raw.length > 4000) return json(413, { ok: false, code: 'BAD_REQUEST', message: 'Request too large' });
    const body = JSON.parse(raw) as { text?: unknown };
    if (typeof body.text !== 'string') throw new Error('text');
    text = body.text.replace(/\s+/g, ' ').trim();
  } catch {
    return json(400, { ok: false, code: 'BAD_REQUEST', message: 'Body must be {"text": "..."}' });
  }
  if (!text || text.length > MAX_CHARS) return json(400, { ok: false, code: 'BAD_REQUEST', message: `Text must be 1–${MAX_CHARS} characters (one sentence at a time)` });

  const limited = limit(ctx.clientIp || 'unknown', text.length, env, (ctx.now ?? Date.now)());
  if (limited) return json(429, { ok: false, code: 'GATEWAY_LIMIT', message: limited });

  const f = ctx.fetchImpl ?? fetch;
  const timeout = Number(env.TTS_TIMEOUT_MS || 15000);
  let last = { code: 'UPSTREAM_ERROR', message: 'Cloud voice unavailable', status: 502 };
  for (const p of order) {
    const c = cfg[p];
    const started = Date.now();
    try {
      const res = await f(`${c.baseUrl}/audio/speech`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.key}` },
        body: JSON.stringify({ model: c.model, voice: c.voice, input: text, response_format: c.format }),
        signal: AbortSignal.timeout(timeout),
      });
      if (!res.ok) {
        last = explain(res.status, await res.text().catch(() => ''));
        console.log(JSON.stringify({ evt: 'tts', provider: p, ok: false, code: last.code, ms: Date.now() - started }));
        continue;
      }
      const audio = await res.arrayBuffer();
      console.log(JSON.stringify({ evt: 'tts', provider: p, ok: true, chars: text.length, bytes: audio.byteLength, ms: Date.now() - started }));
      const type = res.headers.get('content-type') || (c.format === 'wav' ? 'audio/wav' : 'audio/mpeg');
      return new Response(audio, { status: 200, headers: { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-HIMMEL-Voice-Provider': p } });
    } catch (e) {
      last = { code: (e as Error).name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_ERROR', message: 'Cloud voice did not respond', status: 504 };
      console.log(JSON.stringify({ evt: 'tts', provider: p, ok: false, code: last.code, ms: Date.now() - started }));
    }
  }
  return json(last.status, { ok: false, code: last.code, message: last.message });
}
