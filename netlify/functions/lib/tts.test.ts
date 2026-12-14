import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleTtsRequest, resetTtsLimits } from './tts';

const ORIGIN = 'https://aflr.example';
const env = { URL: ORIGIN, GROQ_API_KEY: 'gsk_secret_value', GROQ_TTS_MODEL: 'canopylabs/orpheus-v1-english', GROQ_TTS_VOICE: 'test-voice' };
const req = (body: unknown, init: RequestInit = {}) => new Request(`${ORIGIN}/api/kyle-tts`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body), ...init });

beforeEach(() => resetTtsLimits());

const status = (e: Record<string, string>) => handleTtsRequest(new Request(`${ORIGIN}/api/kyle-tts/status`), { env: { URL: ORIGIN, ...e } }).then((r) => r.json() as Promise<any>);

describe('cloud voice: HIMMEL’s male voice', () => {
  it('defaults the Groq model to Orpheus English when only the voice is set, and reports the voice as listed male', async () => {
    const s = await status({ GROQ_API_KEY: 'k', GROQ_TTS_VOICE: 'troy' });
    expect(s).toMatchObject({ configured: true, providers: ['groq'], voices: [{ provider: 'groq', model: 'canopylabs/orpheus-v1-english', voice: 'troy', listedGender: 'male' }] });
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      expect(JSON.parse(String(init.body))).toMatchObject({ model: 'canopylabs/orpheus-v1-english', voice: 'troy' });
      return new Response(new Uint8Array([1, 2]), { status: 200, headers: { 'content-type': 'audio/wav' } });
    });
    const r = await handleTtsRequest(req({ text: 'Hi.' }), { env: { URL: ORIGIN, GROQ_API_KEY: 'k', GROQ_TTS_VOICE: 'troy' }, fetchImpl: f as unknown as typeof fetch });
    expect(r.status).toBe(200);
    expect(f).toHaveBeenCalledOnce();
  });

  it('refuses a voice the provider lists as female, says why, and never calls the provider', async () => {
    const s = await status({ GROQ_API_KEY: 'gsk_never_shown', GROQ_TTS_VOICE: 'Hannah' });
    expect(s.configured).toBe(false);
    expect(s.providers).toEqual([]);
    expect(s.issues[0]).toMatchObject({ provider: 'groq', code: 'VOICE_NOT_MALE' });
    expect(s.issues[0].message).toMatch(/austin, daniel or troy/);
    expect(JSON.stringify(s)).not.toContain('gsk_never_shown');
    const f = vi.fn();
    const r = await handleTtsRequest(req({ text: 'Hi.' }), { env: { URL: ORIGIN, GROQ_API_KEY: 'k', GROQ_TTS_VOICE: 'hannah' }, fetchImpl: f as unknown as typeof fetch });
    expect(r.status).toBe(503);
    expect(f).not.toHaveBeenCalled();
  });

  it('falls back to the other provider when the Groq voice is refused', async () => {
    const s = await status({ GROQ_API_KEY: 'k', GROQ_TTS_VOICE: 'autumn', OTHER_TTS_BASE_URL: 'https://tts.example/v1', OTHER_TTS_API_KEY: 'o', OTHER_TTS_MODEL: 'm', OTHER_TTS_VOICE: 'v' });
    expect(s.providers).toEqual(['other']);
    expect(s.voices[0]).toMatchObject({ provider: 'other', listedGender: 'unlisted' });
  });
});

