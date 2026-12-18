# Tango Drill

A Japanese vocabulary quiz that hides furigana word by word as you learn it. No AI API. Your deck and progress live in the browser, with optional cloud sync (a secret code, no account) and file backup.

Live: https://tango-drill.career-bloom.workers.dev

![Tango Drill on a phone and a tablet](docs/screenshot.png)

## Run locally

```
npm install
npm run dev      # http://localhost:5173
npm test         # vitest
npm run build
```

## Feed it a deck

Open the Deck tab and paste a table with four columns: kanji, hiragana, English meaning, example sentence. Tabs, commas or pipes work. Rejected rows are listed with the line and reason so you can fix them and check again. Choose replace or add, then save. Export CSV gives your deck back.

To build a deck from a book page, photograph it and send it to ChatGPT with the prompt from the "Copy ChatGPT prompt" button. It asks for a TSV in one code block, one word per line, no header or commentary.

## Chapters, books and tags

Words can be filed as Level > Book > Chapter (for example N3 > Book 1 > Chap 2) plus free tags. When you save a deck, the "File these words into" fields set the place and tags; a CSV with `level,book,chapter,tags` header columns files each word by itself (Export CSV writes those columns). The Library tab shows the tree with a progress bar per chapter. Tick several chapters or tags and press "Drill these"; nothing ticked drills everything. Each node has Edit: move or rename it (moving onto an existing chapter merges), set tags, or delete its words. Words without a place sit in Inbox.

## How it drills

Each word keeps a streak. Three correct answers in a row turn its furigana off, and a miss brings it back. Question types: kanji to meaning, reading to kanji and meaning, meaning to kanji, kanji to reading. Wrong options are real look-alike words: same script as the answer (katakana answers get katakana options), sharing a kanji or swapping in a similar-looking one, with similar length and okurigana, each with its own reading. Furigana is drawn only over kanji, never over kana. Keys 1 to 4 answer; Enter or Space moves on. English and Japanese UI, light and dark themes.

## Sync and backup

Local storage is the source of truth. In Deck, "Create sync code" makes a random secret code (28 base32 characters, 140 bits) on your device. Only its SHA-256 hash is sent to `/api/sync/<hash>` (a Cloudflare Worker with the KV binding `TD_SYNC`); that hash is the key, so keep the code private and saved. Enter the same code on another device to merge: per word the newer answer wins, decks are unioned. Pushes happen 3 s after a change, pulls at start and when the tab becomes visible; offline just retries. Deleted words and moves between chapters propagate too (newest change wins). Data expires after 400 days without a write. "Download backup" and "Restore from backup" work with no cloud (restore merges, 1 MB cap). The app also asks the browser for persistent storage.

## Data and credits

Look-alike options come from a precomputed table (`src/data/neighbours.bin`, top 8 neighbours for about 22,000 common words, about 360 KB gzipped) that is loaded lazily and cached for offline use. Each neighbour is a real common word that looks like, reads like or means something close to the answer, limited to words whose kanji are all JLPT N1 or easier. Similar kanji are computed from KanjiVG stroke shapes, KRADFILE components, KANJIDIC2 readings and kanjium phonetic series.

This app uses the JMdict/EDICT, KANJIDIC and KRADFILE files of the Electronic Dictionary Research and Development Group (https://www.edrdg.org), under CC BY-SA 4.0 (https://www.edrdg.org/edrdg/licence.html). Kanji phonetic and homonym additions by Uros O. (kanjium, https://github.com/mifunetoshiro/kanjium, CC BY-SA 4.0). KanjiVG by Ulrich Apel, CC BY-SA 3.0. The derived data is released under CC BY-SA 4.0, see `data/LICENSE-DATA.md`.

Rebuild with `node scripts/build-dict.mjs <raw folder>` (word list) and `node scripts/build-neighbours.mjs <raw folder with jm/ and kd/>` (neighbour table).

## Tech

Vite, React 19, TypeScript (strict), Vitest, Zen Kaku Gothic New via @fontsource. Storage keys are prefixed `td-`.
