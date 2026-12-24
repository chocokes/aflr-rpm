/**
 * AFLR RPm secure AI gateway.
 * - API keys live only in server environment variables (never sent to the browser).
 * - One provider per request; the client-side router decides fallback order so the UI can show
 *   exactly which provider is answering. Errors are normalised into stable codes.
 * - Input validation, size limits, origin checks, per-IP rate limiting, a daily request cap
 *   and output-token caps keep usage and cost bounded. Prompts/answers are never logged.
 */

export type ProviderId = 'groq' | 'gemini' | 'other';
export type ErrorCode =
  | 'NOT_CONFIGURED' | 'AUTH_ERROR' | 'RATE_LIMITED' | 'QUOTA_EXHAUSTED' | 'MODEL_UNSUPPORTED'
  | 'PROVIDER_DOWN' | 'TIMEOUT' | 'BAD_REQUEST' | 'CONTENT_BLOCKED' | 'NETWORK_ERROR'
  | 'FORBIDDEN' | 'UPSTREAM_ERROR' | 'GATEWAY_LIMIT';

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }
export interface GatewayRequest { provider: ProviderId; messages: ChatMessage[]; maxTokens?: number; temperature?: number; json?: boolean }

export type Env = Record<string, string | undefined>;
export interface GatewayContext { env: Env; clientIp?: string; fetchImpl?: typeof fetch; now?: () => number }

export class ProviderError extends Error {
  code: ErrorCode;
  status: number;
  retryAfterMs?: number;
  constructor(code: ErrorCode, message: string, status = 502, retryAfterMs?: number) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

const LIMITS = { bodyBytes: 96_000, messages: 40, messageChars: 20_000, totalChars: 60_000 };
const PROVIDERS: ProviderId[] = ['groq', 'gemini', 'other'];

export function providerConfig(env: Env) {
  return {
    groq: { configured: !!env.GROQ_API_KEY, model: env.GROQ_MODEL || 'openai/gpt-oss-120b', name: 'Groq' },
    gemini: { configured: !!env.GEMINI_API_KEY, model: env.GEMINI_MODEL || 'gemini-2.5-flash', name: 'Google Gemini' },
    other: {
      configured: !!(env.OTHER_AI_BASE_URL && env.OTHER_AI_API_KEY && env.OTHER_AI_MODEL),
      model: env.OTHER_AI_MODEL || '',
      name: env.OTHER_AI_NAME || 'Other provider',
    },
  } as const;
}

/* ---------------- Rate limiting (best effort, per function instance) ---------------- */
const hits = new Map<string, number[]>();
let daily = { day: '', count: 0 };

export function resetRateLimits() {
  hits.clear();
  daily = { day: '', count: 0 };
}

function rateLimit(ip: string, env: Env, now: number): ProviderError | null {
  const perMin = Number(env.AI_RATE_LIMIT_PER_MIN || 20);
  const cap = Number(env.AI_DAILY_REQUEST_CAP || 2000);
  const day = new Date(now).toISOString().slice(0, 10);
  if (daily.day !== day) daily = { day, count: 0 };
  if (daily.count >= cap) return new ProviderError('GATEWAY_LIMIT', 'Daily AI request cap reached for this site. HIMMEL can still answer with an offline model.', 429, 3_600_000);
  const list = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= perMin) {
    hits.set(ip, list);
    return new ProviderError('GATEWAY_LIMIT', 'Too many requests. Please wait a moment.', 429, 60_000 - (now - list[0]));
  }
  list.push(now);
  hits.set(ip, list);
  daily.count++;
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < 60_000)) hits.delete(k);
  return null;
}

