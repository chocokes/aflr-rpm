// Minimal Groq chat-completions client for build-time QC scripts (never shipped to the browser).
// Retries on 429/5xx using the server's suggested wait. Daily (rolling 24 h) limits stop the run
// unless the advised wait is within GROQ_MAX_DAILY_WAIT_MIN minutes (default 10).
const API = process.env.GROQ_BASE_URL ?? 'https://api.groq.com/openai/v1/chat/completions';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Model-specific reasoning settings so hidden reasoning never leaks into the JSON reply. */
function reasoningOptions(model) {
  if (model.startsWith('openai/gpt-oss')) return { reasoning_effort: 'medium', include_reasoning: false };
  if (model.startsWith('qwen/')) return { reasoning_effort: 'medium', reasoning_format: 'hidden' };
  return {};
}

/**
 * Sends a chat request that must return a JSON object and returns { json, usage }.
 * `validate(json)` must return true for an acceptable reply; otherwise the call is retried.
 */
export async function groqJson(model, messages, { key = process.env.GROQ_API_KEY, maxTokens = 6000, validate = () => true, log = console } = {}) {
  if (!key) throw new Error('Set GROQ_API_KEY.');
  const body = { model, temperature: 0, max_completion_tokens: maxTokens, response_format: { type: 'json_object' }, messages, ...reasoningOptions(model) };
  // Rate-limit waits do not count as failed attempts; other failures get 8 tries.
  let rateWaits = 0;
  for (let attempt = 0; attempt < 8; attempt++) {
    let res;
    try {
      res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(180_000) });
    } catch (e) {
      log.warn(`[${model}] network error: ${e.message}; retrying`);
      await sleep(5000 * (attempt + 1));
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      const text = await res.text();
      const ra = Number(res.headers.get('retry-after'));
      const m = text.match(/try again in (?:(\d+)m)?([\d.]+)s/i);
      const wait = ra ? ra * 1000 : m ? (Number(m[1] ?? 0) * 60 + Number(m[2])) * 1000 + 500 : 15000 * (attempt + 1);
      const maxDaily = Number(process.env.GROQ_MAX_DAILY_WAIT_MIN ?? 10) * 60_000;
      const daily = /per day|RPD|TPD/i.test(text);
      if (daily && wait > maxDaily) throw new Error(`[${model}] daily limit reached: ${text.slice(0, 200)}`);
      log.warn(`[${model}] ${res.status}${daily ? ' (daily limit)' : ''}; waiting ${Math.round(wait / 1000)}s`);
      await sleep(daily ? wait : Math.min(wait, 15 * 60_000));
      if (res.status === 429 && ++rateWaits <= 120) attempt--;
      continue;
    }
    if (!res.ok) throw new Error(`[${model}] HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    const content = data.choices?.[0]?.message?.content ?? '';
    let json = null;
    try { json = JSON.parse(content.replace(/<think>[\s\S]*?<\/think>/g, '')); } catch { /* retry below */ }
    if (json && validate(json)) return { json, usage: data.usage };
    log.warn(`[${model}] unusable reply; retrying`);
    await sleep(3000);
  }
  throw new Error(`[${model}] gave up after retries`);
}
