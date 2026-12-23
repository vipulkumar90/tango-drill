/** Memory hints: [parts as [glyph, name], meaning?, sentence?]. Parts come from KanjiVG and KANJIDIC2; the sentence is an
 *  original memory trick, not etymology: {part name} and *meaning* are markers. Only the most common kanji have one. */
export type Hint = [parts: [string, string][], meaning?: string, sentence?: string]
export type HintTable = Record<string, Hint>
/** A word gets hints from this many misses on: one slip needs no trick. */
export const HINT_MISSES = 2

/** Lazy chunk, fetched the first time a word is missed often enough. */
export const loadHints = async (): Promise<HintTable> =>
  (await import('../data/hints.json')).default as unknown as HintTable

export interface HintPiece {
  text: string
  kind?: 'part' | 'meaning'
}
export const splitHint = (s: string): HintPiece[] =>
  s
    .split(/(\{[^}]*\}|\*[^*]*\*)/)
    .filter(Boolean)
    .map((x) =>
      x[0] === '{'
        ? { text: x.slice(1, -1), kind: 'part' }
        : x[0] === '*'
          ? { text: x.slice(1, -1), kind: 'meaning' }
          : { text: x },
    )
