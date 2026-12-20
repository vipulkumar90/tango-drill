import { useEffect, useMemo, useRef, useState } from 'react'
import type { Progress, Question, Word, WordState } from '../lib/types'
import { FURIGANA_OFF_STREAK } from '../lib/types'
import { buildQuestion } from '../lib/question'
import {
  allowedKinds,
  applyAnswer,
  emptyQueue,
  newState,
  nextWordId,
  requeueMiss,
  summary,
  type Queue,
} from '../lib/session'
import { loadQueue, saveQueue } from '../lib/storage'
import { playSound } from '../lib/sound'
import { FaceView, Ruby, Sentence } from './Face'
import { needlesFor } from './highlight'
import { useT } from './i18n'
import { Icon } from './icons'
import { Seal, StampBook } from './Seal'

interface Cur {
  q: Question
  st: WordState
  picked: string | null
  after: WordState | null
}
interface Props {
  deck: Word[]
  progress: Progress
  setProgress: (p: Progress) => void
  onDeck: () => void
  /** Called on every answer with the time (ms) of the previous answer or of mounting, for active-seconds. */
  onAnswer?: (correct: boolean, lastMs: number, after: WordState) => void
  goal?: { spent: number; need: number; done: boolean; unit: 'min' | 'reviews' }
  sentence?: 'show' | 'tap'
  sound?: boolean
  /** Subset drill (weak words): the queue is kept in memory so the normal rounds are untouched. */
  ephemeral?: boolean
}

/** Stops on the round rail: the last answers of this sitting. */
const RAIL = 8
const rng = Math.random
const now = () => new Date().toISOString()

function draw(deck: Word[], progress: Progress, queue: Queue): { cur: Cur; queue: Queue } {
  const { id, queue: nq } = nextWordId(queue, progress, rng)
  const w = deck.find((x) => x.id === id)
  if (!w) throw new Error('word not found')
  const st = progress[id] ?? newState(w, now())
  const kinds = allowedKinds(st, w)
  const kind = kinds[Math.floor(rng() * kinds.length)] ?? 'A'
  return {
    cur: { q: buildQuestion(w, deck, kind, st.furigana, rng), st, picked: null, after: null },
    queue: nq,
  }
}

/** Reveal card: the word with furigana that fades out (or back in) when the level changes. */
function WordCard({ w, before, after }: { w: Word; before: boolean; after: boolean }) {
  const t = useT()
  const rt = before && after ? 'on' : before ? 'leave' : after ? 'enter' : 'off'
  return (
    <div className="wordcard" data-rt={rt}>
      <span lang="ja" className="jp huge">
        <Ruby kanji={w.kanji} reading={w.reading} />
      </span>
      <p className="jp reading-line" lang="ja">
        {w.reading} <span lang="en">{w.meaning}</span>
      </p>
      <p className="mark-note">{t(after ? 'drill.furiOnLabel' : 'drill.furiOffLabel')}</p>
    </div>
  )
}

