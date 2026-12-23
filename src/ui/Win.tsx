import { useEffect, useRef } from 'react'
import type { Word } from '../lib/types'
import { useT } from './i18n'

/** The rare full-screen moment when a kanji word is read without help for the third time in a row (Paper & Glow only).
 *  A tap anywhere or Escape goes back to the answer; `boss` = how often the word was missed, for a boss word. */
export function Win({
  word,
  boss,
  onNext,
  onClose,
}: {
  word: Word
  boss: number
  onNext: () => void
  onClose: () => void
}) {
  const t = useT()
  const btn = useRef<HTMLButtonElement>(null)
  useEffect(() => btn.current?.focus({ preventScroll: true }), [])
  return (
    <div
      className={`win${boss ? ' win-boss' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('win.title')}
      tabIndex={-1}
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
        // Next is the only control in here
        if (e.key === 'Tab') {
          e.preventDefault()
          btn.current?.focus()
        }
      }}
    >
      <div className="win-word" style={{ '--n': [...word.kanji].length } as React.CSSProperties}>
        <p className="sr-only" lang="ja">
          {word.kanji}
        </p>
        {/* one letter per row: brush words read top to bottom, and ー has to turn with them */}
        {[...word.kanji].map((c, i) => (
          <span key={i} aria-hidden="true" lang="ja">
            {c === 'ー' ? <i className="win-bar">{c}</i> : c}
          </span>
        ))}
        <b className="win-seal" aria-hidden="true" lang="ja">
          読
        </b>
      </div>
      <div className="win-text">
        <p className="win-reading" lang="ja">
          {word.reading}
        </p>
        <p lang="en">{word.meaning}</p>
        <p className="win-line">{boss ? t('win.boss', { n: boss }) : t('win.line')}</p>
        <button
          ref={btn}
          className="btn win-next"
          onClick={(e) => {
            e.stopPropagation() // the tap must not also close the next word's moment
            onNext()
          }}
        >
          {t('drill.next')}
        </button>
      </div>
    </div>
  )
}
