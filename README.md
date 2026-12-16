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
```

`npm run build` fails if any pack is invalid, if TypeScript fails, or if the service-worker precache contains a
non-relative URL or is missing a pack file.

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
  verify-dist.mjs      ← post-build checks (relative URLs, all packs precached)
  gen-icons.mjs        ← generates the PNG icons (no dependencies)
  smoke.mjs            ← optional headless-Chrome smoke test
public/                ← manifest, icons (public/packs/ is generated, git-ignored)
src/
  lib/                 ← pure logic: srs.ts, dates.ts, stats.ts, progress.ts, packs.ts, speech.ts, similarity.ts, quiz.ts, types.ts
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
- `lingo:v1:settings`: new words/day, max reviews/day, card direction (word→meaning, meaning→word, mixed), romanisation, speech rate
- `lingo:v1:current`: the selected language

**Settings → Export progress** downloads a JSON backup of all languages and settings. **Import** validates the file
(format, version, every card and date) before replacing anything, and asks you to confirm first. You can reset one language or
everything. Browsers can evict storage and clearing site data deletes it, so export now and then.

## Audio

All audio uses the browser's `speechSynthesis` with the pack's `speechLang`. It picks an exact voice first, then
`altSpeechLangs`, then any voice with the same base language. If speech synthesis is missing, the audio buttons are
hidden. If no voice for the language is installed, Settings says so. Where `SpeechRecognition` / `webkitSpeechRecognition`
exists (Chrome, Safari), the Speak screen shows a mic button that transcribes what you said and gives a character-level
similarity score against the model answer. Elsewhere the button is simply not shown.

## PWA / offline

- `public/manifest.webmanifest`: name/short_name "Lingo", `start_url: "./"`, `scope: "./"`, standalone, theme
  colour, 192/512 icons plus maskable variants (generated by `npm run icons`, no external services).
- `dist/sw.js` is a small hand-written service worker. Its precache list is generated at build time from **every file
  in `dist/`**: the app shell, icons, manifest, `packs/index.json` and every pack file. Studying works fully offline
  after the first visit. Same-origin requests are served cache-first. Navigations try the network and fall back to the
  cached `index.html`. External links (YouTube, Spotify…) always use the network.
- It's registered as `register('./sw.js', { scope: './' })`, so both the URL and the scope are relative.
- `scripts/verify-dist.mjs` runs after every build and fails if any precache URL is absolute (`/…`, `http…`) or
  if any pack file is missing from the precache. Each build gets a content-hash cache name, and old caches are removed on activate.

## GitHub Pages (not deployed yet)

The build is path-independent: Vite `base: './'`, hash routing (`#/grammar/ko-g01`), relative pack fetches
(`packs/index.json` resolved against `document.baseURI`, never `/packs/...`), and a relative manifest and service worker.
The same `dist/` works at `https://<user>.github.io/<repo>/` and at `/`. `npm run smoke` checks this by serving
`dist/` under `/lingo/`, deep-linking and reloading offline.

To deploy later: build, then publish `dist/` (for example with a GitHub Actions workflow using `actions/upload-pages-artifact` +
`actions/deploy-pages`, or by pushing `dist/` to a `gh-pages` branch). You don't need a 404.html or server rewrites.

## Credits

The method comes from Buster ([@busterlanguages](https://www.instagram.com/busterlanguages/)). Word-list sources, licences and
romanisation tools for each pack are listed in its `pack.json` and shown in Settings → About.
