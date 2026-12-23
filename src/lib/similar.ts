import { LOOKALIKE } from './distractors/lookalike'
import { cleanGloss, glossOverlap } from './distractors/english'
import { lev } from './distractors/util'
import { loadNeighbours, TAG, type Neighbours } from './neighbours'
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
let nb: Neighbours | null = null
let byKey = new Map<string, number>() // kanji|reading -> dict index
let byKanjiIdx = new Map<string, number[]>()
let byReading = new Map<string, number[]>()

export function setDict(d: Dict | null) {
  dict = d
  nb = null
  byKey = new Map()
  byKanjiIdx = new Map()
  byReading = new Map()
  byKanji = new Map()
  byScript = { kanji: [], kata: [], hira: [] }
  d?.words.forEach((w, i) => {
    byKey.set(w.kanji + '|' + w.reading, i)
    byKanjiIdx.set(w.kanji, [...(byKanjiIdx.get(w.kanji) ?? []), i])
    byReading.set(w.reading, [...(byReading.get(w.reading) ?? []), i])
  })
  for (const w of d?.words ?? []) {
    byScript[scriptOf(w.kanji)].push(w)
    for (const c of new Set(w.kanji)) if (isKanji(c)) byKanji.set(c, [...(byKanji.get(c) ?? []), w])
  }
}
/** True when `s` is a real dictionary word (by surface or reading) whose gloss means the same as `meaning`. */
export function isSameSense(s: string, meaning: string): boolean {
  return [...(byKanjiIdx.get(s) ?? []), ...(byReading.get(s) ?? [])].some((i) => {
    const g = dict?.words[i]?.gloss
    return !!g && (g === meaning || glossOverlap(meaning, g))
  })
}
/** The first dictionary word written exactly like `kanji`. */
export const dictWord = (kanji: string): DictWord | undefined =>
  dict?.words[byKanjiIdx.get(kanji)?.[0] ?? -1]
export const hasDict = () => dict !== null
/** Attach the precomputed neighbour table (rows follow dict word order). */
export function setNeighbours(n: Neighbours | null) {
  nb = n && dict && n.words === dict.words.length ? n : null
}

/** Loads the dictionary chunk once; safe to call repeatedly. */
export async function loadDict(): Promise<void> {
  if (dict) return
  const raw = (await import('../data/dict.json')).default as unknown as {
    w: [string, string, string][]
    s: Record<string, string>
  }
  setDict({
    words: raw.w.map(([kanji, reading, gloss]) => ({ kanji, reading, gloss: cleanGloss(gloss) })),
    sim: raw.s,
  })
  // optional: without the table we fall back to runtime scoring
  setNeighbours(await loadNeighbours().catch(() => null))
}

/** Kanji that look like `c`: hand-made groups first, then component-based neighbours. */
export function similarKanji(c: string): string[] {
  return [...new Set([...(LOOKALIKE.get(c) ?? []), ...(dict?.sim[c] ?? '')])]
}

/** Same word family (飛び込む/飛び込み, 伝える/伝わる): shared first kanji and both longer than one character. */
const derivative = (a: string, b: string) => {
  const x = [...a]
  const y = [...b]
  return x.length > 1 && y.length > 1 && isKanji(x[0]!) && x[0] === y[0]
}
// 薔薇薔薇 for 薔薇: a repeat of the answer reads as nonsense, and a bare kanji next to a longer word is noise
const noisy = (a: string, k: string) =>
  k === a + a || ([...a].length >= 2 && [...k].length === 1 && isKanji(k))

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
    shared * 3.5 +
    swap * 2 +
    near * 1 +
    samePos * 0.5 +
    (tail ? 0.8 : 0) +
    (/[\u3040-\u30ff]$/.test(a.kanji) && /[\u3040-\u30ff]$/.test(c.kanji) ? 1.5 : 0) +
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
  allowSyn = false,
): Hit[] {
  if (!dict) return []
  const cur = curatedWords(a, rng, skipReading)
  const pre = [...cur, ...fromNeighbours(a, deck, rng, n, skipReading, allowSyn)].filter(
    (h, i, all) => all.findIndex((x) => x.kanji === h.kanji && x.reading === h.reading) === i,
  )
  // options must end like the answer (okurigana or not), or the odd one out is obvious: top up from the live scan
  const kanaEnd = (k: string) => /[\u3040-\u30ff]$/.test(k)
  const fitting = (h: Hit) => !kanaEnd(a.kanji) || kanaEnd(h.kanji)
  if (pre.length >= n && pre.filter(fitting).length >= 6) return pre.slice(0, n)
  const have = new Set(pre.map((h) => h.kanji + '|' + h.reading))
  const all = [
    ...pre,
    ...runtimeWords(a, deck, rng, n, skipReading).filter(
      (h) => !have.has(h.kanji + '|' + h.reading),
    ),
  ]
  // shape-fitting hits first so the cut at n never drops them
  return [...all.filter(fitting), ...all.filter((h) => !fitting(h))].slice(0, n)
}

function dictIndex(a: Target): number {
  const i = byKey.get(a.kanji + '|' + a.reading)
  if (i !== undefined) return i
  const c = byKanjiIdx.get(a.kanji)
  return c?.length === 1 ? c[0]! : -1
}

/** English meanings of neighbours for an English-meaning question: never syn-flagged, never overlapping the answer. */
export function neighbourMeanings(a: Target): string[] {
  const i = nb && dict ? dictIndex(a) : -1
  if (i < 0 || !nb || !dict) return []
  return nb
    .row(i)
    .filter(([, bits]) => !(bits & TAG.syn))
    .map(([j]) => dict!.words[j])
    .filter((w) => w && !derivative(a.kanji, w.kanji))
    .map((w) => w!.gloss)
    .filter((g) => g && g !== a.meaning && !glossOverlap(a.meaning, g))
}

