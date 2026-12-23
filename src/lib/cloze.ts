import { dictWord } from './similar'
import type { Word } from './types'

const KANJI = /[\u4e00-\u9fff々〆]/
// what may follow a one-kanji word: anything else could be okurigana of another word (話 in 話した)
const AFTER_SINGLE = /^(?:$|[はがをにのともへで、。！？!?」』）)\s]|から|まで|より|など|だ)/
const REACH = 4 // longest stretch looked at on each side for a longer dictionary word

/** The word sits inside a longer dictionary word (出す in 思い出す). */
function insideLonger(before: string, word: string, after: string): boolean {
  const b = [...before].slice(-REACH)
  const a = [...after].slice(0, REACH)
  for (let i = 0; i <= b.length; i++)
    for (let j = 0; j <= a.length; j++)
      if (i + j && dictWord(b.slice(b.length - i).join('') + word + a.slice(0, j).join('')))
        return true
  return false
}

/** The example sentence cut at every place where the word stands, or null when a blank would be wrong or give the answer
 *  away. Only the exact form counts: 食べました does not hold 食べる, and the options are dictionary forms. */
export function clozeOf(w: Pick<Word, 'kanji' | 'reading' | 'sentence'>): string[] | null {
  if (!KANJI.test(w.kanji)) return null
  const parts = w.sentence.split(w.kanji)
  if (parts.length < 2) return null
  const rest = parts.join(' ')
  // the reading or one of the kanji printed elsewhere would give the answer away
  if (rest.includes(w.reading) || [...w.kanji].some((c) => KANJI.test(c) && rest.includes(c)))
    return null
  for (let i = 1; i < parts.length; i++) {
    const before = parts[i - 1]!
    const after = parts[i]!
    if (KANJI.test(before.at(-1) ?? '') || KANJI.test(after[0] ?? '')) return null
    if ([...w.kanji].length === 1 && !AFTER_SINGLE.test(after)) return null
    if (insideLonger(before, w.kanji, after)) return null
  }
  return parts
}
