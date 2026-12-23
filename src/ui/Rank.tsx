import { useState } from 'react'
import { needsOf, type AchCtx, type AchId, type Need } from '../lib/achievements'
import {
  BEASTS,
  beastFor,
  nextBeast,
  nextRank,
  rankAch,
  rankOf,
  RANKS,
  worn,
  type Beast,
} from '../lib/rank'
import type { StatsBlob } from '../lib/stats-types'
import { loadWear, saveWear } from '../lib/storage'
import type { levelOf } from '../lib/xp'
import { useT, type Key } from './i18n'
import { useTheme } from './prefs'
import './rank.css'

type Ach = StatsBlob['ach']

/** Dark ink on light styles, pale ink on dark ones; `fog` = not earned yet, only a shape. */
function Art({ id, fog }: { id: string; fog?: boolean }) {
  const [theme] = useTheme()
  return (
    <img
      className={fog ? 'beast-art fog' : 'beast-art'}
      src={`/beasts/${id}${theme === 'dark' ? '-l' : ''}.webp`}
      alt=""
      width={520}
      height={520}
    />
  )
}
/** `bare`: only the numbers, where the text next to it already says what is counted. */
export function NeedLine({ n, bare }: { n: Need; bare?: boolean }) {
  const t = useT()
  return (
    <span className={n.have >= n.want ? 'need done' : 'need'}>
      <span className="need-n">
        {n.have} / {n.want}
      </span>{' '}
      {!bare && t(`need.${n.metric}` as Key)}
      <i aria-hidden="true">
        <b style={{ width: `${(100 * n.have) / n.want}%` }} />
      </i>
    </span>
  )
}

/** Rank, title, level and what the next rank asks for. */
export function Status({
  ach,
  ctx,
  xp,
}: {
  ach: Ach
  ctx: AchCtx
  xp: ReturnType<typeof levelOf>
}) {
  const t = useT()
  const [wear, setWear] = useState(loadWear)
  const pick = (w: typeof wear) => {
    saveWear(w)
    setWear(w)
  }
  const rank = rankOf(ach)
  const up = nextRank(rank)
  const { title, titles, beast, beasts } = worn(ach, wear)
  return (
    <>
      <section className="me-card me-wide status" aria-label={t('rank.title', { r: rank })}>
        <div className="status-art">
          <Art id={beast?.id ?? 'sparrow'} fog={!beast} />
        </div>
        <div className="status-main">
          <p className="status-rank" aria-label={t('rank.title', { r: rank })}>
            {rank}
          </p>
          <div>
            <p className="status-title" lang="ja">
              {title.jp}
            </p>
            <p>{t(`title.${title.id}` as Key)}</p>
          </div>
          <div className="status-xp">
            <strong>{t('me.level', { n: xp.level })}</strong>
            <span className="muted small">
              {t('me.xp', { a: xp.xp - xp.from, b: xp.to - xp.from })}
            </span>
            <div
              className="me-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={xp.to - xp.from}
              aria-valuenow={xp.xp - xp.from}
              aria-label={t('me.level', { n: xp.level })}
            >
              <i style={{ width: `${((xp.xp - xp.from) / (xp.to - xp.from)) * 100}%` }} />
            </div>
          </div>
        </div>
        <div className="status-next">
          {up ? (
            <>
              <h3>{t('rank.next', { r: up })}</h3>
              {needsOf(rankAch(up), ctx).map((n) => (
                <NeedLine key={n.metric} n={n} />
              ))}
            </>
          ) : (
            <h3>{t('rank.top')}</h3>
          )}
          {titles.length > 1 && (
            <label className="status-pick">
              <span className="muted small">{t('rank.wear')}</span>
              <select
                className="lib-input"
                value={title.id}
                onChange={(e) => pick({ ...wear, title: e.target.value })}
              >
                {titles.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.jp} · {t(`title.${x.id}` as Key)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </section>
      <section className="me-card me-wide">
        <h3>
          {t('beast.title')}{' '}
          <span className="muted small">
            {t('me.achCount', { a: beasts.length, b: BEASTS.length })}
          </span>
        </h3>
        <p className="muted small">{t('beast.note')}</p>
        <ul className="beasts">
          {BEASTS.map((b) =>
            b.ach in ach ? (
              <li key={b.id}>
                <button
                  className="beast"
                  aria-pressed={b === beast}
                  onClick={() => pick({ ...wear, beast: b.id })}
                >
                  <Art id={b.id} />
                  <BeastName b={b} />
                </button>
              </li>
            ) : (
              <li key={b.id} className="beast locked">
                <Art id={b.id} />
                {needsOf(b.ach, ctx).map((n) => (
                  <NeedLine key={n.metric} n={n} />
                ))}
              </li>
            ),
          )}
        </ul>
      </section>
    </>
  )
}

function BeastName({ b }: { b: Beast }) {
  const t = useT()
  return (
    <span className="beast-name">
      <ruby lang="ja">
        {b.jp}
        <rt>{b.yomi}</rt>
      </ruby>
      <span>{t(`beast.${b.id}` as Key)}</span>
    </span>
  )
}

/** Short version for the end of a sitting: who you are and what is closest. */
export function RankLine({ ach, ctx }: { ach: Ach; ctx: AchCtx }) {
  const t = useT()
  const { title, beast } = worn(ach, loadWear())
  const next = nextBeast(ach, ctx)
  // two requirements: only the one that still has the longest way to go
  const n =
    next && needsOf(next.ach, ctx).reduce((a, b) => (b.have / b.want < a.have / a.want ? b : a))
  return (
    <div className="rank-line">
      <Art id={beast?.id ?? 'sparrow'} fog={!beast} />
      <p>
        <strong>{t('rank.title', { r: rankOf(ach) })}</strong> · <span lang="ja">{title.jp}</span>{' '}
        <span className="muted">{t(`title.${title.id}` as Key)}</span>
      </p>
      {n && (
        <div className="rank-next">
          <span className="muted small">{t('beast.next')}</span>
          <NeedLine n={n} />
        </div>
      )}
    </div>
  )
}

/** Full-screen moment for a new beast, and for the rank that brought it. */
export function Reveal({ ach, onClose }: { ach: AchId; onClose: () => void }) {
  const t = useT()
  const b = beastFor(ach)
  const rank = RANKS.find((r) => rankAch(r) === ach)
  if (!b) return null
  return (
    <div
      className="win reveal"
      role="dialog"
      aria-modal="true"
      aria-label={rank ? t('rank.up', { r: rank }) : t('beast.joined')}
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
        if (e.key === 'Tab') e.preventDefault() // one control only
      }}
    >
      <Art id={b.id} />
      <div className="win-text">
        <p className="reveal-rank">{rank ? t('rank.up', { r: rank }) : t('beast.joined')}</p>
        <BeastName b={b} />
        <p className="win-line">
          {rank ? t('rank.gives', { t: t(`title.${ach}` as Key) }) : t(`ach.${ach}` as Key)}
        </p>
        <button className="btn win-next" autoFocus>
          {t('beast.go')}
        </button>
      </div>
    </div>
  )
}
