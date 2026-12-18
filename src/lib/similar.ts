import { LOOKALIKE } from './distractors/lookalike'
import { lev } from './distractors/util'
import type { Rng } from './types'

/** Real-word look-alike candidates from the bundled dictionary (JMdict common words, KanjiVG similarity)
 *  plus the user's deck. Data: JMdict/EDRDG and KanjiVG, CC BY-SA; see README. */
export interface DictWord {
  kanji: string // surface form (may be all kana)
  reading: string
  gloss: string
}
export interface Dict {
  words: DictWord[]
  sim: Record<string, string> // kanji -> look-alike kanji, best first
}
export interface Target {
  kanji: string
  reading: string
  meaning: string
}
export interface Hit {
  kanji: string
  reading: string
}

type Script = 'kanji' | 'kata' | 'hira'
const isKanji = (c: string) => /[\u4e00-\u9fff々]/.test(c)
const scriptOf = (s: string): Script =>
  [...s].some(isKanji) ? 'kanji' : /^[\u30a0-\u30ff]+$/.test(s) ? 'kata' : 'hira'

let dict: Dict | null = null
let byKanji = new Map<string, DictWord[]>()
let byScript: Record<Script, DictWord[]> = { kanji: [], kata: [], hira: [] }

export function setDict(d: Dict | null) {
  dict = d
  byKanji = new Map()
  byScript = { kanji: [], kata: [], hira: [] }
  for (const w of d?.words ?? []) {
    byScript[scriptOf(w.kanji)].push(w)
    for (const c of new Set(w.kanji)) if (isKanji(c)) byKanji.set(c, [...(byKanji.get(c) ?? []), w])
  }
}
export const hasDict = () => dict !== null

/** Loads the dictionary chunk once; safe to call repeatedly. */
export async function loadDict(): Promise<void> {
  if (dict) return
  const raw = (await import('../data/dict.json')).default as unknown as {
    w: [string, string, string][]
    s: Record<string, string>
  }
  setDict({
    words: raw.w.map(([kanji, reading, gloss]) => ({ kanji, reading, gloss })),
    sim: raw.s,
  })
}

/** Kanji that look like `c`: hand-made groups first, then component-based neighbours. */
export function similarKanji(c: string): string[] {
  return [...new Set([...(LOOKALIKE.get(c) ?? []), ...(dict?.sim[c] ?? '')])]
}

const tokens = (s: string) => new Set(s.toLowerCase().match(/[a-z]{4,}/g) ?? [])
const overlaps = (a: Set<string>, b: Set<string>) => [...a].some((t) => b.has(t))

function score(a: Target, c: DictWord, script: Script): number {
  if (script !== 'kanji') {
    // kana words: close spelling, similar length
    return (
      3 - lev(a.kanji, c.kanji) * 0.7 - Math.abs([...a.kanji].length - [...c.kanji].length) * 0.3
    )
  }
  const ac = [...a.kanji]
  const cc = [...c.kanji]
  let shared = 0
  let swap = 0
  let near = 0
  let samePos = 0
  ac.forEach((k, i) => {
    const sims = similarKanji(k)
    if (cc.includes(k)) shared++
    else if (cc.some((x) => sims.includes(x))) near++
    if (cc[i] === k) samePos++
    else if (cc[i] && isKanji(cc[i]!) && sims.includes(cc[i]!)) swap++
  })
  const tail = ac[ac.length - 1] === cc[cc.length - 1] && !isKanji(ac[ac.length - 1]!)
  return (
    shared * 3 +
    swap * 2.5 +
    near * 1.2 +
    samePos * 0.5 +
    (tail ? 0.8 : 0) +
    (ac.length === cc.length ? 1 : 0) -
    Math.abs(ac.length - cc.length) * 1.2
  )
}

/** Real look-alike words for `a`, best first. Same script as the answer; never the answer itself,
 *  never a word whose English gloss overlaps the answer's meaning, never `skipReading` (homophone trap).
 *  Empty when no dictionary is loaded. */
export function lookalikeWords(
  a: Target,
  deck: { kanji: string; reading: string; meaning: string }[],
  rng: Rng,
  n: number,
  skipReading = false,
): Hit[] {
  if (!dict) return []
  const script = scriptOf(a.kanji)
  const pool = new Map<string, { w: DictWord; deck: boolean }>()
  const add = (w: DictWord, fromDeck: boolean) => {
    if (
      w.kanji !== a.kanji &&
      scriptOf(w.kanji) === script &&
      !(skipReading && w.reading === a.reading)
    )
      pool.set(w.kanji + '|' + w.reading, {
        w,
        deck: fromDeck || (pool.get(w.kanji + '|' + w.reading)?.deck ?? false),
      })
  }
  if (script === 'kanji') {
    for (const k of new Set(a.kanji))
      if (isKanji(k))
        for (const x of [k, ...similarKanji(k)]) for (const w of byKanji.get(x) ?? []) add(w, false)
  } else {
    // kana: only spellings within a few edits, to keep the scan cheap
    for (const w of byScript[script]) if (lev(a.kanji, w.kanji) <= 3) add(w, false)
  }
  for (const d of deck) add({ kanji: d.kanji, reading: d.reading, gloss: d.meaning }, true)

  const mine = tokens(a.meaning)
  return [...pool.values()]
    .filter(({ w }) => !overlaps(mine, tokens(w.gloss)))
    .map(
      ({ w, deck: fromDeck }) =>
        [w, score(a, w, script) + (fromDeck ? 0.7 : 0) + rng() * 0.6] as const,
    )
    .filter(([, s]) => s > (script === 'kanji' ? 1 : 0))
    .sort((x, y) => y[1] - x[1])
    .slice(0, n)
    .map(([w]) => ({ kanji: w.kanji, reading: w.reading }))
}
