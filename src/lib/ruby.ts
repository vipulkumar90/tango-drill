export interface RubyPart {
  text: string
  rt?: string // reading, set only over kanji runs
}

const isKanji = (c: string) => /[\u4e00-\u9fff々〆ヶ]/.test(c)
const toHira = (s: string) =>
  s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Split a surface form into plain and kanji-run parts; each kanji run gets its slice of the reading.
 *  Kana (okurigana, katakana, hiragana-only words) never gets ruby. If the reading cannot be aligned,
 *  the whole kanji span falls back to one ruby so nothing is lost. */
export function splitRuby(surface: string, reading: string): RubyPart[] {
  const runs = surface.match(/[\u4e00-\u9fff々〆ヶ]+|[^\u4e00-\u9fff々〆ヶ]+/g) ?? []
  if (!runs.some((r) => isKanji(r[0]!))) return [{ text: surface }]
  const rx = new RegExp(
    '^' + runs.map((r) => (isKanji(r[0]!) ? '(.+?)' : esc(toHira(r)))).join('') + '$',
  )
  const m = rx.exec(toHira(reading))
  if (m) {
    let g = 1
    return runs.map((r) => (isKanji(r[0]!) ? { text: r, rt: m[g++]! } : { text: r }))
  }
  // shortcut: unalignable reading (e.g. mixed forms) puts the full reading over the first..last kanji run.
  const first = runs.findIndex((r) => isKanji(r[0]!))
  const last = runs.length - 1 - [...runs].reverse().findIndex((r) => isKanji(r[0]!))
  return [
    ...runs.slice(0, first).map((text) => ({ text })),
    { text: runs.slice(first, last + 1).join(''), rt: reading },
    ...runs.slice(last + 1).map((text) => ({ text })),
  ]
}