/* ---------------- Origin check ---------------- */
export function originAllowed(origin: string | null, env: Env): boolean {
  const onNetlify = !!env.NETLIFY || !!env.URL;
  if (!origin) return !onNetlify || env.AI_ALLOW_NO_ORIGIN === '1';
  const allowed = new Set(
    [env.URL, env.DEPLOY_PRIME_URL, env.DEPLOY_URL, ...(env.AI_ALLOWED_ORIGINS ?? '').split(',')]
      .map((s) => s?.trim().replace(/\/$/, ''))
      .filter(Boolean) as string[],
  );
  if (allowed.has(origin)) return true;
  // Netlify deploy previews/branch deploys of the same site.
  if (env.URL) {
    try {
      const site = new URL(env.URL).hostname;
      const o = new URL(origin).hostname;
      if (site.endsWith('.netlify.app') && o.endsWith(`--${site}`)) return true;
    } catch { /* ignore */ }
  }
  if (!onNetlify && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return false;
}

/**
 * The status routes (`GET …/status`) only say which providers are configured, never a key.
 * Browsers send no Origin header on same-origin GET requests, so the deployed app's own status
 * checks arrive without one: accept a missing Origin here, but still refuse a foreign one.
 * Requests that use a provider are POSTs, which browsers always send with an Origin, and they
 * must pass originAllowed.
 */
export function statusOriginAllowed(origin: string | null, env: Env): boolean {
  return origin === null || originAllowed(origin, env);
}

/* ---------------- Validation ---------------- */
export function validateBody(raw: unknown, env: Env): GatewayRequest {
  if (!raw || typeof raw !== 'object') throw new ProviderError('BAD_REQUEST', 'Body must be a JSON object', 400);
  const b = raw as Record<string, unknown>;
  if (!PROVIDERS.includes(b.provider as ProviderId)) throw new ProviderError('BAD_REQUEST', 'Unknown provider', 400);
  if (!Array.isArray(b.messages) || !b.messages.length || b.messages.length > LIMITS.messages) throw new ProviderError('BAD_REQUEST', `messages must be 1–${LIMITS.messages} items`, 400);
  let total = 0;
  const messages: ChatMessage[] = b.messages.map((m: unknown) => {
    const mm = m as Record<string, unknown>;
    if (!mm || !['system', 'user', 'assistant'].includes(mm.role as string) || typeof mm.content !== 'string') throw new ProviderError('BAD_REQUEST', 'Invalid message', 400);
    if (mm.content.length > LIMITS.messageChars) throw new ProviderError('BAD_REQUEST', 'Message too long', 413);
    total += mm.content.length;
    return { role: mm.role as ChatMessage['role'], content: mm.content };
  });
  if (total > LIMITS.totalChars) throw new ProviderError('BAD_REQUEST', 'Conversation too long', 413);
  if (!messages.some((m) => m.role === 'user')) throw new ProviderError('BAD_REQUEST', 'A user message is required', 400);
  const maxCap = Number(env.AI_MAX_OUTPUT_TOKENS || 1200);
  const maxTokens = Math.max(16, Math.min(maxCap, Number(b.maxTokens) || 700));
  const temperature = Math.max(0, Math.min(1.2, b.temperature == null ? 0.5 : Number(b.temperature)));
  return { provider: b.provider as ProviderId, messages, maxTokens, temperature, json: b.json === true };
}

/* ---------------- Provider calls ---------------- */
function retryAfter(res: Response, fallbackMs: number): number {
  const h = res.headers.get('retry-after');
  if (h && !Number.isNaN(Number(h))) return Number(h) * 1000;
  const reset = res.headers.get('x-ratelimit-reset-requests') || res.headers.get('x-ratelimit-reset-tokens');
  const m = reset?.match(/(?:(\d+)m)?([\d.]+)s/);
  if (m) return (Number(m[1] || 0) * 60 + Number(m[2])) * 1000;
  return fallbackMs;
}

function classify(status: number, text: string, res: Response): ProviderError {
  const t = text.toLowerCase();
  if (status === 401 || status === 403 || t.includes('api_key_invalid') || t.includes('api_key_service_blocked') || t.includes('invalid api key'))
    return new ProviderError('AUTH_ERROR', 'Provider rejected the server credentials', 502);
  if (status === 404 || t.includes('model_not_found') || t.includes('does not exist') || t.includes('is not found for api version') || t.includes('decommissioned'))
    return new ProviderError('MODEL_UNSUPPORTED', 'Configured model is unavailable', 502);
  if (status === 429) {
    const quota = /per day|daily|quota|exceeded your current quota|tokens per day|requests per day|rpd|tpd/.test(t);
    return new ProviderError(quota ? 'QUOTA_EXHAUSTED' : 'RATE_LIMITED', quota ? 'Provider quota exhausted' : 'Provider rate limit reached', 429, retryAfter(res, quota ? 3_600_000 : 30_000));
  }
  if (status === 413 || t.includes('context length') || t.includes('maximum context')) return new ProviderError('BAD_REQUEST', 'Request too large for this provider', 413);
  if (status === 400) return new ProviderError('BAD_REQUEST', 'Provider rejected the request', 400);
  if (status >= 500) return new ProviderError('PROVIDER_DOWN', `Provider error ${status}`, 503);
  return new ProviderError('UPSTREAM_ERROR', `Unexpected provider status ${status}`, 502);
}

async function postJson(fetchImpl: typeof fetch, url: string, headers: Record<string, string>, body: unknown, timeoutMs: number) {
  let res: Response;
  try {
    res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === 'TimeoutError' || name === 'AbortError') throw new ProviderError('TIMEOUT', 'Provider timed out', 504);
    throw new ProviderError('NETWORK_ERROR', 'Could not reach provider', 502);
  }
  const text = await res.text();
  if (!res.ok) throw classify(res.status, text, res);
  try {
    return JSON.parse(text) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  } catch {
    throw new ProviderError('UPSTREAM_ERROR', 'Provider returned invalid JSON', 502);
  }
}

