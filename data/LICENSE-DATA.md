# Data licence

`src/data/dict.json`, `src/data/neighbours.bin`, `src/data/neighbours.meta.json` and `scripts/data/kanji-E.json` are derived from
EDRDG, KanjiVG and kanjium data and are distributed under **CC BY-SA 4.0** (https://creativecommons.org/licenses/by-sa/4.0/).

Credit text (show in the app's about/credits):

> This app uses the JMdict/EDICT, KANJIDIC and KRADFILE files of the Electronic Dictionary Research and Development Group (https://www.edrdg.org), under CC BY-SA 4.0 (https://www.edrdg.org/edrdg/licence.html). Kanji phonetic and homonym additions by Uros O. (kanjium, https://github.com/mifunetoshiro/kanjium, CC BY-SA 4.0). KanjiVG by Ulrich Apel, CC BY-SA 3.0.

Rebuild: `node scripts/build-dict.mjs <raw>` then `node scripts/build-neighbours.mjs <raw>`. Kanji similarity uses only scripts/data/kanji-E.json (see kanji-E.README.md).
