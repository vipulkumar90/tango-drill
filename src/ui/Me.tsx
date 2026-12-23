import { useEffect, useMemo, useRef, useState } from 'react'
import {
  freqStep,
  FREQ_STEPS,
  loadKanjiTable,
  TIERS,
  type Card,
  type KanjiTable,
} from '../lib/cards'
import { buildMe } from '../lib/me'
import { withSettings } from '../lib/settings'
import type { Settings, StatsBlob } from '../lib/stats-types'
import type { Progress, Word } from '../lib/types'
import { ReadAlone } from './ReadAlone'
import { needsOf } from '../lib/achievements'
import { chapterProgress, readAlone } from '../lib/stats'
import { Ruby } from './Face'
import { Hints } from './Hints'
import { useT, type Key } from './i18n'
import { Icon } from './icons'
import { useLang, useLook, useTheme } from './prefs'
import { NeedLine, Status } from './Rank'
import './me.css'

interface Props {
  deck: Word[]
  progress: Progress
  blob: StatsBlob
  update: (fn: (b: StatsBlob) => StatsBlob) => void
  onStart: () => void
  onDrill: (words: Word[]) => void
  onChangePin?: () => void
}

const PAGE = 96
const STAGES = ['new', 'learning', 'known', 'mastered'] as const

/** Hand-inked wobbly frame: same kanji, same border (seeded by its codepoint hash). */
export function inkBorder(seed: number): string {
  let a = seed
  const r = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const j = () => (r() - 0.5) * 5
  const p = [
    [6, 6],
    [32, 5],
    [58, 6],
    [59, 32],
    [58, 58],
    [32, 59],
    [6, 58],
    [5, 32],
  ].map(([x, y]) => [x! + j(), y! + j()] as const)
  const mid = (i: number) => {
    const [x1, y1] = p[i]!
    const [x2, y2] = p[(i + 1) % p.length]!
    return `${((x1 + x2) / 2).toFixed(1)} ${((y1 + y2) / 2).toFixed(1)}`
  }
  let d = `M${mid(p.length - 1)}`
  p.forEach(([x, y], i) => (d += `Q${x.toFixed(1)} ${y.toFixed(1)} ${mid(i)}`))
  return d + 'Z'
}

function Ring({ pct, done, a, b }: { pct: number; done: boolean; a: number; b: number }) {
  const C = 2 * Math.PI * 42
  return (
    <svg className="me-ring" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <circle cx="50" cy="50" r="42" className="ring-track" />
      <circle
        cx="50"
        cy="50"
        r="42"
        className={`ring-fill${done ? ' done' : ''}`}
        strokeDasharray={C}
        strokeDashoffset={C * (1 - Math.min(1, pct))}
        transform="rotate(-90 50 50)"
      />
      {done ? (
        <path d="M33 51l11 11 23-24" className="ring-tick" />
      ) : (
        <>
          <text x="50" y="50" className="ring-num">
            {a}
          </text>
          <text x="50" y="69" className="ring-of">
            / {b}
          </text>
        </>
      )}
    </svg>
  )
}

