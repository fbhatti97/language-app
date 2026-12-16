# Pack template

This folder is skipped by the pack scanner because its name starts with `_`.

1. Copy it: `cp -r packs/_template packs/ja`
2. In `pack.json` set `id` to the folder name (`"ja"`), plus `name`, `nativeName`, `flag`, `speechLang` (`"ja-JP"`).
3. Replace the example content in `words.json`, `grammar.json`, `resources.json`, `speaking.json` and (optionally) `scripts.json`.
   - No scripts lesson? Remove `files.scripts` and set `"scriptsFirst": false`.
   - No romanisation? Set `"hasRomanization": false` and drop `roman` fields.
   - Optional fields shown here: `readingName`, word/example `reading`, word `pitch`, `tips.json`, `credits.json`.
     Remove what you don't need (drop `files.tips` / `files.credits` with the file).
   - Audio: add `audio/…` files plus `audio: { src, kind, credit, source? }` refs; `credits.json` is then required
     (see the app README, "How to add audio for a new language"). The template ships no audio.
4. `npm run packs` validates everything and prints clear errors; `npm run build` fails on any error.

The full schema is described in the app README ("Pack schema").
