import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { Face, Option, Progress, Question, Word, WordState } from '../lib/types'
import { FURIGANA_OFF_STREAK } from '../lib/types'
import { buildQuestion } from '../lib/question'
import { kanjiOf, loadKanjiTable, type KanjiTable } from '../lib/cards'
import { shuffle } from '../lib/distractors/util'
import { clozeOf } from '../lib/cloze'
import { dictWord } from '../lib/similar'
import {
  applyAnswer,
  emptyQueue,
  kindFor,
  newState,
  nextWordId,
  moreNew,
  NEW_MORE,
  queueCounts,
  summary,
  type Queue,
} from '../lib/session'
import { loadQueue, saveQueue } from '../lib/storage'
import { playSound } from '../lib/sound'
import { FaceView, Sentence } from './Face'
import { needlesFor } from './highlight'
import { useT } from './i18n'
import { Icon } from './icons'
import { HINT_MISSES } from '../lib/hints'
import { Hints } from './Hints'
import { ReadAlone } from './ReadAlone'
import { Seal, StampBook } from './Seal'
import { isBoss, type ReadAloneStats } from '../lib/stats'
import { useLook } from './prefs'
import { Win } from './Win'

interface Cur {
  q: Question
  st: WordState
  picked: string | null
  after: WordState | null
  /** The reading was opened by the learner; before answering that makes the answer a helped one. */
  peek: boolean
  helped: boolean
  /** After a wrong kanji: the same question again with only the two look-alikes. Practice only, never scored. */
  retry?: Option[] | 'done'
  /** The full-screen moment of a won word was tapped away. */
  winSeen?: boolean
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
  /** Words first answered today in the whole library: the daily new-word limit is shared by every range. */
  newDone?: number
  /** Library-wide count of kanji words read without help, shown once nothing is due. */
  alone?: ReadAloneStats
  /** Shown above the caught-up text: rank and what is closest. */
  badge?: React.ReactNode
  /** Called when the learner moves on to the next question. */
  onNext?: () => void
  /** Subset drill (weak words): the queue is kept in memory so the normal rounds are untouched. */
  ephemeral?: boolean
}

/** Stops on the round rail: the last answers of this sitting. */
const RAIL = 8
const rng = Math.random
const now = () => new Date().toISOString()
const hasKanji = (s: string) => /[\u4e00-\u9fff々]/.test(s)

function draw(
  deck: Word[],
  progress: Progress,
  queue: Queue,
  o: { newDone?: number; ahead?: boolean; noCap?: boolean } = {},
): { cur: Cur | null; queue: Queue } {
  const { id, queue: nq } = nextWordId(queue, progress, rng, now(), o)
  if (!id) return { cur: null, queue: nq } // nothing due: the caller shows the caught-up panel
  const w = deck.find((x) => x.id === id)
  if (!w) throw new Error('word not found')
  const st = progress[id] ?? newState(w, now())
  return {
    cur: {
      q: buildQuestion(w, deck, kindFor(st, w), false, rng),
      st,
      picked: null,
      after: null,
      peek: false,
      helped: false,
    },
    queue: nq,
  }
}

/** Small reading line under the kanji: shown when it is needed, otherwise behind a tap so the eyes stay on the kanji. */
function Reading({ text, open, onOpen }: { text: string; open: boolean; onOpen: () => void }) {
  const t = useT()
  return open ? (
    <p className="jp reading-line" lang="ja">
      {text}
    </p>
  ) : (
    <button className="btn reading-btn" onClick={onOpen}>
      {t('drill.showReading')}
    </button>
  )
}

/** The word after answering: large kanji and meaning, reading below it. */
function WordCard({ w, open, onOpen }: { w: Word; open: boolean; onOpen: () => void }) {
  return (
    <div className="wordcard">
      <span lang="ja" className="jp huge">
        {w.kanji}
      </span>
      {hasKanji(w.kanji) && <Reading text={w.reading} open={open} onOpen={onOpen} />}
      <p lang="en">{w.meaning}</p>
    </div>
  )
}

