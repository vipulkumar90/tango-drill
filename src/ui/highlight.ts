export interface Piece {
  text: string
  hit: boolean
}

const isHiragana = (c: string) => c >= '\u3040' && c <= '\u309f'

/** Needles to try in order: full kanji, stem (kanji minus trailing okurigana kana), reading. */
export function needlesFor(kanji: string, reading: string): string[] {
  const out = [kanji]
  const chars = [...kanji]
  const last = chars[chars.length - 1]
  if (chars.length > 1 && last && isHiragana(last)) out.push(chars.slice(0, -1).join(''))
  out.push(reading)
  return out.filter(Boolean)
}

/** Split text into plain/hit pieces for the first needle that occurs; marks every occurrence. */
export function highlight(text: string, needles: string[]): Piece[] {
  const n = needles.find((x) => x && text.includes(x))
  if (!n) return [{ text, hit: false }]
  const out: Piece[] = []
  let from = 0
  for (let i = text.indexOf(n); i >= 0; i = text.indexOf(n, from)) {
    if (i > from) out.push({ text: text.slice(from, i), hit: false })
    out.push({ text: n, hit: true })
    from = i + n.length
  }
  if (from < text.length) out.push({ text: text.slice(from), hit: false })
  return out
}
