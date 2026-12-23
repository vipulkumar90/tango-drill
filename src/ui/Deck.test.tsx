import { describe, expect, it, vi } from 'vitest'
import { clozeOf } from '../lib/cloze'
import { parseDeck } from '../lib/parse'
import { CHATGPT_PROMPT } from './prompt'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { Deck } from './Deck'
import { Library } from './Library'
import type { Word } from '../lib/types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
globalThis.matchMedia ??= (() => ({ matches: false })) as unknown as typeof matchMedia

const set = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, v: string) => {
  const proto = Object.getPrototypeOf(el)
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v)
  el.dispatchEvent(
    new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
  )
}
const click = (b: Element | null | undefined) =>
  b!.dispatchEvent(new MouseEvent('click', { bubbles: true }))

describe('Deck destination', () => {
  it('shows N5..N1, blocks a missing chapter, then saves to Level/Book/Chapter', async () => {
    localStorage.clear()
    const setDeck = vi.fn()
    const el = document.createElement('div')
    document.body.append(el)
    const root = createRoot(el)
    await act(async () => root.render(<Deck deck={[]} setDeck={setDeck} onDone={() => {}} />))
    expect([...el.querySelectorAll('.lib-pick')].map((x) => x.textContent)).toEqual([
      'N5',
      'N4',
      'N3',
      'N2',
      'N1',
    ])
    await act(async () => set(el.querySelector('textarea')!, '猫,ねこ,cat,'))
    await act(async () =>
      click([...el.querySelectorAll('button')].find((b) => /check/i.test(b.textContent!))),
    )
    const [level, book] = [...el.querySelectorAll('select')]
    await act(async () => set(level!, 'N3'))
    await act(async () => set(book!, '__new__'))
    await act(async () => set(el.querySelector<HTMLInputElement>('input[aria-invalid]')!, 'Book 1'))
    const save = el.querySelector('.save-dest')!
    await act(async () => click(save))
    expect(setDeck).not.toHaveBeenCalled()
    expect(el.querySelector('.dest-err')!.textContent).toMatch(/chapter/i)
    const ch = el.querySelectorAll<HTMLInputElement>('input.lib-input')
    await act(async () => set(ch[ch.length - 2]!, 'Chapter 1'))
    expect(el.querySelector('.save-dest')!.textContent).toBe('Save to N3 › Book 1 › Chapter 1')
    await act(async () => click(el.querySelector('.save-dest')))
    expect(setDeck.mock.calls[0]![0][0].path).toBe('N3/Book 1/Chapter 1')
    expect(localStorage.getItem('td-dest-level')).toBe('N3')
    await act(async () => root.unmount())
  })
  it('editing checked text drops the old result, so only the corrected words can be saved', async () => {
    const el = document.createElement('div')
    document.body.append(el)
    const root = createRoot(el)
    await act(async () => root.render(<Deck deck={[]} setDeck={vi.fn()} onDone={() => {}} />))
    const check = () =>
      act(async () =>
        click([...el.querySelectorAll('button')].find((b) => /check/i.test(b.textContent!))),
      )
    await act(async () => set(el.querySelector('textarea')!, '猫,ねこ,cat,'))
    await check()
    expect(el.querySelector('.save-dest')).not.toBeNull()
    await act(async () => set(el.querySelector('textarea')!, '猫,ねこ,feline,'))
    expect(el.querySelector('.save-dest')).toBeNull()
    await check()
    expect(el.querySelector('.save-dest')).not.toBeNull()
    expect(el.textContent).toContain('feline')
    await act(async () => root.unmount())
  })
  it('Paste puts the copied table in the box and checks it; a refusal leaves the text alone', async () => {
    const readText = vi.fn().mockResolvedValue('```tsv\n猫\tねこ\tcat\t猫がいる。\n```')
    vi.stubGlobal('navigator', { clipboard: { readText } })
    const el = document.createElement('div')
    document.body.append(el)
    const root = createRoot(el)
    await act(async () => root.render(<Deck deck={[]} setDeck={vi.fn()} onDone={() => {}} />))
    const paste = () =>
      act(async () =>
        click([...el.querySelectorAll('button')].find((b) => b.textContent === 'Paste')!),
      )
    await paste()
    const box = el.querySelector('textarea')!
    expect(box.value).toContain('猫がいる。')
    expect(el.textContent).toContain('1 word ready, 0 rows rejected')
    readText.mockResolvedValue(' ')
    await paste()
    expect(el.textContent).toContain('Nothing to paste')
    readText.mockRejectedValue(new Error('denied'))
    await paste()
    expect(box.value).toContain('猫がいる。')
    expect(document.activeElement).toBe(box)
    vi.unstubAllGlobals()
    await act(async () => root.unmount())
  })
  it('the examples in the ChatGPT prompt follow its own rules', () => {
    const { words, errors } = parseDeck(
      CHATGPT_PROMPT.split('\n')
        .filter((l) => l.includes('\t'))
        .join('\n'),
    )
    expect([words.length, errors.length]).toEqual([3, 0])
    for (const w of words) expect(clozeOf(w), w.kanji).not.toBeNull()
  })
  it('Library builds an edit panel only when it is opened, then keeps it', async () => {
    const deck: Word[] = [
      { id: 'a', kanji: '猫', reading: 'ねこ', meaning: 'cat', sentence: '', path: 'N3/B/C' },
    ]
    const el = document.createElement('div')
    document.body.append(el)
    const root = createRoot(el)
    const p = { progress: {}, scope: [], onScope: vi.fn(), onChange: vi.fn(), onStart: vi.fn() }
    await act(async () => root.render(<Library deck={deck} {...p} />))
    expect(el.querySelector('.lib-edit-body')).toBeNull()
    const toggle = () => act(async () => click(el.querySelector('summary')))
    await toggle()
    expect(el.querySelectorAll('.lib-edit-body')).toHaveLength(1)
    await toggle()
    expect(el.querySelectorAll('.lib-edit-body')).toHaveLength(1)
    await act(async () => root.unmount())
  })
  it('Library readOnly hides edit controls but keeps ticking and Drill these', async () => {
    const deck: Word[] = [
      { id: 'a', kanji: '猫', reading: 'ねこ', meaning: 'cat', sentence: '', path: 'N3/B/C' },
    ]
    const el = document.createElement('div')
    const root = createRoot(el)
    await act(async () =>
      root.render(
        <Library
          deck={deck}
          progress={{}}
          scope={[]}
          onScope={() => {}}
          onChange={() => {}}
          onStart={() => {}}
          readOnly
        />,
      ),
    )
    expect(el.querySelector('.lib-edit')).toBeNull()
    expect(el.querySelectorAll('input[type=checkbox]').length).toBe(7)
    for (const l of ['N5', 'N4', 'N3', 'N2', 'N1']) expect(el.textContent).toContain(l) // empty levels too
    expect(el.querySelector('.btn.primary')).not.toBeNull()
    await act(async () => root.unmount())
  })
})