/** Short kanji words (1-2 kanji) have few component neighbours, so when the table holds fewer than 4 useful look-alikes
 *  fill up with real words that contain a curated look-alike kanji (息 -> 自分, 心配; 天 -> 夫, 大). Round-robin over the
 *  swapped kanji so options differ; same script, never the answer, never an English-gloss overlap. */
function curatedWords(a: Target, rng: Rng, skipReading: boolean): Hit[] {
  const cs = [...a.kanji]
  if (!dict || scriptOf(a.kanji) !== 'kanji' || cs.length > 2 || !cs.every(isKanji)) return []
  const i = nb ? dictIndex(a) : -1
  // a shared kanji only makes a derivative (条文 for 条件): useful look-alikes hold a *swapped* kanji
  const good = (w: string) =>
    [...w].some((x) => !cs.includes(x) && cs.some((c) => similarKanji(c).includes(x)))
  let have = 0
  if (nb && i >= 0)
    have = new Set(
      nb
        .row(i)
        .flatMap(([j, bits]) =>
          bits & TAG.looks && dict!.words[j] && good(dict!.words[j]!.kanji)
            ? [dict!.words[j]!.kanji]
            : [],
        ),
    ).size
  if (have >= 4) return []
  const lists = cs.flatMap((c, pos) =>
    [...(LOOKALIKE.get(c) ?? [])].map((l) => {
      const exact = [...cs.slice(0, pos), l, ...cs.slice(pos + 1)].join('')
      return (byKanji.get(l) ?? [])
        .filter(
          (w) =>
            w.kanji !== a.kanji &&
            scriptOf(w.kanji) === 'kanji' &&
            !noisy(a.kanji, w.kanji) &&
            [...w.kanji].length <= cs.length + 1 &&
            !(skipReading && w.reading === a.reading) &&
            !glossOverlap(a.meaning, w.gloss),
        )
        .map(
          (w) =>
            [
              w,
              (w.kanji === exact ? 3 : 0) + ([...w.kanji].length === cs.length ? 1 : 0) + rng(),
            ] as const,
        )
        .sort((x, y) => y[1] - x[1])
        .map(([w]) => ({ kanji: w.kanji, reading: w.reading }))
    }),
  )
  const out: Hit[] = []
  for (let r = 0; out.length < 4 - have && lists.some((l) => r < l.length); r++)
    for (const l of lists)
      if (
        l[r] &&
        out.length < 4 - have &&
        !out.some((o) => o.kanji === l[r]!.kanji && o.reading === l[r]!.reading)
      )
        out.push(l[r]!)
  return out
}

const TAG_ORDER = [TAG.looks, TAG.reads, TAG.means, TAG.homophone]

/** Precomputed neighbours, mixed by tag (looks, reads, means, homophone round-robin) so options differ in kind;
 *  words from the user's deck go first within their tag. Syn-flagged words only when `allowSyn`. */
function fromNeighbours(
  a: Target,
  deck: { kanji: string; reading: string }[],
  rng: Rng,
  n: number,
  skipReading: boolean,
  allowSyn: boolean,
): Hit[] {
  const i = nb && dict ? dictIndex(a) : -1
  if (i < 0 || !nb || !dict) return []
  const script = scriptOf(a.kanji)
  const mine = new Set(deck.map((d) => d.kanji + '|' + d.reading))
  const seen = new Set<string>()
  const groups: [number, Hit][][] = TAG_ORDER.map(() => [])
  nb.row(i).forEach(([j, bits], rank) => {
    const w = dict!.words[j]
    if (!w || w.kanji === a.kanji || scriptOf(w.kanji) !== script || noisy(a.kanji, w.kanji)) return
    if (bits & TAG.syn && !allowSyn) return
    if (skipReading && w.reading === a.reading) return
    const key = w.kanji + '|' + w.reading
    if (seen.has(key)) return
    seen.add(key)
    const g = TAG_ORDER.findIndex((t) => bits & t)
    if (g >= 0) groups[g]!.push([rank - (mine.has(key) ? 4 : 0) + rng() * 2, w])
  })
  const lists = groups.map((g) =>
    g.sort((x, y) => x[0] - y[0]).map(([, w]) => ({ kanji: w.kanji, reading: w.reading })),
  )
  const out: Hit[] = []
  for (let r = 0; out.length < n && lists.some((l) => r < l.length); r++)
    for (const l of lists) if (l[r] && out.length < n) out.push(l[r]!)
  return out
}

function runtimeWords(
  a: Target,
  deck: { kanji: string; reading: string; meaning: string }[],
  rng: Rng,
  n: number,
  skipReading: boolean,
): Hit[] {
  const script = scriptOf(a.kanji)
  const pool = new Map<string, { w: DictWord; deck: boolean }>()
  const add = (w: DictWord, fromDeck: boolean) => {
    if (
      w.kanji !== a.kanji &&
      !noisy(a.kanji, w.kanji) &&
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

  return [...pool.values()]
    .filter(({ w }) => !glossOverlap(a.meaning, w.gloss))
    .map(
      ({ w, deck: fromDeck }) =>
        [w, score(a, w, script) + (fromDeck ? 0.7 : 0) + rng() * 0.6] as const,
    )
    .filter(([, s]) => s > (script === 'kanji' ? 1 : 0))
    .sort((x, y) => y[1] - x[1])
    .slice(0, n)
    .map(([w]) => ({ kanji: w.kanji, reading: w.reading }))
}