/** Radiogroup with roving tabindex: arrows move focus, Enter/Space on a focused option answers. */
function Options({
  q,
  picked,
  label,
  onPick,
}: {
  q: Question
  picked: string | null
  label: string
  onPick: (key: string) => void
}) {
  const t = useT()
  const [active, setActive] = useState(0)
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const n = q.options.length
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step =
      e.key === 'ArrowDown' || e.key === 'ArrowRight'
        ? 1
        : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
          ? -1
          : 0
    if (!step || picked) return
    e.preventDefault()
    const i = (active + step + n) % n
    setActive(i)
    refs.current[i]?.focus()
  }
  return (
    <div className="options" role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {q.options.map((o, i) => {
        const state = !picked ? '' : o.correct ? 'right' : o.key === picked ? 'wrong' : 'dim'
        return (
          <button
            key={o.key}
            ref={(el) => {
              refs.current[i] = el
            }}
            role="radio"
            aria-checked={o.key === picked}
            tabIndex={i === active ? 0 : -1}
            className={`option ${state}`}
            disabled={!!picked}
            onFocus={() => setActive(i)}
            onClick={() => onPick(o.key)}
          >
            <kbd aria-hidden="true">{i + 1}</kbd>
            <FaceView f={o} />
            {state === 'right' && (
              <>
                <Icon name="tick" className="mark mark-ok" />
                <span className="sr-only">{t('drill.correct')}</span>
              </>
            )}
            {state === 'wrong' && (
              <>
                <Icon name="cross" className="mark mark-bad" />
                <span className="sr-only">{t('drill.wrong')}</span>
              </>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** Example sentence: shown at once, or behind a tap (setting `sentence`). Remounted per question. */
function SentenceView({ word, always }: { word: Word; always: boolean }) {
  const t = useT()
  const [open, setOpen] = useState(always)
  if (!open)
    return (
      <button className="btn sentence-btn" onClick={() => setOpen(true)}>
        {t('drill.showSentence')}
      </button>
    )
  return (
    <p className="sentence jp" lang="ja">
      <Sentence text={word.sentence!} needles={needlesFor(word.kanji, word.reading)} />
    </p>
  )
}

export function Drill({
  deck,
  progress,
  setProgress,
  onDeck,
  onAnswer,
  goal,
  sentence = 'tap',
  sound = true,
  ephemeral,
}: Props) {
  const t = useT()
  const lastRef = useRef(0)
  useEffect(() => {
    lastRef.current = Date.now()
  }, [])
  const [session, setSession] = useState<{ cur: Cur | null; err: string; queue: Queue }>(() => {
    const queue = ephemeral ? emptyQueue() : loadQueue()
    try {
      if (!deck.length) return { cur: null, err: '', queue }
      const d = draw(deck, progress, queue)
      // queue is persisted on answer only, so a reload mid-question redraws this word
      return { cur: d.cur, err: '', queue: d.queue }
    } catch (e) {
      return { cur: null, err: e instanceof Error ? e.message : String(e), queue }
    }
  })
  const [stats, setStats] = useState<{ n: number; ok: number; hist: boolean[]; round: number }>({
    n: 0,
    ok: 0,
    hist: [],
    round: 0,
  })
  const { cur, err, queue } = session
  const sum = useMemo(() => summary(deck, progress), [deck, progress])

  const answer = (key: string) => {
    if (!cur || cur.picked) return
    const opt = cur.q.options.find((o) => o.key === key)
    if (!opt) return
    const after = applyAnswer(cur.st, opt.correct, now())
    const np = { ...progress, [after.id]: after }
    const nq = opt.correct ? queue : requeueMiss(queue, after.id, rng)
    setProgress(np)
    if (!ephemeral) saveQueue(nq)
    onAnswer?.(opt.correct, lastRef.current, after)
    lastRef.current = Date.now()
    playSound(opt.correct ? 'correct' : 'wrong', sound)
    setStats((s) => ({
      n: s.n + 1,
      ok: s.ok + (opt.correct ? 1 : 0),
      // the rail is per round: the first answer of a new round starts it again
      hist: [...(s.round === queue.round ? s.hist : []), opt.correct].slice(-RAIL),
      round: queue.round,
    }))
    setSession({ cur: { ...cur, picked: key, after }, err: '', queue: nq })
  }
  const next = () => {
    try {
      const d = draw(deck, progress, queue)
      setSession({ cur: d.cur, err: '', queue: d.queue })
    } catch (e) {
      setSession({ cur: null, err: e instanceof Error ? e.message : String(e), queue })
    }
  }

  // Number keys answer; Enter/Space advance. Latest closure via ref-free re-subscribe.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !cur) return
      const el = e.target as HTMLElement
      if (el.closest?.('textarea,input,select')) return
      // a focused button (e.g. Next) handles Enter/Space itself: avoid advancing twice
      if (el.closest?.('button') && (e.key === 'Enter' || e.key === ' ')) return
      const i = Number(e.key)
      if (!cur.picked && i >= 1 && i <= 4) {
        const o = cur.q.options[i - 1]
        if (o) answer(o.key)
      } else if (cur.picked && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault()
        next()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!deck.length)
    return (
      <section className="panel empty">
        <StampBook />
        <p>{t('drill.empty')}</p>
        <button className="btn primary" onClick={onDeck}>
          {t('drill.addWords')}
        </button>
      </section>
    )
  if (!cur)
    return (
      <section className="panel empty" role="alert">
        <p>{t('drill.error', { msg: err })}</p>
        <button className="btn" onClick={next}>
          {t('drill.next')}
        </button>
      </section>
    )

  const { q, st, picked, after } = cur
  const word = deck.find((w) => w.id === q.wordId)
  // kana-only words never show furigana, so the "x of 3 to drop furigana" tracker would mean nothing
  const hasKanji = !!word && /[\u4e00-\u9fff々]/.test(word.kanji)
  const pickedOpt = q.options.find((o) => o.key === picked)
  const right = pickedOpt?.correct
  const change = after
    ? st.furigana && !after.furigana
      ? 'off'
      : !st.furigana && after.furigana
        ? 'on'
        : null
    : null
  const shown = after ?? st
  const pct = stats.n ? Math.round((stats.ok / stats.n) * 100) : null
  const railHist = stats.round === queue.round ? stats.hist : []

  return (
    <section className="drill" aria-labelledby="q-title">
      <div className="statline">
        <span>{t('drill.round', { n: queue.round })}</span>
        <span
          className="rail"
          role="img"
          aria-label={`${pct === null ? t('drill.accuracyNone') : t('drill.accuracy', { p: pct })}. ${t('drill.mastery', { a: sum.furiganaOff, b: sum.total })}`}
          title={t('drill.mastery', { a: sum.furiganaOff, b: sum.total })}
        >
          {Array.from({ length: RAIL }, (_, i) => {
            const r = railHist[i]
            return <i key={i} className={r === undefined ? 'stop' : r ? 'stop ok' : 'stop bad'} />
          })}
        </span>
        {goal && (
          <span
            className={`goalmini${goal.done ? ' done' : ''}`}
            role="img"
            aria-label={t('drill.goal', { a: goal.spent, b: goal.need })}
          >
            <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
              <circle cx="50" cy="50" r="42" className="ring-track" />
              <circle
                cx="50"
                cy="50"
                r="42"
                className={`ring-fill${goal.done ? ' done' : ''}`}
                strokeDasharray={264}
                strokeDashoffset={264 * (1 - (goal.done ? 1 : Math.min(1, goal.spent / goal.need)))}
                transform="rotate(-90 50 50)"
              />
            </svg>
            {goal.done ? (
              <span className="gtick">
                <Icon name="tick" size={12} />
              </span>
            ) : (
              `${goal.spent}/${goal.need}`
            )}
          </span>
        )}
      </div>

      <div className="stage">
        <div className="card prompt" key={`${queue.round}-${q.wordId}-${st.seen}`}>
          <h2 id="q-title" className="qtitle">
            {t(`drill.q.${q.kind}` as 'drill.q.A')}
          </h2>
          <FaceView f={q.prompt} />
          {change === 'off' && <Seal className="land" />}
          {hasKanji && (
            <div className="streak">
              <span
                className="pips"
                role="img"
                aria-label={t('drill.streak', {
                  n: Math.min(shown.streak, FURIGANA_OFF_STREAK),
                  m: FURIGANA_OFF_STREAK,
                })}
              >
                {Array.from({ length: FURIGANA_OFF_STREAK }, (_, i) => (
                  <i key={i} className={i < shown.streak ? 'pip on' : 'pip'} />
                ))}
              </span>
              <span className="pip-label">
                {shown.furigana
                  ? t('drill.toDrop', {
                      n: Math.min(shown.streak, FURIGANA_OFF_STREAK),
                      m: FURIGANA_OFF_STREAK,
                    })
                  : t('drill.toReturn')}
              </span>
            </div>
          )}
        </div>

        <div className="answers">
          <Options
            key={`${queue.round}-${q.wordId}-${st.seen}`}
            q={q}
            picked={picked}
            label={t('drill.options')}
            onPick={answer}
          />

          <div className="feedback" role="status" aria-live="polite">
            {picked && word && after && (
              <>
                <p className={`verdict ${right ? 'ok' : 'bad'}`}>
                  <Icon name={right ? 'tick' : 'cross'} className="mark" />
                  {t(right ? 'drill.correct' : 'drill.wrong')}
                </p>
                {change && (
                  <p className="change">{t(change === 'off' ? 'drill.furiOff' : 'drill.furiOn')}</p>
                )}
                <WordCard w={word} before={st.furigana} after={after.furigana} />
                {word.sentence && (
                  <SentenceView
                    key={`${queue.round}-${word.id}-${st.seen}`}
                    word={word}
                    always={sentence === 'show'}
                  />
                )}
              </>
            )}
          </div>
          {picked ? (
            <button className="btn primary next" autoFocus onClick={next}>
              {t('drill.next')}
            </button>
          ) : (
            <p className="sr-only">{t('drill.keys')}</p>
          )}
        </div>
      </div>
    </section>
  )
}
