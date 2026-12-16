# Lingo

A personal, mobile-first, offline-capable language-learning PWA. It turns the 3-step method from
Buster ([@busterlanguages](https://www.instagram.com/busterlanguages/), "I learn languages TOO easily (steal my method)")
into a daily routine:

1. **Frequency maxxing**: "languages are built very asymmetrically", so learn the most common words first
   (10–20 a day) plus the essential grammar "that doesn't bore you to death", and ignore everything else for the first weeks.
   → In the app: a daily new-word quota (default 15, range 5–30), spaced-repetition reviews, short grammar cards, and a
   script starter for languages with their own writing system.
2. **Context maxxing**: see the language used in real life. Search "&lt;language&gt; comprehensible input" on YouTube and
   in podcasts, and watch easy content you can mostly understand.
   → In the app: curated resources grouped by level, a YouTube/podcast search button, favourites, and a minutes-watched counter.
3. **Activate everything**: speaking doesn't teach you the language, but it helps you use what you already know. You'll be bad at first, so accept it.
   → In the app: speaking prompts that unlock only when you've learned all the words they use, plus a "say your learned words" mode.

"Repeat these three steps for about 3 to 12 months." The dashboard shows **Day N · month M of 3–12** for each language
(day 1 is your first study day for that language).

Korean (🇰🇷, with a Hangul starter) and Spanish (🇪🇸) ship today. You can add more languages by dropping a folder into `packs/`, with no code changes.

## Run it

```bash
npm install
npm run dev        # generates packs index, starts Vite dev server
npm test           # vitest (SRS, pack index/validation, pack loading, progress/backup, stats)
npm run build      # validates packs → type-checks → builds to dist/ → generates sw.js → verifies dist
npm run preview    # serve the production build locally
npm run smoke      # optional: headless-Chrome end-to-end check of dist/ under a /lingo/ subpath, incl. offline
npm run smoke:sync # same, with a fake (non-empty) config.json: Account UI renders, failing Supabase calls don't crash
```

`npm run build` fails if any pack is invalid, if TypeScript fails, if the service-worker precache contains a
non-relative URL or is missing a pack file, or if `public/config.json` contains a `service_role` JWT or `sb_secret_…` key.

## Project layout

```
packs/                 ← THE place to add languages (source of truth)
  ko/  es/             ← language packs (copied verbatim from prep/packs)
  _template/           ← skipped by the scanner; copy it to start a new language
scripts/
  pack-schema.mjs      ← pack validator (used by the index script and tests)
  gen-pack-index.mjs   ← validates packs/, copies them to public/packs/, writes public/packs/index.json
  sw-plugin.mjs        ← Vite plugin: writes dist/sw.js with a generated, relative precache list
  sw-template.js       ← service worker source
  verify-dist.mjs      ← post-build checks (relative URLs, all packs precached, manifest, config.json secrets)
  config-check.mjs     ← config.json validator (refuses service_role / secret keys), shared with the app
  gen-icons.mjs        ← generates the PNG icons (no dependencies)
  smoke.mjs            ← optional headless-Chrome smoke test
public/                ← manifest, icons, config.json, .nojekyll (public/packs/ is generated, git-ignored)
supabase/              ← schema.sql + setup guide for the optional cloud sync
ci/github-pages-deploy.yml ← optional Actions workflow (see Deploy)
src/
  lib/                 ← pure logic: srs.ts, dates.ts, stats.ts, progress.ts, packs.ts, speech.ts, similarity.ts, quiz.ts, types.ts,
                         sync.ts (merge), syncEngine.ts (pull/merge/push), supabase.ts (adapter), cloudConfig.ts, authUrl.ts
  sync.tsx             ← optional sign-in + sync provider (inert when config.json is empty)
  screens/             ← Picker, Dashboard, Scripts, Study, Grammar, Context, Speak, Settings
  components/ui.tsx    ← small shared UI pieces
  state.tsx, router.ts ← app state (React context) and hash router
tests/                 ← vitest
```

## How packs are discovered

`scripts/gen-pack-index.mjs` runs automatically before `dev`, `build` and `test` (`predev`/`prebuild`/`pretest`). It:

1. lists the folders in `packs/`, **skipping names that start with `_` or `.`** (so `_template` is ignored);
2. validates each pack (`pack.json` and every file it references) with `scripts/pack-schema.mjs`;
3. on any error, prints every problem as `pack "ja": words.json [12].gloss: must be a non-empty string` and exits 1,
   which fails the build;
4. otherwise copies each pack to `public/packs/<id>/` and writes `public/packs/index.json`
   (`id, name, nativeName, flag, speechLang, direction, hasRomanization, scriptsFirst, version, updated, counts, files`).

The app reads **only** `packs/index.json` to find languages, then loads `packs/<id>/pack.json` and the files it lists.

## Adding a language (e.g. Japanese)

1. Copy the template: `cp -r packs/_template packs/ja`
2. Edit `packs/ja/pack.json`:
   - `"id": "ja"` (must equal the folder name), `"name": "Japanese"`, `"nativeName": "日本語"`, `"flag": "🇯🇵"`
   - `"speechLang": "ja-JP"` (BCP-47, used for speech synthesis/recognition), `"altSpeechLangs": []`
   - `"hasRomanization": true`, `"romanizationName": "Hepburn"`
   - `"scriptsFirst": true` so the kana lessons come before the first words
   - `sources`: where your word list etc. came from (shown in Settings → About)
3. Fill in `words.json` (most frequent first, using `order`), `grammar.json`, `resources.json` and `speaking.json`.
4. Writing systems go in `scripts.json`. Each script is a list of lessons of `{symbol, roman, hint, example}` items, and
   nothing is Hangul-specific. For Japanese:
   - `hiragana` with `"required": true`: lessons like あいうえお, かきくけこ, and so on
   - `katakana` with `"required": true`
   - `kanji-1`, `kanji-2`, … with `"required": false`. A kanji item is just `{"symbol": "水", "roman": "mizu / sui", "hint": "water", "example": {...}}`
   
   Words stay locked until every `required` lesson is done (or the learner taps "Skip — I already know this script").
   Optional scripts can be opened any time from the Scripts screen.
5. Run `npm run packs` (or `npm run build`) and fix any validation errors it prints.
6. Rebuild. Japanese now appears in the language picker. You don't need to touch any code.

The template is itself a valid mini Japanese-style pack (hiragana and katakana required, kanji optional), so step 1 gives you a working starting point.

## Pack schema

`pack.json`

| field | type | notes |
|---|---|---|
| `id` | string | language id, e.g. `ko`, `pt-BR`; must equal the folder name |
| `name`, `nativeName`, `flag` | string | shown in the picker/switcher |
| `speechLang` | string | BCP-47 for `speechSynthesis` / `SpeechRecognition` |
| `altSpeechLangs` | string[] | optional fallbacks when picking a voice (e.g. `es-MX`) |
| `direction` | `"ltr"` \| `"rtl"` | text direction for target-language text |
| `hasRomanization` | boolean | if true, `romanizationName` is required and `roman` is required on words and examples |
| `scriptsFirst` | boolean | if true, `files.scripts` is required and words are locked until required script lessons are done |
| `version`, `updated` | string | |
| `files` | object | `{words, grammar, resources, speaking, scripts?}`, plain file names inside the pack folder |
| `sources` | array | `{name, url (string or null), license, usedFor}` |
| `notes` | string | optional |

`words.json`: `[{ id, order (int, unique, learning order), word, gloss, pos, roman?, freqRank? (int or null), example: {text, translation, roman?} }]`.
`freqRank: null` is allowed for curated words that aren't in the source frequency list (two Korean words use it).

`grammar.json`: `[{ id, order, title, summary, explanation, pattern, examples: [{text, translation, roman?}] }]`

`resources.json`: `[{ id, title, type: "youtube"|"podcast"|"course", level: "superbeginner"|"beginner"|"intermediate"|"advanced", description, links: [{label, url (https)}], verified? }]`

`speaking.json`: `[{ id, prompt (English instruction), target (model answer), roman?, requires: [word ids, must exist in words.json] }]`

`scripts.json` (optional): `{ scripts: [{ id, name, required, intro, lessons: [{ id (unique), title, explanation, items: [{ symbol, roman, hint?, example?: {text, roman?, gloss?} }] }] }] }`

The TypeScript mirror is `src/lib/types.ts`. **No content fields were added to the packs.** The only generated data is
`packs/index.json`, which adds `counts` and `files` per pack.

## Learning logic

- **SRS** (`src/lib/srs.ts`): SM-2 style and day-based, using local-calendar `YYYY-MM-DD` keys with DST-safe arithmetic.
  New word → *learning* (due today, so it's quizzed again at the end of the session). Good graduates it to 1 day, Easy to 4 days.
  Reviews: Good goes 1 → 6 → interval × ease; Hard is ×1.2 and ease −0.15; Easy is Good × 1.3 and ease +0.15.
  **Again** resets reps, sends the card to *relearning* due the same day, counts a lapse and takes ease −0.2.
  Ease never drops below **1.3**. A card is **mature** when its interval is at least 21 days.
- **Session**: due reviews first (capped by max reviews/day, default 200), then new words in `order` up to today's
  remaining quota (`newPerDay − words introduced today`).
- **Streak**: consecutive days with any study (words, grammar read, script lesson, minutes logged, speaking).
  It stays alive until the end of the day after your last study day.
- **Words learned** = words introduced. Speaking prompts unlock when all their `requires` words are introduced.
- **Suggested resource**: rough level from words learned (<150 superbeginner, <600 beginner, <2000 intermediate),
  using the closest level available. Favourites come first, and the pick rotates daily.

## Storage and backup

Progress is kept in `localStorage`, per language:

- `lingo:v1:progress:<langId>`: cards, day log, grammar read, script lessons, favourites, speaking grades, journey start
  (progress format v2: every card has an `updatedAt` timestamp, and add/remove edits are timestamped in `edits`;
  v1 data is migrated automatically on load/import)
- `lingo:v1:settings` + `lingo:v1:settingsUpdatedAt`: new words/day, max reviews/day, card direction (word→meaning, meaning→word, mixed), romanisation, speech rate
- `lingo:v1:current`: the selected language (per device, never synced)

**Settings → Export progress** downloads a JSON backup of all languages and settings. **Import** validates the file
(format, version, every card and date) and then offers **Merge** (combine with current progress using the same rules as
cloud sync, so nothing is lost) or **Replace** (discard current progress, after a confirmation; when signed in, it also
overwrites the cloud copy). You can reset one language or everything. Browsers can evict storage and clearing site data
deletes it, so export now and then (or turn on sync).

## Audio

All audio uses the browser's `speechSynthesis` with the pack's `speechLang`. It picks an exact voice first, then
`altSpeechLangs`, then any voice with the same base language. If speech synthesis is missing, the audio buttons are
hidden. If no voice for the language is installed, Settings says so. Where `SpeechRecognition` / `webkitSpeechRecognition`
exists (Chrome, Safari), the Speak screen shows a mic button that transcribes what you said and gives a character-level
similarity score against the model answer. Elsewhere the button is simply not shown.

## PWA / offline

- `public/config.json` (cloud-sync config) is precached but served **network-first** by the service worker (4 s timeout,
  then the cached copy), so a changed key arrives without a rebuild and the app still boots offline.
- `public/manifest.webmanifest`: name/short_name "Lingo", `start_url: "./"`, `scope: "./"`, standalone, theme
  colour, 192/512 icons plus maskable variants (generated by `npm run icons`, no external services).
- `dist/sw.js` is a small hand-written service worker. Its precache list is generated at build time from **every file
  in `dist/`**: the app shell, icons, manifest, `packs/index.json` and every pack file. Studying works fully offline
  after the first visit. Same-origin requests are served cache-first. Navigations try the network and fall back to the
  cached `index.html`. External links (YouTube, Spotify…) always use the network.
- It's registered as `register('./sw.js', { scope: './' })`, so both the URL and the scope are relative.
- `scripts/verify-dist.mjs` runs after every build and fails if any precache URL is absolute (`/…`, `http…`) or
  if any pack file is missing from the precache. Each build gets a content-hash cache name, and old caches are removed on activate.

## Deploy to GitHub Pages

The build is path-independent: Vite `base: './'`, hash routing (`#/grammar/ko-g01`), relative pack and config fetches
(resolved against `document.baseURI`, never `/packs/...`), manifest `start_url`/`scope` `"./"` with relative icon paths, and
the service worker registered as `./sw.js` with scope `./`. The same `dist/` works at
`https://fbhatti97.github.io/language-app/` and at `/`. `npm run smoke` checks this by serving `dist/` under a subpath,
deep-linking and reloading offline. No 404.html or server rewrites are needed. `dist/.nojekyll` is included for
branch-based publishing; the Actions deploy doesn't run Jekyll anyway.

**Current setup: branch-based publishing.** `npm run deploy` (= `scripts/deploy-gh-pages.sh`) runs the tests, builds,
and force-pushes `dist/` to the `gh-pages` branch; Pages serves that branch. Live at <https://fbhatti97.github.io/language-app/>.

```bash
npm run deploy        # test + build + publish to gh-pages
```

One-time setup that was used (GitHub CLI logged in as `fbhatti97`):

```bash
gh repo create fbhatti97/language-app --public --source . --remote origin
git push -u origin main
npm run deploy
gh api -X PUT repos/fbhatti97/language-app/pages -f build_type=legacy -f 'source[branch]=gh-pages' -f 'source[path]=/'
```

**Optional: switch to GitHub Actions.** A ready workflow is in `ci/github-pages-deploy.yml` (`npm ci` → `npm test` →
`npm run build` → `upload-pages-artifact` → `deploy-pages`). Pushing workflow files needs a token with the `workflow`
scope, so:

```bash
gh auth refresh -h github.com -s workflow          # interactive, once
mkdir -p .github/workflows && git mv ci/github-pages-deploy.yml .github/workflows/deploy.yml
git commit -m "Deploy via GitHub Actions" && git push
gh api -X PUT repos/fbhatti97/language-app/pages -f build_type=workflow
gh run watch $(gh run list --workflow deploy.yml --limit 1 --json databaseId -q '.[0].databaseId')
```

## Sync (optional login)

Without configuration the app is **local-only** and shows no sign-in UI. To sync progress between devices (e.g. Mac + phone):

1. Set up a free Supabase project. [`supabase/README.md`](supabase/README.md) walks through it: run
   [`supabase/schema.sql`](supabase/schema.sql), configure the auth redirect URLs, optionally enable Google.
2. Put the **Project URL and anon/public key** in `public/config.json` and push. Only the anon key belongs there.
   The build fails on a `service_role` JWT or `sb_secret_…` key.

Then **Settings → Account & sync** offers **email + password** (*Sign in* / *Create account*; works in the installed iPhone app, because no link needs to open inside it), *Send magic link*, and *Continue with Google* (hidden unless `"google": true` is set in `public/config.json`, and only works once Google is enabled in Supabase). When signed in, it shows
your email, the last sync time, **Sync now** and **Sign out** (local progress stays). A small ☁︎ badge in the header shows
✓ synced / ⟳ syncing / ⚡ offline / ! error.

How it works:

- **Local-first.** The app always reads and writes localStorage. All languages and settings go into one JSON row in
  `public.user_progress` (RLS: each user can only read/write their own row).
- **When it syncs:** on sign-in and app open, on window focus/visibility (throttled to once per 15 s), when coming back
  online, and about 2.5 s after any local change. Each sync pulls, merges, saves locally, and pushes the **merged** result.
  Pushes are conditional on the row's `updated_at`, so if another device wrote in between, it re-pulls and re-merges
  instead of overwriting. Offline changes are queued and pushed later.
- **Merge rules** (`src/lib/sync.ts`, unit-tested): per card, the newest `updatedAt` wins (tie: more reps). Studied days,
  read grammar, completed script lessons and favourites are unions; an explicit, *newer* removal (unfavourite, mark unread)
  is honoured via timestamped `edits`. Day counters (CI minutes, reviews…) take the max per day, and streaks recompute from the
  merged days. Settings come from whichever device changed them last. If a cloud copy can't be fully read, sync stops
  with an error rather than overwriting it.
- **Auth callback:** PKCE flow, redirect target = the app root URL (e.g. `https://fbhatti97.github.io/language-app/`,
  never a `#/` route). `?code=` is captured and removed from the URL before the hash router starts, then exchanged for a
  session (stored in localStorage). Magic links must be opened in the browser that requested them; otherwise use the code.
- Reset/Replace while signed in also overwrite the cloud copy (otherwise sync would merge the old progress back).

## Credits

The method comes from Buster ([@busterlanguages](https://www.instagram.com/busterlanguages/)). Word-list sources, licences and
romanisation tools for each pack are listed in its `pack.json` and shown in Settings → About.
