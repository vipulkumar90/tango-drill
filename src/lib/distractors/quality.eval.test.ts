// Measures kanji-option quality on real data. Not a pass/fail gate for features: run it to compare before/after a change.
// npx vitest run src/lib/distractors/quality.eval.test.ts --reporter=verbose
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decodeNeighbours } from '../neighbours'
import { buildQuestion } from '../question'
import { setDict, setNeighbours, similarKanji } from '../similar'
import { LOOKALIKE } from './lookalike'
import type { Word } from '../types'

const raw = JSON.parse(readFileSync('src/data/dict.json', 'utf8')) as {
  w: [string, string, string][]
  s: Record<string, string>
}
setDict({ words: raw.w.map(([kanji, reading, gloss]) => ({ kanji, reading, gloss })), sim: raw.s })
setNeighbours(decodeNeighbours(new Uint8Array(readFileSync('src/data/neighbours.bin'))))

const isKanji = (c: string) => /[\u4e00-\u9fff々]/.test(c)
let seed = 12345
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
const pool: Word[] = raw.w
  .filter(([k]) => [...k].length >= 2 && [...k].length <= 3 && [...k].every(isKanji))
  .map(([kanji, reading, meaning], i) => ({ id: kanji + '|' + reading, kanji, reading, meaning, sentence: '', i }) as Word)

const related = (a: string, d: string) => {
  const ac = [...a].filter(isKanji)
  return [...d].some(
    (c) => isKanji(c) && (ac.includes(c) || ac.some((k) => LOOKALIKE.get(k)?.includes(c) || similarKanji(k).includes(c))),
  )
}

describe('kanji option quality (kinds B and C, real dictionary)', () => {
  it('reports cluster / relatedness / diversity metrics', () => {
    const N = 1500
    let sets = 0, cluster = 0, unrelated = 0, dists = 0, distinctSum = 0, noSub = 0
    for (let n = 0; n < N; n++) {
      const deck = Array.from({ length: 40 }, () => pool[Math.floor(rng() * pool.length)]!)
      const w = deck[0]!
      for (const kind of ['B', 'C'] as const) {
        const q = buildQuestion(w, deck, kind, true, rng)
        const ds = q.options.filter((o) => !o.correct).map((o) => o.kanji ?? '')
        if (ds.length < 3) continue
        sets++
        dists += ds.length
        const answerKanji = new Set([...w.kanji])
        const count = new Map<string, number>()
        for (const d of ds) for (const c of new Set([...d].filter((c) => isKanji(c) && !answerKanji.has(c)))) count.set(c, (count.get(c) ?? 0) + 1)
        if ([...count.values()].some((v) => v >= 3)) cluster++ // one foreign kanji carries all three wrong options
        unrelated += ds.filter((d) => !related(w.kanji, d)).length
        distinctSum += new Set(ds.flatMap((d) => [...d].filter((c) => isKanji(c) && !answerKanji.has(c)))).size
        if (!ds.some((d) => [...d].some((c, i) => !answerKanji.has(c) && [...w.kanji][i] !== c && LOOKALIKE.get([...w.kanji][i] ?? '')?.includes(c)))) noSub++
      }
    }
    const pct = (x: number, t: number) => ((100 * x) / t).toFixed(1) + '%'
    process.stderr.write(
      `\nSIMILARITY EVAL (${sets} option sets)\n` +
        `  cluster (one foreign kanji in all 3 wrong options): ${pct(cluster, sets)}\n` +
        `  unrelated wrong options (no shared/look-alike kanji):  ${pct(unrelated, dists)}\n` +
        `  distinct foreign kanji per set (higher = more varied): ${(distinctSum / sets).toFixed(2)}\n` +
        `  sets with no same-position look-alike swap:            ${pct(noSub, sets)}\n`,
    )
    expect(sets).toBeGreaterThan(1000)
  }, 60_000)
})
