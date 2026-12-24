import { describe, expect, it, vi } from 'vitest';
import { AiError, AiRouter, type OnlineProvider, type RouterDeps } from './router';

type Reply = { status: number; body: Record<string, unknown> } | 'network' | 'html429' | 'hang';

/** A fake gateway: `/api/ai/status` lists configured providers; `/api/ai` answers from a per-provider script. */
function setup(opts: { configured?: OnlineProvider[]; script?: Partial<Record<OnlineProvider, Reply[]>>; online?: boolean; local?: boolean } = {}) {
  const configured = opts.configured ?? ['groq', 'gemini', 'other'];
  const script = opts.script ?? {};
  const calls: OnlineProvider[] = [];
  let clock = 1_000_000;
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url) === '/api/ai/status') {
      return new Response(JSON.stringify({ ok: true, providers: (['groq', 'gemini', 'other'] as const).map((id) => ({ id, configured: configured.includes(id) })) }));
    }
    const { provider } = JSON.parse(String(init!.body)) as { provider: OnlineProvider };
    calls.push(provider);
    const next = script[provider]?.shift() ?? { status: 200, body: { ok: true, content: `answer from ${provider}`, model: `${provider}-model` } };
    if (next === 'network') throw new TypeError('Failed to fetch');
    if (next === 'html429') return new Response('<html>Too many requests</html>', { status: 429 });
    if (next === 'hang') { clock += 20_000; throw new DOMException('The operation timed out.', 'TimeoutError'); }
    return new Response(JSON.stringify(next.body), { status: next.status });
  });
  const statuses: string[] = [];
  const local = { available: vi.fn(async () => opts.local ?? false), generate: vi.fn(async () => ({ text: 'local answer', model: 'qwen-local' })) };
  const deps: RouterDeps = {
    fetchImpl: fetchImpl as unknown as typeof fetch,
    isOnline: () => opts.online ?? true,
    now: () => clock,
    sleep: vi.fn(async (ms: number) => { clock += ms; }),
    random: () => 0,
    local,
    onStatus: (mode) => statuses.push(mode),
  };
  return { router: new AiRouter(deps), calls, statuses, local, advance: (ms: number) => { clock += ms; }, deps };
}

const req = { build: () => [{ role: 'user' as const, content: 'Explain validity' }] };
const fail = (status: number, code: string, retryAfterMs?: number): Reply => ({ status, body: { ok: false, code, retryAfterMs } });

