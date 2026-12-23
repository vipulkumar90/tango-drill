import { useEffect, useState } from 'react'
import { loadHints, splitHint, type HintTable } from '../lib/hints'
import { useT } from './i18n'

/** Parts and a memory trick for each kanji of a word that keeps being missed. */
export function Hints({ kanji }: { kanji: string[] }) {
  const t = useT()
  const [table, setTable] = useState<HintTable>({})
  useEffect(() => {
    let live = true
    loadHints().then(
      (x) => live && setTable(x),
      () => {}, // offline without the chunk: the answer is still shown
    )
    return () => {
      live = false
    }
  }, [])
  const known = kanji.filter((k) => table[k])
  if (!known.length) return null
  return (
    <section className="hints" aria-label={t('hint.title')}>
      <ul>
        {known.map((k) => {
          const [parts, , sentence] = table[k]!
          return (
            <li key={k}>
              <span lang="ja" className="jp hint-k">
                {k}
              </span>
              <div>
                <p className="muted small">
                  {parts.map(([glyph, name], i) => (
                    <span key={i}>
                      {i > 0 && ' + '}
                      <span lang="ja" className="jp">
                        {glyph}
                      </span>{' '}
                      <span lang="en">{name}</span>
                    </span>
                  ))}
                </p>
                {sentence && (
                  <p lang="en">
                    {splitHint(sentence).map((p, i) =>
                      p.kind === 'meaning' ? (
                        <mark key={i}>{p.text}</mark>
                      ) : p.kind === 'part' ? (
                        <strong key={i}>{p.text}</strong>
                      ) : (
                        <span key={i}>{p.text}</span>
                      ),
                    )}
                  </p>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      <p className="muted small">{t('hint.note')}</p>
    </section>
  )
}
