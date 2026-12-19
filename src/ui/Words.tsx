import { useMemo, useState } from 'react'
import type { Progress, Word } from '../lib/types'
import { FURIGANA_OFF_STREAK } from '../lib/types'
import { dueCount, summary } from '../lib/session'
import { useT } from './i18n'
import { Ruby } from './Face'

interface Props {
  deck: Word[]
  progress: Progress
  onReset: () => void
  /** Non-admins have no Admin tab, so Change PIN lives here. */
  onChangePin?: () => void
}

export function Words({ deck, progress, onReset, onChangePin }: Props) {
  const t = useT()
  const [ask, setAsk] = useState(false)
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

  if (!deck.length)
    return (
      <section className="panel empty">
        <p>{t('words.empty')}</p>
        {onChangePin && (
          <button className="btn" onClick={onChangePin}>
            {t('pin.change')}
          </button>
        )}
      </section>
    )

  const stats: [string, number][] = [
    [t('words.total'), s.total],
    [t('words.unseen'), s.new],
    [t('words.learning'), s.learning],
    [t('words.furiOff'), s.furiganaOff],
    [t('words.mastered'), s.mastered],
    [t('words.due'), due],
  ]
  return (
    <section className="panel" aria-labelledby="w-title">
      <h2 id="w-title">{t('words.title')}</h2>
      <dl className="stats">
        {stats.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <h3>{t('words.listTitle')}</h3>
      <ul className="wordlist">
        {rows.map((w) => {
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
                    {t('words.box', { n: p.box })}, {t('words.score', { c: p.correct, s: p.seen })}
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
      {onChangePin && (
        <div className="row">
          <button className="btn" onClick={onChangePin}>
            {t('pin.change')}
          </button>
        </div>
      )}
    </section>
  )
}
