// (7) Other angles: XSS via word text, double-submit, answer spam / anti-farming, CSV hostile text, huge words.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { Drill } from '../ui/Drill'
import { Me } from '../ui/Me'
import { Ruby } from '../ui/Face'
import { applyAnswer, buildProgress } from '../lib/session'
import { parseDeck, toCsv } from '../lib/parse'
import { recordAnswer } from '../lib/stats'
import { emptyBlob } from '../lib/stats-types'
import { buildMe } from '../lib/me'
import { setStorageUser } from '../lib/storage'
import type { Progress, Word } from '../lib/types'
import { makeLibrary } from './harness'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
globalThis.matchMedia ??= (() => ({ matches: false })) as unknown as typeof matchMedia
let root: Root | undefined
let el: HTMLDivElement
const mount = async (node: React.ReactNode) => {
  el = document.createElement('div')
  document.body.append(el)
  root = createRoot(el)
  await act(async () => root!.render(node))
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))))
}
beforeEach(() => {
  localStorage.clear()
  setStorageUser('sim')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}')),
  )
})
afterEach(async () => {
  await act(async () => root?.unmount())
  el?.remove()
  root = undefined
  vi.unstubAllGlobals()
})

const HOSTILE = [
  '<img src=x onerror="window.__xss=1">日本',
  '"><svg onload="window.__xss=2">水',
  '<script>window.__xss=3</script>山',
  "'; DROP TABLE words; --火",
  '\u202egnirts\u202c日',
  'a\u200b\u200d\u2060b日',
  '😀日本語😀',
  '日'.repeat(2000),
]
const hostileWords = (): Word[] =>
  HOSTILE.map((k, i) => ({
    id: `h${i}`,
    kanji: k,
    reading: 'あいう',
    meaning: '<b onmouseover="window.__xss=4">meaning</b>',
    sentence: `<iframe srcdoc="<script>window.__xss=5</script>"></iframe>${k}`,
    path: 'N5/<u>Book</u>/Ch"1',
    tags: ['<i>tag</i>', 'a"b'],
  }))
const dangerous = (root: ParentNode) =>
  root.querySelector(
    'img[src="x"], script, iframe, svg[onload], [onerror], [onload], [onmouseover], b[onmouseover]',
  )

describe('XSS: hostile words rendered by Me, Drill and Ruby are inert text', () => {
  it('Me screen (cards, weak words, chapters, coverage)', async () => {
    const deck = hostileWords()
    const progress: Progress = buildProgress(deck, {}, new Date().toISOString())
    for (const w of deck)
      progress[w.id] = {
        ...progress[w.id]!,
        seen: 6,
        correct: 1,
        miss: 5,
        box: 2,
        lastAt: new Date().toISOString(),
      }
    await mount(
      <Me
        deck={deck}
        progress={progress}
        blob={emptyBlob()}
        update={() => {}}
        onStart={() => {}}
        onDrill={() => {}}
      />,
    )
    expect(dangerous(el)).toBeNull()
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined()
    expect(el.textContent).toContain('<img src=x') // shown as text
  })
  it('Drill (prompt, options, sentence reveal) and Ruby', async () => {
    const deck = hostileWords()
    const progress = buildProgress(deck, {}, new Date().toISOString())
    await mount(
      <Drill
        deck={deck}
        progress={progress}
        setProgress={() => {}}
        onDeck={() => {}}
        sentence="show"
        sound={false}
        ephemeral
      />,
    )
    expect(dangerous(el)).toBeNull()
    const opts = [...el.querySelectorAll('[role=radio]')]
    expect(opts.length).toBe(4)
    await act(async () => void opts[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect(dangerous(el)).toBeNull()
    await act(async () => root?.unmount())
    root = createRoot(el)
    await act(async () => root!.render(<Ruby kanji={HOSTILE[0]!} reading="あいう" />))
    expect(dangerous(el)).toBeNull()
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined()
  })
})

describe('double submit / spam', () => {
  it('triple-click and key press after answering: onAnswer fires once', async () => {
    const deck = makeLibrary(30, 1)
    const progress = buildProgress(deck, {}, new Date().toISOString())
    const onAnswer = vi.fn()
    const setProgress = vi.fn()
    await mount(
      <Drill
        deck={deck}
        progress={progress}
        setProgress={setProgress}
        onDeck={() => {}}
        onAnswer={onAnswer}
        sound={false}
        ephemeral
      />,
    )
    const opts = [...el.querySelectorAll('[role=radio]')]
    // real browsers flush each discrete event on its own; a synthetic single-act batch (below) is NOT how users click
    for (const o of [opts[0]!, opts[1]!, opts[0]!])
      await act(async () => void o.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '2' })))
    console.log(
      `[misc] 3 clicks + 1 key press, each its own event -> onAnswer calls = ${onAnswer.mock.calls.length}, setProgress calls = ${setProgress.mock.calls.length}`,
    )
    expect(onAnswer.mock.calls.length).toBe(1)
  })
  it('1000-answer spam on one word in one day: box rises once, XP capped, leech hidden by padding is reported', () => {
    const w = makeLibrary(30, 2)[0]!
    let s = buildProgress([w], {}, '2026-06-01T00:00:00.000Z')[w.id]!
    let blob = emptyBlob()
    const base = new Date(2026, 5, 1, 12).getTime()
    for (let i = 0; i < 1000; i++) {
      const t = base + i * 1000
      s = applyAnswer(s, true, new Date(t).toISOString())
      blob = recordAnswer(blob, true, t, i ? t - 1000 : undefined)
    }
    // the two learning steps moved the word to a 1-day interval; the other 998 answers were early and changed nothing
    expect(s).toMatchObject({ ivl: 1, box: 1 })
    expect(s.d).toBe(1)
    const me = buildMe([w], { [w.id]: s }, blob, new Date(base + 2e6))
    console.log(
      `[misc] 1000 spam answers: box=${s.box} d=${s.d} streak(day)=${me.streak.streak} xp=${me.xp.xp} (cap 300/day) stage=${JSON.stringify(me.stageCounts)}`,
    )
    expect(me.xp.xp).toBeLessThanOrEqual(300)
    // INFO: goal 10 reviews is met by 10 spam answers on the same word -> streak can be farmed (trusted client, by design)
    expect(me.streak.streak).toBe(1)
    // spam also hides a leech: misses stay, correct grows
    let l = buildProgress([w], {}, '2026-06-01T00:00:00.000Z')[w.id]!
    for (let i = 0; i < 6; i++) l = applyAnswer(l, false, new Date(base + i).toISOString())
    for (let i = 0; i < 40; i++) l = applyAnswer(l, true, new Date(base + 100 + i).toISOString())
    console.log(
      `[misc] INFO leech after 6 misses then 40 early-correct spam answers: miss=${l.miss} correct=${l.correct} -> leech=${l.miss >= 4 && l.miss > l.correct / 2}`,
    )
  })
})