async function callOpenAiCompatible(fetchImpl: typeof fetch, baseUrl: string, apiKey: string, model: string, req: GatewayRequest, timeoutMs: number) {
  const body: Record<string, unknown> = { model, messages: req.messages, temperature: req.temperature, max_completion_tokens: req.maxTokens };
  if (/gpt-oss/.test(model)) { body.reasoning_effort = 'low'; body.include_reasoning = false; }
  if (/qwen3/.test(model)) { body.reasoning_effort = 'none'; }
  if (req.json) body.response_format = { type: 'json_object' };
  const data = await postJson(fetchImpl, `${baseUrl.replace(/\/$/, '')}/chat/completions`, { Authorization: `Bearer ${apiKey}` }, body, timeoutMs);
  const choice = data.choices?.[0];
  const content: string = (choice?.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  if (choice?.finish_reason === 'content_filter') throw new ProviderError('CONTENT_BLOCKED', 'Provider blocked the response', 422);
  if (!content) throw new ProviderError('UPSTREAM_ERROR', 'Provider returned an empty response', 502);
  return { content, truncated: choice?.finish_reason === 'length', usage: { input: data.usage?.prompt_tokens, output: data.usage?.completion_tokens } };
}

async function callGemini(fetchImpl: typeof fetch, apiKey: string, model: string, req: GatewayRequest, timeoutMs: number) {
  const system = req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const contents = req.messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const generationConfig: Record<string, unknown> = { maxOutputTokens: req.maxTokens, temperature: req.temperature };
  if (req.json) generationConfig.responseMimeType = 'application/json';
  if (/2\.5-flash/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 }; // keep latency under the function limit
  const body: Record<string, unknown> = { contents, generationConfig };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  const data = await postJson(fetchImpl, `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': apiKey }, body, timeoutMs);
  if (data.promptFeedback?.blockReason) throw new ProviderError('CONTENT_BLOCKED', 'Provider blocked the prompt', 422);
  const cand = data.candidates?.[0];
  if (cand?.finishReason === 'SAFETY' || cand?.finishReason === 'PROHIBITED_CONTENT') throw new ProviderError('CONTENT_BLOCKED', 'Provider blocked the response', 422);
  const content: string = (cand?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('').trim();
  if (!content) throw new ProviderError('UPSTREAM_ERROR', 'Provider returned an empty response', 502);
  return { content, truncated: cand?.finishReason === 'MAX_TOKENS', usage: { input: data.usageMetadata?.promptTokenCount, output: data.usageMetadata?.candidatesTokenCount } };
}

export async function callProvider(req: GatewayRequest, ctx: GatewayContext) {
  const env = ctx.env;
  const f = ctx.fetchImpl ?? fetch;
  const cfg = providerConfig(env)[req.provider];
  if (!cfg.configured) throw new ProviderError('NOT_CONFIGURED', `${cfg.name} is not configured on the server`, 503);
  const timeout = Number(env.AI_PROVIDER_TIMEOUT_MS || 8500);
  if (req.provider === 'groq') return { model: cfg.model, ...(await callOpenAiCompatible(f, 'https://api.groq.com/openai/v1', env.GROQ_API_KEY!, cfg.model, req, timeout)) };
  if (req.provider === 'gemini') return { model: cfg.model, ...(await callGemini(f, env.GEMINI_API_KEY!, cfg.model, req, timeout)) };
  return { model: cfg.model, ...(await callOpenAiCompatible(f, env.OTHER_AI_BASE_URL!, env.OTHER_AI_API_KEY!, cfg.model, req, timeout)) };
}

/* ---------------- HTTP handler ---------------- */
const SECURITY_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (status: number, body: unknown, extra: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { ...SECURITY_HEADERS, ...extra } });

export async function handleAiRequest(request: Request, ctx: GatewayContext): Promise<Response> {
  const env = ctx.env;
  const now = (ctx.now ?? Date.now)();
  const url = new URL(request.url);
  const origin = request.headers.get('origin');

  const isStatus = request.method === 'GET' && url.pathname.endsWith('/status');
  if (!(isStatus ? statusOriginAllowed(origin, env) : originAllowed(origin, env))) return json(403, { ok: false, code: 'FORBIDDEN', message: 'Origin not allowed' });

  if (isStatus) {
    const cfg = providerConfig(env);
    return json(200, {
      ok: true,
      providers: PROVIDERS.map((id) => ({ id, name: cfg[id].name, configured: cfg[id].configured, model: cfg[id].configured ? cfg[id].model : undefined })),
    });
  }
  if (request.method !== 'POST') return json(405, { ok: false, code: 'BAD_REQUEST', message: 'Method not allowed' }, { Allow: 'GET, POST' });

  const limited = rateLimit(ctx.clientIp || 'unknown', env, now);
  if (limited) return json(429, { ok: false, code: limited.code, message: limited.message, retryAfterMs: limited.retryAfterMs });

  let req: GatewayRequest;
  try {
    const len = Number(request.headers.get('content-length') || 0);
    if (len > LIMITS.bodyBytes) throw new ProviderError('BAD_REQUEST', 'Request too large', 413);
    const text = await request.text();
    if (text.length > LIMITS.bodyBytes) throw new ProviderError('BAD_REQUEST', 'Request too large', 413);
    req = validateBody(JSON.parse(text), env);
  } catch (e) {
    const err = e instanceof ProviderError ? e : new ProviderError('BAD_REQUEST', 'Invalid JSON body', 400);
    return json(err.status, { ok: false, code: err.code, message: err.message });
  }

  const started = Date.now();
  try {
    const out = await callProvider(req, ctx);
    const latencyMs = Date.now() - started;
    console.log(JSON.stringify({ evt: 'ai', provider: req.provider, model: out.model, ok: true, ms: latencyMs, in: out.usage.input, out: out.usage.output, cut: out.truncated }));
    return json(200, { ok: true, provider: req.provider, model: out.model, content: out.content, truncated: out.truncated, usage: out.usage, latencyMs });
  } catch (e) {
    const err = e instanceof ProviderError ? e : new ProviderError('UPSTREAM_ERROR', 'Unexpected gateway error', 502);
    console.log(JSON.stringify({ evt: 'ai', provider: req.provider, ok: false, code: err.code, ms: Date.now() - started }));
    return json(err.status, { ok: false, provider: req.provider, code: err.code, message: err.message, retryAfterMs: err.retryAfterMs });
  }
}
