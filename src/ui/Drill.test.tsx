import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { Drill } from './Drill'
import { useLook, type Look } from './prefs'
import { SAMPLE_DECK } from '../data/sample'
import { applyAnswer, buildProgress, kindFor } from '../lib/session'
import type { Progress, QuestionKind, Word, WordState } from '../lib/types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root | undefined
let el: HTMLDivElement
const word = SAMPLE_DECK.find((w) => w.kanji === '雰囲気')!
const click = (e: Element | null | undefined) =>
  act(async () => void e!.dispatchEvent(new MouseEvent('click', { bubbles: true })))
const options = () => [...el.querySelectorAll<HTMLElement>('[role=radio]')]
const button = (text: string) =>
  [...el.querySelectorAll('button')].find((b) => b.textContent === text)

/** Mounts a drill in which only `word` is due, `seen` answers in, and returns the recorded answers. */
async function mount(kind: QuestionKind | 'first', miss = 0, streak = 0) {
  localStorage.clear()
  const past = new Date(Date.now() - 864e5 * 3).toISOString()
  const p: Progress = buildProgress(SAMPLE_DECK, {}, past)
  let s = p[word.id]!
  if (kind !== 'first') {
    s = applyAnswer(s, true, past)
    while (kindFor(s, word) !== kind) s = { ...s, seen: s.seen + 1 }
  }
  // other words are out of the way: already answered and due next year
  const later = new Date(Date.now() + 864e5 * 365).toISOString()
  for (const w of SAMPLE_DECK) p[w.id] = { ...p[w.id]!, seen: 1, ivl: 30, dueAt: later }
  p[word.id] = { ...s, miss, ...(streak && { streak }) }
  const onAnswer = vi.fn<(ok: boolean, last: number, after: WordState) => void>()
  el = document.createElement('div')
  document.body.append(el)
  root = createRoot(el)
  await act(async () =>
    root!.render(
      <Drill
        deck={SAMPLE_DECK}
        progress={p}
        setProgress={() => {}}
        onDeck={() => {}}
        onAnswer={onAnswer}
        sound={false}
      />,
    ),
  )
  return onAnswer
}
const pick = (right: boolean, answer: string) =>
  click(options().find((o) => (o.querySelector('.face')!.textContent === answer) === right))

afterEach(async () => {
  await act(async () => root?.unmount())
  el.remove()
})

describe('kanji-first drill', () => {
  it('first meeting prints the reading; later the reading is hidden until asked for', async () => {
    await mount('first')
    expect(el.querySelector('.prompt')!.textContent).toContain(word.reading)
    await act(async () => root?.unmount())
    el.remove()
    await mount('A')
    expect(el.textContent).not.toContain(word.reading)
    await pick(true, word.meaning)
    expect(el.textContent).not.toContain(word.reading) // right and unaided: still hidden
    await click(button('Show reading'))
    expect(el.querySelector('.wordcard')!.textContent).toContain(word.reading)
  })
  it('looking at the reading before answering makes it a helped answer', async () => {
    const onAnswer = await mount('A')
    await click(button('Show reading'))
    expect(el.querySelector('.prompt')!.textContent).toContain(word.reading)
    await pick(true, word.meaning)
    expect(onAnswer.mock.calls[0]![2]).toMatchObject({ streak: 0, step: 1 })
    expect(el.textContent).toContain('does not count as known yet')
  })
  it('the reading question offers no way to print its own answer', async () => {
    await mount('D')
    expect(button('Show reading')).toBeUndefined()
  })
})

describe('look-alike compare', () => {
  it('a wrong kanji is compared, asked again with two options, and only the first answer is recorded', async () => {
    const onAnswer = await mount('B')
    await pick(false, word.kanji)
    expect(el.querySelectorAll('.cmp')).toHaveLength(2)
    expect(el.querySelector('.cmp-ok')!.textContent).toContain(word.reading)
    await click(button('Ask me again'))
    expect(options()).toHaveLength(2)
    expect(el.querySelector('.compare')).toBeNull()
    await pick(false, word.kanji) // wrong again: the comparison returns
    expect(el.querySelectorAll('.cmp')).toHaveLength(2)
    await click(button('Ask me again'))
    await pick(true, word.kanji)
    expect(el.textContent).toContain('Right this time.')
    expect(el.textContent).not.toContain('Not quite')
    expect(button('Ask me again')).toBeUndefined()
    expect(button('Next word')).toBeDefined()
    expect(onAnswer).toHaveBeenCalledTimes(1)
  })
})

describe('memory hint', () => {
  it('appears from the second miss on, never on the first or on a right answer', async () => {
    const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 200))))
    await mount('A')
    await pick(false, word.meaning)
    await settle()
    expect(el.querySelector('.hints')).toBeNull()
    await act(async () => root?.unmount())
    el.remove()
    await mount('A', 1)
    await pick(false, word.meaning)
    await settle()
    expect(el.querySelector('.hints')!.textContent).toContain('rain')
    await act(async () => root?.unmount())
    el.remove()
    await mount('A', 5)
    await pick(true, word.meaning)
    await settle()
    expect(el.querySelector('.hints')).toBeNull()
  })
})

