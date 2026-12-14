import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { headersFor, readNetlifyHeaders } from './lib/netlify-headers.mjs';

const rules = readNetlifyHeaders();
const root = headersFor('/', rules);
const csp = Object.fromEntries(root['Content-Security-Policy'].split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));

/** Patterns of real credentials for the providers the app can use. */
// A key must start at a token boundary: the same letters inside a long base64 run (for example
// WebAssembly embedded in the vendored OCR engine) are not a credential.
const B = '(?<![A-Za-z0-9+/_-])';
const SECRET_PATTERNS = [
  new RegExp(`${B}gsk_[A-Za-z0-9]{20,}`), // Groq
  new RegExp(`${B}AIza[0-9A-Za-z_-]{35}(?![A-Za-z0-9+/])`), // Google
  new RegExp(`${B}sk-(?:proj-)?[A-Za-z0-9_-]{20,}`), // OpenAI-style
  new RegExp(`${B}hf_[A-Za-z0-9]{30,}`), // Hugging Face
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

describe('security headers (netlify.toml)', () => {
  it('locks down scripts, framing, plugins and forms', () => {
    expect(csp['default-src']).toEqual(["'self'"]);
    // blob: is for the offline-AI worker's runtime loader (see netlify.toml); no inline or eval.
    expect(csp['script-src']).toEqual(["'self'", "'wasm-unsafe-eval'", 'blob:']);
    expect(csp['script-src']).not.toContain("'unsafe-eval'");
    expect(csp['script-src']).not.toContain("'unsafe-inline'");
    expect(csp['object-src']).toEqual(["'none'"]);
    expect(csp['frame-ancestors']).toEqual(["'none'"]);
    expect(csp['base-uri']).toEqual(["'self'"]);
    expect(csp['form-action']).toEqual(["'self'"]);
    // The browser only talks to this site (and Hugging Face, for an offline model the user chooses to download).
    expect(csp['connect-src'].filter((s) => s.startsWith('https://')).every((s) => /huggingface\.co$|\.hf\.co$/.test(s))).toBe(true);
  });

  it('sends the other protective headers on every page', () => {
    expect(root).toMatchObject({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    });
    expect(root['Strict-Transport-Security']).toMatch(/max-age=31536000/);
    expect(root['Permissions-Policy']).toMatch(/camera=\(\)/);
    expect(root['Permissions-Policy']).toMatch(/geolocation=\(\)/);
  });

  it('caches hashed assets forever but always revalidates the service worker, shell and content', () => {
    expect(headersFor('/assets/index-abc123.js', rules)['Cache-Control']).toMatch(/immutable/);
    for (const p of ['/sw.js', '/index.html', '/manifest.webmanifest', '/data/questions.json', '/workbox-1a2b.js']) {
      expect(headersFor(p, rules)['Cache-Control']).toBe('no-cache');
    }
    // Every path still gets the security headers.
    expect(headersFor('/assets/x.js', rules)['Content-Security-Policy']).toBe(root['Content-Security-Policy']);
  });
});

describe('secrets', () => {
  it('no source file or committed config contains a credential', () => {
    const files = ['src', 'netlify', 'scripts', 'public', 'content', 'docs'].filter(existsSync).flatMap((d) => walk(d))
      .concat(['netlify.toml', 'vite.config.ts', 'package.json', '.env.example'].filter(existsSync))
      .filter((f) => /\.(m?[jt]sx?|json|toml|md|txt|html|example)$/.test(f) && statSync(f).size < 5_000_000);
    const hits = files.filter((f) => SECRET_PATTERNS.some((re) => re.test(readFileSync(f, 'utf8'))));
    expect(hits).toEqual([]);
  });

  it('still catches a key in ordinary text', () => {
    const fake = ['gsk', '_', 'a'.repeat(24)].join('');
    expect(SECRET_PATTERNS.some((re) => re.test(`const key = "${fake}";`))).toBe(true);
    expect(SECRET_PATTERNS.some((re) => re.test(`AAAB${['AIza', 'A'.repeat(35)].join('')}AAA`))).toBe(false);
  });

  it('the browser code never reads server credentials', () => {
    const src = walk('src').filter((f) => /\.(ts|tsx)$/.test(f));
    const offenders = src.filter((f) => /import\.meta\.env\.\w*(KEY|SECRET|TOKEN)|process\.env/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it.skipIf(!existsSync('dist'))('the built site (bundle, service worker, data) contains no credentials', () => {
    const files = walk('dist').filter((f) => /\.(m?js|html|json|webmanifest|css)$/.test(f));
    expect(files.some((f) => /sw\.js$/.test(f))).toBe(true);
    const hits = files.filter((f) => SECRET_PATTERNS.some((re) => re.test(readFileSync(f, 'utf8'))));
    expect(hits).toEqual([]);
    // Server-only variables never end up in the bundle as values.
    const js = files.filter((f) => f.endsWith('.js')).map((f) => readFileSync(f, 'utf8')).join('\n');
    expect(js).not.toMatch(/GROQ_API_KEY\s*[:=]\s*["'][^"']+["']/);
  });

  it('.env files are ignored by git', () => {
    const ignore = readFileSync('.gitignore', 'utf8').split(/\r?\n/);
    expect(ignore).toContain('.env');
    expect(ignore).toContain('.env.*');
  });
});
