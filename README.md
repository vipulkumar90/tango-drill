# Tango Drill

A Japanese vocabulary quiz that trains you to recognise the kanji, not the furigana above it. No AI API. Sign in with a PIN; the word library is shared and your progress is your own, kept in the cloud and cached in the browser.

Live: https://tango-drill.career-bloom.workers.dev

![Tango Drill on a phone and a tablet](docs/screenshot.png)

## Run locally

```
npm install
npm run dev      # http://localhost:5173
npm test         # vitest
npm run build
```

## Feed it a deck (admins)

Open the Deck tab and paste a table with four columns: kanji, hiragana, English meaning, example sentence. Tabs, commas or pipes work. Rejected rows are listed with the line and reason so you can fix them and check again. Choose replace or add, then save. Export CSV gives the library back.

To build a deck from a book page, photograph it and send it to ChatGPT with the prompt from the "Copy ChatGPT prompt" button. It asks for a TSV in one code block, one word per line, no header or commentary. It takes the bold words and the words on bulleted lines (not the easy words around them) and writes an easy, natural example sentence with an N3 grammar pattern for each. Copy the answer and press "Paste" to load and check it.

## New in P9

- **Paper, Glow or Normal**: two illustrated styles, Paper (ink on white) and Glow (ink mountains under a red moon), or the plain look in light or dark (Me > Settings > Style). In Paper and Glow, words missed five times or more become boss words, and the third unaided read in a row wins the word with a full-screen brush-and-seal moment.
- **New look**: calmer palette, Dela Gothic One for the prompt word and brand, Zen Kaku Gothic New for text, hanko-style seal. Fonts are small self-hosted subsets (about 400 KB for everything, loaded lazily with a system Japanese fallback for rare kanji).
- **Safety**: library history with typed-confirmation restore, a confirm step before a shrinking upload, full JSON backup, and undo.
- **Ranks, titles and ink beasts**: rank E to S needs both a level and kanji words read without help, so grinding alone is not enough. Twelve painted beasts join for real milestones (a beaten boss word, a finished chapter, a week in a row). They are pictures only and change nothing in the drill.
- **Stats and goals**: a private Me tab with a daily goal (minutes or reviews, default 10), streak with earned freezes and a comeback bonus, XP and level, 7-day review forecast, weak spots and achievements that show how far along you are. Mastery is honest: a word's interval only grows when it is due.
- **Spaced repetition (Anki-style)**: a new word goes through learning steps (1 min, 10 min), then 1 day; each due review multiplies the interval by the word's ease (starts 2.5, drops 0.2 on a lapse, floor 1.3); a miss sends it to a 10-minute relearning step with 30% of its interval. Reviews are due by study day (4 am rollover), up to 20 new words a day are mixed in with the due ones, and words that are not due are never shown. When nothing is due you can learn 10 more new words or review ahead (early answers do not change the schedule). The scheduler follows the behaviour of Anki's classic scheduler; no Anki code is used.
- **Kanji cards**: built automatically from the kanji in your own decks (KANJIDIC2 data), in four mastery tiers: Seen, Learning, Known, Mastered. Finishing a chapter earns a stamp.
- **Sound**: short soft effects for right, wrong, stamp, level-up and unlock, with a mute toggle (off-able, never autoplays).

## Level, Book and Chapter

Every word is filed as Level > Book > Chapter (for example N3 > Book 1 > Chap 2) plus free tags. When you save words, pick the place with dropdowns: Level (N5 to N1, fixed), then Book (an existing one, or "Add new book"), then Chapter (existing or new). A CSV with `level,book,chapter,tags` header columns files each word by itself (Export CSV writes those columns). The Library tab always shows N5 to N1, even empty levels, with a progress bar per node. Tick levels, books, chapters or tags and press "Drill these"; nothing ticked drills everything. Admins can Edit a node: move or rename it (moving onto an existing chapter merges), set tags, or delete its words. Words without a place sit in Inbox.

## How it drills