describe('HIMMEL hybrid router', () => {
  it('uses Groq first when it is configured and healthy', async () => {
    const { router, calls, statuses } = setup();
    const r = await router.chat(req, 'auto');
    expect(r).toMatchObject({ provider: 'groq', content: 'answer from groq', model: 'groq-model' });
    expect(calls).toEqual(['groq']);
    expect(statuses).toEqual(['online-groq']);
  });

  it('falls back Groq → Gemini → other and reports the switch', async () => {
    const { router, calls, statuses } = setup({ script: { groq: [fail(502, 'AUTH_ERROR')], gemini: [fail(429, 'QUOTA_EXHAUSTED', 3_600_000)] } });
    const r = await router.chat(req, 'auto');
    expect(r.provider).toBe('other');
    expect(calls).toEqual(['groq', 'gemini', 'other']);
    expect(statuses).toContain('switching');
    expect(r.attempts.map((a) => `${a.provider}:${a.code ?? 'ok'}`)).toEqual(['groq:AUTH_ERROR', 'gemini:QUOTA_EXHAUSTED', 'other:ok']);
  });

  it('skips providers that are not configured on the server', async () => {
    const { router, calls } = setup({ configured: ['gemini'] });
    expect((await router.chat(req, 'auto')).provider).toBe('gemini');
    expect(calls).toEqual(['gemini']);
  });

  it('retries transient errors with backoff before moving on', async () => {
    const { router, calls, deps } = setup({ script: { groq: [fail(503, 'PROVIDER_DOWN'), 'network'] } });
    const r = await router.chat(req, 'auto');
    expect(r.provider).toBe('groq');
    expect(calls).toEqual(['groq', 'groq', 'groq']);
    expect((deps.sleep as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0])).toEqual([500, 1000]);
  });

  it('does not retry a rate-limited provider and cools it down for the advised time', async () => {
    const { router, calls, advance } = setup({ script: { groq: [fail(429, 'RATE_LIMITED', 30_000)] } });
    expect((await router.chat(req, 'auto')).provider).toBe('gemini');
    expect(calls).toEqual(['groq', 'gemini']);
    // While cooling down, Groq is not called at all.
    expect((await router.chat(req, 'auto')).provider).toBe('gemini');
    expect(calls).toEqual(['groq', 'gemini', 'gemini']);
    advance(31_000);
    expect((await router.chat(req, 'auto')).provider).toBe('groq');
  });

  it('a provider that hangs is left after one try, so the next one answers', async () => {
    const { router, calls } = setup({ script: { groq: ['hang'] } });
    const r = await router.chat(req, 'auto');
    expect(calls).toEqual(['groq', 'gemini']);
    expect(r).toMatchObject({ provider: 'gemini', latencyMs: 20_000 });
  });

  it('every provider gets a try even when the earlier ones used up the time', async () => {
    const { router, calls } = setup({ script: { groq: ['hang'], gemini: ['hang'] } });
    expect((await router.chat(req, 'auto')).provider).toBe('other');
    expect(calls).toEqual(['groq', 'gemini', 'other']);
    // With nobody left to ask, the last provider is tried again, within the overall limit.
    const alone = setup({ configured: ['groq'], script: { groq: ['hang', 'hang', 'hang'] } });
    await expect(alone.router.chat(req, 'auto')).rejects.toMatchObject({ code: 'LOCAL_MODEL_REQUIRED' });
    expect(alone.calls).toHaveLength(3);
  });

  it("the host's own rate-limit page (not JSON) counts as rate limited, without retries", async () => {
    const { router, calls } = setup({ script: { groq: ['html429'] } });
    expect((await router.chat(req, 'auto')).attempts[0].code).toBe('RATE_LIMITED');
    expect(calls).toEqual(['groq', 'gemini']);
  });

  it('an empty or malformed answer is never shown: the next provider is asked', async () => {
    const empty: Reply = { status: 200, body: { ok: true, content: '' } };
    const { router } = setup({ script: { groq: [empty, empty, empty] } });
    expect((await router.chat(req, 'auto'))).toMatchObject({ provider: 'gemini', content: 'answer from gemini' });
  });

  it('a lost connection is no provider\'s fault: nobody is blocked, and HIMMEL answers as soon as it is back', async () => {
    const { router, calls } = setup({ script: { groq: ['network', 'network', 'network'] } });
    await expect(router.chat(req, 'auto')).rejects.toMatchObject({ code: 'LOCAL_MODEL_REQUIRED' });
    expect(calls, 'the other providers sit behind the same server').toEqual(['groq', 'groq', 'groq']);
    expect((await router.chat(req, 'auto')).provider).toBe('groq');
  });

  it('"Try again" checks a failed provider afresh, but still respects its rate limit', async () => {
    const down = fail(503, 'PROVIDER_DOWN');
    const { router, calls } = setup({ configured: ['groq', 'gemini'], script: { groq: [down, down, down], gemini: [fail(429, 'RATE_LIMITED', 60_000)] } });
    await expect(router.chat(req, 'auto')).rejects.toMatchObject({ code: 'LOCAL_MODEL_REQUIRED' });
    await expect(router.chat(req, 'auto')).rejects.toMatchObject({ code: 'LOCAL_MODEL_REQUIRED' });
    expect(calls).toHaveLength(4);
    expect((await router.chat({ ...req, retry: true }, 'auto')).provider).toBe('groq');
    expect(calls.filter((c) => c === 'gemini')).toHaveLength(1);
  });

  it('opens the circuit after repeated failures', async () => {
    const down = fail(503, 'PROVIDER_DOWN');
    const { router, calls } = setup({ configured: ['groq'], local: true, script: { groq: [down, down, down] } });
    expect((await router.chat(req, 'auto')).provider).toBe('local');
    expect(calls).toEqual(['groq', 'groq', 'groq']);
    expect(router.snapshot()[0]).toMatchObject({ provider: 'groq', open: true });
    await router.chat(req, 'auto');
    expect(calls).toHaveLength(3); // circuit open: Groq not called again
  });

  it('uses the on-device model when offline, and never calls the network in Local AI Only mode', async () => {
    const offline = setup({ online: false, local: true });
    expect((await offline.router.chat(req, 'auto')).provider).toBe('local');
    expect(offline.calls).toEqual([]);
    const localOnly = setup({ local: true });
    const r = await localOnly.router.chat(req, 'local-only');
    expect(r).toMatchObject({ provider: 'local', content: 'local answer' });
    expect(localOnly.calls).toEqual([]);
    expect(localOnly.deps.fetchImpl, 'not even the status check').not.toHaveBeenCalled();
  });

  it('says honestly when no provider and no offline model can answer', async () => {
    const { router } = setup({ online: false, local: false });
    await expect(router.chat(req, 'auto')).rejects.toMatchObject({ code: 'LOCAL_MODEL_REQUIRED' });
    const lo = setup({ local: false });
    await expect(lo.router.chat(req, 'local-only')).rejects.toThrow(/Local AI Only is on/);
  });

  it('treats a missing gateway (no Netlify Functions) as no online providers', async () => {
    const s = setup({ local: true });
    (s.deps.fetchImpl as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => new Response('Not found', { status: 404 }));
    expect((await s.router.chat(req, 'auto')).provider).toBe('local');
  });

  it('shares one request between duplicate calls and honours cancellation', async () => {
    const { router, calls } = setup();
    const [a, b] = await Promise.all([router.chat({ ...req, dedupeKey: 'k' }, 'auto'), router.chat({ ...req, dedupeKey: 'k' }, 'auto')]);
    expect(a).toBe(b);
    expect(calls).toEqual(['groq']);
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(router.chat({ ...req, signal: ctrl.signal }, 'auto')).rejects.toBeInstanceOf(AiError);
  });
});

describe('answers stopped at the length limit', () => {
  it('passes the mark on from the gateway and from the offline model', async () => {
    const cut = setup({ script: { groq: [{ status: 200, body: { ok: true, content: 'Validity is', truncated: true } }] } });
    expect((await cut.router.chat(req, 'auto')).truncated).toBe(true);
    expect((await setup().router.chat(req, 'auto')).truncated).toBe(false);
    const off = setup({ online: false, local: true });
    off.local.generate.mockResolvedValueOnce({ text: 'Validity is', model: 'm', truncated: true } as never);
    expect((await off.router.chat(req, 'auto')).truncated).toBe(true);
  });
});
