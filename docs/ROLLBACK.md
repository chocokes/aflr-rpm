# Rolling back a release

Every Netlify deploy is an immutable snapshot of the site **and** its functions. Rolling back means publishing an earlier snapshot, which takes seconds and needs no rebuild.

## Fast rollback (Netlify UI)

1. **Deploys**: find the last good deploy (they are listed newest first, with their commit).
2. Open it and click **Publish deploy**. It goes live immediately.
3. Then click **Stop auto publishing** (Deploys → Deploy settings), so the next push does not silently replace the rollback. Turn it back on once the fix is merged.

The site, the AI gateway and the cloud-voice function all roll back together.

## Rollback through Git (keeps history honest)

```bash
git revert <bad-commit>      # or a range: git revert <oldest>^..<newest>
git push                     # Netlify builds and publishes the revert
```

Use this when the bad change must not come back by accident. Prefer it over force-pushing.

## What a rollback does not change

| Thing | After a rollback |
|---|---|
| **Environment variables** | Not versioned with deploys. If the problem was a changed key or limit, fix it under Site configuration → Environment variables and trigger a new deploy. |
| **Visitors' study data** (IndexedDB) | Stays on each device and is untouched. See *Database versions* below. |
| **Visitors' installed offline models** | Stay on the device. If a rollback changes the model catalog, the model manager offers *Update* or *Repair*. Nothing downloads without the visitor's confirmation. |
| **Provider quotas** | Unchanged. |

## How visitors receive the rolled-back version

The app's service worker uses an update **prompt** (it does not take over open pages by itself):

- A visitor who opens the app after the rollback gets the rolled-back files from Netlify. Their service worker sees the changed `sw.js` and installs the older precache as the new version.
- A visitor who already has the app open sees "A new version of AFLR RPm is ready" with an **Update** button (the app also checks every hour). Until they press it or close every tab, they keep running the version they loaded.
- The question bank and lessons are versioned by content hash (`/data/manifest.json`). A rollback that changes them is detected at the next launch and the matching content is saved again.

## Database versions (read before rolling back across releases)

The local database (Dexie / IndexedDB, `src/db/db.ts`) can only move **forward**. If a release raises the schema version and you roll back to code with a lower version, the older code cannot open the upgraded database, and the app stops at its launch screen with an error for visitors who already ran the newer release.

- Current schema version: **3**, since commit `33af6a0` (2026-12-22). Rolling back to that commit or a later one is safe. Do not roll back to an earlier one: it uses version 2 and cannot open a database that version 3 has upgraded.
- When a future release adds `this.version(4)`, note it in the release notes and in this file. To undo such a release, **fix forward** (ship a new release that keeps the new version) rather than rolling back across it.
- Visitors can always export a backup (Profile & Settings → Backup & restore) before an update, and restore it into any version that can read it.

## After a rollback

1. Check the items in [DEPLOYMENT.md § Verify the deployment](DEPLOYMENT.md#5-verify-the-deployment) that relate to the problem.
2. Write down what happened and the commit you rolled back to.
3. Fix on a branch, check it on a deploy preview, merge, and turn auto publishing back on.
