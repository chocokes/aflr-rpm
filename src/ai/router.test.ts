import { describe, expect, it, vi } from 'vitest';
import { AiError, AiRouter, type OnlineProvider, type RouterDeps } from './router';

type Reply = { status: number; body: Record<string, unknown> } | 'network';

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
    const { router, calls, deps } = setup({ script: { groq: [fail(504, 'TIMEOUT'), 'network'] } });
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
