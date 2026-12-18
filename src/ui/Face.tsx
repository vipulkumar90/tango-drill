import type { Face } from '../lib/types'
import { highlight } from './highlight'

/** Renders whichever of kanji / reading / meaning exist. Kanji + reading becomes <ruby>. */
export function FaceView({ f }: { f: Face }) {
  const { kanji, reading, meaning } = f
  return (
    <span className="face">
      {kanji && reading ? (
        <ruby lang="ja" className="jp big">
          {kanji}
          <rt>{reading}</rt>
        </ruby>
      ) : kanji || reading ? (
        <span lang="ja" className="jp big">
          {kanji || reading}
        </span>
      ) : null}
      {meaning && (
        <span lang="en" className="meaning">
          {meaning}
        </span>
      )}
    </span>
  )
}

/** Example sentence with the studied word marked. */
export function Sentence({ text, needles }: { text: string; needles: string[] }) {
  return (
    <>
      {highlight(text, needles).map((p, i) =>
        p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>,
      )}
    </>
  )
}