function Seg<V extends string>({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string
  value: V
  options: [V, string][]
  onChange: (v: V) => void
}) {
  return (
    <fieldset className="seg">
      <legend>{legend}</legend>
      {options.map(([v, label]) => (
        <label key={v} className={value === v ? 'on' : ''}>
          <input type="radio" name={legend} checked={value === v} onChange={() => onChange(v)} />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  )
}

type FreqMode = Settings['kanjiFreq']
/** Seen-count under a card: number, five dots or a ring. 'heat' tints the card instead (see data-f). */
function Freq({ n, mode }: { n: number; mode: FreqMode }) {
  const f = freqStep(n)
  if (mode === 'dots')
    return (
      <span className="freq-pips" aria-hidden="true">
        {FREQ_STEPS.map((m) => (
          <i key={m} className={n >= m ? 'on' : ''} />
        ))}
      </span>
    )
  if (mode === 'ring')
    return (
      <span
        className="freq-ring"
        style={{ '--f': f / FREQ_STEPS.length } as React.CSSProperties}
        aria-hidden="true"
      />
    )
  if (mode === 'heat') return null
  return (
    <b className="kcount" aria-hidden="true">
      {n}×
    </b>
  )
}

function KanjiSheet({
  card,
  words,
  mode,
  onClose,
}: {
  card: Card
  words: Word[]
  mode: FreqMode
  onClose: () => void
}) {
  const t = useT()
  return (
    <div className="sheet-wrap" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={card.kanji}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose()
          // Close is the only control in here: Tab stays on it instead of moving to the page behind
          if (e.key === 'Tab') {
            e.preventDefault()
            e.currentTarget.querySelector('button')!.focus()
          }
        }}
      >
        <button className="btn sheet-x" autoFocus onClick={onClose}>
          {t('me.close')}
        </button>
        <p className="sheet-kanji jp" lang="ja">
          {card.kanji}
        </p>
        <p className="sheet-tier">{t(`me.tier.${card.tier}` as Key)}</p>
        <p className="muted small">
          {t('me.seenTimes', { n: card.seen })}
          {card.seen > 0 &&
            ` · ${t('me.accuracy', { p: Math.round((100 * card.correct) / card.seen) })}`}
        </p>
        {mode !== 'count' && mode !== 'heat' && <Freq n={card.seen} mode={mode} />}
        <div className="seen-bar" aria-hidden="true">
          <span style={{ width: `${card.seen ? (100 * card.correct) / card.seen : 0}%` }} />
        </div>
        {card.meaning && <p lang="en">{card.meaning}</p>}
        {(card.on || card.kun) && (
          <p className="jp muted" lang="ja">
            {card.on && (
              <>
                {t('me.on')} {card.on}{' '}
              </>
            )}
            {card.kun && (
              <>
                {t('me.kun')} {card.kun}
              </>
            )}
          </p>
        )}
        <Hints kanji={[card.kanji]} />
        <h4>{t('me.cardWords')}</h4>
        <ul className="sheet-words">
          {words.map((w) => (
            <li key={w.id}>
              <span className="jp" lang="ja">
                <Ruby kanji={w.kanji} reading={w.reading} />
              </span>{' '}
              <span lang="en" className="muted">
                {w.meaning}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

export function Me({ deck, progress, blob, update, onStart, onDrill, onChangePin }: Props) {
  const t = useT()
  const [lang] = useLang()
  const [look, setLook] = useLook()
  const [theme, setTheme] = useTheme()
  const [table, setTable] = useState<KanjiTable>({})
  const [open, setOpen] = useState<Card | null>(null)
  const [t0] = useState(() => Date.now())
  const [shown, setShown] = useState(PAGE)
  const opener = useRef<Element | null>(null)
  const hasWords = deck.length > 0
  useEffect(() => {
    if (!hasWords) return
    let live = true
    loadKanjiTable()
      .then((x) => live && setTable(x))
      .catch(() => {}) // cards still work without meanings
    return () => {
      live = false
    }
  }, [hasWords])

  const me = useMemo(
    () => buildMe(deck, progress, blob, new Date(t0), table),
    [deck, progress, blob, table, t0],
  )
  const alone = useMemo(() => readAlone(deck, progress), [deck, progress])
  const byId = useMemo(() => new Map(deck.map((w) => [w.id, w])), [deck])
  const cards = useMemo(
    () =>
      [...me.cards].sort(
        (a, b) => TIERS.indexOf(b.tier) - TIERS.indexOf(a.tier) || (a.kanji < b.kanji ? -1 : 1),
      ),
    [me.cards],
  )
  const { today, streak, xp, stageCounts: sc, forecast7: fc } = me
  const fresh = Object.keys(blob.daily).length === 0
  const unitKey = today.goalUnit === 'min' ? 'me.unitMin' : 'me.unitRev'
  const set = (patch: Partial<Omit<Settings, 'updatedAt'>>) =>
    update((b) => withSettings(b, patch, Date.now()))
  const [draft, setDraft] = useState<string | null>(null)
  const maxF = Math.max(1, ...fc)
  const total = deck.length
  const cardsKnown = cards.filter((c) => c.tier === 'known' || c.tier === 'mastered').length
  // ranks have their own card at the top
  const achs = me.achievements.filter((a) => !a.id.startsWith('rank_'))
  const unlocked = achs.filter((a) => a.unlockedOn).length
  const stamps = Object.entries(me.stamps).sort((a, b) => (a[1] < b[1] ? 1 : -1))
  const chapters = chapterProgress(deck, progress)
    .filter((c) => !(c.path in me.stamps))
    .sort((a, b) => b.known / b.total - a.known / a.total)
    .slice(0, 3)
  const day = (i: number) =>
    new Date(t0 + i * 864e5).toLocaleDateString(lang, { weekday: 'narrow' })

  const openCard = (c: Card) => {
    opener.current = document.activeElement
    setOpen(c)
  }
  const closeCard = () => {
    setOpen(null)
    ;(opener.current as HTMLElement | null)?.focus?.()
  }

  return (
    <section className="me" aria-labelledby="me-title">
      <h2 id="me-title" className="sr-only">
        {t('me.title')}
      </h2>

      <Status ach={me.ach} ctx={me.ctx} xp={xp} />

      <div className="me-card me-hero">
        <div
          className="me-goal"
          role="img"
          aria-label={
            t(today.goalUnit === 'min' ? 'me.goalMin' : 'me.goalRev', {
              a: today.spent,
              b: today.need,
            }) + (today.done ? `. ${t('me.goalDone')}` : '')
          }
        >
          <Ring pct={today.spent / today.need} done={today.done} a={today.spent} b={today.need} />
          <span className="me-unit">{today.done ? t('me.goalDone') : t(unitKey)}</span>
        </div>
        <div className="me-lines">
          <p className="me-big">
            {streak.streak > 0 ? t('me.streak', { n: streak.streak }) : t('me.streak0')}
          </p>
          {streak.freezes > 0 && (
            <p className="muted small">{t('me.freeze', { n: streak.freezes })}</p>
          )}
        </div>
        {fresh && (
          <div className="me-invite">
            <p>{t('me.invite')}</p>
            <button className="btn primary" onClick={onStart}>
              {t('me.go')}
            </button>
          </div>
        )}
        <ReadAlone r={alone} />
        {me.insightKeys.length > 0 && (
          <ul className="me-insights">
            {me.insightKeys.map((k) => (
              <li key={k.key}>{t(k.key as Key, k.vars)}</li>
            ))}
          </ul>
        )}
      </div>

      <div className={total > 0 ? 'me-card' : 'me-card me-wide'}>
        <h3>{t('me.forecast')}</h3>
        {fc.some((n) => n > 0) ? (
          <div
            className="me-fc"
            role="img"
            aria-label={t('me.forecastAria', { list: fc.join(', ') })}
          >
            {fc.map((n, i) => (
              <div key={i} className={i === 0 ? 'fc today' : 'fc'}>
                <b>{n}</b>
                <i style={{ height: `${Math.max(4, (n / maxF) * 100)}%` }} />
                <span>{day(i)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">{t('me.forecastNone')}</p>
        )}
      </div>

      {total > 0 && (
        <div className="me-card">
          <h3>{t('me.stages')}</h3>
          <div
            className="me-stack"
            role="img"
            aria-label={STAGES.map((s) => `${t(`me.st.${s}` as Key)} ${sc[s]}`).join(', ')}
          >
            {STAGES.map((s) => (
              <i key={s} className={`st-${s}`} style={{ flexGrow: sc[s] }} />
            ))}
          </div>
          <dl className="me-legend">
            {STAGES.map((s) => (
              <div key={s}>
                <dt>
                  <i className={`st-${s}`} aria-hidden="true" />
                  {t(`me.st.${s}` as Key)}
                </dt>
                <dd>{sc[s]}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <div className="me-card me-wide">
        <h3>{t('me.cover')}</h3>
        {me.coverageByLevel.length ? (
          <>
            <ul className="me-cover">
              {me.coverageByLevel.map((c) => (
                <li
                  key={c.level}
                  aria-label={t('me.coverAria', { level: c.level, known: c.known, total: c.total })}
                >
                  <span className="lv">{c.level}</span>
                  <span className="track">
                    <i className="k" style={{ width: `${(c.known / c.total) * 100}%` }} />
                    <i className="m" style={{ width: `${(c.mastered / c.total) * 100}%` }} />
                  </span>
                  <span className="n">
                    {c.known}/{c.total}
                  </span>
                </li>
              ))}
            </ul>
            <p className="muted small">{t('me.coverNote')}</p>
          </>
        ) : (
          <p className="muted">{t('me.coverNone')}</p>
        )}
      </div>

      <div className="me-card me-wide">
        <h3>{t('me.weak')}</h3>
        {me.leeches.length ? (
          <>
            <ul className="me-weak">
              {me.leeches.slice(0, 5).map(({ word: w, state }) => (
                <li key={w.id}>
                  <span className="jp" lang="ja">
                    <Ruby kanji={w.kanji} reading={w.reading} />
                  </span>
                  <span lang="en" className="muted">
                    {w.meaning}
                  </span>
                  <span className="small">{t('me.miss', { n: state.miss })}</span>
                </li>
              ))}
            </ul>
            <div className="row">
              <button
                className="btn primary"
                onClick={() => onDrill(me.leeches.slice(0, 10).map((l) => l.word))}
              >
                {t('me.weakGo')}
              </button>
            </div>
          </>
        ) : (
          <p className="muted">{t('me.weakNone')}</p>
        )}
      </div>

      <div className="me-card me-wide">
        <h3>{t('me.kanji')}</h3>
        {cards.length ? (
          <>
            <p className="muted small">{t('me.kanjiCount', { n: cards.length, k: cardsKnown })}</p>
            <ul className="me-kanji">
              {cards.slice(0, shown).map((c) => (
                <li key={c.kanji}>
                  {c.tier === 'new' ? (
                    <span className="kcard tier-new" role="img" aria-label={t('me.locked')}>
                      <svg viewBox="0 0 64 64" aria-hidden="true">
                        <path d={inkBorder(c.art)} />
                      </svg>
                      <span className="jp" lang="ja" aria-hidden="true">
                        {c.kanji}
                      </span>
                    </span>
                  ) : (
                    <button
                      className={`kcard tier-${c.tier}`}
                      data-f={blob.settings.kanjiFreq === 'heat' ? freqStep(c.seen) : undefined}
                      aria-label={`${c.kanji}, ${t(`me.tier.${c.tier}` as Key)}, ${t('me.seenTimes', { n: c.seen })}`}
                      onClick={() => openCard(c)}
                    >
                      <svg viewBox="0 0 64 64" aria-hidden="true">
                        <path d={inkBorder(c.art)} />
                      </svg>
                      <span className="jp" lang="ja" aria-hidden="true">
                        {c.kanji}
                      </span>
                    </button>
                  )}
                  {c.tier !== 'new' && <Freq n={c.seen} mode={blob.settings.kanjiFreq} />}
                </li>
              ))}
            </ul>
            {shown < cards.length && (
              <div className="row">
                <button className="btn" onClick={() => setShown((n) => n + PAGE)}>
                  {t('me.kanjiMore')}
                </button>
              </div>
            )}
          </>
        ) : (
          <p className="muted">{t('me.kanjiNone')}</p>
        )}
      </div>

      <div className="me-card me-wide">
        <h3>{t('me.stamps')}</h3>
        <p className="muted small">{t('me.stampsNone')}</p>
        {stamps.length > 0 && (
          <ul className="me-stamps">
            {stamps.map(([path, d]) => (
              <li key={path} title={`${path} · ${d}`}>
                <span className="stamp" style={{ rotate: `${(path.length % 7) - 3}deg` }}>
                  {path.split('/').pop()}
                </span>
                <span className="muted small">{d}</span>
              </li>
            ))}
          </ul>
        )}
        {chapters.length > 0 && (
          <>
            <h4>{t('me.stampsNext')}</h4>
            <ul className="me-cover me-chapters">
              {chapters.map((c) => (
                <li key={c.path}>
                  <span>{c.path.split('/').slice(-2).join(' · ')}</span>
                  <span className="n">
                    {c.known}/{c.total}
                  </span>
                  <span className="track" aria-hidden="true">
                    <i className="k" style={{ width: `${(c.known / c.total) * 100}%` }} />
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="me-card me-wide">
        <h3>
          {t('me.ach')}{' '}
          <span className="muted small">{t('me.achCount', { a: unlocked, b: achs.length })}</span>
        </h3>
        <ul className="me-ach">
          {achs.map((a) => (
            <li key={a.id} className={a.unlockedOn ? 'got' : 'lock'}>
              <Icon name={a.unlockedOn ? 'tick' : 'stamp'} size={20} />
              <span>
                {t(`ach.${a.id}` as Key)}
                {a.unlockedOn && <small>{a.unlockedOn}</small>}
                {!a.unlockedOn && (
                  <>
                    <span className="sr-only">{t('me.tier.new')}</span>
                    {needsOf(a.id, me.ctx).map((n) => (
                      <NeedLine key={n.metric} n={n} bare />
                    ))}
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="me-card me-wide">
        <h3>{t('me.settings')}</h3>
        <div className="me-set">
          <Seg
            legend={t('me.look')}
            value={look === 'plain' ? 'plain' : theme === 'dark' ? 'glow' : 'paper'}
            options={[
              ['paper', t('me.lookPaper')],
              ['glow', t('me.lookGlow')],
              ['plain', t('me.lookPlain')],
            ]}
            onChange={(v) => {
              setLook(v === 'plain' ? 'plain' : 'ink')
              if (v !== 'plain') setTheme(v === 'glow' ? 'dark' : 'light')
            }}
          />
          <Seg
            legend={t('me.goalUnit')}
            value={blob.settings.goalUnit}
            options={[
              ['reviews', t('me.unitRev')],
              ['min', t('me.unitMin')],
            ]}
            onChange={(goalUnit) => set({ goalUnit })}
          />
          <label className="num">
            <span>{t('me.goalNum')}</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={240}
              value={draft ?? blob.settings.goal}
              onChange={(e) => {
                setDraft(e.target.value)
                const n = Math.round(Number(e.target.value))
                if (e.target.value !== '' && n >= 1) set({ goal: n })
              }}
              onBlur={() => setDraft(null)}
            />
          </label>
          <Seg
            legend={t('me.sentence')}
            value={blob.settings.sentence}
            options={[
              ['tap', t('me.sentTap')],
              ['show', t('me.sentShow')],
            ]}
            onChange={(sentence) => set({ sentence })}
          />
          <Seg
            legend={t('me.sound')}
            value={blob.settings.sound ? 'on' : 'off'}
            options={[
              ['on', t('me.soundOn')],
              ['off', t('me.soundOff')],
            ]}
            onChange={(v) => set({ sound: v === 'on' })}
          />
          <Seg
            legend={t('me.libBar')}
            value={blob.settings.libBar}
            options={[
              ['stacked', t('me.barStacked')],
              ['two', t('me.barTwo')],
            ]}
            onChange={(libBar) => set({ libBar })}
          />
          <Seg
            legend={t('me.kanjiFreq')}
            value={blob.settings.kanjiFreq}
            options={[
              ['count', t('me.freqCount')],
              ['dots', t('me.freqDots')],
              ['heat', t('me.freqHeat')],
              ['ring', t('me.freqRing')],
            ]}
            onChange={(kanjiFreq) => set({ kanjiFreq })}
          />
        </div>
        {onChangePin && (
          <div className="row">
            <button className="btn" onClick={onChangePin}>
              {t('pin.change')}
            </button>
          </div>
        )}
      </div>

      {open && (
        <KanjiSheet
          card={open}
          words={open.words.flatMap((id) => byId.get(id) ?? [])}
          mode={blob.settings.kanjiFreq}
          onClose={closeCard}
        />
      )}
    </section>
  )
}
