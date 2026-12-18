import { useId } from 'react'
import type { Word } from '../lib/types'
import {
  booksUnder,
  chaptersUnder,
  LEVELS,
  NEW_BOOK,
  NAME_MAX,
  type DestError,
  type DestInput,
} from '../lib/tree'
import { useT, type Key } from './i18n'
import './library.css'

interface Props {
  deck: Word[]
  value: DestInput
  onChange: (v: DestInput) => void
  /** 2 = level + book only (moving a book); 3 adds the chapter (deck) name. */
  depth?: 2 | 3
  error?: DestError | null
}

const ERR: Record<DestError, Key> = {
  level: 'dest.err.level',
  book: 'dest.err.book',
  bookSlash: 'dest.err.bookSlash',
  bookLong: 'dest.err.bookLong',
  chapter: 'dest.err.chapter',
  chapterSlash: 'dest.err.chapterSlash',
  chapterLong: 'dest.err.chapterLong',
}

/** Level (fixed list), Book (existing or new) and Chapter selects, shared by Deck and the Edit panel. */
export function DestPicker({ deck, value, onChange, depth = 3, error }: Props) {
  const t = useT()
  const id = useId()
  const books = booksUnder(deck, value.level)
  const levels = LEVELS.includes(value.level) || !value.level ? LEVELS : [...LEVELS, value.level]
  const bookOpts =
    value.book && value.book !== NEW_BOOK && !books.includes(value.book)
      ? [...books, value.book]
      : books
  const bad = (...e: DestError[]) => !!error && e.includes(error)
  return (
    <div className="dest-pick">
      <label className="field">
        <span>{t('deck.level')}</span>
        <select
          className="lib-input"
          value={value.level}
          aria-invalid={bad('level')}
          onChange={(e) => {
            const level = e.target.value
            const keep = value.book === NEW_BOOK || booksUnder(deck, level).includes(value.book)
            onChange({ ...value, level, book: keep ? value.book : '' })
          }}
        >
          <option value="">{t('dest.levelPick')}</option>
          {levels.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{t('deck.book')}</span>
        <select
          className="lib-input"
          value={value.book}
          aria-invalid={bad('book')}
          onChange={(e) => onChange({ ...value, book: e.target.value })}
        >
          <option value="">{t('dest.bookPick')}</option>
          {bookOpts.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
          <option value={NEW_BOOK}>{t('dest.bookNew')}</option>
        </select>
      </label>
      {value.book === NEW_BOOK && (
        <label className="field">
          <span>{t('dest.bookName')}</span>
          <input
            className="lib-input"
            maxLength={NAME_MAX + 20}
            value={value.newBook}
            aria-invalid={bad('bookSlash', 'bookLong', 'book')}
            onChange={(e) => onChange({ ...value, newBook: e.target.value })}
          />
        </label>
      )}
      {depth === 3 && (
        <label className="field">
          <span>{t('dest.chapterLabel')}</span>
          <input
            className="lib-input"
            list={`${id}-ch`}
            maxLength={NAME_MAX + 20}
            value={value.chapter}
            aria-invalid={bad('chapter', 'chapterSlash', 'chapterLong')}
            onChange={(e) => onChange({ ...value, chapter: e.target.value })}
          />
          <datalist id={`${id}-ch`}>
            {(value.book && value.book !== NEW_BOOK
              ? chaptersUnder(deck, value.level, value.book)
              : []
            ).map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
      )}
      <p role="alert" className="verdict bad dest-err">
        {error ? t(ERR[error]) : ''}
      </p>
    </div>
  )
}
