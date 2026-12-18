import { LOOKALIKE } from './lookalike'
import { shuffle, type Rng } from './util'

const FILLER = ['学校', '会社', '電車', '天気', '先生', '友達']
const isKanji = (c: string) => /[\u4e00-\u9fff々]/.test(c)

// shortcut: "same radical" is approximated by shared characters with other deck words; no radical data bundled.
export function kanjiDistractors(answer: string, pool: string[], n: number, rng: Rng): string[] {
  const res: string[] = []
  const take = (s: string) => {
    if (res.length < n && s && s !== answer && !res.includes(s)) res.push(s)
  }
  const chars = [...answer]
  const subs: string[] = []
  chars.forEach((c, i) => {
    for (const l of LOOKALIKE.get(c) ?? [])
      subs.push([...chars.slice(0, i), l, ...chars.slice(i + 1)].join(''))
  })
  shuffle(subs, rng).forEach(take)
  const shared = (p: string) => [...p].filter((c) => isKanji(c) && chars.includes(c)).length
  const byPool = shuffle(pool, rng)
    .map((p) => [p, shared(p) * 2 + ([...p].length === chars.length ? 1 : 0)] as const)
    .sort((a, b) => b[1] - a[1])
  byPool.forEach(([p]) => take(p))
  shuffle(FILLER, rng).forEach(take)
  return res
}
