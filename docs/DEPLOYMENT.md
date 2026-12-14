# Deploying AFLR RPm to Netlify

Netlify hosts the app and its two serverless functions; GitHub holds the source. After the one-time setup below, every push to the production branch builds and publishes a new version.

The setup is **not** zero-configuration: you authorize Netlify to read the repository, choose the repository, and enter the AI keys yourself.

> **Status:** the app has not been deployed yet, so there is no production URL. Write the real Netlify URL into the README only after the first successful deploy (step 6).

## What gets deployed

| Part | Source | Notes |
|---|---|---|
| Static PWA | `dist/` (built by `npm run build`) | App shell, question bank, lessons, icons, service worker, self-hosted engines (`/ort`, `/tesseract`, `/pdfjs`) |
| AI gateway | `netlify/functions/ai.mts` → `/api/ai` | Holds the Groq / Gemini / other-provider keys |
| Cloud voice (optional) | `netlify/functions/tts.mts` → `/api/kyle-tts` | Off unless configured |
| Headers, redirects, caching | `netlify.toml` | CSP and security headers, SPA fallback, cache rules |

There is no database and no login. Study records stay in each visitor's browser (IndexedDB).

## 1. Put the project on GitHub

```bash
git remote add origin https://github.com/<you>/<repository>.git
git push -u origin main
```

A private repository is fine; Netlify asks for access to it in step 2.

## 2. Create the Netlify site

1. Sign in at app.netlify.com.
2. **Add new site → Import an existing project → GitHub**, authorize Netlify, and pick the repository.
3. Netlify reads `netlify.toml`, so the settings should already show:
   - Build command: `npm run build`
   - Publish directory: `dist`
   - Functions directory: `netlify/functions`
   - Node version: 22 (from `[build.environment]`)
4. Before the first deploy, add the environment variables (step 3), or deploy now and redeploy after adding them.

## 3. Add the environment variables

**Site configuration → Environment variables.** At minimum set `GROQ_API_KEY` and/or `GEMINI_API_KEY`, scoped to **Functions**. Never use a `VITE_` prefix. The full list, with defaults and limits, is in [ENVIRONMENT.md](ENVIRONMENT.md).

Without any key the site still works: lessons, exams, flashcards and everything else run in the browser, and HIMMEL can answer with an offline model the visitor downloads.

## 4. Deploy

Click **Deploy site** (or **Deploys → Trigger deploy → Deploy site**). The build:

1. compiles the question bank and lessons into `public/data` and checks them (`scripts/build-content.mjs`; the build fails on any structural error),
2. copies the self-hosted engines (`scripts/copy-runtime-assets.mjs`),
3. type-checks (`tsc -b`) and bundles (`vite build`), generating the service worker.

A typical build takes about a minute.

## 5. Verify the deployment

Check each item on the real site; none of them can be checked before deploying.

- [ ] **HTTPS**: the site opens on `https://…netlify.app` and `http://` redirects to it. Netlify provisions the certificate.
- [ ] **Headers**: browser DevTools → Network → the document response shows `Content-Security-Policy`, `Strict-Transport-Security`, `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`.
- [ ] **AI gateway**: `https://<site>/api/ai/status` lists the providers you configured as `"configured": true` and shows no keys. Ask HIMMEL a question; the answer is labelled with the provider (for example "Online · groq").
- [ ] **Deep links**: reload `https://<site>/exams` and `https://<site>/himmel`; both open the app, not a 404.
- [ ] **Offline**: open the site, wait for "AFLR RPm is now available offline on this device", turn off the network, reload. Lessons and exams still work.
- [ ] **Install** (needs real devices):
  - Android, Chrome: menu → *Install app*.
  - iPhone / iPad, Safari: Share → *Add to Home Screen*.
  - Windows, Chrome or Edge: install icon in the address bar.
  The installed app opens standalone with the AFLR RPm icon.
- [ ] **Automatic redeploys**: push a small commit to the production branch; a new deploy starts by itself and goes live when it succeeds. Users who have the app open see "A new version of AFLR RPm is ready" with an **Update** button (the app also checks hourly).

Record the results, with device, OS and browser version, in [TESTING_REPORT.md](TESTING_REPORT.md).

## 6. Record the production URL

Netlify names the site something like `random-name-123.netlify.app`. You can rename it under **Site configuration → Site details → Change site name**. Then:

- add the URL to the top of the README,
- if you use a custom domain (optional; **Domain management → Add a domain**), also add it to `AI_ALLOWED_ORIGINS`. The gateway refuses AI requests from origins it does not know, and Netlify only reports the primary URL automatically.

## Branch deploys and deploy previews

Deploy previews (`deploy-preview-N--<site>.netlify.app`) and branch deploys are accepted by the gateway automatically. They use the same Functions-scoped variables unless you set per-context values. Each one counts toward the same provider quotas.

## Costs and free tiers

Prices and limits change; check the current pages before relying on them.

- **Netlify**: build minutes, bandwidth and function invocations count toward the plan's monthly allowance (netlify.com/pricing). Most traffic is static files, which the service worker caches after the first visit. Each HIMMEL question is one function call, and each cloud-voice sentence is one more.
- **Groq**: free and paid tiers with per-model request and token limits (console.groq.com → Settings → Limits). When Groq answers 429, HIMMEL moves to the next provider.
- **Gemini**: free and paid tiers (ai.google.dev/gemini-api/docs/rate-limits and /pricing). Google's terms for the unpaid tier allow it to use prompts and responses to improve its products. Use a paid key if that matters for your users.
- **Other provider**: whatever that provider charges.

Built-in cost controls (see [ENVIRONMENT.md](ENVIRONMENT.md)):
- a per-visitor rate limit and a site-wide daily request cap,
- a cap on answer length,
- request size limits,
- duplicate-request merging in the app, and
- "Local AI Only" mode, which never calls the gateway.

For a hard spending limit, set a budget or usage limit in each provider's console as well.

## Privacy reminders for operators

- Study records never leave the device unless the visitor exports a backup file.
- Questions asked to HIMMEL online (with the retrieved lesson passages) are sent to the configured provider through the gateway. Imported reviewer passages are included only if the visitor allowed it for that reviewer.
- The gateway logs only provider, model, status, timing and token counts, never message text or keys.
- No analytics or third-party trackers are included.

## Rolling back

See [ROLLBACK.md](ROLLBACK.md).
