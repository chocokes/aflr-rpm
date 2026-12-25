# Google Chrome and Safari recommendation

AFLR RPm keeps all study records in the browser, on the device. An in-app browser (the window Facebook or Messenger opens links in) keeps its own separate copy, which the user can easily lose track of. So the first time the app is opened anywhere other than Google Chrome or Safari, it recommends moving there. It guides; it never blocks: **Continue in this browser** is always one tap away.

## What each browser gets

| Opened in | What happens |
|---|---|
| Google Chrome (Android, computers, iPhone, iPad) | No recommendation. The app starts as usual. |
| Safari (iPhone, iPad, Mac) | No recommendation. The app starts as usual. |
| The installed app (home screen or desktop) | No recommendation. |
| Facebook, Messenger | The recommendation, naming the app. |
| Other in-app browsers (Instagram, TikTok, LINE, Viber, the Google app, or an unknown app) | The recommendation. |
| Other browsers (Edge, Firefox, Samsung Internet, Opera, Brave, plain Chromium, …) | The same recommendation, saying which browser it is. |

Chrome on iPhone and iPad is recognised as Google Chrome, not as Safari, and is not interrupted. For someone who has to switch on an iPhone or iPad, Safari is recommended.

**How it is told apart** (`src/browser/detect.ts`): Chrome's and Safari's user agents must match exactly, with nothing added. Every other browser adds a word of its own, so an unknown one is never taken for Chrome or Safari. Features settle the rest: the browser's own brand list (Chromium, Edge), `navigator.brave`, touch points (an iPad says it is a Mac), and the installed-app display mode.

**What a web page cannot tell:** Safari's sheet inside other iPhone apps (`SFSafariViewController`) looks exactly like Safari, although it keeps separate data. A few browsers copy Chrome's or Safari's user agent completely. Both count as Chrome or Safari.

## What "Open in Chrome / Safari" really does

A web page is never told whether another app opened, so the app never says that it did. It says what it knows and shows the steps for doing it by hand.

| Device | What the button does |
|---|---|
| **Android** | Opens an `intent:` link to exactly `https://aflr-rpm.netlify.app/subjects` with the package `com.android.chrome`. This is the format [documented by Google](https://developer.chrome.com/docs/android/intents). One attempt per tap. Facebook, Messenger and other apps decide themselves whether they follow such a link. |
| Android, Chrome missing | Browsers based on Chrome use the documented fallback address: this same page with `#open-in-browser`. The page does not reload; it says that Chrome could not be opened and shows the steps. |
| Android, no answer after 2 seconds | "We could not confirm that Google Chrome opened", with the steps. |
| Android, the page was covered and the user came back | "If AFLR RPm opened in Google Chrome, continue there and close this window. If it did not, follow these steps". |
| **iPhone and iPad** | Copies the link and shows how to open it in Safari. Apple documents no address that lets a web page open Safari from inside another app ([its list of system addresses](https://developer.apple.com/library/archive/featuredarticles/iPhoneURLScheme_Reference/Introduction/Introduction.html) has none). An undocumented one, `x-safari-https:`, is [reported to work on some iOS versions and not on iOS 16](https://christiantietze.de/posts/2023/05/safari-for-mac-url-scheme/); it is not used. |
| **Computers** | Copies the link and shows the steps. A website cannot open a different browser. |

The names of the menu items in the steps ("Open in external browser", "Open in Safari") differ between apps and versions, and the steps say so.

## Order at start-up

1. Browser check. `public/theme-init.js` makes the same decision before the first paint, so the launch screen does not flash up first.
2. The recommendation, if needed. Until it is answered nothing else starts: no download of study materials, no launch screen, no introduction. A refresh here shows it again.
3. The launch screen by its own rules (10 seconds on the first launch, 5 seconds on later openings, none on a refresh). Its time counts from the moment the recommendation is closed.
4. HIMMEL's introduction and the walkthrough, if not seen yet.
5. The page that was opened, for example Subjects. The first walkthrough visits the Dashboard and then goes back there.

If the recommendation's own code cannot be loaded, the app opens without it.

## What is saved

In the app's IndexedDB (Dexie, `meta` table), under a key of its own, `browserReminder`:

| Field | Meaning |
|---|---|
| `browserReminderCompleted` | Nothing left to ask in this browser |
| `lastConfirmedBrowser` | The Chrome, Safari or installed app the app has really run in, for example `chrome-android`. Never set by tapping the button. |
| `browserRecommendationVersion` | Raise `BROWSER_RECOMMENDATION_VERSION` to show a changed recommendation once more |
| `continuedIn` | The other browser the user chose to stay in |

It is separate from the launch-screen record (`launch`) and the introduction record (`onboarding`); none of them changes another. Restoring a backup never replaces it. `sessionStorage` is only a second line of defence for browsers that refuse IndexedDB.

After choosing to stay, the recommendation can be opened again in **Settings → Storage on this device**.

## Study records

- **Nothing moves by itself.** Every browser has its own copy. Chrome or Safari starts empty, and the records in the old browser stay there untouched.
- Someone who already has records in the browser being left sees that, with **Download a backup**. To move them: Settings → Backup & Restore → Choose backup file, in the new browser. Many in-app browsers do not save files, so the text asks to check the downloads first.
- The app asks the browser to keep its data (`navigator.storage.persist()`) each time it is opened, unless it already does. Firefox would interrupt with a question, so there it is a button in Settings. [Safari mostly agrees only for the installed app](https://webkit.org/blog/14403/updates-to-storage-policy/). A yes makes deletion less likely; it is not a guarantee.
- A save that fails because storage is full is reported, with what to do.
- The backup reminder is unchanged.
