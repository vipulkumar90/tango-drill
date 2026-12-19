// Simulation helpers (test-only). Deterministic seeds; never imported by app code.
import dict from '../data/dict.json'
import type { Word } from '../lib/types'

export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export const KANJI_RX = /[\u4e00-\u9fff々]/
const LEVEL_SIZES: [string, number][] = [
  ['N5', 400],
  ['N4', 600],
  ['N3', 900],
  ['N2', 600],
  ['N1', 500],
]
/** n real dictionary words that contain kanji, split over N5..N1 chapters of 30 words. */
export function makeLibrary(n: number, seed: number): Word[] {
  const r = mulberry32(seed)
  const pool = (dict as unknown as { w: [string, string, string][] }).w.filter((e) =>
    KANJI_RX.test(e[0]),
  )
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j]!, pool[i]!]
  }
  const out: Word[] = []
  const seenSurface = new Set<string>()
  let k = 0
  const scale = n / 3000
  for (const [lvl, sz] of LEVEL_SIZES) {
    const want = Math.round(sz * scale)
    for (let i = 0; i < want && k < pool.length; k++) {
      const [kanji, reading, meaning] = pool[k]!
      if (seenSurface.has(kanji)) continue
      seenSurface.add(kanji)
      out.push({
        id: `w${out.length}`,
        kanji,
        reading,
        meaning,
        sentence: '',
        path: `${lvl}/Ch${String(Math.floor(i / 30) + 1).padStart(2, '0')}`,
      })
      i++
    }
  }
  return out
}
export const localIso = (y: number, m: number, d: number, h = 19, min = 0, s = 0) =>
  new Date(y, m - 1, d, h, min, s).toISOString()
export const setTZ = (tz: string) => {
  process.env.TZ = tz
}