describe('CSV with hostile / odd text', () => {
  it('round-trips RTL, zero-width, emoji, quotes, commas, newlines and long words through toCsv -> parseDeck', () => {
    const words: Word[] = [
      {
        id: 'a',
        kanji: '日本語',
        reading: 'にほんご',
        meaning: 'say "hi", ok',
        sentence: 'line1 line2',
        path: 'N5/Book/Ch1',
      },
      {
        id: 'b',
        kanji: '日\u200b本',
        reading: 'にほん',
        meaning: '\u202eevil\u202c',
        sentence: '',
        path: 'N4/B/C',
      },
      {
        id: 'c',
        kanji: '😀日',
        reading: 'にち',
        meaning: 'emoji',
        sentence: '😀'.repeat(300),
        path: 'N3/B/C',
        tags: ['a', 'b'],
      },
      {
        id: 'd',
        kanji: '日'.repeat(900),
        reading: 'にち',
        meaning: 'long',
        sentence: '',
        path: 'N2/B/C',
      },
    ]
    const csv = toCsv(words)
    const res = parseDeck(csv)
    console.log(
      `[misc] CSV round trip: in=${words.length} parsed=${res.words.length} errors=${res.errors.length} ${res.errors
        .map((e) => e.reason)
        .slice(0, 3)
        .join(' | ')}`,
    )
    expect(res.words.length + res.errors.length).toBe(words.length)
    const a = res.words.find((w) => w.kanji === '日本語')!
    expect(a.meaning).toBe('say "hi", ok')
    expect(a.sentence).toBe('line1 line2')
  })
  it('BUG-10 fixed: fields starting with = + - @ get a quote prefix and still round-trip', () => {
    const csv = toCsv([
      {
        id: 'x',
        kanji: '日',
        reading: 'にち',
        meaning: '=HYPERLINK("http://evil","click")',
        sentence: '@SUM(1+1)',
        path: 'N5/B/C',
      },
    ])
    expect(csv).toContain(`'=HYPERLINK`)
    expect(csv).not.toMatch(/(^|,)"?[=+\-@]/m)
    const back = parseDeck(csv).words[0]!
    expect(back.meaning).toBe('=HYPERLINK("http://evil","click")')
    expect(back.sentence).toBe('@SUM(1+1)')
  })
  it('BUG-11 fixed: a newline inside a sentence is flattened to a space and re-imports', () => {
    const csv = toCsv([
      { id: 'n', kanji: '日', reading: 'にち', meaning: 'm', sentence: 'a\nb', path: 'N5/B/C' },
    ])
    const res = parseDeck(csv)
    expect(res.errors).toEqual([])
    expect(res.words.map((w) => w.sentence)).toEqual(['a b'])
  })
  it('buildMe on 3000 words with 2000-char surfaces stays fast', () => {
    const lib = makeLibrary(3000, 3).map((w, i) =>
      i % 100 === 0 ? { ...w, kanji: w.kanji.repeat(500) } : w,
    )
    const p = buildProgress(lib, {}, new Date().toISOString())
    const t = performance.now()
    const me = buildMe(lib, p, emptyBlob(), new Date())
    const ms = performance.now() - t
    console.log(
      `[misc] buildMe(3000 words, some 2000+ char) ${ms.toFixed(0)} ms, cards=${me.cards.length}`,
    )
    expect(ms).toBeLessThan(1500)
  })
})
