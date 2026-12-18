# Tango Drill

A Japanese vocabulary quiz that hides furigana word by word as you learn it. No AI API, no server: your deck lives in the browser.

Live: _link to be added_ | Screenshot: _to be added_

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

## Tech

Vite, React 19, TypeScript (strict), Vitest, Zen Kaku Gothic New via @fontsource. Storage keys are prefixed `td-`.