/** Wrong kanji picked: the answer and the pick side by side, with the kanji that differ and what each one means. */
function Compare({ right, wrong }: { right: Face; wrong: Face }) {
  const t = useT()
  const [table, setTable] = useState<KanjiTable>({})
  useEffect(() => {
    let live = true
    // the kanji meanings are an extra: offline without the chunk the two words are still compared
    loadKanjiTable().then(
      (x) => live && setTable(x),
      () => {},
    )
    return () => {
      live = false
    }
  }, [])
  const cell = (f: Face, other: Face, ok: boolean) => (
    <div className={`cmp ${ok ? 'cmp-ok' : 'cmp-bad'}`}>
      <p className="cmp-label">
        <Icon name={ok ? 'tick' : 'cross'} className="mark" />
        {t(ok ? 'drill.cmpAnswer' : 'drill.cmpPicked')}
      </p>
      <span lang="ja" className="jp huge">
        {[...(f.kanji ?? '')].map((c, i) => (
          <span key={i} className={hasKanji(c) && !other.kanji?.includes(c) ? 'cmp-diff' : ''}>
            {c}
          </span>
        ))}
      </span>
      {f.reading && (
        <p className="jp reading-line" lang="ja">
          {f.reading}
        </p>
      )}
      {f.meaning && <p lang="en">{f.meaning}</p>}
      <ul className="cmp-kanji">
        {kanjiOf(f.kanji ?? '')
          .filter((c) => !other.kanji?.includes(c) && table[c]?.[0])
          .map((c) => (
            <li key={c}>
              <span lang="ja" className="jp">
                {c}
              </span>{' '}
              <span lang="en">{table[c]![0].split(';')[0]}</span>
            </li>
          ))}
      </ul>
    </div>
  )
  return (
    <div className="compare">
      {cell(right, wrong, true)}
      {cell(wrong, right, false)}
    </div>
  )
}

