import { useMemo, useState } from 'react'
import type { Progress, Word } from '../lib/types'
import { FURIGANA_OFF_STREAK } from '../lib/types'
import { dueCount, summary } from '../lib/session'
import { booksUnder, chaptersUnder, pathOf, SEP } from '../lib/tree'
import {
  NO_FILTER,
  filterWords,
  isFiltered,
  matchStatus,
  type Filter,
  type Status,
} from '../lib/wordfilter'
import { useT } from './i18n'
import { Ruby } from './Face'

interface Props {
  deck: Word[]
  progress: Progress
  onReset: () => void
}

export function Words({ deck, progress, onReset }: Props) {
  const t = useT()
  const [ask, setAsk] = useState(false)
  const [f, setF] = useState<Filter>(NO_FILTER)
  const s = summary(deck, progress)
  const [nowIso] = useState(() => new Date().toISOString())
  const due = dueCount(progress, nowIso)
  const rows = useMemo(() => {
    const rank = (w: Word) => {
      const p = progress[w.id]
      if (!p || !p.seen) return 1e6
      return (p.furigana ? 0 : 100) + p.box * 10 - p.miss
    }
    return [...deck].sort((a, b) => rank(a) - rank(b))
  }, [deck, progress])
  const shown = useMemo(
    () => new Set(filterWords(rows, progress, f, nowIso).map((w) => w.id)),
    [rows, progress, f, nowIso],
  )
  const levels = useMemo(
    () => [...new Set(deck.map((w) => pathOf(w).split(SEP)[0]!))].sort(),
    [deck],
  )

  if (!deck.length)
    return (
      <section className="panel empty">
        <p>{t('words.empty')}</p>
      </section>
    )

  const weakN = deck.filter((w) => matchStatus('weak', progress[w.id], nowIso)).length
  const stats: [Status, string, number][] = [
    ['all', t('words.total'), s.total],
    ['new', t('words.unseen'), s.new],
    ['learning', t('words.learning'), s.learning],
    ['furiOff', t('words.furiOff'), s.furiganaOff],
    ['mastered', t('words.mastered'), s.mastered],
    ['due', t('words.due'), due],
    ['weak', t('words.weak'), weakN],
  ]
  const books = f.level ? booksUnder(deck, f.level) : []
  const chapters = f.level && f.book ? chaptersUnder(deck, f.level, f.book) : []
  const count = shown.size
  return (
    <section className="panel" aria-labelledby="w-title">
      <h2 id="w-title">{t('words.title')}</h2>
      <div className="stats" role="group" aria-label={t('words.filterStatus')}>
        {stats.map(([k, label, v]) => (
          <button
            key={k}
            type="button"
            className="stat"
            aria-pressed={f.status === k}
            onClick={() => setF({ ...f, status: f.status === k ? 'all' : k })}
          >
            <span className="stat-k">{label}</span>
            <span className="stat-v">{v}</span>
          </button>
        ))}
      </div>
      <div className="wfilter">
        <input
          type="search"
          className="lib-input"
          value={f.q}
          placeholder={t('words.search')}
          aria-label={t('words.search')}
          onChange={(e) => setF({ ...f, q: e.target.value })}
        />
        <select
          className="lib-input"
          aria-label={t('deck.level')}
          value={f.level}
          onChange={(e) => setF({ ...f, level: e.target.value, book: '', chapter: '' })}
        >
          <option value="">{t('words.anyLevel')}</option>
          {levels.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <select
          className="lib-input"
          aria-label={t('deck.book')}
          value={f.book}
          disabled={!books.length}
          onChange={(e) => setF({ ...f, book: e.target.value, chapter: '' })}
        >
          <option value="">{t('words.anyBook')}</option>
          {books.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </select>
        <select
          className="lib-input"
          aria-label={t('deck.chapter')}
          value={f.chapter}
          disabled={!chapters.length}
          onChange={(e) => setF({ ...f, chapter: e.target.value })}
        >
          <option value="">{t('words.anyChapter')}</option>
          {chapters.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>
      <p className="muted small" role="status">
        {t('words.showing', { n: count, t: deck.length })}{' '}
        {isFiltered(f) && (
          <button type="button" className="btn small" onClick={() => setF(NO_FILTER)}>
            {t('words.clearFilter')}
          </button>
        )}
      </p>
      <h3>{t('words.listTitle')}</h3>
      {count === 0 && <p className="muted">{t('words.noMatch')}</p>}
      <ul className="wordlist">
        {rows
          .filter((w) => shown.has(w.id))
          .map((w) => {
            const p = progress[w.id]
            const seen = !!p && p.seen > 0
            return (
              <li key={w.id}>
                <span className="jp w-word" lang="ja">
                  <Ruby kanji={w.kanji} reading={w.reading} />
                </span>
                <span className="w-meaning" lang="en">
                  {w.meaning}
                </span>
                <span className="w-state">
                  {seen ? (
                    <>
                      <span className="streak small-pips" aria-hidden="true">
                        {Array.from({ length: FURIGANA_OFF_STREAK }, (_, i) => (
                          <i key={i} className={i < p.streak ? 'pip on' : 'pip'} />
                        ))}
                      </span>
                      {t(p.furigana ? 'drill.furiOnLabel' : 'drill.furiOffLabel')},{' '}
                      {t('words.box', { n: p.box })},{' '}
                      {t('words.score', { c: p.correct, s: p.seen })}
                    </>
                  ) : (
                    t('words.new')
                  )}
                </span>
              </li>
            )
          })}
      </ul>
      <div className="row">
        {ask ? (
          <>
            <p className="verdict bad" role="alert">
              {t('words.resetAsk')}
            </p>
            <button
              className="btn danger"
              onClick={() => {
                onReset()
                setAsk(false)
              }}
            >
              {t('words.resetYes')}
            </button>
            <button className="btn" onClick={() => setAsk(false)}>
              {t('words.cancel')}
            </button>
          </>
        ) : (
          <button className="btn" onClick={() => setAsk(true)}>
            {t('words.reset')}
          </button>
        )}
      </div>
    </section>
  )
}