describe('cloud voice gateway', () => {
  it('reports not configured without a voice (an AI key alone never turns the cloud voice on)', async () => {
    const r = await handleTtsRequest(req({ text: 'Hi.' }), { env: { URL: ORIGIN, GROQ_API_KEY: 'k', GROQ_TTS_MODEL: 'm' } });
    expect(r.status).toBe(503);
    expect(((await r.json()) as { code: string }).code).toBe('NOT_CONFIGURED');
    const s = await handleTtsRequest(new Request(`${ORIGIN}/api/kyle-tts/status`, { headers: { origin: ORIGIN } }), { env: { URL: ORIGIN } });
    expect(await s.json()).toEqual({ ok: true, configured: false, providers: [], voices: [] });
  });

  it("answers the site's own status check, which browsers send without an Origin header", async () => {
    const own = await handleTtsRequest(new Request(`${ORIGIN}/api/kyle-tts/status`), { env });
    expect(own.status).toBe(200);
    expect(await own.json()).toEqual({ ok: true, configured: true, providers: ['groq'], voices: [{ provider: 'groq', model: 'canopylabs/orpheus-v1-english', voice: 'test-voice', listedGender: 'unlisted' }] });
    expect((await handleTtsRequest(new Request(`${ORIGIN}/api/kyle-tts/status`, { headers: { origin: 'https://evil.example' } }), { env })).status).toBe(403);
    expect((await handleTtsRequest(req({ text: 'Hi.' }, { headers: { 'content-type': 'application/json' } }), { env })).status).toBe(403);
  });

  it('rejects other origins and invalid bodies', async () => {
    expect((await handleTtsRequest(req({ text: 'Hi.' }, { headers: { origin: 'https://evil.example' } }), { env })).status).toBe(403);
    expect((await handleTtsRequest(req({ nope: 1 }), { env })).status).toBe(400);
    expect((await handleTtsRequest(req({ text: 'x'.repeat(601) }), { env })).status).toBe(400);
  });

  it('returns audio from the provider, with the key only in the upstream header', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer gsk_secret_value');
      expect(JSON.parse(String(init!.body))).toEqual({ model: 'canopylabs/orpheus-v1-english', voice: 'test-voice', input: 'Hello there.', response_format: 'wav' });
      return new Response(new Uint8Array([82, 73, 70, 70]), { status: 200, headers: { 'content-type': 'audio/wav' } });
    });
    const r = await handleTtsRequest(req({ text: '  Hello   there. ' }), { env, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('audio/wav');
    expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([82, 73, 70, 70]);
    expect(fetchImpl).toHaveBeenCalledWith('https://api.groq.com/openai/v1/audio/speech', expect.anything());
  });

  it('explains Groq’s terms-acceptance error without leaking details or keys', async () => {
    const fetchImpl = async () => new Response(JSON.stringify({ error: { code: 'model_terms_required', message: 'requires terms acceptance' } }), { status: 400 });
    const r = await handleTtsRequest(req({ text: 'Hi.' }), { env, fetchImpl: fetchImpl as unknown as typeof fetch });
    const body = (await r.json()) as { code: string };
    expect(r.status).toBe(503);
    expect(body.code).toBe('TERMS_REQUIRED');
    expect(JSON.stringify(body)).not.toContain('gsk_');
  });

  it('falls through to the second provider', async () => {
    const env2 = { ...env, OTHER_TTS_BASE_URL: 'https://tts.example/v1', OTHER_TTS_API_KEY: 'k2', OTHER_TTS_MODEL: 'm2', OTHER_TTS_VOICE: 'v2' };
    const fetchImpl = vi.fn(async (url: string | URL | Request) => (String(url).includes('groq') ? new Response('{}', { status: 500 }) : new Response(new Uint8Array([1]), { status: 200, headers: { 'content-type': 'audio/mpeg' } })));
    const r = await handleTtsRequest(req({ text: 'Hi.' }), { env: env2, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(r.status).toBe(200);
    expect(r.headers.get('x-himmel-voice-provider')).toBe('other');
  });

  it('rate-limits per client', async () => {
    const fetchImpl = async () => new Response(new Uint8Array([1]), { status: 200 });
    const e = { ...env, TTS_RATE_LIMIT_PER_MIN: '2' };
    const ctx = { env: e, clientIp: '1.2.3.4', fetchImpl: fetchImpl as unknown as typeof fetch, now: () => 1_000_000 };
    expect((await handleTtsRequest(req({ text: 'a.' }), ctx)).status).toBe(200);
    expect((await handleTtsRequest(req({ text: 'b.' }), ctx)).status).toBe(200);
    expect((await handleTtsRequest(req({ text: 'c.' }), ctx)).status).toBe(429);
  });
});