describe('book sentence with a blank', () => {
  const card = () => el.querySelector('.prompt')!
  it.each(['B', 'C'] as const)(
    'kind %s: blank, filled after answering, blank again in the retry',
    async (kind) => {
      await mount(kind)
      expect(el.querySelectorAll('.blank')).toHaveLength(1)
      expect(card().textContent).not.toContain(word.kanji)
      expect(card().textContent).toContain(word.meaning)
      await pick(false, word.kanji)
      expect(card().querySelector('mark')!.textContent).toBe(word.kanji)
      expect(button('Show example')).toBeUndefined()
      await click(button('Ask me again'))
      expect(el.querySelectorAll('.blank')).toHaveLength(1)
      expect(card().textContent).not.toContain(word.kanji)
      await pick(true, word.kanji)
      expect(card().querySelector('mark')!.textContent).toBe(word.kanji)
    },
  )
  it('other questions, and words without a usable sentence, keep the plain form', async () => {
    await mount('D')
    expect(el.querySelector('.cloze')).toBeNull()
    await act(async () => root?.unmount())
    el.remove()
    const text = word.sentence
    word.sentence = ''
    try {
      await mount('C')
      expect(el.querySelector('.cloze')).toBeNull()
      expect(el.querySelector('#q-title')!.textContent).toBe('Which word means this?')
    } finally {
      word.sentence = text
    }
  })
})

describe('Paper & Glow', () => {
  /** Flips the saved style the way the setting on the Me tab does. */
  async function setLook(v: Look) {
    let set!: (v: Look) => void
    const Probe = () => {
      const [, setter] = useLook()
      set = setter
      return null
    }
    const r = createRoot(document.createElement('div'))
    await act(async () => r.render(<Probe />))
    await act(async () => set(v))
    await act(async () => r.unmount())
  }
  afterEach(() => setLook('ink'))
  const win = () => el.querySelector('.win')

  it('the third unaided read in a row opens the moment; Escape shows the answer, Next goes on', async () => {
    const onAnswer = await mount('C', 0, 2)
    await pick(true, word.kanji)
    expect(win()!.textContent).toContain(word.kanji)
    expect(win()!.textContent).toContain('This word is yours.')
    expect(document.activeElement).toBe(el.querySelector('.win-next'))
    await act(async () => {
      win()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(win()).toBeNull()
    expect(el.querySelector('.verdict')!.textContent).toContain('Correct')
    expect(onAnswer).toHaveBeenCalledTimes(1)
    await act(async () => root?.unmount())
    el.remove()
    await mount('C', 0, 2)
    await pick(true, word.kanji)
    await click(el.querySelector('.win-next'))
    expect(win()).toBeNull()
  })
  it('no moment after a wrong, an earlier or a helped answer', async () => {
    for (const [streak, right, help] of [
      [2, false, false],
      [1, true, false],
      [2, true, true],
    ] as const) {
      await mount('C', 0, streak)
      if (help) await click(button('Show reading'))
      await pick(right, word.kanji)
      expect(win()).toBeNull()
      await act(async () => root?.unmount())
      el.remove()
    }
    await mount('C')
  })
  it('a word missed five times is a boss until it is won', async () => {
    await mount('C', 4, 2)
    expect(el.querySelector('.boss')).toBeNull()
    await act(async () => root?.unmount())
    el.remove()
    await mount('C', 5, 2)
    expect(el.querySelector('.boss-tag')!.textContent).toBe('Boss word · beat you 5 times')
    expect(el.textContent).toContain('One more to win')
    await pick(true, word.kanji)
    expect(win()!.textContent).toContain('It beat you 5 times. Now it is yours.')
  })
  it('the normal style has neither, and the choice is saved', async () => {
    await setLook('plain')
    expect(document.documentElement.dataset.look).toBe('plain')
    expect(localStorage.getItem('td-look')).toBe('plain')
    await mount('C', 7, 2)
    expect(el.querySelector('.boss, .boss-tag')).toBeNull()
    await pick(true, word.kanji)
    expect(win()).toBeNull()
    expect(el.textContent).toContain('3 in a row without help')
  })
  it('a kana-only word has no kanji to win: no moment', async () => {
    const kana: Word = { ...word, id: 'さっぱり|さっぱり', kanji: 'さっぱり', reading: 'さっぱり' }
    const past = '2026-01-01T00:00:00.000Z'
    const p = buildProgress([kana], {}, past)
    p[kana.id] = { ...applyAnswer(p[kana.id]!, true, past), streak: 2, miss: 6, dueAt: past }
    el = document.createElement('div')
    document.body.append(el)
    root = createRoot(el)
    await act(async () =>
      root!.render(
        <Drill
          deck={[kana, ...SAMPLE_DECK]}
          progress={{ ...buildProgress(SAMPLE_DECK, {}, past), ...p }}
          setProgress={() => {}}
          onDeck={() => {}}
          sound={false}
        />,
      ),
    )
    expect(el.querySelector('.boss')).toBeNull()
    for (const o of el.querySelectorAll<HTMLElement>('.option')) await click(o)
    expect(el.querySelector('.verdict')).not.toBeNull()
    expect(win()).toBeNull()
  })
})
