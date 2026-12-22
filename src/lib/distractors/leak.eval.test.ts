// Measures "odd one out" leaks: can the answer be spotted by its shape, without knowing the word?
// Each trait is scored by a guesser that sees only that trait: it picks at random among the odd-one-out options, or among
// the non-odd ones (the better of the two is reported). Pure guessing is 25%; "gain" above ~3 points is a leak.
// npx vitest run src/lib/distractors/leak.eval.test.ts
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decodeNeighbours } from '../neighbours'
import { buildQuestion } from '../question'
import { setDict, setNeighbours } from '../similar'
import type { Face, QuestionKind, Word } from '../types'

const raw = JSON.parse(readFileSync('src/data/dict.json', 'utf8')) as {
  w: [string, string, string][]
  s: Record<string, string>
}
setDict({ words: raw.w.map(([kanji, reading, gloss]) => ({ kanji, reading, gloss })), sim: raw.s })
setNeighbours(decodeNeighbours(new Uint8Array(readFileSync('src/data/neighbours.bin'))))

let seed = 777
const rng = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
const pool: Word[] = raw.w.map(
  ([kanji, reading, meaning]) =>
    ({ id: kanji + '|' + reading, kanji, reading, meaning, sentence: '' }) as Word,
)

const cls = (c: string) =>
  /[\u4e00-\u9fff々]/.test(c) ? 'K' : /[ぁ-ゖ]/.test(c) ? 'h' : /[ァ-ヶー]/.test(c) ? 'k' : 'o'
const script = (s: string) => {
  const p = [...s].map(cls).join('')
  return /^K+$/.test(p)
    ? 'kanji'
    : /^h+$/.test(p)
      ? 'hira'
      : /^k+$/.test(p)
        ? 'kata'
        : /^K+h+$/.test(p)
          ? 'kanji+tail'
          : 'mixed'
}
const bucket = (n: number) =>
  n <= 6 ? '<=6' : n <= 12 ? '7-12' : n <= 20 ? '13-20' : n <= 35 ? '21-35' : '>35'
type Trait = [string, (s: string) => string]
const common: Trait[] = [
  ['length', (s) => String([...s].length)],
  ['first-char class', (s) => cls([...s][0] ?? '')],
  ['last-char class', (s) => cls([...s].at(-1) ?? '')],
]
const jp: Trait[] = [...common, ['script', script]]
const en: Trait[] = [
  ['length bucket', (s) => bucket(s.length)],
  ['starts "to "', (s) => String(/^to /i.test(s))],
  ['word count', (s) => String(Math.min(s.split(/\s+/).length, 5))],
  ['has ; or ,', (s) => String(/[;,]/.test(s))],
  ['has (...)', (s) => String(/\(/.test(s))],
  ['ends -ly/-ing/-ed', (s) => String(/(ly|ing|ed)\b/i.test(s.trim()))],
  ['capitalised', (s) => String(/^[A-Z]/.test(s))],
]
const fields: Record<QuestionKind, [keyof Face, Trait[]][]> = {
  A: [['meaning', en]],
  B: [
    ['kanji', jp],
    ['meaning', en],
  ],
  C: [
    ['kanji', jp],
    ['reading', jp],
  ],
  D: [['reading', jp]],
}

describe('option-leak eval (real dictionary)', () => {
  it('reports how often the answer is the odd one out', () => {
    const N = 1500
    const rows: string[] = []
    for (const kind of ['A', 'B', 'C', 'D'] as const) {
      for (const furigana of [true, false]) {
        // per field+trait: [pick-odd accuracy sum, pick-non-odd accuracy sum, sets]
        const acc = new Map<string, number[]>()
        for (let n = 0; n < N; n++) {
          const deck = Array.from({ length: 40 }, () => pool[Math.floor(rng() * pool.length)]!)
          const q = buildQuestion(deck[0]!, deck, kind, furigana, rng)
          if (q.options.length !== 4) continue
          for (const [f, traits] of fields[kind]) {
            const vals = q.options.map((o) => o[f])
            if (vals.some((v) => v === undefined)) continue
            for (const [name, fn] of [...traits, ['length extreme', null] as unknown as Trait]) {
              const key = `${f}:${name}`
              const a = acc.get(key) ?? [0, 0, 0]
              const t = fn ? vals.map((v) => fn(v!)) : null
              const lens = vals.map((v) => [...v!].length)
              const flag = q.options.map((_, i) =>
                t
                  ? t.filter((x) => x === t[i]).length === 1
                  : lens.filter((l) => l === lens[i]).length === 1 &&
                    (lens[i] === Math.max(...lens) || lens[i] === Math.min(...lens)),
              )
              const c = q.options.findIndex((o) => o.correct)
              // a guesser who always picks (at random) among the odd ones, or among the non-odd ones; no odd ones -> pure guess
              const pick = (want: boolean) => {
                const k = flag.filter((x) => x === want).length
                return k === 0 ? 0.25 : flag[c] === want ? 1 / k : 0
              }
              a[0]! += pick(true)
              a[1]! += pick(false)
              a[2]!++
              acc.set(key, a)
            }
          }
        }
        for (const [key, a] of acc) {
          const odd = (100 * a[0]!) / a[2]!
          const even = (100 * a[1]!) / a[2]!
          const best = Math.max(odd, even)
          rows.push(
            `${kind}${furigana ? '+' : '-'} ${key.padEnd(26)} pick-odd ${odd.toFixed(1).padStart(5)}%  pick-non-odd ${even.toFixed(1).padStart(5)}%  gain over guessing ${(best - 25 >= 0 ? '+' : '') + (best - 25).toFixed(1)}${best - 25 > 3 ? '  <-- LEAK' : ''}`,
          )
        }
      }
    }
    process.stderr.write(
      '\nOPTION LEAK EVAL (A=meaning, B=kanji from reading, C=kanji from meaning, D=reading; +/- furigana)\n' +
        rows.join('\n') +
        '\n',
    )
    expect(rows.length).toBeGreaterThan(10)
  }, 180_000)
})
