import { variants, vowel } from './reading'
import type { Rng } from './util'

const toHira = (s: string) =>
  s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
const toKata = (s: string) =>
  s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
export const isKana = (s: string) => /^[ぁ-ゖァ-ヶー]+$/.test(s)

// sequences no Japanese word has (the reading.ts validity check already covers leading small kana/ん/ー and trailing っ)
const impossible = (s: string) =>
  /[っッ][あ-おぁ-ぉんー]|ん{2}|[ぢづ]/.test(toHira(s)) || /^[ぁぃぅぇぉゃゅょー]/.test(toHira(s))

/** Made-up look-alikes of a kana-only word: one small edit, same script, never the answer.
 *  `reject` filters strings that are real words with the answer's meaning. Best (most confusable) first. */
export function madeUpKana(
  answer: string,
  n: number,
  rng: Rng,
  reject: (s: string) => boolean = () => false,
): string[] {
  if (!isKana(answer)) return []
  const kata = /[ァ-ヶ]/.test(answer)
  const h = toHira(answer)
  const out = variants(h)
  const cs = [...h]
  cs.forEach((c, i) => {
    if (c === 'わ') out.set([...cs.slice(0, i), 'あ', ...cs.slice(i + 1)].join(''), 1.5) // わ has no row in reading.ts
  })
  if (kata) {
    cs.forEach((c, i) => {
      if (c === 'ー') out.set(cs.filter((_, j) => j !== i).join(''), 1)
      else if (vowel(c) && cs[i + 1] !== 'ー')
        out.set(cs.slice(0, i + 1).join('') + 'ー' + cs.slice(i + 1).join(''), 1.2)
    })
  }
  return [...out]
    .map(([s, c]) => [kata ? toKata(s) : s, c + rng() * 0.3] as const)
    .filter(
      ([s]) =>
        s !== answer && Math.abs(s.length - answer.length) <= 1 && !impossible(s) && !reject(s),
    )
    .sort((a, b) => a[1] - b[1])
    .slice(0, n)
    .map((x) => x[0])
}
