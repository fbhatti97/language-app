# Japanese pack: research notes

Written by Lingo for Faysal's language app on 2026-12-16. These notes explain why the Japanese pack is built the way it is. They follow Buster's (@busterlanguages) 3-step method: frequency maxxing, then context maxxing, then activate.

## Key takeaways

1. **Learn kana first, in about 1–2 weeks.** Hiragana (46 basic characters) and then katakana (the same sounds, in angular shapes). Each character gets a short picture story (mnemonic), and we go row by row (a-i-u-e-o, then k-, s-, …). Every later step needs kana, and it's a small, finite job.
   Ref: Tofugu, *Learn Hiragana* / *Learn Katakana* (mnemonic + row-by-row approach).
2. **Drop romaji as early as possible.** The pack shows kana readings over every word and example. Romaji stays available as a crutch, but the app should push you toward reading kana. Romaji hides vowel length (おばさん vs おばあさん) and the small っ, and it encourages English-style pronunciation.
3. **Learn kanji through words, not as a separate list.** Every word card shows the normal written form (kanji where natives use them), its kana reading and its meaning. Very common words that natives usually write in kana stay in kana (ある, いる, する, これ, ください, わかる-type grammar words). Each kanji is met in a real word you already need, so kanji arrive gradually and with context.
4. **Learn grammar in this order:** です/だ → か questions → negatives → の → こそあど → ます verbs → を → に/へ/で → は vs が → ある/いる → い/な adjectives → plain form → て-form (ください / ている) → たい → invitations → permission → counters → から/けど.
   Particles and polite verb forms come first because almost every sentence uses them. Plain (casual) speech is introduced after the ます forms, because natives use it with friends and most native media is casual.
5. **Learn 300–500 core words first, then shift most of your time to comprehensible input (CI).** The pack has about 410 words in a curated learning order: survival expressions, then pronouns, core verbs, adjectives and everyday nouns. Each word has a frequency rank (`freqRank`) from a subtitle corpus.
6. **CI order:**
   - Natural Japanese (formerly Comprehensible Japanese, cijapanese.com), Complete Beginner playlist.
   - Then Nihongo con Teppei for Beginners, Learn Japanese with Noriko, and Miku Real Japanese.
   - Then YUYUの日本語Podcast, Japanese with Shun and Teppei & Noriko.
   - Then Kaname Naito, Dogen (pitch accent) and Nihongo no Mori.
   - Tokini Andy is a grammar companion, not CI.
7. **Pitch accent is optional but cheap to absorb early.** Words carry a downstep number and an H/L pattern from the openly licensed Kanjium database. Don't drill it. Just glance at it while listening to native audio.
8. **Listen to every word.** Most word audio is recorded by Lingua Libre volunteers (CC BY / CC BY-SA). Use it to hear vowel length, っ pauses and pitch.

## Data sources and licences

| What | Source | Licence |
|---|---|---|
| Word selection checks, freqRank | Hermit Dave *FrequencyWords* (OpenSubtitles 2016 ja 50k): https://github.com/hermitdave/FrequencyWords | CC BY-SA 4.0 |
| Pitch accent (downstep) | Kanjium accents.txt: https://github.com/mifunetoshiro/kanjium (from EDRDG/EDICT + Uros O.) | CC BY-SA 4.0 |
| Example readings/romaji | Generated with fugashi + unidic-lite (BSD), hand-corrected for 私・日本・何・明日 etc. | tool output |
| Glosses, example sentences, grammar notes, kana mnemonics, speaking prompts | Self-written by Lingo | personal use |
| Native word audio | Lingua Libre via Wikimedia Commons: https://lingualibre.org/ | per file: CC BY 4.0 / CC BY-SA 4.0 (see credits.json) |
| TTS audio (examples, gaps) | Supertonic-3 by Supertone: https://huggingface.co/Supertone/supertonic-3 | OpenRAIL-M (model) |

Also considered: JMdict (CC BY-SA 4.0, https://www.edrdg.org/jmdict/j_jmdict.html) and Tatoeba (CC BY 2.0 FR, https://tatoeba.org/en/downloads). Neither was needed, because all sentences are self-written and kept short and level-appropriate.

## References

- Tofugu, *Learn Hiragana: The Ultimate Guide*: https://www.tofugu.com/japanese/learn-hiragana/
- Tofugu, *Learn Katakana: The Ultimate Guide*: https://www.tofugu.com/japanese/learn-katakana/
- Wikipedia, *Japanese grammar*: https://en.wikipedia.org/wiki/Japanese_grammar
- Wikipedia, *Japanese pitch accent*: https://en.wikipedia.org/wiki/Japanese_pitch_accent
- Natural Japanese / Comprehensible Japanese: https://cijapanese.com
- Buster (@busterlanguages), 3-step method (frequency → context → activate), as captured in the project brief.
