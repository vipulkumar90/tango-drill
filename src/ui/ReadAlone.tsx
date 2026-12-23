import type { ReadAloneStats } from '../lib/stats'
import { useT } from './i18n'

/** How many kanji words are read without help, and the nearest milestone. */
export function ReadAlone({ r }: { r: ReadAloneStats }) {
  const t = useT()
  if (!r.total) return null
  return (
    <div className="alone">
      <p>
        <strong>{r.n}</strong> {t('alone.count', { t: r.total })}
      </p>
      {r.next && (
        <p className="muted small">
          {r.next.chapter
            ? t('alone.chapter', { n: r.next.left, c: r.next.chapter })
            : t('alone.round', { n: r.next.left, m: r.next.target })}
        </p>
      )}
    </div>
  )
}