/** Radiogroup with roving tabindex: arrows move focus, Enter/Space on a focused option answers. */
function Options({
  q,
  picked,
  label,
  onPick,
  focusFirst = false,
}: {
  q: Question
  picked: string | null
  label: string
  onPick: (key: string) => void
  focusFirst?: boolean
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
    <div
      className="options"
      role="radiogroup"
      tabIndex={-1}
      aria-label={label}
      onKeyDown={onKeyDown}
    >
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
            autoFocus={focusFirst && i === 0}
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

/** The example sentence with a blank for the word; `fill` puts the word in once it is answered. */
function Cloze({ parts, fill }: { parts: string[]; fill?: string }) {
  const t = useT()
  return (
    <p className="jp cloze" lang="ja">
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 &&
            (fill ? (
              <mark>{fill}</mark>
            ) : (
              <span className="blank" role="img" aria-label={t('drill.blank')}>
                &nbsp;
              </span>
            ))}
          {p}
        </Fragment>
      ))}
    </p>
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
  newDone,
  alone,
  ephemeral,
  badge,
  onNext,
}: Props) {
  const t = useT()
  const ink = useLook()[0] === 'ink'
  const lastRef = useRef(0)
  useEffect(() => {
    lastRef.current = Date.now()
  }, [])
  // review ahead: serve words that are not due yet (their schedule stays); a weak-words drill always does
  const [ahead, setAhead] = useState(!!ephemeral)
  const [session, setSession] = useState<{ cur: Cur | null; err: string; queue: Queue }>(() => {
    const queue = ephemeral ? emptyQueue() : loadQueue()
    try {
      if (!deck.length) return { cur: null, err: '', queue }
      const d = draw(deck, progress, queue, { newDone, ahead, noCap: ephemeral })
      // queue is persisted on answer only, so a reload mid-question redraws this word
      return { cur: d.cur, err: '', queue: d.queue }
    } catch (e) {
      return { cur: null, err: e instanceof Error ? e.message : String(e), queue }
    }
  })
  const [stats, setStats] = useState<{ n: number; ok: number; hist: boolean[] }>({
    n: 0,
    ok: 0,
    hist: [],
  })
  const { cur, err, queue } = session
  const sum = useMemo(() => summary(deck, progress), [deck, progress])

  const asked = deck.find((w) => w.id === cur?.q.wordId)
  const answer = (key: string) => {
    if (!cur || cur.picked) return
    const opt = cur.q.options.find((o) => o.key === key)
    if (!opt) return
    const after = applyAnswer(cur.st, opt.correct, now(), rng, cur.peek)
    const np = { ...progress, [after.id]: after }
    setProgress(np)
    if (!ephemeral) saveQueue(queue)
    onAnswer?.(opt.correct, lastRef.current, after)
    lastRef.current = Date.now()
    const won = ink && cur.st.furigana && !after.furigana && hasKanji(asked?.kanji ?? '')
    playSound(won ? 'stamp' : opt.correct ? 'correct' : 'wrong', sound)
    setStats((s) => ({
      n: s.n + 1,
      ok: s.ok + (opt.correct ? 1 : 0),
      hist: [...s.hist, opt.correct].slice(-RAIL),
    }))
    setSession({ cur: { ...cur, picked: key, after, helped: cur.peek }, err: '', queue })
  }
  const patch = (o: Partial<Cur>) =>
    setSession((x) => (x.cur ? { ...x, cur: { ...x.cur, ...o } } : x))
  /** The two-option retry: right ends it, wrong shows the comparison again. */
  const answerRetry = (key: string) => {
    if (!Array.isArray(cur?.retry)) return
    patch({ retry: cur.retry.find((o) => o.key === key)?.correct ? 'done' : undefined })
  }
  const next = (o: { queue?: Queue; ahead?: boolean } = {}) => {
    onNext?.()
    try {
      const q0 = o.queue ?? queue
      const d = draw(deck, progress, q0, { newDone, ahead: o.ahead ?? ahead, noCap: ephemeral })
      if (o.queue && !ephemeral) saveQueue(o.queue)
      setSession({ cur: d.cur, err: '', queue: d.queue })
    } catch (e) {
      setSession({ cur: null, err: e instanceof Error ? e.message : String(e), queue })
    }
  }

  // one right answer away from winning the word: fetch the brush letters now, so the moment does not wait for them
  const almost =
    ink && cur?.st.furigana && cur.st.streak === FURIGANA_OFF_STREAK - 1 ? (asked?.kanji ?? '') : ''
  useEffect(() => {
    if (almost) document.fonts?.load("1em 'Yuji Boku'", almost + '読').catch(() => {})
  }, [almost])

  // Number keys answer; Enter/Space advance. Latest closure via ref-free re-subscribe.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !cur) return
      if (document.querySelector('.reveal')) return // a new beast covers the question
      const el = e.target as HTMLElement
      if (el.closest?.('textarea,input,select')) return
      // a focused button (e.g. Next) handles Enter/Space itself: avoid advancing twice
      if (el.closest?.('button') && (e.key === 'Enter' || e.key === ' ')) return
      const i = Number(e.key)
      if (Array.isArray(cur.retry)) {
        const o = cur.retry[i - 1]
        if (o) answerRetry(o.key)
      } else if (!cur.picked && i >= 1 && i <= 4) {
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
  if (!cur && !err) {
    const c = queueCounts(progress, queue, now(), newDone)
    return (
      <section className="panel empty" aria-labelledby="idle-title">
        {badge ?? <StampBook />}
        <h2 id="idle-title">{t('drill.caughtUp')}</h2>
        {alone && <ReadAlone r={alone} />}
        <p>{t('drill.caughtUpNote')}</p>
        <div className="row">
          {c.freshTotal > 0 && (
            <button
              className="btn primary"
              onClick={() => next({ queue: moreNew(queue, now(), newDone) })}
            >
              {t('drill.moreNew', { n: Math.min(c.freshTotal, NEW_MORE) })}
            </button>
          )}
          <button
            className="btn"
            onClick={() => {
              setAhead(true)
              next({ ahead: true })
            }}
          >
            {t('drill.reviewAhead')}
          </button>
        </div>
      </section>
    )
  }
  if (!cur)
    return (
      <section className="panel empty" role="alert">
        <p>{t('drill.error', { msg: err })}</p>
        <button className="btn" onClick={() => next()}>
          {t('drill.next')}
        </button>
      </section>
    )

  const { q, st, picked, after, peek, helped, retry } = cur
  const word = asked
  // kana-only words never show furigana, so the "x of 3 to drop furigana" tracker would mean nothing
  const isKanjiWord = !!word && hasKanji(word.kanji)
  const pickedOpt = q.options.find((o) => o.key === picked)
  const right = pickedOpt?.correct
  const first = st.seen === 0
  // before answering, only A and C can be helped by the reading: B prints it and D asks for it
  const canPeek = isKanjiWord && (q.kind === 'A' || q.kind === 'C')
  // a wrong kanji pick (B, C) is compared with the answer; the pick is a deck word or a dictionary word
  const wrongWord =
    picked && !right && isKanjiWord && pickedOpt?.kanji
      ? (deck.find((w) => w.kanji === pickedOpt.kanji) ??
        (() => {
          const d = dictWord(pickedOpt.kanji)
          return d ? { ...d, meaning: d.gloss } : { kanji: pickedOpt.kanji }
        })())
      : null
  // after a mix-up only the kanji that differ need a hint; otherwise all of the word's kanji
  const differing = word ? kanjiOf(word.kanji).filter((c) => !wrongWord?.kanji.includes(c)) : []
  const hintFor =
    word && picked && !right && after && after.miss >= HINT_MISSES
      ? differing.length
        ? differing
        : kanjiOf(word.kanji)
      : []
  const asking = Array.isArray(retry)
  // kanji questions (B, C) are asked inside the book sentence when the word can be blanked out of it
  const cloze = word && (q.kind === 'B' || q.kind === 'C') ? clozeOf(word) : null
  const askAgain = () =>
    patch({
      retry: shuffle(
        q.options.filter((o) => o.correct || o.key === picked),
        rng,
      ),
    })
  const change = after
    ? st.furigana && !after.furigana
      ? 'off'
      : !st.furigana && after.furigana
        ? 'on'
        : null
    : null
  const shown = after ?? st
  const boss = ink && isKanjiWord && isBoss(st)
  const pct = stats.n ? Math.round((stats.ok / stats.n) * 100) : null
  const railHist = stats.hist
  const counts = queueCounts(progress, queue, now(), newDone)

  return (
    <section className="drill" aria-labelledby="q-title">
      <div className="statline">
        <span className="qcounts">
          {ahead
            ? t('drill.aheadLabel')
            : t('drill.counts', { n: counts.new, l: counts.learning, d: counts.review })}
        </span>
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
        <div
          className={`card prompt${cloze ? ' has-cloze' : ''}${boss ? ' boss' : ''}`}
          key={`${stats.n}-${q.wordId}`}
        >
          {boss && <p className="boss-tag">{t('boss.tag', { n: st.miss })}</p>}
          <h2 id="q-title" className="qtitle">
            {t(cloze ? 'drill.q.cloze' : (`drill.q.${q.kind}` as 'drill.q.A'))}
          </h2>
          {/* the retry asks the same thing again, so the blank opens again too */}
          {cloze && <Cloze parts={cloze} fill={picked && !asking ? word!.kanji : undefined} />}
          <FaceView f={q.prompt} />
          {word && canPeek && !picked && (
            <Reading
              text={word.reading}
              open={first || peek}
              onOpen={() => patch({ peek: true })}
            />
          )}
          {change === 'off' && <Seal className="land" />}
          {isKanjiWord && (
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
                {first && !picked
                  ? t('drill.firstNote')
                  : boss && shown.furigana && shown.streak === FURIGANA_OFF_STREAK - 1
                    ? t('boss.last')
                    : shown.furigana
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
          {/* the comparison replaces the options: it already shows the answer and the pick */}
          {(!wrongWord || asking) && (
            <Options
              key={`${stats.n}-${q.wordId}-${asking}`}
              q={asking ? { ...q, options: retry } : q}
              picked={asking ? null : picked}
              label={t(asking ? 'drill.retryOptions' : 'drill.options')}
              onPick={asking ? answerRetry : answer}
              focusFirst={asking}
            />
          )}

          <div className="feedback" role="status" aria-live="polite">
            {picked && word && after && !asking && (
              <>
                <p className={`verdict ${right || retry ? 'ok' : 'bad'}`}>
                  <Icon name={right || retry ? 'tick' : 'cross'} className="mark" />
                  {t(right ? 'drill.correct' : retry ? 'drill.retryDone' : 'drill.wrong')}
                </p>
                {change && (
                  <p className="change">
                    {t(change === 'off' ? 'drill.furiOff' : 'drill.furiOn', {
                      m: FURIGANA_OFF_STREAK,
                    })}
                  </p>
                )}
                {helped && right && !first && <p className="mark-note">{t('drill.helpedNote')}</p>}
                {wrongWord ? (
                  <Compare right={word} wrong={wrongWord} />
                ) : (
                  <WordCard
                    w={word}
                    open={peek || first || !right || q.kind === 'B' || q.kind === 'D'}
                    onOpen={() => patch({ peek: true })}
                  />
                )}
                {hintFor.length > 0 && <Hints kanji={hintFor} />}
                {word.sentence && !cloze && (
                  <SentenceView
                    key={`${stats.n}-${word.id}`}
                    word={word}
                    always={sentence === 'show'}
                  />
                )}
              </>
            )}
          </div>
          {asking ? null : wrongWord && retry !== 'done' ? (
            <>
              <button className="btn skip" onClick={() => next()}>
                {t('drill.next')}
              </button>
              <button key="again" className="btn primary next" autoFocus onClick={askAgain}>
                {t('drill.askAgain')}
              </button>
            </>
          ) : picked ? (
            <button key="next" className="btn primary next" autoFocus onClick={() => next()}>
              {t('drill.next')}
            </button>
          ) : (
            <p className="sr-only">{t('drill.keys')}</p>
          )}
        </div>
      </div>
      {ink && change === 'off' && isKanjiWord && !cur.winSeen && (
        <Win
          word={word}
          boss={boss ? st.miss : 0}
          onNext={() => next()}
          onClose={() => {
            patch({ winSeen: true })
            requestAnimationFrame(() => document.querySelector<HTMLElement>('.next')?.focus())
          }}
        />
      )}
    </section>
  )
}
