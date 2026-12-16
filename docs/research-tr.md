# Turkish pack: research notes

Written by Lingo for Faysal's language app on 2026-12-16. These notes explain why the Turkish pack is built the way it is. They follow Buster's (@busterlanguages) 3-step method.

## Key takeaways

1. **Reading is solved in about 20 minutes.** Turkish uses a phonetic Latin alphabet: 29 letters, with no q, w or x. A short primer (optional script lessons) covers the letters that differ from English:
   - ı vs i (and İ)
   - ö, ü
   - c = j
   - ç = ch
   - ş = sh
   - ğ, which lengthens the vowel before it
   - the tapped r
   After that, every word in the pack can be read aloud correctly, so there is no romanisation.
2. **Vowel harmony comes first.** Front vowels are e i ö ü; back vowels are a ı o u. Two-way suffixes alternate e/a, and four-way suffixes alternate i/ı/ü/u. This one rule decides the form of almost every suffix, so it is grammar lesson 1 and part of the alphabet primer.
3. **Suffix stacking (agglutination) next.** Long words are root + plural + possessive + case (+ "to be"), for example ev-ler-im-de ("in my houses"). Learners who chunk words this way stop being intimidated by long forms.
4. **Grammar order:**
   1. vowel harmony
   2. plural
   3. personal endings ("to be")
   4. var/yok
   5. mi questions
   6. consonant changes
   7. -iyor present
   8. possessives
   9. cases: locative, dative, ablative, accusative, genitive (izafet)
   10. -di past
   11. -ecek future
   12. -mek istemek / lazım
   13. aorist (used for polite offers too)
   14. ile
   Turkish speech is full of -iyor and -di, so both come early, while the aorist's irregular negatives wait.
5. **Social formulas matter.** Turkish everyday talk relies on set phrases, so the first words in the pack include:
   - hoş geldiniz / hoş bulduk
   - kolay gelsin
   - afiyet olsun
   - geçmiş olsun
   - güle güle vs hoşça kal
   - inşallah / maşallah
6. **Word list.** The pack has about 405 words in a curated order: survival phrases, then function words, core verbs, everyday nouns and adjectives. 96% of them have a frequency rank from a subtitle corpus.
7. **CI order:**
   - Comprehensible Turkish and Slow Turkish (very easy).
   - Easy Turkish street interviews, the most reliable source of natural speech at learner pace, with Turkish and English subtitles.
   - Turkishle and TurkishClass101 for structured help.
   - Easy Turkish Podcast (transcripts on easyturkish.fm), Lokum Podcast and Turkish Conversation.
8. **Stress usually falls on the last syllable.** The exceptions are many place names (İstanbul, Ankara) and some suffixes, such as the negative -me-. Native word audio is the best way to absorb this.

## Data sources and licences

| What | Source | Licence |
|---|---|---|
| Word selection checks, freqRank | Hermit Dave *FrequencyWords* (OpenSubtitles 2016 tr 50k): https://github.com/hermitdave/FrequencyWords | CC BY-SA 4.0 |
| Glosses, examples, grammar notes, alphabet primer, speaking prompts | Self-written by Lingo | personal use |
| Native word audio | Lingua Libre via Wikimedia Commons: https://lingualibre.org/ | per file: CC BY 4.0 / CC BY-SA 4.0 (see credits.json) |
| TTS audio (examples, gaps) | Supertonic-3 by Supertone: https://huggingface.co/Supertone/supertonic-3 | OpenRAIL-M (model) |

The only open Piper Turkish voice (tr_TR-dfki) was trained on a CC BY-NC-SA dataset, so Supertonic-3 was preferred.

## References

- Wikipedia, *Turkish alphabet*: https://en.wikipedia.org/wiki/Turkish_alphabet
- Wikipedia, *Turkish phonology* (vowel harmony, stress, ğ): https://en.wikipedia.org/wiki/Turkish_phonology
- Wikipedia, *Turkish grammar* (cases, suffix order, tenses): https://en.wikipedia.org/wiki/Turkish_grammar
- Easy Turkish: https://www.easyturkish.fm
- Buster (@busterlanguages), 3-step method, as captured in the project brief.
