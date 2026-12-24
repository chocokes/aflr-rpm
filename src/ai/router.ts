import { setKyleStatus, type KyleMode } from './status';
import type { ChatMsg } from './prompts';
import type { AiMode } from '@/types';

export type OnlineProvider = 'groq' | 'gemini' | 'other';
export type ProviderId = OnlineProvider | 'local';

export interface RouterRequest {
  /** Builds the messages for a given target (local models get shorter prompts). */
  build: (target: 'online' | 'local') => ChatMsg[] | Promise<ChatMsg[]>;
  maxTokens?: number;
  localMaxTokens?: number;
  temperature?: number;
  json?: boolean;
  signal?: AbortSignal;
  onToken?: (t: string) => void;
  /** The student asked to try again: check the providers afresh instead of waiting out a pause after earlier failures. */
  retry?: boolean;
  /** Stable key for duplicate-request protection (defaults to the serialized messages). */
  dedupeKey?: string;
}

export interface RouterResult {
  content: string;
  provider: ProviderId;
  model?: string;
  /** The answer reached the length limit and stops early. */
  truncated?: boolean;
  latencyMs: number;
  attempts: { provider: ProviderId; code?: string; ok: boolean }[];
}

export class AiError extends Error {
  code: 'LOCAL_MODEL_REQUIRED' | 'ALL_PROVIDERS_FAILED' | 'ABORTED' | 'LOCAL_FAILED' | 'BAD_REQUEST';
  attempts: RouterResult['attempts'];
  constructor(code: AiError['code'], message: string, attempts: RouterResult['attempts'] = []) {
    super(message);
    this.name = 'AiError';
    this.code = code;
    this.attempts = attempts;
  }
}

interface Breaker { failures: number; openUntil: number; trips: number; cooldownUntil: number; lastCode?: string }

export interface RouterDeps {
  fetchImpl: typeof fetch;
  isOnline: () => boolean;
  now: () => number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  random: () => number;
  local: {
    available: () => Promise<boolean>;
    generate: (messages: ChatMsg[], opts: { maxTokens: number; temperature: number; signal?: AbortSignal; onToken?: (t: string) => void }) => Promise<{ text: string; model?: string; truncated?: boolean }>;
  };
  onStatus: (mode: KyleMode, detail?: string, provider?: ProviderId, model?: string) => void;
}

const RETRIABLE = new Set(['TIMEOUT', 'PROVIDER_DOWN', 'NETWORK_ERROR', 'UPSTREAM_ERROR', 'GATEWAY_UNREACHABLE']);
const LONG_OPEN = new Set(['AUTH_ERROR', 'NOT_CONFIGURED', 'MODEL_UNSUPPORTED']);
const COOLDOWN = new Set(['RATE_LIMITED', 'QUOTA_EXHAUSTED', 'GATEWAY_LIMIT']);
const MAX_RETRIES = 2; // 3 attempts per provider at most
const BASE_BACKOFF = 500;
const BREAKER_THRESHOLD = 3;
const STATUS_TTL = 5 * 60_000;
const OVERALL_DEADLINE = 45_000;

export const ONLINE_MODE: Record<OnlineProvider, KyleMode> = { groq: 'online-groq', gemini: 'online-gemini', other: 'online-other' };

export class AiRouter {
  private breakers = new Map<ProviderId, Breaker>();
  private inflight = new Map<string, Promise<RouterResult>>();
  private statusCache: { at: number; providers: OnlineProvider[] } | null = null;
  private deps: RouterDeps;
  constructor(deps: RouterDeps) {
    this.deps = deps;
  }

  private breaker(p: ProviderId): Breaker {
    let b = this.breakers.get(p);
    if (!b) { b = { failures: 0, openUntil: 0, trips: 0, cooldownUntil: 0 }; this.breakers.set(p, b); }
    return b;
  }

