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

## How it drills

Each word keeps a streak. Three correct answers in a row turn its furigana off, and a miss brings it back. Question types: kanji to meaning, reading to kanji and meaning, meaning to kanji, kanji to reading. Keys 1 to 4 answer; Enter or Space moves on. English and Japanese UI, light and dark themes.

## Sync and backup

Local storage is the source of truth. In Deck, "Create sync code" makes a random secret code (28 base32 characters, 140 bits) on your device. Only its SHA-256 hash is sent to `/api/sync/<hash>` (a Cloudflare Worker with the KV binding `TD_SYNC`); that hash is the key, so keep the code private and saved. Enter the same code on another device to merge: per word the newer answer wins, decks are unioned. Pushes happen 3 s after a change, pulls at start and when the tab becomes visible; offline just retries. Known limit: deleted words do not propagate. Data expires after 400 days without a write. "Download backup" and "Restore from backup" work with no cloud (restore merges, 1 MB cap). The app also asks the browser for persistent storage.

## Tech

Vite, React 19, TypeScript (strict), Vitest, Zen Kaku Gothic New via @fontsource. Storage keys are prefixed `td-`.
