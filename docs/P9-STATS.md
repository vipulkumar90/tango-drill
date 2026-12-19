# P9.2-P9.5 contract (lean). Goal rule: photo of book page -> ChatGPT text -> paste -> learn. Nothing heavy, nothing that does not help vocabulary learning or motivation.

Sources: plans/design.md (look), plans/gamification.md (stats), plans/architecture.md D. Decisions by Cosmic: Kissaten notebook x Stamp Rally look; no mascot; procedural art; correct = green tick, wrong = red cross (plus shape, not colour only); private only; daily goal default 10 (unit minutes OR reviews, user choice); streak freezes + comeback; honest mastery (box rises only when the word is due; due words first); Reset keeps XP/streak/stamps/cards; sound with a per-profile mute; sentence reveal is a per-profile setting; time zone = browser local; Android main device; EN default + JA.

## Data shapes (src/lib/stats-types.ts, owned by the logic agent)
- Day key `YYYY-MM-DD` in the browser's local time zone. Day rolls at 04:00 local (answers before 04:00 count for the previous day).
- `Daily = Record<DayKey, {n:number /*answers*/, c:number /*correct*/, s:number /*active seconds, each gap capped 30s*/}>`
- `Settings = {goalUnit:'min'|'reviews', goal:number /*default 10*/, sentence:'show'|'tap' /*default 'tap'*/, sound:boolean /*default true*/, hero?:never}`
- `StatsBlob = {v:1, daily:Daily, settings:Settings, freezeUsed:DayKey[]}`; cap 64 KB; keep last 400 days.
- Merge of two blobs (offline/multi-device): per day take max of each field; settings take the newer by `updatedAt` (add `updatedAt:number`); freezeUsed union.
- XP = 10 per correct answer + 20 bonus on the day the goal is met; cap 300/day; level n needs 100*n^1.5 cumulative XP (rounded). Honest note in code: computed client side, trusted (private app).
- Streak: a day is 'done' when goal met. Freeze: earn 1 per 7 consecutive done days, max 2 held; a missed day auto-spends one freeze (recorded in freezeUsed); with no freeze the streak breaks. Comeback: after a break, `comeback=true` until one done day (UI shows a gentle 'welcome back' goal of half size). Pure function `streakInfo(blob, today)`; must be deterministic and tested.

## Honest mastery (src/lib/session.ts, types.ts)
- A correct answer raises `box` only if the word is due (`dueAt <= now`) or never seen; otherwise it only increments `correct/streak`. A miss drops box as today. `nextWordId` serves due words first (oldest dueAt), then new words, then the rest. Existing stored progress stays valid. Mastered = box 5 AND answered correct on >=3 different days (needs `days` count on WordState: add optional `d?:number` days-correct counter incremented once per day). One shared vocabulary: new, learning (box1-2), known (box3-4), mastered (box5), leech (miss>=4 and miss > correct/2), due.

## Kanji cards (src/lib/cards.ts)
- Cards derive from the shared library: unique kanji (CJK U+4E00-9FFF, plus 々) found in the words' surface forms of the user's decks. Card data: kanji, meanings, onyomi/kunyomi from the existing `scripts/data/kanji-E.json` (check what it holds; if meanings are missing, add them via a build script from KANJIDIC2 data already in the repo, lazy-loaded chunk <60 KB gz, never in the main bundle), JLPT level, words from the library that contain it.
- Tier per card from the words containing it: seen = any word answered; learning = any word box>=2; known = all words box>=3 or >=60% of words known; mastered = all words box>=5 (mastered def above). Tier names Seen/Learning/Known/Mastered. Unique art = the kanji's own stroke paths from KanjiVG if available in the repo data, else a large kanji glyph with a procedurally seeded ink-wash border (hash of the codepoint). Do not add heavy assets.
- Chapter stamp: when all words of a chapter are >=known, the chapter earns a stamp (date recorded in the blob as `stamps:{[chapterPath]:DayKey}`; add to StatsBlob).

## Achievements (src/lib/achievements.ts): exactly 15, pure `evaluate(ctx)` returning unlocked ids. First answer; first day goal met; 3/7/30/100 day streak; 50/500/2000 correct answers; first mastered word; 10/100 mastered words; first stamp; first kanji card at Known; 25 cards seen; a comeback after a break. Unlock dates stored in `StatsBlob.ach:{[id]:DayKey}`.

## Worker (owner worker agent): migration 0004_user_stats.sql: `user_stats(user_id TEXT PRIMARY KEY REFERENCES users(id), json TEXT NOT NULL, updated_at TEXT NOT NULL)`; GET `/api/stats` -> blob or `{v:1,daily:{},settings:null...}` default; PUT `/api/stats` body = blob (cap 64 KB, strict validation of shape and day keys, last 400 days, numeric clamps: n<=20000,c<=n,s<=86400) merged server side with the stored one (per-day max, settings by updatedAt, unions) and the merged result returned; need() gate, Origin check, audit once per user per day (`stats.write`). Admin: GET `/api/admin/users` rows gain `lastActiveDay`, `streakDays`? NO: keep admin unchanged (YAGNI). Include in /api/admin/export. Tests incl. role matrix rows, validation, merge, caps.

## Client sync (logic agent): src/lib/stats-sync in useStatsSync hook, same local-first pattern as useProgressSync (debounced PUT, merge on pull, key `td-stats-<userId>`, cleared with the session only after a successful flush or confirm, same as progress).

## Ownership
- Look agent: all *.css under src/ui, src/ui/Drill.tsx, Face.tsx, Login.tsx, Library.tsx, Words.tsx, Deck.tsx, Admin.tsx (class/markup only), App.tsx header/nav markup, src/ui/icons.tsx (new), src/ui/Seal.tsx (new), index.html, public/*.svg, public/manifest, fonts. Does NOT touch src/lib or src/worker.
- Logic agent: src/lib/** (session.ts, types.ts, stats*.ts, cards.ts, achievements.ts, streak, tests), src/ui/useStatsSync.ts, src/ui/useStatsSync.test, a `Settings` store. No CSS/markup beyond hooks. Exposes everything the Me screen needs from one module `src/lib/me.ts`: `buildMe(library, progress, blob, now)` returning {stageCounts, forecast7:number[], coverageByLevel, leeches, insights:string[] (max 3, rule-based, each number + action, never guilt), streak, xp, level, today, cards, stamps, achievements}.
- Worker agent: src/worker/**, migrations/0004, docs/P7-API.md addendum.
- Nobody commits, deploys or touches the cloud. Append your own section to test-report.md (re-read right before appending). Run vitest, tsc -b, tsc -p src/worker, eslint, build.