The reading is shown the first time you meet a word. After that you see the kanji alone: the reading appears below it when you miss, or when you tap Show reading. Looking before you answer means the answer does not move the word forward. Three correct answers in a row without help, always including one on the reading, mark a word as read without help; a miss starts the count again. After a wrong kanji, the answer and your pick are shown side by side with what the differing kanji mean, and you can answer again with just those two. Kanji questions are asked as a blank in the word's own example sentence when it contains the word as listed. From the second miss of a word on, its kanji are broken into named parts, and the most common ones come with a one-line memory trick. The Me tab and the end of each day's reviews show how many kanji words you read without help, with the nearest milestone. Question types: kanji to meaning, reading and meaning to kanji, meaning to kanji, kanji to reading. Wrong options are real look-alike words: same script as the answer (katakana answers get katakana options), sharing a kanji or swapping in a similar-looking one, with similar length and okurigana. In the word lists, furigana is drawn only over kanji, never over kana. Keys 1 to 4 answer; Enter or Space moves on. English and Japanese UI, light and dark themes.

## Accounts, roles and sync

There is no sign-up. The first admin is created once with a bootstrap token (see `docs/P7-DEPLOY.md`); admins then create users in the Admin tab, and each gets a PIN shown once (an admin can reset a PIN or disable a user, and every sensitive action goes to an audit log).

- **Admin**: everything a user can do, plus the Deck tab (add, edit, move, delete words), the Admin tab (users, PINs, audit log) and backup download/restore.
- **User**: drills the shared library and sees Library and Words, read-only. No Deck or Admin tab.
- **Shared library**: one word list for everyone, stored server-side (Cloudflare Worker with D1). Only admins can change it; the Worker enforces roles on every request, the hidden tabs are convenience only.
- **Per-user progress**: each user's streaks sync to their own profile, merged per word (the newer answer wins). Pushes happen a few seconds after a change and when the tab becomes visible.
- **Offline**: the library and your progress are cached in the browser (`td-lib`, `td-progress-<id>`). If the server cannot be reached (network error, timeout after 6 s, server outage) and you signed in before, the app opens from the cache with an "Offline" badge and retries when the browser goes online or the tab is shown again. An expired or revoked session (401) always returns to the login screen. Drilling offline keeps working; progress syncs later.
- **Logout** removes your local progress, queue, scope, the cached library and the cached session from the browser.

Weekly D1 export via GitHub Actions and the `npm run backup` script: see `docs/BACKUP.md`. Admins can download a JSON backup and restore from one (restore merges, 1 MB cap). API contract: `docs/P7-API.md`. Deployment, secrets and recovery: `docs/P7-DEPLOY.md`.

## Data and credits

Look-alike options come from a precomputed table (`src/data/neighbours.bin`, top 8 neighbours for about 22,000 common words, about 360 KB gzipped) that is loaded lazily and cached for offline use. Each neighbour is a real common word that looks like, reads like or means something close to the answer, limited to words whose kanji are all JLPT N1 or easier. Similar kanji are computed from KanjiVG stroke shapes, KRADFILE components, KANJIDIC2 readings and kanjium phonetic series.

This app uses the JMdict/EDICT, KANJIDIC and KRADFILE files of the Electronic Dictionary Research and Development Group (https://www.edrdg.org), under CC BY-SA 4.0 (https://www.edrdg.org/edrdg/licence.html). Kanji phonetic and homonym additions by Uros O. (kanjium, https://github.com/mifunetoshiro/kanjium, CC BY-SA 4.0). KanjiVG by Ulrich Apel, CC BY-SA 3.0. The derived data is released under CC BY-SA 4.0, see `data/LICENSE-DATA.md`.

Sound effects: five short CC0 sounds by Kenney (https://kenney.nl), picked via soundcn (https://github.com/kapishdima/soundcn, MIT), in `public/sounds/`. Fonts: Zen Kaku Gothic New and Dela Gothic One (SIL OFL), subset by `scripts/subset-fonts.py`; Yuji Boku (SIL OFL) for the mastery moment, cut by `scripts/brush-font.py`. The ink art is drawn by `scripts/ink-art.mjs`, the paper backdrop by `scripts/backdrop-art.py`. The twelve ink beasts and the night backdrop were painted with ChatGPT image generation for this app and cut by `scripts/beast-masks.py` and `scripts/night-art.py`.

Rebuild with `node scripts/build-dict.mjs <raw folder>` (word list) and `node scripts/build-neighbours.mjs <raw folder with jm/ and kd/>` (neighbour table).

## Tech

Vite, React 19, TypeScript (strict), Vitest, self-hosted font subsets. Storage keys are prefixed `td-`.
