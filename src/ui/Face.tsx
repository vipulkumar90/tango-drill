import { Fragment } from 'react'
import type { Face } from '../lib/types'
import { splitRuby } from '../lib/ruby'
import { highlight } from './highlight'

/** Word with ruby only over kanji (never over kana). */
export function Ruby({ kanji, reading }: { kanji: string; reading: string }) {
  return (
    <ruby>
      {splitRuby(kanji, reading).map((p, i) =>
        p.rt ? (
          <Fragment key={i}>
            {p.text}
            <rt>{p.rt}</rt>
          </Fragment>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </ruby>
  )
}

/** Renders whichever of kanji / reading / meaning exist. Kanji + reading becomes <ruby>. */
export function FaceView({ f }: { f: Face }) {
  const { kanji, reading, meaning } = f
  return (
    <span className="face">
      {kanji && reading ? (
        <span lang="ja" className="jp big">
          <Ruby kanji={kanji} reading={reading} />
        </span>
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
