import { describe, expect, it } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { Words } from './Words'
import { st, word } from '../lib/testkit'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
globalThis.matchMedia ??= (() => ({ matches: false })) as unknown as typeof matchMedia

const set = (el: HTMLInputElement | HTMLSelectElement, v: string) => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, v)
  el.dispatchEvent(
    new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
  )
}
const click = (b: Element | null | undefined) =>
  b!.dispatchEvent(new MouseEvent('click', { bubbles: true }))

describe('Words filters', () => {
  const a = { ...word('測る', 'N3/Book 1/Ch 1', 0), meaning: 'to measure' }
  const b = { ...word('計画', 'N4/Book 2/Ch 1', 1), meaning: 'plan' }
  const c = { ...word('学校', 'N4/Book 2/Ch 2', 2), meaning: 'school' }
  const progress = {
    [a.id]: st(a, { seen: 4, correct: 1 }),
    [b.id]: st(b, { seen: 2, correct: 2 }),
  }

  it('status tile, search and level/book/chapter narrow the list; clear restores it', async () => {
    const el = document.createElement('div')
    document.body.append(el)
    await act(async () =>
      createRoot(el).render(<Words deck={[a, b, c]} progress={progress} onReset={() => {}} />),
    )
    const rows = () => [...el.querySelectorAll('.wordlist li')].length
    const status = () => el.querySelector('[role=status]')!.textContent
    expect(rows()).toBe(3)

    const tile = (re: RegExp) =>
      [...el.querySelectorAll('button.stat')].find((x) => re.test(x.textContent!))
    await act(async () => click(tile(/weak/i)))
    expect(rows()).toBe(1)
    expect(tile(/weak/i)!.getAttribute('aria-pressed')).toBe('true')
    await act(async () => click(tile(/weak/i))) // tap again = off
    expect(rows()).toBe(3)

    await act(async () => set(el.querySelector('input[type=search]')!, 'SCHOOL'))
    expect(rows()).toBe(1)
    await act(async () =>
      click([...el.querySelectorAll('button')].find((x) => /clear/i.test(x.textContent!))),
    )
    expect(rows()).toBe(3)

    const [level, book, chapter] = [...el.querySelectorAll('select')]
    expect(book!.disabled && chapter!.disabled).toBe(true)
    await act(async () => set(level!, 'N4'))
    expect(rows()).toBe(2)
    await act(async () => set(book!, 'Book 2'))
    await act(async () => set(chapter!, 'Ch 2'))
    expect(rows()).toBe(1)
    expect(status()).toMatch(/1 of 3/)
    await act(async () => set(level!, 'N3')) // changing level resets book + chapter
    expect(book!.value).toBe('')
    expect(rows()).toBe(1)
  })
})
