import { readFileSync } from 'node:fs';

/**
 * Reads the [[headers]] rules from netlify.toml (the small subset of TOML that file uses:
 * `for = "pattern"` followed by `[headers.values]` with `Name = "value"` lines). Used by
 * `vite preview` so local and end-to-end runs get the same CSP and isolation headers as
 * production, and by the security tests.
 */
export function readNetlifyHeaders(path = 'netlify.toml') {
  const rules = [];
  let cur = null;
  let inValues = false;
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line === '[[headers]]') { cur = { for: '', values: {} }; rules.push(cur); inValues = false; continue; }
    if (line === '[headers.values]') { inValues = !!cur; continue; }
    if (line.startsWith('[')) { cur = null; inValues = false; continue; }
    const m = line.match(/^([\w-]+)\s*=\s*"((?:[^"\\]|\\.)*)"$/);
    if (!m || !cur) continue;
    if (inValues) cur.values[m[1]] = m[2];
    else if (m[1] === 'for') cur.for = m[2];
  }
  return rules;
}

const toRegex = (glob) => new RegExp(`^${glob.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);

/** All header values Netlify would send for a path (later rules override earlier ones). */
export function headersFor(pathname, rules) {
  const out = {};
  for (const r of rules) if (toRegex(r.for).test(pathname)) Object.assign(out, r.values);
  return out;
}
