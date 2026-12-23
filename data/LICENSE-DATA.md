# Data licence

`src/data/dict.json`, `src/data/neighbours.bin`, `src/data/neighbours.meta.json`, `src/data/kanji-cards.json` (kanji meanings and readings from KANJIDIC2, JLPT-tagged kanji only, old 4-level JLPT scale) and `scripts/data/kanji-E.json` are derived from
EDRDG, KanjiVG and kanjium data and are distributed under **CC BY-SA 4.0** (https://creativecommons.org/licenses/by-sa/4.0/).

`src/data/hints.json`: kanji parts from KanjiVG and part names from KANJIDIC2 (edited), same licence. Its sentences are original memory tricks written with ChatGPT for this app, not etymology.

Credit text (show in the app's about/credits):

> This app uses the JMdict/EDICT, KANJIDIC and KRADFILE files of the Electronic Dictionary Research and Development Group (https://www.edrdg.org), under CC BY-SA 4.0 (https://www.edrdg.org/edrdg/licence.html). Kanji phonetic and homonym additions by Uros O. (kanjium, https://github.com/mifunetoshiro/kanjium, CC BY-SA 4.0). KanjiVG by Ulrich Apel, CC BY-SA 3.0.

Rebuild: `node scripts/build-kanji-cards.mjs <raw>` (kanji-cards.json), `node scripts/build-dict.mjs <raw>` then `node scripts/build-neighbours.mjs <raw>`. Kanji similarity uses only scripts/data/kanji-E.json (see kanji-E.README.md).


## Sound credits

`public/sounds/*.mp3` are Kenney interface/impact/UI audio (https://kenney.nl, CC0), obtained through soundcn (https://github.com/kapishdima/soundcn, MIT). No attribution required; credited as a courtesy. Fonts in `public/fonts/` are subsets of Zen Kaku Gothic New, Dela Gothic One and Yuji Boku (`brush-*.woff2`; Copyright 2021 The Yuji Project Authors, https://github.com/Kinutafontfactory/Yuji), all SIL OFL 1.1 (https://openfontlicense.org).
