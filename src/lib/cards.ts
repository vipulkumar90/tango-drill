import type { Progress, Word } from './types'
import { isKnown, isMastered } from './stats'

export type Tier = 'new' | 'seen' | 'learning' | 'known' | 'mastered'
/** [meanings, onyomi, kunyomi, old JLPT level 4=N5 .. 1=N1] from KANJIDIC2 (JLPT-tagged kanji only). */
export type KanjiTable = Record<string, [string, string, string, number]>
export interface Card {
  kanji: string
  words: string[] // library word ids containing it
  tier: Tier
  meaning?: string
  on?: string
  kun?: string
  jlpt?: number // old 4-level scale from KANJIDIC2 (4 = N5 ... 1 = N1); N3 and N2 kanji share level 2
  seen: number // answers across all its words
  correct: number
  art: number // seed for the procedural ink-wash border (hash of the codepoint)
}
/** Log steps for how often a kanji was seen: a heavy kanji must not wash out the rest. */
export const FREQ_STEPS = [1, 3, 6, 12, 25]
export const freqStep = (n: number) => FREQ_STEPS.filter((m) => n >= m).length // 0..5
export const TIERS: Tier[] = ['new', 'seen', 'learning', 'known', 'mastered']
const KANJI = /[\u4e00-\u9fff々]/g

/** Lazy chunk (~54 KB gzip): never imported statically, so it stays out of the main bundle. */
export const loadKanjiTable = async (): Promise<KanjiTable> =>
  (await import('../data/kanji-cards.json')).default as unknown as KanjiTable
export const kanjiOf = (surface: string) => [...new Set(surface.match(KANJI) ?? [])]
/** Deterministic 32-bit seed per kanji so every card has its own stable art. */
export const artSeed = (k: string) => Math.imul(k.codePointAt(0)! ^ 0x9e3779b9, 2654435761) >>> 0

export function tierOf(words: Word[], p: Progress): Tier {
  const st = words.map((w) => p[w.id])
  if (!st.some((s) => s && s.seen > 0)) return 'new'
  if (st.every((s) => s && s.seen > 0 && isMastered(s))) return 'mastered'
  const known = st.filter(isKnown).length
  if (known === st.length || known / st.length >= 0.6) return 'known'
  if (st.some((s) => s && s.seen > 0 && s.box >= 2)) return 'learning'
  return 'seen'
}
export function deriveCards(library: Word[], p: Progress, table: KanjiTable = {}): Card[] {
  const by = new Map<string, Word[]>()
  for (const w of library)
    for (const k of kanjiOf(w.kanji)) (by.get(k) ?? by.set(k, []).get(k)!).push(w)
  return [...by].map(([kanji, ws]) => {
    const t = table[kanji]
    return {
      kanji,
      words: ws.map((w) => w.id),
      tier: tierOf(ws, p),
      seen: ws.reduce((n, w) => n + (p[w.id]?.seen ?? 0), 0),
      correct: ws.reduce((n, w) => n + (p[w.id]?.correct ?? 0), 0),
      ...(t && { meaning: t[0], on: t[1], kun: t[2], jlpt: t[3] }),
      art: artSeed(kanji),
    }
  })
}