  /** Providers configured on the server, in priority order. */
  async configuredProviders(force = false): Promise<OnlineProvider[]> {
    const now = this.deps.now();
    if (!force && this.statusCache && now - this.statusCache.at < STATUS_TTL) return this.statusCache.providers;
    try {
      const res = await this.deps.fetchImpl('/api/ai/status', { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { providers: { id: OnlineProvider; configured: boolean }[] };
      const order: OnlineProvider[] = ['groq', 'gemini', 'other'];
      const providers = order.filter((id) => data.providers.find((p) => p.id === id)?.configured);
      this.statusCache = { at: now, providers };
      return providers;
    } catch {
      // Gateway unreachable (offline, or app served without Netlify Functions).
      this.statusCache = { at: now - STATUS_TTL + 30_000, providers: [] };
      return [];
    }
  }

  snapshot() {
    const now = this.deps.now();
    return [...this.breakers.entries()].map(([p, b]) => ({ provider: p, open: b.openUntil > now, coolingDown: b.cooldownUntil > now, failures: b.failures, lastCode: b.lastCode }));
  }

  chat(req: RouterRequest, mode: AiMode): Promise<RouterResult> {
    const key = req.dedupeKey;
    if (key && this.inflight.has(key)) return this.inflight.get(key)!;
    const p = this.run(req, mode).finally(() => { if (key) this.inflight.delete(key); });
    if (key) this.inflight.set(key, p);
    return p;
  }

  private async run(req: RouterRequest, mode: AiMode): Promise<RouterResult> {
    const attempts: RouterResult['attempts'] = [];
    const started = this.deps.now();
    const { onStatus } = this.deps;
    const check = () => { if (req.signal?.aborted) throw new AiError('ABORTED', 'Request cancelled', attempts); };

    if (mode !== 'local-only' && this.deps.isOnline()) {
      const providers = await this.configuredProviders(req.retry);
      let first = true;
      online: for (const p of providers) {
        check();
        const b = this.breaker(p);
        if (req.retry && !LONG_OPEN.has(b.lastCode ?? '')) b.openUntil = 0;
        const now = this.deps.now();
        if (b.openUntil > now || b.cooldownUntil > now) { attempts.push({ provider: p, ok: false, code: b.cooldownUntil > now ? 'COOLDOWN' : 'CIRCUIT_OPEN' }); continue; }
        if (!first) onStatus('switching', `Switching to ${p}…`, p);
        first = false;
        const messages = await req.build('online');
        for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
          check();
          // Late in the wait, stop retrying, but still give every provider one try.
          if (attempt > 0 && this.deps.now() - started > OVERALL_DEADLINE) break;
          const r = await this.callOnline(p, messages, req);
          if (r.ok) {
            b.failures = 0; b.trips = 0; b.openUntil = 0; b.lastCode = undefined;
            attempts.push({ provider: p, ok: true });
            onStatus(ONLINE_MODE[p], undefined, p, r.model);
            return { content: r.content!, provider: p, model: r.model, truncated: r.truncated, latencyMs: this.deps.now() - started, attempts };
          }
          attempts.push({ provider: p, ok: false, code: r.code });
          b.lastCode = r.code;
          if (r.code === 'ABORTED') throw new AiError('ABORTED', 'Request cancelled', attempts);
          if (r.code === 'BAD_REQUEST' || r.code === 'CONTENT_BLOCKED') break; // try next provider without penalty
          if (COOLDOWN.has(r.code!)) { b.cooldownUntil = this.deps.now() + Math.min(r.retryAfterMs ?? 60_000, 6 * 3_600_000); break; }
          if (LONG_OPEN.has(r.code!)) { b.openUntil = this.deps.now() + 15 * 60_000; break; }
          if (r.code === 'GATEWAY_UNREACHABLE') {
            // The connection to the app's own server failed: no provider's fault, and the same for all of them.
            if (attempt < MAX_RETRIES) { await this.pause(attempt, req, attempts); continue; }
            break online;
          }
          b.failures++;
          if (b.failures >= BREAKER_THRESHOLD) {
            b.trips++;
            b.openUntil = this.deps.now() + Math.min(60_000 * 2 ** (b.trips - 1), 10 * 60_000);
            b.failures = 0;
            break;
          }
          if (!RETRIABLE.has(r.code!) || attempt === MAX_RETRIES) break;
          // The student has already waited out one timeout: ask the next provider rather than the same one again.
          if (r.code === 'TIMEOUT' && p !== providers[providers.length - 1]) break;
          await this.pause(attempt, req, attempts);
        }
      }
    }

    // Local on-device fallback (or the only path in Local AI Only mode).
    check();
    if (!(await this.deps.local.available())) {
      onStatus('download-required', 'Download an offline model to use HIMMEL without internet.');
      const why = mode === 'local-only'
        ? 'Local AI Only is on, but no offline model is installed yet.'
        : !this.deps.isOnline()
          ? "You're offline and no offline model is installed yet."
          : 'The online AI providers are unavailable right now and no offline model is installed.';
      throw new AiError('LOCAL_MODEL_REQUIRED', `${why} Go to Settings → HIMMEL AI → Offline AI Model to download one.`, attempts);
    }
    if (mode !== 'local-only' && attempts.length) onStatus('switching', 'Switching to the offline model…', 'local');
    try {
      const messages = await req.build('local');
      onStatus('offline-local', 'Running on this device', 'local');
      const out = await this.deps.local.generate(messages, { maxTokens: req.localMaxTokens ?? Math.min(req.maxTokens ?? 500, 500), temperature: req.temperature ?? 0.4, signal: req.signal, onToken: req.onToken });
      attempts.push({ provider: 'local', ok: true });
      return { content: out.text, provider: 'local', model: out.model, truncated: out.truncated, latencyMs: this.deps.now() - started, attempts };
    } catch (e) {
      attempts.push({ provider: 'local', ok: false, code: 'LOCAL_FAILED' });
      if (req.signal?.aborted) throw new AiError('ABORTED', 'Request cancelled', attempts);
      onStatus('unavailable', e instanceof Error ? e.message : String(e));
      throw new AiError('LOCAL_FAILED', `HIMMEL's offline model could not answer: ${e instanceof Error ? e.message : e}`, attempts);
    }
  }

  /** Exponential backoff with jitter. */
  private async pause(attempt: number, req: RouterRequest, attempts: RouterResult['attempts']) {
    await this.deps.sleep(BASE_BACKOFF * 2 ** attempt + this.deps.random() * 300, req.signal).catch(() => { throw new AiError('ABORTED', 'Request cancelled', attempts); });
  }

  private async callOnline(provider: OnlineProvider, messages: ChatMsg[], req: RouterRequest): Promise<{ ok: boolean; content?: string; model?: string; truncated?: boolean; code?: string; retryAfterMs?: number }> {
    try {
      const signal = req.signal ? AbortSignal.any([req.signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000);
      const res = await this.deps.fetchImpl('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, messages, maxTokens: req.maxTokens ?? 700, temperature: req.temperature ?? 0.5, json: req.json ?? false }),
        signal,
      });
      let data: { ok?: boolean; content?: string; model?: string; truncated?: boolean; code?: string; retryAfterMs?: number } = {};
      try { data = await res.json(); } catch { data = { ok: false, code: res.status === 404 ? 'NOT_CONFIGURED' : res.ok ? 'UPSTREAM_ERROR' : undefined }; } // not JSON, e.g. the host's own error page
      if (res.ok && data.ok && data.content) return { ok: true, content: data.content, model: data.model, truncated: data.truncated === true };
      return { ok: false, code: data.code ?? (res.status === 429 ? 'RATE_LIMITED' : res.status >= 500 ? 'PROVIDER_DOWN' : 'UPSTREAM_ERROR'), retryAfterMs: data.retryAfterMs };
    } catch (e) {
      if (req.signal?.aborted) return { ok: false, code: 'ABORTED' };
      return { ok: false, code: (e as Error)?.name === 'TimeoutError' ? 'TIMEOUT' : 'GATEWAY_UNREACHABLE' };
    }
  }
}

/* ---------------- App singleton ---------------- */
let singleton: AiRouter | null = null;

export function getRouter(): AiRouter {
  if (singleton) return singleton;
  singleton = new AiRouter({
    fetchImpl: (...a) => fetch(...a),
    isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine),
    now: () => Date.now(),
    sleep: (ms, signal) => new Promise((res, rej) => {
      const t = setTimeout(res, ms);
      signal?.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('Aborted', 'AbortError')); }, { once: true });
    }),
    random: Math.random,
    local: {
      available: async () => (await import('./local/client')).hasInstalledModel(),
      generate: async (messages, opts) => {
        const { localGenerate } = await import('./local/client');
        const { installedModel } = await import('./local/installer');
        const rec = await installedModel();
        const out = await localGenerate(messages, opts);
        return { text: out.text, model: rec ? `${rec.id} (${rec.backend})` : undefined, truncated: out.truncated };
      },
    },
    onStatus: (mode, detail, provider, model) => setKyleStatus({ mode, detail, provider, model }),
  });
  return singleton;
}
