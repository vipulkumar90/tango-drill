import { lev, shuffle, type Rng } from './util'

const ROWS = [
  'あいうえお',
  'かきくけこ',
  'さしすせそ',
  'たちつてと',
  'なにぬねの',
  'はひふへほ',
  'まみむめも',
  'や_ゆ_よ',
  'らりるれろ',
]
const VOICE = [
  'かが',
  'きぎ',
  'くぐ',
  'けげ',
  'こご',
  'さざ',
  'しじ',
  'すず',
  'せぜ',
  'そぞ',
  'ただ',
  'ちぢ',
  'つづ',
  'てで',
  'とど',
  'はばぱ',
  'ひびぴ',
  'ふぶぷ',
  'へべぺ',
  'ほぼぽ',
]
const SIMILAR = ['しち', 'つす', 'ぬめ', 'るろ', 'れわ', 'ねれ', 'きぎ']
const SMALL: Record<string, string> = { ゃ: 'や', ゅ: 'ゆ', ょ: 'よ' }
const I_COL = new Set('きしちにひみりぎじびぴ')
const FILLER = ['かいしゃ', 'がっこう', 'でんしゃ', 'せんせい', 'ともだち', 'たべもの']

const groupMap = (gs: string[]) => {
  const m = new Map<string, string[]>()
  for (const g of gs)
    for (const c of g) m.set(c, [...(m.get(c) ?? []), ...[...g].filter((d) => d !== c)])
  return m
}
const voiceMap = groupMap(VOICE)
const simMap = groupMap(SIMILAR)
const base = (c: string) => VOICE.find((g) => g.includes(c))?.[0] ?? c
export function vowel(c: string): string | undefined {
  const b = base(c)
  if (SMALL[c]) return 'aiueo'['やゆよ'.indexOf(SMALL[c]) * 2]
  for (const r of ROWS) {
    const i = r.indexOf(b)
    if (i >= 0 && b !== '_') return 'aiueo'[i]
  }
}
const EXT: Record<string, string> = { a: 'あ', i: 'い', u: 'う', e: 'いえ', o: 'うお' }
const PLOSIVE_ROW = new Set('かきくけこさしすせそたちつてとぱぴぷぺぽ')

const isValid = (s: string) =>
  /^[ぁ-ゖー]+$/.test(s) &&
  !/^[んっゃゅょー]/.test(s) &&
  !/っ$/.test(s) &&
  ![...s].some((c, i) => SMALL[c] && !I_COL.has(s[i - 1] ?? ''))

/** Rule-based variants with a cost (lower = more confusable). */
export function variants(s: string): Map<string, number> {
  const out = new Map<string, number>()
  const chars = [...s]
  const put = (arr: string[], cost: number) => {
    const t = arr.join('')
    if (t !== s && isValid(t) && (out.get(t) ?? 99) > cost) out.set(t, cost)
  }
  const sub = (i: number, x: string, cost: number) =>
    put([...chars.slice(0, i), x, ...chars.slice(i + 1)], cost)
  const ins = (i: number, x: string, cost: number) =>
    put([...chars.slice(0, i), x, ...chars.slice(i)], cost)
  const del = (i: number, cost: number) => put([...chars.slice(0, i), ...chars.slice(i + 1)], cost)

  chars.forEach((c, i) => {
    for (const d of voiceMap.get(c) ?? []) sub(i, d, d === 'ぱ' || 'ぴぷぺぽ'.includes(d) ? 1.1 : 1)
    for (const d of simMap.get(c) ?? []) sub(i, d, 1)
    if (SMALL[c]) {
      sub(i, SMALL[c], 1)
      for (const d of 'ゃゅょ') if (d !== c) sub(i, d, 1.1)
    }
    if ('やゆよ'.includes(c) && i > 0 && I_COL.has(chars[i - 1] ?? ''))
      sub(i, 'ゃゅょ'.charAt('やゆよ'.indexOf(c)), 1)
    // long vowel
    if (i > 0 && 'うお'.includes(c)) sub(i, c === 'う' ? 'お' : 'う', 1.1)
    if (i > 0 && 'いえ'.includes(c)) sub(i, c === 'い' ? 'え' : 'い', 1.1)
    if (i > 0) {
      const v = vowel(chars[i - 1] ?? '')
      if (v && 'あいうえお'.includes(c) && (EXT[v] ?? '').includes(c)) del(i, 1.1)
    }
    if (c === 'っ') del(i, 1.2)
    if (c === 'ん') del(i, 1.3)
    // row / column neighbours
    if (!'っんーゃゅょ'.includes(c) && !/[^ぁ-ゖ]/.test(c)) {
      const b = base(c)
      for (const r of ROWS) {
        const col = r.indexOf(b)
        if (col < 0) continue
        for (const d of r) if (d !== '_' && d !== b) sub(i, d, 2)
        for (const r2 of ROWS) {
          const e = r2[col]
          if (e && e !== '_' && e !== b) sub(i, e, 2)
        }
      }
    }
  })
  // insertions
  for (let i = 1; i <= chars.length; i++) {
    const prev = chars[i - 1]
    const v = vowel(prev ?? '')
    if (v) for (const e of EXT[v] ?? '') if (chars[i] !== e) ins(i, e, 1.2)
    if (i < chars.length && PLOSIVE_ROW.has(chars[i] ?? '') && prev !== 'っ') ins(i, 'っ', 1.2)
    if (prev !== 'ん' && prev !== 'っ') ins(i, 'ん', 1.4)
  }
  for (let i = 0; i + 1 < chars.length; i++) {
    if (chars[i] === chars[i + 1]) continue
    const t = [...chars]
    ;[t[i], t[i + 1]] = [t[i + 1]!, t[i]!]
    put(t, chars[i] === 'ん' || chars[i + 1] === 'ん' ? 1.4 : 1.6)
  }
  return out
}

export function readingDistractors(answer: string, pool: string[], n: number, rng: Rng): string[] {
  const score = new Map<string, number>()
  const add = (s: string, c: number) => {
    if (s && s !== answer && (score.get(s) ?? 99) > c) score.set(s, c)
  }
  for (const [s, c] of variants(answer)) add(s, c + (s.length === answer.length ? 0 : 0.3))
  // real deck readings that are close are the best distractors
  for (const p of pool) {
    const d = lev(answer, p)
    if (d <= 2) add(p, d * 0.9 + 0.2)
  }
  const ranked = [...score]
    .map(([s, c]) => [s, c + rng() * 0.3] as const)
    .sort((a, b) => a[1] - b[1])
  const res = ranked.slice(0, n).map((x) => x[0])
  for (const s of shuffle([...pool, ...FILLER], rng)) {
    if (res.length >= n) break
    if (s !== answer && !res.includes(s)) res.push(s)
  }
  return res
}
