import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleAiRequest, originAllowed, resetRateLimits, validateBody, type Env } from './gateway';

const SITE = 'https://aflr-rpm.netlify.app';
const SECRET = 'gsk_test_secret_never_leaves_server';
const env: Env = { NETLIFY: 'true', URL: SITE, GROQ_API_KEY: SECRET, GEMINI_API_KEY: 'AIza-test-secret' };

const post = (body: unknown, headers: Record<string, string> = { origin: SITE }) =>
  new Request(`${SITE}/api/ai`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const ask = { provider: 'groq', messages: [{ role: 'system', content: 'You are HIMMEL.' }, { role: 'user', content: 'What is reliability?' }] };

function okFetch(content = 'Reliability is consistency.') {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    new Response(JSON.stringify({ choices: [{ message: { content: `<think>hidden</think>${content}` }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200 }));
}

beforeEach(() => {
  resetRateLimits();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('AI gateway', () => {
  it('calls Groq with the server key and returns only the answer', async () => {
    const f = okFetch();
    const res = await handleAiRequest(post(ask), { env, clientIp: '1.1.1.1', fetchImpl: f as unknown as typeof fetch });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, provider: 'groq', content: 'Reliability is consistency.' });
    const [url, init] = f.mock.calls[0];
    expect(String(url)).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect((init!.headers as Record<string, string>).Authorization).toBe(`Bearer ${SECRET}`);
    // The key never comes back to the browser.
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('says when an answer was stopped at the length limit, for every provider format', async () => {
    const openai = (finish_reason: string) => (async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Reliability is' }, finish_reason }] }), { status: 200 })) as unknown as typeof fetch;
    const gemini = (finishReason: string) => (async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Reliability is' }] }, finishReason }] }), { status: 200 })) as unknown as typeof fetch;
    const cut = async (provider: string, fetchImpl: typeof fetch) => (await (await handleAiRequest(post({ ...ask, provider }), { env, clientIp: '1.1.1.9', fetchImpl })).json()).truncated;
    expect(await cut('groq', openai('length'))).toBe(true);
    expect(await cut('groq', openai('stop'))).toBe(false);
    expect(await cut('gemini', gemini('MAX_TOKENS'))).toBe(true);
    expect(await cut('gemini', gemini('STOP'))).toBe(false);
  });

  it('does not log prompts or answers', async () => {
    const log = vi.spyOn(console, 'log');
    await handleAiRequest(post(ask), { env, clientIp: '1.1.1.2', fetchImpl: okFetch() as unknown as typeof fetch });
    const logged = log.mock.calls.flat().join(' ');
    expect(logged).not.toContain('What is reliability');
    expect(logged).not.toContain('consistency');
    expect(logged).not.toContain(SECRET);
  });

  it('status lists which providers are configured without revealing keys', async () => {
    const res = await handleAiRequest(new Request(`${SITE}/api/ai/status`, { headers: { origin: SITE } }), { env });
    const text = await res.text();
    expect(JSON.parse(text).providers.map((p: { id: string; configured: boolean }) => [p.id, p.configured])).toEqual([['groq', true], ['gemini', true], ['other', false]]);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain('AIza');
  });

  it("answers the site's own status check, which browsers send without an Origin header", async () => {
    // Browsers omit Origin on same-origin GET requests, so this is how the deployed app calls it.
    const own = await handleAiRequest(new Request(`${SITE}/api/ai/status`), { env });
    expect(own.status).toBe(200);
    expect((await own.json()).providers.filter((p: { configured: boolean }) => p.configured).map((p: { id: string }) => p.id)).toEqual(['groq', 'gemini']);
    // A foreign page is still refused, and using a provider still requires an allowed Origin.
    expect((await handleAiRequest(new Request(`${SITE}/api/ai/status`, { headers: { origin: 'https://evil.example' } }), { env })).status).toBe(403);
    const f = okFetch();
    expect((await handleAiRequest(new Request(`${SITE}/api/ai`, { method: 'POST', body: JSON.stringify(ask) }), { env, fetchImpl: f as unknown as typeof fetch })).status).toBe(403);
    expect(f).not.toHaveBeenCalled();
  });

  it('refuses other origins on Netlify', async () => {
    const res = await handleAiRequest(post(ask, { origin: 'https://evil.example' }), { env, fetchImpl: okFetch() as unknown as typeof fetch });
    expect(res.status).toBe(403);
    expect(originAllowed(null, env)).toBe(false);
    expect(originAllowed(`https://deploy-preview-3--aflr-rpm.netlify.app`, env)).toBe(true);
    expect(originAllowed('https://aflr-rpm.netlify.app.evil.example', env)).toBe(false);
    expect(originAllowed('http://localhost:5173', {})).toBe(true);
    expect(originAllowed('http://localhost:5173', env)).toBe(false);
  });

  it('reports NOT_CONFIGURED for a provider without a key', async () => {
    const res = await handleAiRequest(post({ ...ask, provider: 'other' }), { env, fetchImpl: okFetch() as unknown as typeof fetch });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false, code: 'NOT_CONFIGURED' });
  });

  it('maps provider failures to stable codes', async () => {
    const cases: [number, string, string][] = [
      [401, '{"error":"invalid api key"}', 'AUTH_ERROR'],
      [429, '{"error":"Rate limit reached for requests per minute"}', 'RATE_LIMITED'],
      [429, '{"error":"Rate limit reached for tokens per day (TPD)"}', 'QUOTA_EXHAUSTED'],
      [404, '{"error":"model_not_found"}', 'MODEL_UNSUPPORTED'],
      [503, 'down', 'PROVIDER_DOWN'],
    ];
    for (const [status, text, code] of cases) {
      resetRateLimits();
      const f = vi.fn(async () => new Response(text, { status, headers: status === 429 ? { 'retry-after': '7' } : {} }));
      const res = await handleAiRequest(post(ask), { env, fetchImpl: f as unknown as typeof fetch });
      const body = (await res.json()) as { code: string; retryAfterMs?: number };
      expect(body.code).toBe(code);
      if (code === 'RATE_LIMITED') expect(body.retryAfterMs).toBe(7000);
    }
    const timeout = vi.fn(async () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); });
    expect(((await (await handleAiRequest(post(ask), { env, fetchImpl: timeout as unknown as typeof fetch })).json()) as { code: string }).code).toBe('TIMEOUT');
  });

  it('validates input size and shape', () => {
    expect(() => validateBody({ provider: 'nope', messages: [] }, env)).toThrow(/Unknown provider/);
    expect(() => validateBody({ provider: 'groq', messages: [{ role: 'system', content: 'x' }] }, env)).toThrow(/user message/);
    expect(() => validateBody({ provider: 'groq', messages: [{ role: 'tool', content: 'x' }] }, env)).toThrow(/Invalid message/);
    expect(() => validateBody({ provider: 'groq', messages: [{ role: 'user', content: 'x'.repeat(20_001) }] }, env)).toThrow(/too long/);
    const r = validateBody({ provider: 'groq', messages: [{ role: 'user', content: 'hi' }], maxTokens: 999_999, temperature: 9 }, env);
    expect(r.maxTokens).toBe(1200);
    expect(r.temperature).toBe(1.2);
  });

  it('rejects malformed JSON and oversize bodies', async () => {
    expect((await handleAiRequest(post('{not json'), { env })).status).toBe(400);
    expect((await handleAiRequest(post({ ...ask, pad: 'x'.repeat(100_000) }), { env })).status).toBe(413);
  });

  it('rate-limits each client per minute', async () => {
    const e = { ...env, AI_RATE_LIMIT_PER_MIN: '3' };
    const f = okFetch() as unknown as typeof fetch;
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) codes.push((await handleAiRequest(post(ask), { env: e, clientIp: '9.9.9.9', fetchImpl: f, now: () => 1_000_000 })).status);
    expect(codes).toEqual([200, 200, 200, 429]);
    expect((await handleAiRequest(post(ask), { env: e, clientIp: '8.8.8.8', fetchImpl: f, now: () => 1_000_000 })).status).toBe(200);
    expect((await handleAiRequest(post(ask), { env: e, clientIp: '9.9.9.9', fetchImpl: f, now: () => 1_061_000 })).status).toBe(200);
  });

  it('sends Gemini the system prompt separately and its key in a header, not the URL', async () => {
    const f = vi.fn(async (_u: string | URL | Request, _i?: RequestInit) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Hi' }] } }] }), { status: 200 }));
    const res = await handleAiRequest(post({ ...ask, provider: 'gemini' }), { env, fetchImpl: f as unknown as typeof fetch });
    expect(((await res.json()) as { content: string }).content).toBe('Hi');
    const [url, init] = f.mock.calls[0];
    expect(String(url)).not.toContain('AIza');
    const sent = JSON.parse(String(init!.body));
    expect(sent.systemInstruction.parts[0].text).toBe('You are HIMMEL.');
    expect(sent.contents).toEqual([{ role: 'user', parts: [{ text: 'What is reliability?' }] }]);
  });
});
